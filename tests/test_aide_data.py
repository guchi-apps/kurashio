"""AIDE 向けの目録と取得（#920）。契約は guchi-apps/aide の `docs/app-data-contract.md`。"""

import datetime
import json

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

NOW = datetime.datetime(2026, 10, 24, 12, 0)
AUTH = {"Authorization": "Bearer read-token"}


def _spool(spool_id, **fields):
    return {"id": spool_id, "name": f"架空のスプール {spool_id}", "material": "PLA", "net_g": 1000, **fields}


FILAMENT = {
    "active_id": "b",
    "spools": [
        _spool("a", material="PETG"),
        _spool(
            "b", color="#112233", purchased_on="2026-09-01", tare_g=150, memo="ノズル200℃\n乾燥50℃",
            weighings=[{"date": "2026-10-01", "gross_g": 650, "recorded_at": "2026-10-01T10:00:00+09:00"}],
            usages=[{"date": "2026-10-02", "grams": 50, "recorded_at": "2026-10-02T10:00:00+09:00"}],
        ),
        _spool("c", archived=True),
    ],
}


def at(day, hour, minute=0):
    return datetime.datetime(2026, 10, day, hour, minute)


def seed(session):
    from backend import database, filament, ui_settings

    session.add_all(
        [
            database.DisplayEntity(entity_type="sensor", entity_id=1, name="架空の居間"),
            database.DisplayEntity(entity_type="aircon", entity_id=1, name="架空のエアコン"),
            database.SensorRecord(datetime=at(23, 1), device_id=1, temperature=20.0, humidity=40,
                                  pressure=101300, co2=600, illuminance=1.0),
            database.SensorRecord(datetime=at(23, 2), device_id=1, temperature=22.0, humidity=50,
                                  pressure=101300, co2=800, illuminance=300.0),
            database.SensorRecord(datetime=at(23, 2, 30), device_id=1, temperature=22.0, humidity=50,
                                  pressure=101300, co2=800, illuminance=1.0),
            database.SensorRecord(datetime=at(24, 1), device_id=1, temperature=18.0, illuminance=1.0),
            database.AirconRecord(datetime=at(23, 1), ac_id=1, room_temperature=20.0, mode="HEATING",
                                  power="ON", target_temperature=22.0, humidity=40),
            database.AirconRecord(datetime=at(23, 2), ac_id=1, room_temperature=22.0, mode="AUTO",
                                  power="ON", target_temperature=1.0),
            database.AirconRecord(datetime=at(23, 3), ac_id=1, room_temperature=21.0, mode="HEATING",
                                  power="OFF", target_temperature=30.0),
            database.DailyEnergyRecord(date=datetime.date(2026, 10, 23), source="aircon", kwh=2.0,
                                       cost_yen=None, power_w=500.0),
            database.DailyEnergyRecord(date=datetime.date(2026, 10, 23), source="tapo:架空の機器",
                                       kwh=0.5, cost_yen=20.0),
        ]
    )
    session.commit()
    session.add_all(
        [
            database.AppSetting(setting_key=filament.SETTING_KEY, setting_value=json.dumps(FILAMENT)),
            database.AppSetting(
                setting_key=ui_settings.SETTING_LIGHT_SOURCES,
                setting_value=json.dumps({"1": {"kind": "illuminance"}}),
            ),
            database.AppSetting(
                setting_key=ui_settings.SETTING_LIGHT_THRESHOLDS,
                setting_value=json.dumps({"1": 100}),
            ),
        ]
    )
    session.commit()


@pytest.fixture
def aide(tmp_path, monkeypatch):
    from backend import database, main

    engine = create_engine(f"sqlite:///{tmp_path / 'aide.db'}")
    database.Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine)

    def get_db():
        session = factory()
        try:
            yield session
        finally:
            session.close()

    monkeypatch.setattr(database, "DB_MOCK", False)
    monkeypatch.setenv("INTERNAL_API_KEY", "read-token")
    monkeypatch.setattr(main, "get_now_jst", lambda: NOW)
    with factory() as session:
        seed(session)
    main.app.dependency_overrides[database.get_db] = get_db
    try:
        yield TestClient(main.app)
    finally:
        del main.app.dependency_overrides[database.get_db]
        engine.dispose()


