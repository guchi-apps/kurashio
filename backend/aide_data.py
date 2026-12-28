"""AIDE の汎用の読み取り道具へ出す、情報の目録と取得（#920）。

契約の正本は guchi-apps/aide の `docs/app-data-contract.md`。**外へ出す情報は `SOURCES` の項目だけ**で、
応答は `run_query()` が目録の `fields` に合わせて組み立て直す。部屋の記録の**履歴**と
フィラメントの在庫（#938）を出し、部屋の現在値・機器の操作・請求・時間別電力は AIDE の専用の道具に任せる。

**テーブルを足すときは `TABLE_EXPOSURE` に宣言を足すこと**（無いとテストが落ちる）。出すなら同じPRで
目録も更新する。
"""

from __future__ import annotations

import datetime
import re
from typing import Any, Callable, Dict, Iterable, List, Optional, Sequence, Tuple

from sqlalchemy.orm import Session

from . import (
    aircon_config,
    database,
    device_config,
    energy,
    filament,
    ui_settings,
)

DEFAULT_LIMIT = 20
MAX_LIMIT = 50

#: 1回で集計できる期間（日）。生の記録を読んで集計するので上限を置く
MAX_RANGE_DAYS = 366
#: 照明は照度の記録から区間を組み立てるため、短くする
MAX_LIGHT_RANGE_DAYS = 31

#: `from` を省略したときに遡る日数（`to` の日を含む）
DEFAULT_DAYS = 30
DEFAULT_HOURLY_DAYS = 2
DEFAULT_LIGHT_DAYS = 7

INTERVAL_DAY = "day"
INTERVAL_HOUR = "hour"


def _field(name: str, description: str) -> Dict[str, str]:
    return {"name": name, "description": description}


def _period_params(default_days: str, max_days: int) -> List[Dict[str, Any]]:
    return [
        {
            "name": "from",
            "type": "date",
            "description": f"この日以降（YYYY-MM-DD）。省略すると to の日まで{default_days}",
        },
        {
            "name": "to",
            "type": "date",
            "description": f"この日以前（YYYY-MM-DD）。省略すると今日。期間は最長{max_days}日",
        },
    ]


def _device_param(what: str) -> Dict[str, Any]:
    return {
        "name": "device",
        "type": "string",
        "description": f"{what}の名前の一部。指定しなければすべて",
    }


_INTERVAL_PARAM = {
    "name": "interval",
    "type": "string",
    "description": "集計の単位。day は日ごと（既定）、hour は1時間ごと",
    "enum": [INTERVAL_DAY, INTERVAL_HOUR],
}

_TIME_FIELD = _field("time", "日ごとは YYYY-MM-DD、1時間ごとは YYYY-MM-DDTHH:00（日本時間）")

