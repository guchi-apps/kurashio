"""共通ログイン（SSO）で作ったセッションの控え（#960）。

共通ログインのセッションは Supabase の上では OTP のログインになる。OTP を一律に通すと
共有プロジェクトのほかの経路で作ったセッションまで通るので、**このバックエンドがコードを交換して
作ったセッションのIDだけ**を控え、`auth.py` は控えにあるものだけを通す。

保存先は `app_settings` の `sso_sessions` 1行（DDLなし。DB_MOCK は `data/sso_sessions.json`）。
形は `{"<session_id>": {"sub": "<user.id>", "at": <控えた時刻>}}`。
"""

from __future__ import annotations

import json
import threading
import time
from pathlib import Path
from typing import Any, Dict, Set, Tuple

from sqlalchemy.exc import IntegrityError

from . import atomic_json, database

FILE_PATH = Path(__file__).resolve().parent.parent / "data" / "sso_sessions.json"
SETTING_KEY = "sso_sessions"

#: 控える件数の上限（`setting_value` は TEXT＝64KB。1件は約110バイト）。超えたら古い順に捨てる
MAX_SESSIONS = 400

_lock = threading.Lock()
#: 控えにあると分かった組。控えは消さないので、覚えておけば毎回DBを読まない
_known: Set[Tuple[str, str]] = set()


def _normalize(raw: Any) -> Dict[str, Dict[str, Any]]:
    if not isinstance(raw, dict):
        return {}
    return {
        sid: entry
        for sid, entry in raw.items()
        if isinstance(entry, dict)
        and isinstance(entry.get("sub"), str)
        and isinstance(entry.get("at"), (int, float))
    }


def _added(raw: Any, session_id: str, sub: str) -> Dict[str, Dict[str, Any]]:
    sessions = _normalize(raw)
    sessions[session_id] = {"sub": sub, "at": int(time.time())}
    if len(sessions) > MAX_SESSIONS:
        newest = sorted(sessions.items(), key=lambda item: item[1]["at"], reverse=True)
        sessions = dict(newest[:MAX_SESSIONS])
        sessions[session_id] = {"sub": sub, "at": int(time.time())}
    return sessions


def _loads(value: str) -> Any:
    try:
        return json.loads(value)
    except ValueError:
        return None


def record(session_id: str, sub: str) -> None:
    """セッションを控える。保存できなければ例外（呼び出し側はログインを失敗させる）。"""
    if database.DB_MOCK:
        atomic_json.update_json(FILE_PATH, None, lambda raw: _added(raw, session_id, sub))
        return
    with _lock:
        db = database.SessionLocal()
        try:
            query = (
                db.query(database.AppSetting)
                .filter(database.AppSetting.setting_key == SETTING_KEY)
                .with_for_update()
            )
            row = query.first()
            if row is None:
                try:
                    db.add(database.AppSetting(setting_key=SETTING_KEY, setting_value="{}"))
                    db.commit()
                except IntegrityError:
                    db.rollback()
                row = query.first()
            row.setting_value = json.dumps(_added(_loads(row.setting_value), session_id, sub))
            db.commit()
        finally:
            db.close()


def _load() -> Dict[str, Dict[str, Any]]:
    if database.DB_MOCK:
        return _normalize(atomic_json.read_json(FILE_PATH, None))
    db = database.SessionLocal()
    try:
        row = (
            db.query(database.AppSetting)
            .filter(database.AppSetting.setting_key == SETTING_KEY)
            .first()
        )
        return _normalize(_loads(row.setting_value) if row else None)
    finally:
        db.close()


def is_recorded(session_id: str, sub: str) -> bool:
    if not session_id or not sub:
        return False
    if (session_id, sub) in _known:
        return True
    entry = _load().get(session_id)
    if entry is None or entry["sub"] != sub:
        return False
    _known.add((session_id, sub))
    return True