def query(client, source, params=None, **extra):
    return client.post(
        "/api/aide-data/query",
        headers=AUTH,
        json={"source": source, "params": params or {}, **extra},
    )


@pytest.mark.parametrize(
    "headers",
    [{}, {"Authorization": "Bearer wrong"}, {"Authorization": "Bearer control-token"},
     {"Authorization": "Bearer collector-token"}],
)
def test_both_apis_reject_other_tokens(aide, monkeypatch, headers):
    monkeypatch.setenv("INTERNAL_CONTROL_API_KEY", "control-token")
    monkeypatch.setenv("COLLECTOR_API_KEY", "collector-token")

    assert aide.get("/api/aide-data/catalog", headers=headers).status_code == 401
    response = aide.post("/api/aide-data/query", headers=headers, json={"source": "daily_energy"})
    assert response.status_code == 401


def test_unconfigured_token_is_503(aide, monkeypatch):
    monkeypatch.delenv("INTERNAL_API_KEY")

    assert aide.get("/api/aide-data/catalog", headers=AUTH).status_code == 503


def test_catalog_follows_the_contract(aide):
    response = aide.get("/api/aide-data/catalog", headers=AUTH)
    body = response.json()

    assert response.status_code == 200
    assert body["version"] == 1
    names = [source["name"] for source in body["sources"]]
    assert names == ["sensor_history", "aircon_history", "daily_energy", "light_history", "filament_spools"]
    for source in body["sources"]:
        assert source["description"] and source["fields"]
        for param in source["params"]:
            assert param["type"] in {"string", "number", "boolean", "date"}


def test_items_contain_only_catalog_fields(aide):
    from backend.aide_data import SOURCES

    for source in SOURCES:
        items = query(aide, source["name"]).json()["items"]
        assert items, source["name"]
        expected = {field["name"] for field in source["fields"]}
        for item in items:
            assert set(item) == expected, source["name"]


def test_sensor_history_by_day_and_hour(aide):
    days = query(aide, "sensor_history").json()["items"]
    assert [item["time"] for item in days] == ["2026-10-24", "2026-10-23"]
    assert days[0]["co2Avg"] is None
    assert days[1] == {
        "time": "2026-10-23", "device": "架空の居間",
        "temperatureAvg": 21.3, "temperatureMin": 20.0, "temperatureMax": 22.0,
        "humidityAvg": 46.7, "humidityMin": 40, "humidityMax": 50,
        "co2Avg": 733, "co2Max": 800, "pressureAvg": 1013.0,
        "illuminanceAvg": 100.7, "illuminanceMax": 300.0,
    }

    hours = query(aide, "sensor_history", {"interval": "hour"}).json()["items"]
    assert [item["time"] for item in hours] == [
        "2026-10-24T01:00", "2026-10-23T02:00", "2026-10-23T01:00"
    ]


def test_aircon_history_does_not_mix_auto_shift_into_target(aide):
    item = query(aide, "aircon_history").json()["items"][0]

    assert item["device"] == "架空のエアコン"
    assert item["onPercent"] == 67
    assert item["modes"] == "AUTO,HEATING"
    assert (item["targetTemperatureMin"], item["targetTemperatureMax"]) == (22.0, 22.0)
    assert (item["autoShiftMin"], item["autoShiftMax"]) == (1.0, 1.0)


def test_daily_energy_filters_by_device(aide):
    items = query(aide, "daily_energy", {"device": "架空"}).json()["items"]

    assert items == [{"date": "2026-10-23", "device": "架空の機器", "kwh": 0.5, "costYen": 20.0}]


def test_light_history_builds_segments(aide):
    items = query(aide, "light_history").json()["items"]

    assert items == [
        {
            "device": "架空の居間", "start": "2026-10-23T02:00:00", "end": "2026-10-23T02:30:00",
            "minutes": 30, "startedBeforeRange": False, "stillOn": False, "maybeSunlight": False,
        }
    ]