SOURCES: List[Dict[str, Any]] = [
    {
        "name": "sensor_history",
        "description": (
            "部屋のセンサー（温度・湿度・CO2・気圧・照度）の過去の推移を日ごとか1時間ごとに集計したもの。"
            "昨夜のCO2、先週の室温などを聞かれたときに使う。今の値は対象外。新しい順。"
            f"期間を省略すると日ごとは直近{DEFAULT_DAYS}日、1時間ごとは直近{DEFAULT_HOURLY_DAYS}日"
        ),
        "params": [
            *_period_params(f"の{DEFAULT_DAYS}日（1時間ごとは{DEFAULT_HOURLY_DAYS}日）", MAX_RANGE_DAYS),
            _device_param("センサー（部屋）"),
            _INTERVAL_PARAM,
        ],
        "fields": [
            _TIME_FIELD,
            _field("device", "センサー（部屋）の名前"),
            _field("temperatureAvg", "室温の平均（℃）"),
            _field("temperatureMin", "室温の最低（℃）"),
            _field("temperatureMax", "室温の最高（℃）"),
            _field("humidityAvg", "湿度の平均（%）"),
            _field("humidityMin", "湿度の最低（%）"),
            _field("humidityMax", "湿度の最高（%）"),
            _field("co2Avg", "CO2濃度の平均（ppm）。計っていなければ null"),
            _field("co2Max", "CO2濃度の最高（ppm）"),
            _field("pressureAvg", "気圧の平均（hPa）"),
            _field("illuminanceAvg", "照度の平均（lx）"),
            _field("illuminanceMax", "照度の最高（lx）"),
        ],
    },
    {
        "name": "aircon_history",
        "description": (
            "エアコンの過去の運転と室温を日ごとか1時間ごとに集計したもの。いつ何時ごろ運転していたか、"
            "設定は何度だったかを聞かれたときに使う。今の状態は対象外。新しい順。"
            f"期間を省略すると日ごとは直近{DEFAULT_DAYS}日、1時間ごとは直近{DEFAULT_HOURLY_DAYS}日"
        ),
        "params": [
            *_period_params(f"の{DEFAULT_DAYS}日（1時間ごとは{DEFAULT_HOURLY_DAYS}日）", MAX_RANGE_DAYS),
            _device_param("エアコン"),
            _INTERVAL_PARAM,
        ],
        "fields": [
            _TIME_FIELD,
            _field("device", "エアコンの名前"),
            _field("onPercent", "記録のうち運転中だった割合（%）"),
            _field("modes", "運転中の運転モード（COOLING・HEATING・DRY・FAN・AUTO をカンマ区切り）"),
            _field("targetTemperatureMin", "運転中の設定温度の最低（℃）。自動運転を除く"),
            _field("targetTemperatureMax", "運転中の設定温度の最高（℃）。自動運転を除く"),
            _field("autoShiftMin", "自動運転中の温度の調整幅の最小（℃。設定温度ではなく増減）"),
            _field("autoShiftMax", "自動運転中の温度の調整幅の最大（℃）"),
            _field("roomTemperatureAvg", "エアコンが測った室温の平均（℃）"),
            _field("roomTemperatureMin", "エアコンが測った室温の最低（℃）"),
            _field("roomTemperatureMax", "エアコンが測った室温の最高（℃）"),
            _field("humidityAvg", "エアコンが測った湿度の平均（%）"),
        ],
    },
    {
        "name": "daily_energy",
        "description": (
            "機器（エアコン・スマートプラグ）ごとの日別の電力使用量。どの機器がいつ多く使ったかを"
            "聞かれたときに使う。家全体の請求や時間ごとの使用量は対象外。新しい日が先。"
            f"期間を省略すると直近{DEFAULT_DAYS}日"
        ),
        "params": [
            *_period_params(f"の{DEFAULT_DAYS}日", MAX_RANGE_DAYS),
            _device_param("機器"),
        ],
        "fields": [
            _field("date", "日付（YYYY-MM-DD）"),
            _field("device", "機器の名前"),
            _field("kwh", "使用量（kWh）。当日ぶんは途中の値"),
            _field("costYen", "電気代の目安（円）。単価の設定からの計算を含む"),
        ],
    },
    {
        "name": "light_history",
        "description": (
            "部屋の照明が点いていた時間帯。何時に消したか、昨夜どれくらい点けていたかを聞かれたときに使う。"
            "照明の記録を設定した部屋だけが対象。新しい順。"
            f"期間を省略すると直近{DEFAULT_LIGHT_DAYS}日"
        ),
        "params": [
            *_period_params(f"の{DEFAULT_LIGHT_DAYS}日", MAX_LIGHT_RANGE_DAYS),
            _device_param("部屋"),
        ],
        "fields": [
            _field("device", "部屋の名前"),
            _field("start", "点灯した日時（日本時間）"),
            _field("end", "消灯した日時（日本時間）"),
            _field("minutes", "点いていた分数"),
            _field("startedBeforeRange", "期間の先頭より前から点いていれば true（start は実際の点灯時刻ではない）"),
            _field("stillOn", "期間の末尾でも点いていれば true（end は実際の消灯時刻ではない）"),
            _field("maybeSunlight", "照度からの判定で日中に収まり、日差しを点灯と見た可能性があれば true"),
        ],
    },
    {
        "name": "filament_spools",
        "description": (
            "3Dプリンターのフィラメント（スプール）の在庫と残量。手持ちの色・素材・残量を確かめて、"
            "3Dプリントするモデルを考えるときに使う。使用中・在庫の順（使い切りは末尾）。"
            "使い切りは指定しなければ含めない"
        ),
        "params": [
            {
                "name": "material",
                "type": "string",
                "description": "素材。指定しなければすべて",
                "enum": list(filament.MATERIALS),
            },
            {
                "name": "includeArchived",
                "type": "boolean",
                "description": "true なら使い切りのスプールも含める",
            },
        ],
        "fields": [
            _field("name", "スプールの名前"),
            _field("material", "素材"),
            _field("color", "色（#RRGGBB）。未設定は null"),
            _field("purchasedOn", "購入日（YYYY-MM-DD）。未設定は null"),
            _field("netG", "初期のフィラメント量（g）"),
            _field("remainingG", "残量（g）"),
            _field("remainingPercent", "残量の割合（%）"),
            _field("level", "残量の状態。ok は十分、low は残りわずか、empty は空"),
            _field("lastWeighedOn", "残量の基準にしている計量の日（YYYY-MM-DD）。計量が無ければ null"),
            _field("active", "プリンターで使用中なら true"),
            _field("archived", "使い切りなら true"),
            _field("memo", "メモ（印刷温度・乾燥条件・型番など）。無ければ空文字"),
        ],
    },
]

