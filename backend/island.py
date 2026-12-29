"""ホームの島の成長（#944）。「センサーの記録がある日」の通算日数を持つ。

保存は `app_settings` の `island_growth` 1行（DDLなし・DB_MOCKは `data/island_growth.json`）。

    {"start_date": "2026-12-28", "last_date": "2026-12-30", "days": 3}

- 1日目は、公開後に初めてホームを開いた日。それより前の記録は数えない
- `last_date` は数え終えた最後の日。次はその翌日からだけを数えるので、記録が増えても重くならず、
  開かなかった日も次に開いたときにまとめて足される
- `days` は足すだけ。欠測の日は足さず、記録を削除しても減らない
"""

from __future__ import annotations

import datetime
import json
import threading
from pathlib import Path
from typing import Any, Dict, Optional

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import atomic_json, database

FILE_PATH = Path(__file__).resolve().parent.parent / "data" / "island_growth.json"
SETTING_KEY = "island_growth"

#: プロセス内の並行リクエストを1本ずつにする（SQLiteでは行ロックが効かない）
_db_lock = threading.Lock()


def _parse_date(value: Any) -> Optional[datetime.date]:
    try:
        return datetime.date.fromisoformat(value)
    except (TypeError, ValueError):
        return None


def normalize_state(raw: Any, today: datetime.date) -> Dict[str, Any]:
    """保存値を整える。未保存・壊れた値は「今日が1日目」から始める。"""
    raw = raw if isinstance(raw, dict) else {}
    days = raw.get("days")
    return {
        "start_date": (_parse_date(raw.get("start_date")) or today).isoformat(),
        "last_date": raw["last_date"] if _parse_date(raw.get("last_date")) else None,
        "days": days if type(days) is int and days > 0 else 0,
    }


def _advance(db: Session, state: Dict[str, Any], today: datetime.date) -> Dict[str, Any]:
    """まだ数えていない日のうち、記録のある日を足す。"""
    last = _parse_date(state["last_date"])
    first = (
        last + datetime.timedelta(days=1)
        if last
        else datetime.date.fromisoformat(state["start_date"])
    )
    if first > today:
        return state
    column = database.SensorRecord.datetime
    midnight = datetime.time.min
    count, latest = (
        db.query(func.count(func.distinct(func.date(column))), func.max(column))
        .filter(
            column >= datetime.datetime.combine(first, midnight),
            column < datetime.datetime.combine(today + datetime.timedelta(days=1), midnight),
        )
        .one()
    )
    if not count:
        return state
    return {**state, "last_date": latest.date().isoformat(), "days": state["days"] + count}


def _payload(state: Dict[str, Any]) -> Dict[str, Any]:
    # 初日の記録がまだ届いていなくても、島は1日目として出す
    return {"days": max(1, state["days"]), "start_date": state["start_date"]}


def get_growth(db: Optional[Session], today: datetime.date) -> Dict[str, Any]:
    """いまの成長を返す。新しく数えた日があれば保存する。"""
    if database.DB_MOCK or db is None:
        return _payload(normalize_state(atomic_json.read_json(FILE_PATH, None), today))

    query = db.query(database.AppSetting).filter(
        database.AppSetting.setting_key == SETTING_KEY
    )
    with _db_lock:
        try:
            row = query.with_for_update().first()
            if row is None:
                try:
                    db.add(database.AppSetting(setting_key=SETTING_KEY, setting_value="{}"))
                    db.commit()
                except IntegrityError:
                    db.rollback()
                row = query.with_for_update().first()
            try:
                raw = json.loads(row.setting_value)
            except (TypeError, ValueError):
                raw = None
            state = _advance(db, normalize_state(raw, today), today)
            if state != raw:
                row.setting_value = json.dumps(state)
            db.commit()  # 変化が無くても行ロックを放す
            return _payload(state)
        except BaseException:
            db.rollback()
            raise
