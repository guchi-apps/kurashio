"""ホームの島に出す、趣味の飾り（#956）。

飾りは AIDE/Morrow などの別サービスが内部API（専用トークン）から**足すだけ**で、画面からは
「しまう・島に戻す・消す」ができる。保存するのは種類・短い名前・日付・絵・種・海に浮かべるかだけで、
**会話の文は受け取らず、保存もしない。**

場所
----
島に出すのは3つまで。飾りごとに区画（`slot`）を保存し、画面は**区画・種・絵だけ**で場所を決める
（`frontend/lib/island-items.ts`）。ほかの飾りを参照しないので、足し引きしても残りは動かない。
区画は島の3か所（`"0"`〜`"2"`）と、海のいかだ（`"raft"`・1つだけ）。

冪等
----
追加は `idempotency_key` で1回だけ。同じキーの再送は `duplicate` で何も変えない。例外は、絵なしで
届いた飾り（立て札）に**絵を1回だけ埋める**再送（`filled`）。消した飾り・古くて落とした飾りのキーも
`MAX_RETIRED_KEYS` 件まで覚え、再送で復活させない。

保存先
------
`app_settings` の `island_items` 1行（DB_MOCK は `data/island_items.json`）。DDL は要らない。
`ui_settings` の `merged` には入れず、`filament._update()` と同じ排他で読み書きする。
件数の上限（`MAX_ITEMS`・`MAX_RETIRED_KEYS`）と各項目の長さから、TEXT（64KB）を超えない。
"""

from __future__ import annotations

import datetime
import json
import random
import re
import secrets
import threading
import unicodedata
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import atomic_json, database

JST = datetime.timezone(datetime.timedelta(hours=9))

FILE_PATH = Path(__file__).resolve().parent.parent / "data" / "island_items.json"
SETTING_KEY = "island_items"

#: 島に出す上限
MAX_ON_ISLAND = 3
#: 一覧に残す上限。超えたら島に無い古いものから落とす
MAX_ITEMS = 60
#: 消した・落とした飾りの冪等キーを覚える件数
MAX_RETIRED_KEYS = 200

MAX_ART_WIDTH = 14
MAX_ART_HEIGHT = 10
MAX_NAME_LENGTH = 20
MAX_KIND_LENGTH = 20
MAX_KEY_LENGTH = 64

#: 絵に使える色番号。`frontend/lib/pixel-island.ts` の `PALETTE` から、照明が消えると暗くなる
#: `L` を除いたもの（`tests/test_island_items.py` が両者を照合する）。`.` は透明
ART_COLORS = frozenset("KdmglsbnoyfweDScuWaBprRqPGOVi")

RAFT_SLOT = "raft"
ISLAND_SLOTS = ("0", "1", "2")

_KEY_PATTERN = re.compile(r"[A-Za-z0-9._:-]{1,%d}" % MAX_KEY_LENGTH)
_KIND_PATTERN = re.compile(r"[a-z0-9_-]{1,%d}" % MAX_KIND_LENGTH)

STATUS_CREATED = "created"
STATUS_DUPLICATE = "duplicate"
STATUS_FILLED = "filled"


class IslandItemError(ValueError):
    """入力を受けられないとき（422）。"""


class IslandItemNotFound(LookupError):
    """指定された飾りが無い。"""


# --- 検証 ---------------------------------------------------------------------


def validate_art(art: Any) -> List[str]:
    """1文字＝1ドットの行の配列を検証する。外れたら `IslandItemError`。"""
    if not isinstance(art, list) or not 1 <= len(art) <= MAX_ART_HEIGHT:
        raise IslandItemError(f"art must have 1 to {MAX_ART_HEIGHT} rows")
    for row in art:
        if not isinstance(row, str) or not 1 <= len(row) <= MAX_ART_WIDTH:
            raise IslandItemError(f"art rows must be 1 to {MAX_ART_WIDTH} characters")
        if any(char != "." and char not in ART_COLORS for char in row):
            raise IslandItemError("art contains an unknown character")
    if not any(char not in ".s" for row in art for char in row):
        raise IslandItemError("art is empty")
    return list(art)