CATALOG: Dict[str, Any] = {"version": 1, "sources": SOURCES}

#: テーブル名 → 出す情報名の一覧（`expose`）か、出さない理由（`hidden`）。全テーブルを宣言する
TABLE_EXPOSURE: Dict[str, Dict[str, Any]] = {
    "sensor_readings": {"expose": ["sensor_history", "light_history"]},
    "aircon": {"expose": ["aircon_history"]},
    "daily_energy": {"expose": ["daily_energy"]},
    "light_events": {"expose": ["light_history"]},
    "display_entities": {"expose": ["sensor_history", "aircon_history", "light_history"]},
    "energy_readings": {"hidden": "時間ごと表示のための当日累計の途中経過。日ごとの値は daily_energy から出す"},
    "kepco_hourly_usage": {"hidden": "時間別電力は AIDE の専用の道具がある"},
    "utility_bills": {"hidden": "請求は AIDE の専用の道具がある"},
    "utility_bill_imports": {"hidden": "請求の取込元の記録。メールの識別子を含み、生活情報ではない"},
    # 表示の設定・位置・通知先にあたる値も同居する。出すのはフィラメント在庫のキー（`filament_spools`）だけ
    "app_settings": {"expose": ["filament_spools"]},
}


def check_exposure(
    table_names: Iterable[str],
    exposure: Dict[str, Dict[str, Any]],
    source_names: Iterable[str],
) -> List[str]:
    """宣言とテーブル・目録の食い違いを並べる（空なら整合）。"""
    tables = set(table_names)
    sources = set(source_names)
    problems = [f"宣言が無いテーブル: {name}" for name in sorted(tables - set(exposure))]
    problems += [f"実在しないテーブル: {name}" for name in sorted(set(exposure) - tables)]

    exposed: set = set()
    for name, entry in sorted(exposure.items()):
        if set(entry) == {"expose"} and entry["expose"]:
            exposed.update(entry["expose"])
        elif not (set(entry) == {"hidden"} and str(entry["hidden"]).strip()):
            problems.append(f"expose か理由つきの hidden で宣言していない: {name}")
    problems += [f"目録に無い情報を expose している: {name}" for name in sorted(exposed - sources)]
    problems += [f"どのテーブルからも expose されていない情報: {name}" for name in sorted(sources - exposed)]
    return problems


