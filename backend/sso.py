"""共通ログイン（SSO）への接続（#960）。仕様は status-hub の `docs/sso-gateway.md`、運用は `docs/sso.md`。

`SSO_ENABLED=1` のときだけ有効。フロントは静的書き出しなので、コードの交換と Supabase の
セッション作成はここで行い、できたセッションだけをブラウザへ渡す。
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
from typing import Any, Dict, Optional
from urllib.parse import urlencode

import requests
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel, ConfigDict

from . import access, auth, sso_sessions

logger = logging.getLogger(__name__)

DEFAULT_APP_ORIGIN = "https://myroom.gucchii.com"
#: StatusHub に登録する戻り先のパス（オリジンと完全一致で登録する）
CALLBACK_PATH = "/auth/sso/callback"
#: 認可を始めたブラウザに state・PKCE の検証値・戻り先を持たせる Cookie
PENDING_COOKIE = "kurashio-sso-pending"
COOKIE_PATH = "/api/auth/sso"
PENDING_MAX_AGE_SECONDS = 600
REQUEST_TIMEOUT_SECONDS = 5

router = APIRouter(prefix="/api/auth/sso")


def is_enabled() -> bool:
    """切り戻しはこの設定1つ。未設定・"1" 以外は旧ログイン（このアプリから直接 Google）。"""
    return os.getenv("SSO_ENABLED") == "1"


def app_origin() -> str:
    return (os.getenv("SSO_APP_ORIGIN") or DEFAULT_APP_ORIGIN).rstrip("/")


def access_base_url() -> str:
    return (os.getenv(access.URL_ENV_VAR) or access.DEFAULT_ACCESS_API_URL).rstrip("/")


def safe_next(value: Optional[str]) -> str:
    """ログイン後に戻すパス。このアプリの画面だけを通し、それ以外は `/`。"""
    if not value or not value.startswith("/") or value.startswith("//"):
        return "/"
    if "\\" in value or any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in value):
        return "/"
    if value.startswith("/api/") or value.startswith("/auth/"):
        return "/"
    return value


def _encode_pending(pending: Dict[str, str]) -> str:
    return base64.urlsafe_b64encode(json.dumps(pending).encode()).decode()


def _decode_pending(value: Optional[str]) -> Optional[Dict[str, str]]:
    if not value:
        return None
    try:
        data = json.loads(base64.urlsafe_b64decode(value.encode()))
    except ValueError:
        return None
    if not isinstance(data, dict):
        return None
    if not all(isinstance(data.get(key), str) and data[key] for key in ("state", "verifier", "next")):
        return None
    return data


def _challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode()).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")


def _no_store(response):
    response.headers["Cache-Control"] = "no-store"
    return response


@router.get("/config")
def sso_config():
    return _no_store(JSONResponse({"enabled": is_enabled()}))


@router.get("/start")
def sso_start(next: Optional[str] = None):
    """共通ログインの入口へ送る。"""
    if not is_enabled():
        raise HTTPException(status_code=404, detail="Not Found")
    # StatusHub が止まっていると、送った先がブラウザの接続エラーになる。先に届くことを確かめ、
    # 届かなければ再試行できるログイン画面で止める
    if not access.send_heartbeat():
        return _no_store(RedirectResponse(f"{app_origin()}/?authError=sso_unavailable", status_code=302))
    pending = {
        "state": secrets.token_urlsafe(32),
        "verifier": secrets.token_urlsafe(32),
        "next": safe_next(next),
    }
    query = urlencode(
        {
            "app": access.APP_ID,
            "redirect_uri": f"{app_origin()}{CALLBACK_PATH}",
            "state": pending["state"],
            "code_challenge": _challenge(pending["verifier"]),
            "code_challenge_method": "S256",
        }
    )
    response = RedirectResponse(f"{access_base_url()}/sso/authorize?{query}", status_code=302)
    response.set_cookie(
        PENDING_COOKIE,
        _encode_pending(pending),
        max_age=PENDING_MAX_AGE_SECONDS,
        path=COOKIE_PATH,
        httponly=True,
        samesite="lax",
        secure=app_origin().startswith("https:"),
    )
    return _no_store(response)


class _SsoFailure(Exception):
    """`error` はログイン画面の `?authError=` の値。"""

    def __init__(self, error: str, reason: str):
        super().__init__(reason)
        self.error = error


_STATUS = {"failed": 400, "forbidden": 403, "unavailable": 503}


def _exchange_code(code: str, verifier: str) -> Dict[str, str]:
    """コードを StatusHub で引換値へ換える。"""
    try:
        response = access.post_with_app_token(
            "/api/access/v1/sso/exchange",
            {"code": code, "redirectUri": f"{app_origin()}{CALLBACK_PATH}", "codeVerifier": verifier},
        )
    except (requests.RequestException, access.AccessResponseError) as exc:
        raise _SsoFailure("unavailable", f"exchange unreachable ({type(exc).__name__})") from exc
    if response.status_code != 200:
        error = "failed" if response.status_code == 400 else "unavailable"
        raise _SsoFailure(error, f"exchange HTTP {response.status_code}")
    try:
        body = response.json()
    except ValueError as exc:
        raise _SsoFailure("unavailable", "exchange invalid JSON") from exc
    if not isinstance(body, dict) or not all(
        isinstance(body.get(key), str) and body[key] for key in ("tokenHash", "userId")
    ):
        raise _SsoFailure("unavailable", "exchange unexpected payload")
    return body


def _create_session(token_hash: str) -> Dict[str, Any]:
    """引換値（1回限り）で Supabase のセッションを作る。`auth.verifyOtp` と同じ呼び出し。"""
    try:
        response = requests.post(
            f"{auth.SUPABASE_ISSUER}/verify",
            headers={"apikey": auth.SUPABASE_PUBLISHABLE_KEY},
            json={"type": "email", "token_hash": token_hash},
            timeout=REQUEST_TIMEOUT_SECONDS,
        )
        body = response.json() if response.status_code == 200 else None
    except (requests.RequestException, ValueError) as exc:
        raise _SsoFailure("unavailable", f"verify failed ({type(exc).__name__})") from exc
    if response.status_code != 200:
        error = "unavailable" if response.status_code == 429 or response.status_code >= 500 else "failed"
        raise _SsoFailure(error, f"verify HTTP {response.status_code}")
    if not isinstance(body, dict) or not body.get("access_token") or not body.get("refresh_token"):
        raise _SsoFailure("unavailable", "verify unexpected payload")
    return body


def _discard_session(access_token: str) -> None:
    """渡さないと決めたセッションを失効させる（このセッションだけ・失敗は無視）。"""
    try:
        requests.post(
            f"{auth.SUPABASE_ISSUER}/logout",
            params={"scope": "local"},
            headers={
                "apikey": auth.SUPABASE_PUBLISHABLE_KEY,
                "Authorization": f"Bearer {access_token}",
            },
            timeout=REQUEST_TIMEOUT_SECONDS,
        )
    except requests.RequestException:
        logger.warning("SSO session discard failed")


def _authorize_and_record(token: str, user_id: str) -> None:
    """できたセッションが交換の応答の利用者のもので、許可されていることを確かめて控える。"""
    try:
        payload = auth.verify_token(token)
        if payload.get("sub") != user_id:
            raise _SsoFailure("failed", "session user differs from exchange response")
        auth.authorize_payload(token, payload, sso_session=True)
    except HTTPException as exc:
        error = {403: "forbidden", 503: "unavailable"}.get(exc.status_code, "failed")
        raise _SsoFailure(error, f"session rejected ({exc.status_code})") from exc
    session_id = payload.get("session_id")
    if not isinstance(session_id, str) or not session_id:
        raise _SsoFailure("failed", "no session_id")
    try:
        sso_sessions.record(session_id, user_id)
    except Exception as exc:  # noqa: BLE001 - 控えられないセッションは渡さない
        raise _SsoFailure("unavailable", f"session record failed ({type(exc).__name__})") from exc


class ExchangeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str
    state: str


@router.post("/exchange")
def sso_exchange(body: ExchangeRequest, request: Request):
    """戻り先の画面から呼ぶ。成功したら Supabase のセッションと戻り先を返す。"""
    if not is_enabled():
        raise HTTPException(status_code=404, detail="Not Found")
    pending = _decode_pending(request.cookies.get(PENDING_COOKIE))
    try:
        # state は認可を始めたブラウザの Cookie とだけ照合する（他人の code を踏ませない）
        if pending is None or not hmac.compare_digest(pending["state"], body.state):
            raise _SsoFailure("failed", "state mismatch")
        exchanged = _exchange_code(body.code, pending["verifier"])
        session = _create_session(exchanged["tokenHash"])
        try:
            _authorize_and_record(session["access_token"], exchanged["userId"])
        except _SsoFailure:
            _discard_session(session["access_token"])
            raise
        response = JSONResponse(
            {
                "access_token": session["access_token"],
                "refresh_token": session["refresh_token"],
                "next": pending["next"],
            }
        )
    except _SsoFailure as exc:
        logger.warning("SSO login failed: %s", exc)
        response = JSONResponse({"error": exc.error}, status_code=_STATUS[exc.error])
    # state と検証値は1回限り
    response.delete_cookie(PENDING_COOKIE, path=COOKIE_PATH)
    return _no_store(response)
