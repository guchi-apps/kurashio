"""ホームの島の成長（#944）。"""

import datetime
from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend import database, island

D1 = datetime.date(2026, 1, 1)


def day(n):
    return D1 + datetime.timedelta(days=n - 1)


@pytest.fixture
def sessions(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'island.db'}")
    for table in (database.AppSetting, database.SensorRecord):
        table.__table__.create(engine)
    monkeypatch.setattr(database, "DB_MOCK", False)
    yield sessionmaker(bind=engine)
    engine.dispose()


@pytest.fixture
def db(sessions):
    with sessions() as session:
        yield session


def record(db, *days):
    for n in days:
        for device in (1, 2):
            for hour in (0, 23):
                at = datetime.datetime.combine(day(n), datetime.time(hour, 50))
                db.add(database.SensorRecord(datetime=at, device_id=device, temperature=20))
    db.commit()


def days(db, n):
    return island.get_growth(db, day(n))["days"]


def test_初めて開いた日が1日目で過去の記録は数えない(db):
    record(db, -5, 0, 1)
    assert island.get_growth(db, D1) == {"days": 1, "start_date": "2026-01-01"}
    assert days(db, 1) == 1


def test_記録がまだ無くても1日目で翌日に二重に進まない(db):
    assert days(db, 1) == 1
    record(db, 2)
    assert days(db, 2) == 1


def test_開かなかった日も足し欠測の日は足さない(db):
    record(db, 1)
    assert days(db, 1) == 1
    record(db, 2, 3, 6)
    assert days(db, 7) == 4


def test_記録を削除しても減らない(db):
    record(db, 1)
    days(db, 1)
    record(db, 2, 3)
    assert days(db, 3) == 3
    db.query(database.SensorRecord).delete()
    db.commit()
    assert days(db, 4) == 3


def test_同時に取得しても二重に数えない(sessions, db):
    record(db, 1)
    days(db, 1)
    record(db, 2, 3)

    def fetch(_):
        with sessions() as session:
            return days(session, 3)

    with ThreadPoolExecutor(4) as pool:
        assert list(pool.map(fetch, range(8))) == [3] * 8


def test_壊れた保存値は初日から始める():
    assert island.normalize_state({"days": "x", "last_date": 3}, D1) == {
        "start_date": "2026-01-01",
        "last_date": None,
        "days": 0,
    }