# --- 取得の本文の検証 ---------------------------------------------------


class QueryError(Exception):
    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message


def _bad(message: str) -> QueryError:
    return QueryError(400, message)


def _parse_date(value: str) -> datetime.date:
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise _bad("日付は YYYY-MM-DD で指定してください")
    try:
        parsed = datetime.date.fromisoformat(value)
    except ValueError:
        raise _bad("存在しない日付です")
    if parsed.year < 2000:  # 記録は無く、期間の引き算が日付の下限を割る
        raise _bad("2000年以降の日付を指定してください")
    return parsed


def parse_query(body: Any) -> Tuple[str, Dict[str, Any], int]:
    """本文を目録と照らし、(情報名, 条件, 件数) を返す。日付の条件は `date` にして返す。"""
    if not isinstance(body, dict) or not isinstance(body.get("source"), str):
        raise _bad("source を指定してください")
    source = next((s for s in SOURCES if s["name"] == body["source"]), None)
    if source is None:
        raise QueryError(404, "目録に無い情報です")

    raw = body.get("params")
    if raw is None:
        raw = {}
    if not isinstance(raw, dict):
        raise _bad("params はオブジェクトで指定してください")

    known = {param["name"]: param for param in source["params"]}
    params: Dict[str, Any] = {}
    for key, value in raw.items():
        param = known.get(key)
        if param is None:
            raise _bad("目録に無い条件があります")
        if not isinstance(value, bool if param["type"] == "boolean" else str):
            raise _bad(f"条件 {key} の型が違います")
        if "enum" in param and value not in param["enum"]:
            raise _bad(f"条件 {key} の値が違います")
        params[key] = _parse_date(value) if param["type"] == "date" else value

    limit = body.get("limit")
    if limit is None:
        limit = DEFAULT_LIMIT
    if type(limit) is not int or not 1 <= limit <= MAX_LIMIT:
        raise _bad(f"limit は1〜{MAX_LIMIT}で指定してください")
    return source["name"], params, limit


def _resolve_period(
    params: Dict[str, Any], today: datetime.date, default_days: int, max_days: int
) -> Tuple[datetime.date, datetime.date]:
    start = params.get("from")
    end = params.get("to")
    if start is not None and end is not None and start > end:
        raise _bad("from は to 以前にしてください")
    end = min(end or today, today)
    if start is None:
        start = end - datetime.timedelta(days=default_days - 1)
    # 黙って期間を縮めると「その日は記録が無い」と読めてしまうので、超えたら断る
    if (end - start).days + 1 > max_days:
        raise _bad(f"期間は最長{max_days}日です")
    return start, end


def _window(start: datetime.date, end: datetime.date) -> Tuple[datetime.datetime, datetime.datetime]:
    """`[start の0時, end の翌日の0時)`。"""
    return (
        datetime.datetime.combine(start, datetime.time()),
        datetime.datetime.combine(end + datetime.timedelta(days=1), datetime.time()),
    )


def _matches(name: str, part: Optional[str]) -> bool:
    return part is None or part.strip().lower() in name.lower()


# --- 集計 ---------------------------------------------------------------


def _values(rows: Sequence[Dict[str, Any]], key: str) -> List[float]:
    return [row[key] for row in rows if row.get(key) is not None]


def _avg(values: Sequence[float], digits: int = 1) -> Optional[float]:
    return round(sum(values) / len(values), digits) if values else None


def _bucket(at: datetime.datetime, interval: str) -> str:
    return at.strftime("%Y-%m-%dT%H:00" if interval == INTERVAL_HOUR else "%Y-%m-%d")


