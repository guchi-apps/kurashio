"""共通ログイン（SSO・#960）の回帰テスト。StatusHub と Supabase の呼び出しは差し替える。"""

import base64
import json
import time
import uuid
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend import access, auth, sso, sso_sessions
from tests.test_auth_login import (
    EMAIL,
    KID,
    SIGNING_JWK,
    SUB,
    _auth_user,
    _es256_token,
)

SESSION_ID = str(uuid.uuid4())


@pytest.fixture(autouse=True)
def env(monkeypatch, tmp_path):
    monkeypatch.setenv("SSO_ENABLED", "1")
    monkeypatch.setenv("SSO_APP_ORIGIN", "http://localhost:13960")
    monkeypatch.setenv("ACCESS_API_URL", "http://hub.example")
    monkeypatch.setattr(sso_sessions, "FILE_PATH", tmp_path / "sso_sessions.json")
    monkeypatch.setattr(sso_sessions, "_known", set())
    monkeypatch.setattr(sso_sessions.database, "DB_MOCK", True)
    monkeypatch.setattr(auth, "_get_signing_key", lambda kid: {**SIGNING_JWK, "kid": KID})
    monkeypatch.setattr(auth, "fetch_auth_user", lambda token: _auth_user())
    monkeypatch.setattr(access, "decide", lambda subject: access.AccessDecision(True, ["member"]))
    monkeypatch.setattr(access, "send_heartbeat", lambda: True)


def _otp_token(session_id=SESSION_ID, at=None, **overrides):
    at = at or int(time.time())
    return _es256_token(
        amr=[{"method": "otp", "timestamp": at}], session_id=session_id, **overrides
    )


def _status(token):
    try:
        auth.get_current_user(token)
    except HTTPException as exc:
        return exc.status_code
    return 200


def test_控えの無いOTPセッションは拒否する():
    assert _status(_otp_token()) == 403


def test_控えたOTPセッションは通し_別の利用者の控えは使えない():
    sso_sessions.record(SESSION_ID, SUB)
    assert _status(_otp_token()) == 200
    assert _status(_otp_token(session_id=str(uuid.uuid4()))) == 403
    other = str(uuid.uuid4())
    sso_sessions.record(other, "someone-else")
    assert _status(_otp_token(session_id=other)) == 403


def test_控えたセッションでもGoogleの本人情報と許可は要る(monkeypatch):
    sso_sessions.record(SESSION_ID, SUB)
    monkeypatch.setattr(auth, "fetch_auth_user", lambda token: _auth_user(identities=[]))
    assert _status(_otp_token()) == 403
    monkeypatch.setattr(auth, "fetch_auth_user", lambda token: _auth_user())
    monkeypatch.setattr(access, "decide", lambda subject: access.AccessDecision(False))
    assert _status(_otp_token()) == 403


def test_設定を切ると控えたセッションは通らず_OAuthは通る(monkeypatch):
    sso_sessions.record(SESSION_ID, SUB)
    monkeypatch.setenv("SSO_ENABLED", "0")
    assert _status(_otp_token()) == 403
    assert _status(_es256_token()) == 200


def test_全アプリからのログアウト以前のセッションは401(monkeypatch):
    now = int(time.time())
    monkeypatch.setattr(
        access,
        "decide",
        lambda subject: access.AccessDecision(True, ["member"], sessions_invalid_before=now - 10),
    )
    sso_sessions.record(SESSION_ID, SUB)
    assert _status(_otp_token(at=now - 20)) == 401
    assert _status(_otp_token(at=now)) == 200


def test_判定の応答からログアウト時刻を読む():
    parsed = access.parse_response(
        {
            "appVersion": 1,
            "ttlSeconds": 30,
            "maxStaleSeconds": 300,
            "decision": {"allowed": True, "sessionsInvalidBefore": 123},
        },
        True,
    )
    assert parsed.decision.sessions_invalid_before == 123


@pytest.mark.parametrize(
    "value",
    [None, "", "https://evil.example", "//evil.example", "/\\evil", "/api/x", "/auth/callback", "/a\n"],
)
def test_戻り先はこのアプリの画面だけ(value):
    assert sso.safe_next(value) == "/"


class _Response:
    def __init__(self, status, body):
        self.status_code = status
        self._body = body

    def json(self):
        return self._body


@pytest.fixture
def client():
    app = FastAPI()
    app.include_router(sso.router)
    return TestClient(app, base_url="http://localhost:13960")


def _start(client):
    res = client.get("/api/auth/sso/start", params={"next": "/energy?days=30"}, follow_redirects=False)
    assert res.status_code == 302
    url = urlparse(res.headers["location"])
    return url, {key: values[0] for key, values in parse_qs(url.query).items()}


def test_認可URLに検証値を載せない(client):
    url, query = _start(client)
    pending = json.loads(base64.urlsafe_b64decode(client.cookies[sso.PENDING_COOKIE]))
    assert url.netloc == "hub.example" and url.path == "/sso/authorize"
    assert query["app"] == "myroom"
    assert query["redirect_uri"] == "http://localhost:13960/auth/sso/callback"
    assert query["state"] == pending["state"]
    assert query["code_challenge"] == sso._challenge(pending["verifier"])
    assert pending["verifier"] not in url.query


