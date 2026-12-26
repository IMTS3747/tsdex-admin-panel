"""Standalone TS DEX Admin Panel web service.

This process is designed to run on a different machine/container from the
Discord bot. It serves the existing web UI, owns OAuth/session cookies and the
pending-change queue, and forwards signed requests to the bot's private control
API. It never reads or writes the bot's game-data directory.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

import aiohttp
import asyncpg
from aiohttp import web
from dotenv import load_dotenv
from yarl import URL


PROJECT_ROOT = Path(__file__).resolve().parent.parent
WEB_ROOT = PROJECT_ROOT / "admin_panel"
# Allow independent local env files while retaining combined/legacy .env support.
# Variables supplied directly by the hosting platform take precedence.
load_dotenv(PROJECT_ROOT / ".env.panel")
load_dotenv(PROJECT_ROOT / ".env")

PANEL_HOST = os.getenv("PANEL_HOST", "0.0.0.0")
PANEL_PORT = int(os.getenv("PANEL_PORT") or os.getenv("PORT") or "8080")
PANEL_PUBLIC_URL = os.getenv("PANEL_PUBLIC_URL", "").rstrip("/")
PANEL_DISCORD_CLIENT_ID = os.getenv("PANEL_DISCORD_CLIENT_ID", os.getenv("DISCORD_CLIENT_ID", ""))
PANEL_DISCORD_CLIENT_SECRET = os.getenv("PANEL_DISCORD_CLIENT_SECRET", os.getenv("DISCORD_CLIENT_SECRET", ""))
PANEL_REDIRECT_URI = os.getenv(
    "PANEL_DISCORD_REDIRECT_URI",
    f"{PANEL_PUBLIC_URL}/oauth/callback" if PANEL_PUBLIC_URL else "",
)
PANEL_SESSION_SECRET = os.getenv("PANEL_SESSION_SECRET", "")
PANEL_COOKIE_SECURE = os.getenv("PANEL_COOKIE_SECURE", "true").strip().lower() in {"1", "true", "yes", "on"}
PANEL_SESSION_SECONDS = 12 * 60 * 60
PANEL_BACKEND_URL = os.getenv("PANEL_BACKEND_URL", "").strip().rstrip("/")
PANEL_BACKEND_SHARED_SECRET = os.getenv("PANEL_BACKEND_SHARED_SECRET", "").strip()
PANEL_DATABASE_URL = os.getenv("PANEL_DATABASE_URL", "").strip()
PANEL_MAX_UPLOAD_BYTES = 10 * 1024 * 1024
PANEL_CHANGE_TTL_SECONDS = 6 * 60 * 60
PANEL_DATA_DIR = Path(os.getenv("PANEL_DATA_DIR", str(PROJECT_ROOT / "panel_data"))).resolve()
PANEL_PENDING_FILE = PANEL_DATA_DIR / "pending_changes.json"
PANEL_LOCAL_AUDIT_FILE = PANEL_DATA_DIR / "panel_service_audit.json"

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s - %(levelname)s - %(name)s - %(message)s",
)
logger = logging.getLogger("tsdex.panel_service")


# ---------------------------------------------------------------------------
# HMAC request authentication for the bot control API.
# Keep this algorithm identical to tsdex/admin_panel/server.py.
# ---------------------------------------------------------------------------

def _signature(method: str, target: str, timestamp: str, nonce: str,
               actor_id: str, actor_role: str, body: bytes) -> str:
    body_hash = hashlib.sha256(body).hexdigest()
    message = "\n".join((
        method.upper(), target, timestamp, nonce, actor_id, actor_role, body_hash,
    )).encode("utf-8")
    return hmac.new(PANEL_BACKEND_SHARED_SECRET.encode("utf-8"), message, hashlib.sha256).hexdigest()


async def _backend_request(
    app: web.Application,
    method: str,
    path: str,
    *,
    body: bytes = b"",
    content_type: str = "",
    actor_id: str = "0",
    actor_role: str = "service",
    timeout_seconds: int = 30,
) -> tuple[int, bytes, str]:
    timestamp = str(int(time.time()))
    nonce = secrets.token_urlsafe(18)
    signature = _signature(method, path, timestamp, nonce, actor_id, actor_role, body)
    headers = {
        "X-TSDEX-Panel-Actor": actor_id,
        "X-TSDEX-Panel-Role": actor_role,
        "X-TSDEX-Panel-Timestamp": timestamp,
        "X-TSDEX-Panel-Nonce": nonce,
        "X-TSDEX-Panel-Signature": signature,
    }
    if content_type:
        headers["Content-Type"] = content_type

    url = URL(PANEL_BACKEND_URL + path, encoded=True)
    session: aiohttp.ClientSession = app["backend_session"]
    try:
        async with session.request(
            method.upper(), url, data=body if body else None, headers=headers,
            timeout=aiohttp.ClientTimeout(total=timeout_seconds),
        ) as response:
            payload = await response.read()
            response_type = response.headers.get("Content-Type", "application/json")
            return response.status, payload, response_type
    except (aiohttp.ClientError, asyncio.TimeoutError) as exc:
        logger.warning("Bot control API request failed for %s %s: %s", method, path, exc)
        return 503, json.dumps({"error": "The bot control API is unavailable. Check the bot host and PANEL_BACKEND_URL."}).encode(), "application/json"


async def _get_remote_role(app: web.Application, user_id: int) -> tuple[int, str | None]:
    status, body, _ = await _backend_request(
        app, "GET", f"/internal/panel-role/{int(user_id)}", actor_id="0", actor_role="service"
    )
    if status != 200:
        try:
            error_detail = json.loads(body.decode("utf-8", "replace")).get("error", "")
        except (ValueError, AttributeError):
            error_detail = body.decode("utf-8", "replace")[:300]
        logger.error(
            "Bot admin-role verification failed: HTTP %s from %s/internal/panel-role/%s; response=%s",
            status,
            PANEL_BACKEND_URL,
            user_id,
            error_detail or "<empty response>",
        )
        return status, None
    try:
        role = json.loads(body.decode("utf-8")).get("role")
        return status, role if role in {"admin", "partial"} else None
    except (ValueError, AttributeError, UnicodeDecodeError):
        return 502, None


# ---------------------------------------------------------------------------
# Local panel sessions and pending changes.
# ---------------------------------------------------------------------------

def _session_encode(user_id: int, csrf_token: str, expires_at: int) -> str:
    payload = f"{int(user_id)}|{int(expires_at)}|{csrf_token}".encode("utf-8")
    encoded = base64.urlsafe_b64encode(payload).decode("ascii").rstrip("=")
    signature = hmac.new(PANEL_SESSION_SECRET.encode("utf-8"), encoded.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{encoded}.{signature}"


def _session_decode(value: str) -> dict[str, Any] | None:
    if not value or not PANEL_SESSION_SECRET:
        return None
    try:
        encoded, supplied_signature = value.rsplit(".", 1)
        expected = hmac.new(PANEL_SESSION_SECRET.encode("utf-8"), encoded.encode("ascii"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(supplied_signature, expected):
            return None
        decoded = base64.urlsafe_b64decode(encoded + ("=" * (-len(encoded) % 4))).decode("utf-8")
        user_id_text, expires_text, csrf_token = decoded.split("|", 2)
        expires_at = int(expires_text)
        if not user_id_text.isdigit() or expires_at < int(time.time()) or not csrf_token:
            return None
        return {"user_id": int(user_id_text), "expires_at": expires_at, "csrf": csrf_token}
    except Exception:
        return None


def _atomic_json_write(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    with temporary.open("w", encoding="utf-8") as handle:
        json.dump(payload, handle, indent=2, ensure_ascii=False)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temporary, path)


async def _pending_payload(app: web.Application) -> dict[str, Any]:
    """Load the draft queue from PostgreSQL when configured, else local JSON."""
    pool: asyncpg.Pool | None = app.get("database_pool")
    if pool is not None:
        raw = await pool.fetchval("SELECT payload FROM panel_pending_state WHERE id = 1")
        payload = raw if isinstance(raw, dict) else json.loads(raw) if raw else {}
    else:
        try:
            with PANEL_PENDING_FILE.open("r", encoding="utf-8") as handle:
                payload = json.load(handle)
        except (FileNotFoundError, json.JSONDecodeError, OSError):
            payload = {}
    if not isinstance(payload, dict):
        payload = {}
    operations = payload.get("operations", [])
    if not isinstance(operations, list):
        operations = []
    expires_at = int(payload.get("expires_at", 0) or 0)
    if not operations or expires_at <= int(time.time()):
        clean = {"created_at": None, "expires_at": 0, "operations": []}
        if operations:
            await _save_pending_payload(app, clean)
        return clean
    return {"created_at": payload.get("created_at"), "expires_at": expires_at, "operations": operations}


async def _save_pending_payload(app: web.Application, payload: dict[str, Any]) -> None:
    """Persist drafts durably in PostgreSQL, or locally for development."""
    pool: asyncpg.Pool | None = app.get("database_pool")
    if pool is not None:
        await pool.execute(
            "INSERT INTO panel_pending_state (id, payload, updated_at) VALUES (1, $1::jsonb, NOW()) "
            "ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()",
            json.dumps(payload, ensure_ascii=False),
        )
    else:
        _atomic_json_write(PANEL_PENDING_FILE, payload)


def _change_label(method: str, path: str) -> str:
    clean_path = path.split("?", 1)[0]
    parts = [part for part in clean_path.split("/") if part]
    if len(parts) >= 2 and parts[0] == "api":
        section = parts[1].replace("-", " ").replace("_", " ").title()
        action = {"POST": "Add / update", "PUT": "Edit", "DELETE": "Remove"}.get(method, method)
        if len(parts) >= 3 and parts[1] == "players":
            section = "Player inventory / profile"
        elif len(parts) >= 3 and parts[1] == "settings":
            section = "Bot settings"
        return f"{action} · {section}"
    return f"{method} {clean_path}"[:120]


async def _report_panel_audit(app: web.Application, actor_id: int, action: str,
                              target: str, details: dict[str, Any] | None = None) -> None:
    payload = json.dumps({
        "actor_id": int(actor_id), "action": str(action),
        "target": str(target), "details": details or {},
    }).encode("utf-8")
    status, _, _ = await _backend_request(
        app, "POST", "/internal/panel-audit", body=payload,
        content_type="application/json", actor_id="0", actor_role="service",
    )
    if status >= 400:
        logger.warning("Could not forward panel audit event to bot API (status %s)", status)


def _local_audit(actor_id: int, action: str, target: str, details: dict[str, Any] | None = None) -> None:
    try:
        try:
            rows = json.loads(PANEL_LOCAL_AUDIT_FILE.read_text(encoding="utf-8"))
        except (FileNotFoundError, json.JSONDecodeError, OSError):
            rows = []
        if not isinstance(rows, list):
            rows = []
        rows.append({
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "admin_id": int(actor_id), "action": str(action)[:100],
            "target": str(target)[:200], "details": details or {},
        })
        _atomic_json_write(PANEL_LOCAL_AUDIT_FILE, rows[-1000:])
    except Exception:
        logger.exception("Could not write panel service audit record")


async def _stage_change(request: web.Request) -> web.Response:
    body = await request.read()
    operation = {
        "id": uuid.uuid4().hex,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "actor_id": int(request["panel_user_id"]),
        "actor_role": str(request.get("panel_role", "admin")),
        "method": request.method.upper(),
        "path": request.raw_path,
        "content_type": request.headers.get("Content-Type", ""),
        "body_b64": base64.b64encode(body).decode("ascii"),
        "label": _change_label(request.method.upper(), request.path),
    }
    async with request.app["panel_change_lock"]:
        pending = await _pending_payload(request.app)
        operations = list(pending.get("operations", []))
        operations.append(operation)
        await _save_pending_payload(request.app, {
            "created_at": pending.get("created_at") or datetime.now(timezone.utc).isoformat(),
            "expires_at": int(time.time()) + PANEL_CHANGE_TTL_SECONDS,
            "operations": operations,
        })
    return web.json_response({
        "ok": True, "staged": True, "pending_count": len(operations),
        "message": "Saved as a draft. The bot will not use this change until Release changes is clicked.",
    })


async def _changes_list(request: web.Request) -> web.Response:
    pending = await _pending_payload(request.app)
    return web.json_response({
        "items": [{
            "id": item.get("id"), "timestamp": item.get("timestamp"),
            "actor_id": item.get("actor_id"), "method": item.get("method"),
            "label": item.get("label"),
        } for item in pending["operations"]],
        "count": len(pending["operations"]),
        "created_at": pending.get("created_at"),
        "expires_at": pending.get("expires_at", 0),
    })


async def _changes_discard(request: web.Request) -> web.Response:
    if request.get("panel_role") != "admin":
        return web.json_response({"error": "Full administrator access is required to discard pending changes."}, status=403)
    async with request.app["panel_change_lock"]:
        pending = await _pending_payload(request.app)
        discarded = len(pending["operations"])
        await _save_pending_payload(request.app, {"created_at": None, "expires_at": 0, "operations": []})
    details = {"discarded": discarded}
    _local_audit(request["panel_user_id"], "discard_pending_changes", "draft queue", details)
    await _report_panel_audit(request.app, request["panel_user_id"], "discard_pending_changes", "draft queue", details)
    return web.json_response({"ok": True, "discarded": discarded})


async def _changes_release(request: web.Request) -> web.Response:
    if request.get("panel_role") != "admin":
        return web.json_response({"error": "Full administrator access is required to release pending changes."}, status=403)

    async with request.app["panel_change_lock"]:
        pending = await _pending_payload(request.app)
        operations = list(pending["operations"])
        if not operations:
            return web.json_response({"ok": True, "released": 0, "remaining": 0})

        released = 0
        for index, operation in enumerate(operations):
            try:
                body = base64.b64decode(operation.get("body_b64", ""), validate=True)
                status, response_body, response_type = await _backend_request(
                    request.app,
                    str(operation.get("method", "POST")),
                    str(operation.get("path", "/")),
                    body=body,
                    content_type=str(operation.get("content_type", "")),
                    actor_id=str(operation.get("actor_id", request["panel_user_id"])),
                    actor_role=str(operation.get("actor_role", "admin")),
                    timeout_seconds=120,
                )
                if status >= 400:
                    try:
                        response_data = json.loads(response_body.decode("utf-8"))
                    except (ValueError, UnicodeDecodeError):
                        response_data = {"error": response_body.decode("utf-8", "replace")[:500]}
                    remaining = operations[index:]
                    await _save_pending_payload(request.app, {
                        "created_at": pending.get("created_at"),
                        "expires_at": pending.get("expires_at", int(time.time()) + PANEL_CHANGE_TTL_SECONDS),
                        "operations": remaining,
                    })
                    return web.json_response({
                        "error": f"Could not release '{operation.get('label', operation.get('path'))}': {response_data.get('error', status)}",
                        "released": released, "remaining": len(remaining),
                    }, status=409)

                released += 1
                await _save_pending_payload(request.app, {
                    "created_at": pending.get("created_at"),
                    "expires_at": pending.get("expires_at", int(time.time()) + PANEL_CHANGE_TTL_SECONDS),
                    "operations": operations[index + 1:],
                })
            except Exception as exc:
                logger.exception("Failed while releasing an admin-panel draft operation")
                remaining = operations[index:]
                await _save_pending_payload(request.app, {
                    "created_at": pending.get("created_at"),
                    "expires_at": pending.get("expires_at", int(time.time()) + PANEL_CHANGE_TTL_SECONDS),
                    "operations": remaining,
                })
                return web.json_response({
                    "error": f"Release stopped at '{operation.get('label', operation.get('path'))}': {exc}",
                    "released": released, "remaining": len(remaining),
                }, status=409)

        await _save_pending_payload(request.app, {"created_at": None, "expires_at": 0, "operations": []})
        details = {"released": released}
        _local_audit(request["panel_user_id"], "release_pending_changes", "draft queue", details)
        await _report_panel_audit(request.app, request["panel_user_id"], "release_pending_changes", "draft queue", details)
        return web.json_response({"ok": True, "released": released, "remaining": 0})


# ---------------------------------------------------------------------------
# Browser-facing request handlers.
# ---------------------------------------------------------------------------

@web.middleware
async def _panel_web_auth_middleware(request: web.Request, handler):
    public_paths = {
        "/login", "/oauth/login", "/oauth/callback", "/health",
        "/assets/login.css", "/assets/login.js",
    }
    if request.path in public_paths or request.path == "/healthz":
        return await handler(request)

    session = _session_decode(request.cookies.get("tsdex_panel_session", ""))
    if not session:
        if request.path.startswith("/api/"):
            return web.json_response({"error": "Not authenticated."}, status=401)
        raise web.HTTPFound("/login")

    role_status, role = await _get_remote_role(request.app, session["user_id"])
    if role_status != 200:
        message = "The bot control API is unavailable. Check the bot host and shared-secret configuration."
        if request.path.startswith("/api/"):
            return web.json_response({"error": message}, status=503)
        return web.Response(text=message, status=503)
    if role is None:
        message = "Your Discord account no longer has admin-panel access."
        if request.path.startswith("/api/"):
            response = web.json_response({"error": message}, status=403)
        else:
            response = web.Response(text=message, status=403)
        response.del_cookie("tsdex_panel_session", path="/")
        return response

    request["panel_user_id"] = session["user_id"]
    request["panel_role"] = role
    request["panel_csrf"] = session["csrf"]

    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        supplied = request.headers.get("X-CSRF-Token", "")
        if not hmac.compare_digest(supplied, session["csrf"]):
            return web.json_response({"error": "Invalid CSRF token."}, status=403)

    if role == "partial" and request.path.startswith("/api/"):
        allowed_prefixes = ("/api/me", "/api/overview", "/api/dexes", "/api/templates", "/api/changes")
        if not request.path.startswith(allowed_prefixes):
            return web.json_response({"error": "This section requires full administrator permissions."}, status=403)

    if (
        request.path.startswith("/api/")
        and request.method not in {"GET", "HEAD", "OPTIONS"}
        and request.path not in {"/api/changes/release", "/api/changes/discard"}
    ):
        return await _stage_change(request)

    return await handler(request)


async def _home(request: web.Request) -> web.StreamResponse:
    return web.FileResponse(WEB_ROOT / "index.html")


async def _login(request: web.Request) -> web.StreamResponse:
    return web.FileResponse(WEB_ROOT / "login.html")


async def _asset(request: web.Request) -> web.StreamResponse:
    filename = request.match_info.get("filename", "")
    if filename not in {"style.css", "script.js", "login.css", "login.js"}:
        raise web.HTTPNotFound()
    path = WEB_ROOT / filename
    if not path.is_file():
        raise web.HTTPNotFound()
    response = web.FileResponse(path)
    response.headers["Cache-Control"] = "no-cache"
    return response


async def _oauth_login(request: web.Request) -> web.StreamResponse:
    required = (PANEL_DISCORD_CLIENT_ID, PANEL_DISCORD_CLIENT_SECRET, PANEL_REDIRECT_URI, PANEL_SESSION_SECRET)
    if not all(required):
        return web.Response(
            text="Admin panel OAuth is not configured. Set PANEL_DISCORD_CLIENT_ID, PANEL_DISCORD_CLIENT_SECRET, PANEL_DISCORD_REDIRECT_URI, and PANEL_SESSION_SECRET.",
            status=503,
        )
    state = secrets.token_urlsafe(32)
    query = urlencode({
        "client_id": PANEL_DISCORD_CLIENT_ID,
        "redirect_uri": PANEL_REDIRECT_URI,
        "response_type": "code",
        "scope": "identify",
        "state": state,
    })
    response = web.HTTPFound("https://discord.com/oauth2/authorize?" + query)
    response.set_cookie(
        "tsdex_panel_state", state, max_age=600, httponly=True,
        secure=PANEL_COOKIE_SECURE, samesite="Lax", path="/oauth/callback",
    )
    raise response


async def _oauth_callback(request: web.Request) -> web.StreamResponse:
    state = request.query.get("state", "")
    cookie_state = request.cookies.get("tsdex_panel_state", "")
    code = request.query.get("code", "")
    if not state or not cookie_state or not hmac.compare_digest(state, cookie_state) or not code:
        return web.Response(text="Discord authorization failed: invalid state or missing code.", status=400)

    session: aiohttp.ClientSession = request.app["backend_session"]
    token_payload = {
        "client_id": PANEL_DISCORD_CLIENT_ID,
        "client_secret": PANEL_DISCORD_CLIENT_SECRET,
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": PANEL_REDIRECT_URI,
    }
    try:
        async with session.post("https://discord.com/api/oauth2/token", data=token_payload) as response:
            token_data = await response.json(content_type=None)
            if response.status != 200:
                logger.warning("Discord OAuth token exchange failed with status %s", response.status)
                return web.Response(text="Discord sign-in failed. Check the OAuth redirect URI and client credentials.", status=502)
        access_token = token_data.get("access_token")
        if not access_token:
            return web.Response(text="Discord did not return an access token.", status=502)
        async with session.get(
            "https://discord.com/api/users/@me",
            headers={"Authorization": f"Bearer {access_token}"},
        ) as response:
            discord_user = await response.json(content_type=None)
            if response.status != 200:
                return web.Response(text="Could not retrieve your Discord account.", status=502)

        user_id = int(discord_user["id"])
        role_status, role = await _get_remote_role(request.app, user_id)
        if role_status != 200:
            return web.Response(text="Could not verify admin access with the bot. Check the bot API connection and shared secret.", status=503)
        if role is None:
            return web.Response(text="Your Discord account is not authorized to access TS DEX Admin.", status=403)

        csrf_token = secrets.token_urlsafe(32)
        expires_at = int(time.time()) + PANEL_SESSION_SECONDS
        signed_session = _session_encode(user_id, csrf_token, expires_at)
        response = web.HTTPFound("/")
        response.set_cookie(
            "tsdex_panel_session", signed_session, max_age=PANEL_SESSION_SECONDS,
            httponly=True, secure=PANEL_COOKIE_SECURE, samesite="Lax", path="/",
        )
        response.del_cookie("tsdex_panel_state", path="/oauth/callback")
        raise response
    except web.HTTPFound:
        raise
    except Exception:
        logger.exception("Discord OAuth callback failed")
        return web.Response(text="Discord sign-in encountered an error. Check the admin-panel log.", status=502)


async def _logout(request: web.Request) -> web.StreamResponse:
    response = web.HTTPFound("/login")
    response.del_cookie("tsdex_panel_session", path="/")
    return response


async def _healthz(request: web.Request) -> web.Response:
    return web.json_response({"ok": True, "panel": True})


async def _health(request: web.Request) -> web.Response:
    status, body, _ = await _backend_request(request.app, "GET", "/internal/health")
    if status == 200:
        try:
            details = json.loads(body.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            details = {}
        return web.json_response({"ok": True, "panel": True, "bot_ready": bool(details.get("bot_ready"))})
    return web.json_response({"ok": False, "panel": True, "bot_ready": False, "bot_api_status": status}, status=503)


async def _api(request: web.Request) -> web.StreamResponse:
    path = request.raw_path
    if request.method == "GET" and request.path == "/api/changes":
        return await _changes_list(request)
    if request.method == "POST" and request.path == "/api/changes/discard":
        return await _changes_discard(request)
    if request.method == "POST" and request.path == "/api/changes/release":
        return await _changes_release(request)

    body = await request.read()
    status, payload, content_type = await _backend_request(
        request.app,
        request.method,
        path,
        body=body,
        content_type=request.headers.get("Content-Type", ""),
        actor_id=str(request["panel_user_id"]),
        actor_role=str(request["panel_role"]),
        timeout_seconds=120 if body else 30,
    )
    if request.path == "/api/me" and status == 200:
        try:
            data = json.loads(payload.decode("utf-8"))
            data["csrf"] = request["panel_csrf"]
            data["role"] = request["panel_role"]
            payload = json.dumps(data).encode("utf-8")
            content_type = "application/json"
        except (ValueError, UnicodeDecodeError, TypeError):
            pass
    return web.Response(body=payload, status=status, headers={"Content-Type": content_type})


async def _template_asset(request: web.Request) -> web.StreamResponse:
    path = request.raw_path
    status, payload, content_type = await _backend_request(
        request.app, "GET", path,
        actor_id=str(request["panel_user_id"]), actor_role=str(request["panel_role"]),
    )
    return web.Response(body=payload, status=status, headers={"Content-Type": content_type})


async def _startup(app: web.Application) -> None:
    PANEL_DATA_DIR.mkdir(parents=True, exist_ok=True)
    app["backend_session"] = aiohttp.ClientSession(
        timeout=aiohttp.ClientTimeout(total=30),
        headers={"User-Agent": "TS-DEX-Admin-Panel/1.0"},
    )
    app["panel_change_lock"] = asyncio.Lock()
    app["database_pool"] = None
    if PANEL_DATABASE_URL:
        pool = await asyncpg.create_pool(PANEL_DATABASE_URL, min_size=1, max_size=3)
        await pool.execute("""
            CREATE TABLE IF NOT EXISTS panel_pending_state (
                id SMALLINT PRIMARY KEY CHECK (id = 1),
                payload JSONB NOT NULL,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        """)
        await pool.execute(
            "INSERT INTO panel_pending_state (id, payload) VALUES (1, '{\"created_at\":null,\"expires_at\":0,\"operations\":[]}'::jsonb) ON CONFLICT (id) DO NOTHING"
        )
        app["database_pool"] = pool
        logger.info("Draft queue persistence: PostgreSQL")
    else:
        logger.warning("PANEL_DATABASE_URL is not set; drafts use local JSON and may be lost on ephemeral hosting.")


async def _cleanup(app: web.Application) -> None:
    session = app.get("backend_session")
    if session and not session.closed:
        await session.close()
    pool = app.get("database_pool")
    if pool is not None:
        await pool.close()


def create_app() -> web.Application:
    required = {
        "PANEL_BACKEND_URL": PANEL_BACKEND_URL,
        "PANEL_BACKEND_SHARED_SECRET": PANEL_BACKEND_SHARED_SECRET,
        "PANEL_SESSION_SECRET": PANEL_SESSION_SECRET,
        "PANEL_DISCORD_CLIENT_ID": PANEL_DISCORD_CLIENT_ID,
        "PANEL_DISCORD_CLIENT_SECRET": PANEL_DISCORD_CLIENT_SECRET,
        "PANEL_DISCORD_REDIRECT_URI": PANEL_REDIRECT_URI,
    }
    missing = [name for name, value in required.items() if not value]
    if missing:
        raise RuntimeError("Missing admin-panel configuration: " + ", ".join(missing))
    if len(PANEL_BACKEND_SHARED_SECRET) < 32:
        raise RuntimeError("PANEL_BACKEND_SHARED_SECRET must be at least 32 characters.")
    if len(PANEL_SESSION_SECRET) < 32:
        raise RuntimeError("PANEL_SESSION_SECRET must be at least 32 characters.")
    if not (PANEL_BACKEND_URL.startswith("https://") or "localhost" in PANEL_BACKEND_URL or "127.0.0.1" in PANEL_BACKEND_URL):
        logger.warning("PANEL_BACKEND_URL is not HTTPS. Use TLS or a private encrypted tunnel between hosts.")
    for name in ("index.html", "style.css", "script.js", "login.html", "login.css", "login.js"):
        if not (WEB_ROOT / name).is_file():
            raise RuntimeError(f"Required web UI file is missing: {WEB_ROOT / name}")

    app = web.Application(
        middlewares=[_panel_web_auth_middleware],
        client_max_size=PANEL_MAX_UPLOAD_BYTES + 1024 * 1024,
    )
    app.on_startup.append(_startup)
    app.on_cleanup.append(_cleanup)
    app.router.add_get("/healthz", _healthz)
    app.router.add_get("/health", _health)
    app.router.add_get("/login", _login)
    app.router.add_get("/oauth/login", _oauth_login)
    app.router.add_get("/oauth/callback", _oauth_callback)
    app.router.add_get("/logout", _logout)
    app.router.add_get("/", _home)
    app.router.add_get("/assets/{filename}", _asset)
    app.router.add_get("/template-assets/{filename}", _template_asset)
    app.router.add_route("*", "/api/{tail:.*}", _api)
    return app


def main() -> None:
    app = create_app()
    logger.info("Starting standalone TS DEX Admin Panel on %s:%s", PANEL_HOST, PANEL_PORT)
    web.run_app(app, host=PANEL_HOST, port=PANEL_PORT, print=None)


if __name__ == "__main__":
    main()