def _group(
    rows: Iterable[Dict[str, Any]], id_key: str, interval: str
) -> List[Tuple[str, int, List[Dict[str, Any]]]]:
    """(時刻の区切り, 機器ID) ごとにまとめ、新しい区切りが先・同じ区切りはID順で返す。"""
    groups: Dict[Tuple[str, int], List[Dict[str, Any]]] = {}
    for row in rows:
        groups.setdefault((_bucket(row["datetime"], interval), row[id_key]), []).append(row)
    ordered = sorted(groups, key=lambda key: key[1])
    ordered.sort(key=lambda key: key[0], reverse=True)
    return [(time, ident, groups[(time, ident)]) for time, ident in ordered]


def _period_and_interval(params: Dict[str, Any], today: datetime.date) -> Tuple[datetime.date, datetime.date, str]:
    interval = params.get("interval", INTERVAL_DAY)
    default_days = DEFAULT_HOURLY_DAYS if interval == INTERVAL_HOUR else DEFAULT_DAYS
    start, end = _resolve_period(params, today, default_days, MAX_RANGE_DAYS)
    return start, end, interval


def _device_names(db: Optional[Session], ids: Iterable[int]) -> Dict[int, str]:
    return {d["id"]: d["name"] for d in device_config.list_devices(sorted(set(ids)), db=db)}


_SENSOR_COLUMNS = ("datetime", "device_id", "temperature", "humidity", "pressure", "co2", "illuminance")


def _sensor_rows(
    db: Optional[Session], start: datetime.date, end: datetime.date
) -> List[Dict[str, Any]]:
    begin, until = _window(start, end)
    if database.DB_MOCK:
        rows: List[Dict[str, Any]] = []
        for device in device_config.list_devices(db=db):
            records = database.generate_mock_history_for_range(begin, until, device["id"])
            rows.extend(
                {**record, "device_id": device["id"]}
                for record in records
                if record["datetime"] < until
            )
        return rows

    record = database.SensorRecord
    columns = [getattr(record, name) for name in _SENSOR_COLUMNS]
    query = db.query(*columns).filter(record.datetime >= begin, record.datetime < until)
    return [dict(zip(_SENSOR_COLUMNS, row)) for row in query.all()]


def _sensor_items(
    db: Optional[Session],
    params: Dict[str, Any],
    today: datetime.date,
    normalize_pressure: Callable[[int, Any], Optional[float]],
) -> List[Dict[str, Any]]:
    start, end, interval = _period_and_interval(params, today)
    rows = _sensor_rows(db, start, end)
    names = _device_names(db, (row["device_id"] for row in rows))

    items = []
    for time, device_id, group in _group(rows, "device_id", interval):
        name = names.get(device_id, f"デバイス {device_id}")
        if not _matches(name, params.get("device")):
            continue
        temperature = _values(group, "temperature")
        humidity = _values(group, "humidity")
        co2 = _values(group, "co2")
        illuminance = _values(group, "illuminance")
        pressure = [
            normalize_pressure(device_id, value) for value in _values(group, "pressure")
        ]
        items.append(
            {
                "time": time,
                "device": name,
                "temperatureAvg": _avg(temperature),
                "temperatureMin": min(temperature, default=None),
                "temperatureMax": max(temperature, default=None),
                "humidityAvg": _avg(humidity),
                "humidityMin": min(humidity, default=None),
                "humidityMax": max(humidity, default=None),
                "co2Avg": _avg(co2, 0),
                "co2Max": max(co2, default=None),
                "pressureAvg": _avg(pressure),
                "illuminanceAvg": _avg(illuminance),
                "illuminanceMax": max(illuminance, default=None),
            }
        )
    return items


_AIRCON_COLUMNS = (
    "datetime",
    "ac_id",
    "room_temperature",
    "target_temperature",
    "humidity",
    "mode",
    "power",
)