def test_StatusHubに届かなければログイン画面で止める(client, monkeypatch):
    monkeypatch.setattr(access, "send_heartbeat", lambda: False)
    res = client.get("/api/auth/sso/start", follow_redirects=False)
    assert res.headers["location"] == "http://localhost:13960/?authError=sso_unavailable"


def _fake_supabase(monkeypatch, token, calls):
    def post(url, **kwargs):
        calls.append(url)
        return _Response(200, {"access_token": token, "refresh_token": "refresh"})

    monkeypatch.setattr(sso.requests, "post", post)


def _exchange(client, state):
    return client.post("/api/auth/sso/exchange", json={"code": "code", "state": state})


def test_交換に成功するとセッションを控えて返す(client, monkeypatch):
    calls = []
    token = _otp_token()
    _fake_supabase(monkeypatch, token, calls)
    monkeypatch.setattr(
        access,
        "post_with_app_token",
        lambda path, body: _Response(200, {"tokenHash": "hash", "userId": SUB}),
    )
    _, query = _start(client)
    res = _exchange(client, query["state"])
    assert res.status_code == 200
    assert res.json() == {"access_token": token, "refresh_token": "refresh", "next": "/energy?days=30"}
    assert sso_sessions.is_recorded(SESSION_ID, SUB)
    assert _status(token) == 200
    # state は1回限り
    assert _exchange(client, query["state"]).status_code == 400


def test_stateが違えば交換しない(client, monkeypatch):
    monkeypatch.setattr(access, "post_with_app_token", lambda path, body: pytest.fail("called"))
    _start(client)
    assert _exchange(client, "tampered").json() == {"error": "failed"}


def test_認可を始めていないブラウザは拒否する(client):
    assert _exchange(client, "anything").status_code == 400


def test_使用済みのコードは拒否する(client, monkeypatch):
    monkeypatch.setattr(access, "post_with_app_token", lambda path, body: _Response(400, {}))
    _, query = _start(client)
    assert _exchange(client, query["state"]).json() == {"error": "failed"}


@pytest.mark.parametrize("user_id, allowed, status", [("other-user", True, 400), (SUB, False, 403)])
def test_渡せないセッションは失効させて控えない(client, monkeypatch, user_id, allowed, status):
    calls = []
    _fake_supabase(monkeypatch, _otp_token(), calls)
    monkeypatch.setattr(
        access,
        "post_with_app_token",
        lambda path, body: _Response(200, {"tokenHash": "hash", "userId": user_id}),
    )
    monkeypatch.setattr(access, "decide", lambda subject: access.AccessDecision(allowed))
    _, query = _start(client)
    assert _exchange(client, query["state"]).status_code == status
    assert calls[-1].endswith("/logout")
    assert not sso_sessions.is_recorded(SESSION_ID, SUB)


def test_無効なら入口も交換も無い(client, monkeypatch):
    monkeypatch.setenv("SSO_ENABLED", "0")
    assert client.get("/api/auth/sso/config").json() == {"enabled": False}
    assert client.get("/api/auth/sso/start", follow_redirects=False).status_code == 404
    assert _exchange(client, "s").status_code == 404


@pytest.fixture
def sso_db(monkeypatch, tmp_path):
    """本番のDB経路（`app_settings` の1行）をSQLiteで通す。"""
    engine = create_engine(f"sqlite:///{tmp_path / 'sso.db'}")
    sso_sessions.database.AppSetting.__table__.create(engine)
    factory = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    monkeypatch.setattr(sso_sessions.database, "DB_MOCK", False)
    monkeypatch.setattr(sso_sessions.database, "SessionLocal", factory)
    return factory


def test_DBに行を作って控え_追記しても前の控えが残る(sso_db):
    assert not sso_sessions.is_recorded("first", SUB)
    sso_sessions.record("first", SUB)
    sso_sessions.record("second", "someone-else")

    with sso_db() as db:
        rows = db.query(sso_sessions.database.AppSetting).all()
        assert [row.setting_key for row in rows] == [sso_sessions.SETTING_KEY]
        saved = json.loads(rows[0].setting_value)
    assert {sid: entry["sub"] for sid, entry in saved.items()} == {
        "first": SUB,
        "second": "someone-else",
    }
    assert sso_sessions.is_recorded("first", SUB)
    assert sso_sessions.is_recorded("second", "someone-else")
    assert not sso_sessions.is_recorded("second", SUB)
    assert not sso_sessions.FILE_PATH.exists()


def test_DBの値が壊れていても控え直せる(sso_db):
    with sso_db() as db:
        db.add(
            sso_sessions.database.AppSetting(
                setting_key=sso_sessions.SETTING_KEY, setting_value="not json"
            )
        )
        db.commit()
    assert not sso_sessions.is_recorded("first", SUB)
    sso_sessions.record("first", SUB)
    assert sso_sessions.is_recorded("first", SUB)