def test_filament_spools_match_the_screen(aide):
    items = query(aide, "filament_spools").json()["items"]

    # 使用中が先。使い切りは指定しなければ出ない
    assert [item["name"] for item in items] == ["架空のスプール b", "架空のスプール a"]
    assert items[0] == {
        "name": "架空のスプール b", "material": "PLA", "color": "#112233",
        "purchasedOn": "2026-09-01", "netG": 1000, "remainingG": 450.0, "remainingPercent": 45,
        "level": "ok", "lastWeighedOn": "2026-10-01", "active": True, "archived": False,
        "memo": "ノズル200℃\n乾燥50℃",
    }
    assert items[1]["lastWeighedOn"] is None and items[1]["memo"] == ""


def test_filament_spools_filters(aide):
    archived = query(aide, "filament_spools", {"includeArchived": True}).json()["items"]
    petg = query(aide, "filament_spools", {"material": "PETG"}).json()["items"]

    assert [item["archived"] for item in archived] == [False, False, True]
    assert [item["name"] for item in petg] == ["架空のスプール a"]


def test_limit_sets_has_more_and_no_match_is_empty(aide):
    limited = query(aide, "sensor_history", limit=1).json()
    assert len(limited["items"]) == 1 and limited["hasMore"] is True

    none = query(aide, "daily_energy", {"from": "2026-01-01", "to": "2026-01-02"})
    assert none.status_code == 200
    assert none.json() == {"items": [], "hasMore": False}


@pytest.mark.parametrize(
    "body,status",
    [
        ({"source": "app_settings"}, 404),
        ({}, 400),
        ({"source": "daily_energy", "params": {"plate": "x"}}, 400),
        ({"source": "daily_energy", "params": {"from": 20261001}}, 400),
        ({"source": "daily_energy", "params": {"from": "2026-02-30"}}, 400),
        ({"source": "daily_energy", "params": {"from": "2026-10-02", "to": "2026-10-01"}}, 400),
        ({"source": "daily_energy", "params": {"from": "2024-01-01"}}, 400),
        ({"source": "light_history", "params": {"from": "2026-01-01", "to": "2026-03-01"}}, 400),
        ({"source": "sensor_history", "params": {"interval": "minute"}}, 400),
        ({"source": "daily_energy", "limit": 51}, 400),
        ({"source": "daily_energy", "params": {"to": "0001-01-01"}}, 400),
        ({"source": "daily_energy", "limit": True}, 400),
        ({"source": "filament_spools", "params": {"includeArchived": "true"}}, 400),
        ({"source": "filament_spools", "params": {"material": "木"}}, 400),
    ],
)
def test_bad_requests(aide, body, status):
    response = aide.post("/api/aide-data/query", headers=AUTH, json=body)

    assert response.status_code == status


def test_broken_json_is_400(aide):
    response = aide.post(
        "/api/aide-data/query",
        headers={**AUTH, "Content-Type": "application/json"},
        content="{",
    )

    assert response.status_code == 400


def test_mock_mode_answers_every_source(client, internal_api_key):
    from backend.aide_data import SOURCES

    headers = {"Authorization": f"Bearer {internal_api_key}"}
    for source in SOURCES:
        response = client.post("/api/aide-data/query", headers=headers, json={"source": source["name"]})
        assert response.status_code == 200, source["name"]


# --- テーブルごとの公開可否の宣言 ---------------------------------------


def _problems(table_names):
    from backend.aide_data import SOURCES, TABLE_EXPOSURE, check_exposure

    return check_exposure(table_names, TABLE_EXPOSURE, [source["name"] for source in SOURCES])


def test_every_table_is_declared():
    import backend.main  # noqa: F401 - モデルを定義するモジュールをすべて読み込む
    from backend import database

    assert _problems(database.Base.metadata.tables) == []


def test_adding_or_removing_a_table_is_detected():
    from backend import database

    tables = set(database.Base.metadata.tables)

    assert _problems(tables | {"new_table"}) == ["宣言が無いテーブル: new_table"]
    assert _problems(tables - {"app_settings"}) == ["実在しないテーブル: app_settings"]