def validate_new(raw: Dict[str, Any], today: datetime.date) -> Dict[str, Any]:
    key = raw.get("idempotency_key")
    if not isinstance(key, str) or not _KEY_PATTERN.fullmatch(key):
        raise IslandItemError("invalid idempotency_key")
    kind = raw.get("kind")
    if not isinstance(kind, str) or not _KIND_PATTERN.fullmatch(kind):
        raise IslandItemError("invalid kind")
    name = raw.get("name")
    name = " ".join(unicodedata.normalize("NFKC", name).split()) if isinstance(name, str) else ""
    if not 1 <= len(name) <= MAX_NAME_LENGTH or not name.isprintable():
        raise IslandItemError(f"name must be 1 to {MAX_NAME_LENGTH} characters")
    date = raw.get("date")
    if date is None:
        date = today.isoformat()
    else:
        try:
            parsed = datetime.date.fromisoformat(date)
        except (TypeError, ValueError) as e:
            raise IslandItemError("date must be YYYY-MM-DD") from e
        if parsed.isoformat() != date or parsed > today:
            raise IslandItemError("date must be YYYY-MM-DD, not in the future")
    art = raw.get("art")
    return {
        "key": key,
        "kind": kind,
        "name": name,
        "date": date,
        "art": None if art is None else validate_art(art),
        "afloat": raw.get("afloat") is True,
    }


# --- 保存先 -------------------------------------------------------------------


def _normalize_document(raw: Any) -> Dict[str, Any]:
    data = raw if isinstance(raw, dict) else {}
    items = [item for item in data.get("items") or [] if isinstance(item, dict) and item.get("id")]
    retired = [key for key in data.get("retired_keys") or [] if isinstance(key, str)]
    next_order = data.get("next_order")
    return {
        "items": items,
        "retired_keys": retired[-MAX_RETIRED_KEYS:],
        "next_order": next_order if isinstance(next_order, int) else 1,
    }


_db_lock = threading.Lock()


def _query(db: Session):
    return db.query(database.AppSetting).filter(database.AppSetting.setting_key == SETTING_KEY)


def _parse_row(row: Optional[database.AppSetting]) -> Any:
    if row is None:
        return None
    try:
        return json.loads(row.setting_value)
    except (TypeError, ValueError):
        return None


def _get_document(db: Optional[Session]) -> Dict[str, Any]:
    if database.DB_MOCK or db is None:
        return _normalize_document(atomic_json.read_json(FILE_PATH, None))
    return _normalize_document(_parse_row(_query(db).first()))


def _update(db: Optional[Session], mutate: Callable[[Dict[str, Any]], None]) -> Dict[str, Any]:
    """読み込み・加工・書き戻しを1つの排他区間で行う（`filament._update()` と同じ形）。"""

    def apply(raw: Any) -> Dict[str, Any]:
        document = _normalize_document(raw)
        mutate(document)
        return document

    if database.DB_MOCK or db is None:
        return atomic_json.update_json(FILE_PATH, None, apply)

    with _db_lock:
        try:
            row = _query(db).with_for_update().first()
            if row is None:
                try:
                    db.add(database.AppSetting(setting_key=SETTING_KEY, setting_value="{}"))
                    db.commit()
                except IntegrityError:
                    db.rollback()
                row = _query(db).with_for_update().first()
            document = apply(_parse_row(row))
            row.setting_value = json.dumps(document, ensure_ascii=False)
            db.commit()
            return document
        except BaseException:
            db.rollback()
            raise


# --- 操作 ---------------------------------------------------------------------


def _raft_is_free(document: Dict[str, Any]) -> bool:
    return all(item.get("slot") != RAFT_SLOT for item in document["items"] if item["on_island"])


def _take_off(item: Dict[str, Any]) -> None:
    item["on_island"] = False
    item["slot"] = None