def _aircon_rows(
    db: Optional[Session], start: datetime.date, end: datetime.date
) -> List[Dict[str, Any]]:
    begin, until = _window(start, end)
    if database.DB_MOCK:
        rows: List[Dict[str, Any]] = []
        for unit in aircon_config.list_units(db=db):
            records = database.generate_mock_aircon_history_for_range(begin, until, unit["ac_id"])
            rows.extend(record for record in records if record["datetime"] < until)
        return rows

    record = database.AirconRecord
    columns = [getattr(record, name) for name in _AIRCON_COLUMNS]
    query = db.query(*columns).filter(record.datetime >= begin, record.datetime < until)
    return [dict(zip(_AIRCON_COLUMNS, row)) for row in query.all()]


def _aircon_items(
    db: Optional[Session], params: Dict[str, Any], today: datetime.date
) -> List[Dict[str, Any]]:
    start, end, interval = _period_and_interval(params, today)
    rows = _aircon_rows(db, start, end)
    names = {
        unit["ac_id"]: unit["name"]
        for unit in aircon_config.list_units(sorted({row["ac_id"] for row in rows}), db=db)
    }

    items = []
    for time, ac_id, group in _group(rows, "ac_id", interval):
        name = names.get(ac_id, f"エアコン {ac_id}")
        if not _matches(name, params.get("device")):
            continue
        running = [row for row in group if str(row.get("power") or "").upper() == "ON"]
        is_auto = lambda row: str(row.get("mode") or "").upper() == "AUTO"  # noqa: E731
        # 自動運転の target_temperature は設定温度ではなく調整幅なので、混ぜて集計しない
        target = _values([row for row in running if not is_auto(row)], "target_temperature")
        shift = _values([row for row in running if is_auto(row)], "target_temperature")
        room = _values(group, "room_temperature")
        modes = sorted({str(row["mode"]).upper() for row in running if row.get("mode")})
        items.append(
            {
                "time": time,
                "device": name,
                "onPercent": round(len(running) * 100 / len(group)),
                "modes": ",".join(modes) or None,
                "targetTemperatureMin": min(target, default=None),
                "targetTemperatureMax": max(target, default=None),
                "autoShiftMin": min(shift, default=None),
                "autoShiftMax": max(shift, default=None),
                "roomTemperatureAvg": _avg(room),
                "roomTemperatureMin": min(room, default=None),
                "roomTemperatureMax": max(room, default=None),
                "humidityAvg": _avg(_values(group, "humidity")),
            }
        )
    return items


def _energy_items(
    db: Optional[Session], params: Dict[str, Any], today: datetime.date
) -> List[Dict[str, Any]]:
    start, end = _resolve_period(params, today, DEFAULT_DAYS, MAX_RANGE_DAYS)
    if database.DB_MOCK:
        rows = [r for r in database.generate_mock_energy_rows(MAX_RANGE_DAYS) if start <= r["date"] <= end]
    else:
        rows = energy.fetch_all_rows(db, start, end) if start <= end else []

    unit_price = energy.get_unit_price(db)
    overrides = energy.canonical_source_names(db)
    # 改名した機器は、いちばん新しい記録の名前を既定の名前にする（消費電力の画面と同じ・#768）
    labels: Dict[str, str] = {}
    for row in sorted(rows, key=lambda r: r["date"]):
        source = row["source"]
        labels[source] = (
            energy.resolve_source_label(source, overrides)
            if source in overrides
            else energy.source_label(row.get("origin") or source)
        )

    items = []
    for row in sorted(sorted(rows, key=lambda r: r["source"]), key=lambda r: r["date"], reverse=True):
        label = labels[row["source"]]
        if not _matches(label, params.get("device")):
            continue
        items.append(
            {
                "date": row["date"].isoformat(),
                "device": label,
                "kwh": round(float(row["kwh"]), 2) if row.get("kwh") is not None else None,
                "costYen": energy.resolve_cost(row.get("kwh"), row.get("cost_yen"), unit_price),
            }
        )
    return items