def _put_on_island(document: Dict[str, Any], item: Dict[str, Any]) -> None:
    """飾りを島に出す。3つを超えるぶんは、出したのが古いものから外す。"""
    shown = sorted(
        (other for other in document["items"] if other["on_island"] and other is not item),
        key=lambda other: other["order"],
    )
    while len(shown) >= MAX_ON_ISLAND:
        _take_off(shown.pop(0))
    _take_off(item)
    # 立て札は海に出さない。絵があって、いかだが空いていれば乗せる
    if item["afloat"] and item["art"] and _raft_is_free(document):
        slot = RAFT_SLOT
    else:
        used = {other["slot"] for other in shown}
        slot = random.choice([slot for slot in ISLAND_SLOTS if slot not in used])
    item.update(on_island=True, slot=slot, order=document["next_order"])
    document["next_order"] += 1


def _retire(document: Dict[str, Any], item: Dict[str, Any]) -> None:
    document["items"].remove(item)
    document["retired_keys"] = (document["retired_keys"] + [item["key"]])[-MAX_RETIRED_KEYS:]


def add_item(
    raw: Dict[str, Any], db: Optional[Session] = None, *, today: Optional[datetime.date] = None
) -> Dict[str, Any]:
    """飾りを1件足す。戻り値は `{"status": created|duplicate|filled, "id"}`。"""
    fields = validate_new(raw, today or datetime.datetime.now(JST).date())
    result: Dict[str, Any] = {}

    def mutate(document: Dict[str, Any]) -> None:
        existing = next((i for i in document["items"] if i["key"] == fields["key"]), None)
        if existing is not None:
            result.update(status=STATUS_DUPLICATE, id=existing["id"])
            if existing["art"] is None and fields["art"] is not None:
                existing["art"] = fields["art"]
                result["status"] = STATUS_FILLED
                if existing["on_island"] and existing["afloat"] and _raft_is_free(document):
                    existing["slot"] = RAFT_SLOT
            return
        if fields["key"] in document["retired_keys"]:
            result.update(status=STATUS_DUPLICATE, id=None)
            return
        item = {
            "id": f"h{secrets.token_hex(4)}",
            **fields,
            "seed": secrets.randbelow(2**31),
            "on_island": False,
            "slot": None,
            "order": 0,
        }
        document["items"].append(item)
        _put_on_island(document, item)
        while len(document["items"]) > MAX_ITEMS:
            oldest = min(
                (i for i in document["items"] if not i["on_island"]), key=lambda i: i["order"]
            )
            _retire(document, oldest)
        result.update(status=STATUS_CREATED, id=item["id"])

    _update(db, mutate)
    return result


def _find(document: Dict[str, Any], item_id: str) -> Dict[str, Any]:
    for item in document["items"]:
        if item["id"] == item_id:
            return item
    raise IslandItemNotFound("指定された飾りが見つかりません")


def _payload(document: Dict[str, Any]) -> Dict[str, Any]:
    """画面へ返す形。新しく島に出した順で、冪等キーは出さない。"""
    items = sorted(document["items"], key=lambda item: item["order"], reverse=True)
    hidden = {"key", "order"}
    return {"items": [{k: v for k, v in item.items() if k not in hidden} for item in items]}


def list_items(db: Optional[Session] = None) -> Dict[str, Any]:
    return _payload(_get_document(db))


def set_on_island(item_id: str, on_island: bool, db: Optional[Session] = None) -> Dict[str, Any]:
    """しまう・島に戻す。戻すと、出したのがいちばん古い飾りが外れる。"""

    def mutate(document: Dict[str, Any]) -> None:
        item = _find(document, item_id)
        if not on_island:
            _take_off(item)
        elif not item["on_island"]:
            _put_on_island(document, item)

    return _payload(_update(db, mutate))


def delete_item(item_id: str, db: Optional[Session] = None) -> Dict[str, Any]:
    def mutate(document: Dict[str, Any]) -> None:
        _retire(document, _find(document, item_id))

    return _payload(_update(db, mutate))