#: 照明の区間を組み立てる関数。`(場所のID, 開始, 終了)` → `segment_payload()` の一覧
LightLoader = Callable[[int, datetime.datetime, datetime.datetime], List[Dict[str, Any]]]


def _light_items(
    db: Optional[Session],
    params: Dict[str, Any],
    now: datetime.datetime,
    load_light: LightLoader,
) -> List[Dict[str, Any]]:
    start, end = _resolve_period(params, now.date(), DEFAULT_LIGHT_DAYS, MAX_LIGHT_RANGE_DAYS)
    if start > end:
        return []
    begin, until = _window(start, end)
    until = min(until, now)

    sources = ui_settings.get_settings(db).get(ui_settings.SETTING_LIGHT_SOURCES) or {}
    device_ids = sorted(int(key) for key in sources if str(key).isdigit())
    names = _device_names(db, device_ids)

    items = []
    for device_id in device_ids:
        name = names.get(device_id, f"デバイス {device_id}")
        if not _matches(name, params.get("device")):
            continue
        for segment in load_light(device_id, begin, until):
            segment_start = datetime.datetime.fromisoformat(segment["start"])
            segment_end = datetime.datetime.fromisoformat(segment["end"])
            items.append(
                {
                    "device": name,
                    "start": segment["start"],
                    "end": segment["end"],
                    "minutes": round((segment_end - segment_start).total_seconds() / 60),
                    "startedBeforeRange": segment["open_start"],
                    "stillOn": segment["open_end"],
                    "maybeSunlight": segment["daylight"],
                }
            )
    items.sort(key=lambda item: item["start"], reverse=True)
    return items


def _filament_items(db: Optional[Session], params: Dict[str, Any]) -> List[Dict[str, Any]]:
    # 残量は画面と同じ `filament.build_payload()`（`compute_remaining()`）の値をそのまま使う
    spools = filament.build_payload(filament.get_document(db))["spools"]
    spools.sort(key=lambda spool: (spool["archived"], not spool["active"]))
    material = params.get("material")
    return [
        {
            "name": spool["name"],
            "material": spool["material"],
            "color": spool["color"],
            "purchasedOn": spool["purchased_on"],
            "netG": spool["net_g"],
            "remainingG": spool["remaining_g"],
            "remainingPercent": spool["percent"],
            "level": spool["level"],
            "lastWeighedOn": spool["base"]["date"],
            "active": spool["active"],
            "archived": spool["archived"],
            "memo": spool["memo"],
        }
        for spool in spools
        if (params.get("includeArchived") or not spool["archived"])
        and (material is None or spool["material"] == material)
    ]


def run_query(
    body: Any,
    db: Optional[Session],
    now: datetime.datetime,
    *,
    normalize_pressure: Callable[[int, Any], Optional[float]],
    load_light: LightLoader,
) -> Dict[str, Any]:
    """取得の本文を受けて `{"items": [...], "hasMore": bool}` を返す。誤りは `QueryError`。

    `now` は JST の naive datetime（DBの記録と同じ扱い）。
    """
    source, params, limit = parse_query(body)
    builders: Dict[str, Callable[[], List[Dict[str, Any]]]] = {
        "sensor_history": lambda: _sensor_items(db, params, now.date(), normalize_pressure),
        "aircon_history": lambda: _aircon_items(db, params, now.date()),
        "daily_energy": lambda: _energy_items(db, params, now.date()),
        "light_history": lambda: _light_items(db, params, now, load_light),
        "filament_spools": lambda: _filament_items(db, params),
    }
    items = builders[source]()
    fields = [
        field["name"]
        for entry in SOURCES
        if entry["name"] == source
        for field in entry["fields"]
    ]
    return {
        "items": [{name: item.get(name) for name in fields} for item in items[:limit]],
        "hasMore": len(items) > limit,
    }
