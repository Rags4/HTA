"""Private HTA access. Quotas are per identity and per worker."""
from collections import deque
import json
import os
import re
import secrets
import threading
import time

from starlette.responses import JSONResponse


def credentials(settings):
    raw = os.getenv("HTA_USER_TOKENS")
    key = os.getenv("RUNPOD_SECRET_HTA_ACCESS_TOKEN") or os.getenv("HTA_ACCESS_TOKEN")
    if raw is not None:
        if key:
            raise RuntimeError("Choose individual credentials or shared pilot mode")
        try:
            users = json.loads(raw)
        except ValueError:
            raise RuntimeError("Invalid HTA_USER_TOKENS JSON") from None
    elif key is not None:
        users = {"pilot": key}
    elif settings.host in ("localhost", "127.0.0.1", "::1"):
        return {}
    else:
        raise RuntimeError("Public binding requires credentials")
    if not isinstance(users, dict) or not 1 <= len(users) <= 100:
        raise RuntimeError("Expected 1 to 100 named users")
    for name, token in users.items():
        if (not re.fullmatch(r"[A-Za-z0-9_.-]{1,64}", name) or not isinstance(token, str)
                or not re.fullmatch(r"[A-Za-z0-9_-]{43,128}", token)
                or token == os.getenv("HTA_LLM_API_KEY")):
            raise RuntimeError("Invalid HTA identity or token")
    if len(set(users.values())) != len(users):
        raise RuntimeError("Tokens must be unique")
    if len(settings.cors_origins) != 1 or not re.fullmatch(
            r"https://[a-z0-9-]+(?:[.][a-z0-9-]+)+", settings.cors_origins[0]):
        raise RuntimeError("One HTTPS pilot origin required")
    return users


class AccessGuard:
    def __init__(self, app, identities):
        self.app = app
        self.keys = [(name, ("Bearer " + token).encode()) for name, token in identities.items()]
        self.calls = {name: deque() for name in identities}
        self.lock = threading.Lock()

    def allowed(self, user):
        with self.lock:
            now = time.monotonic()
            calls = self.calls[user]
            while calls and now - calls[0] >= 60:
                calls.popleft()
            if len(calls) >= 60:
                return False
            calls.append(now)
            return True

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def private(message):
            if message["type"] == "http.response.start":
                headers = [(k, v) for k, v in message["headers"] if k != b"cache-control"]
                message["headers"] = headers + [(b"cache-control", b"private, no-store"),
                                               (b"x-content-type-options", b"nosniff")]
            await send(message)

        async def reject(code, detail, headers=None):
            await JSONResponse({"detail": detail}, code, headers=headers)(scope, receive, private)

        auth = [v for k, v in scope["headers"] if k == b"authorization"]
        matches = [name for name, value in self.keys
                   if len(auth) == 1 and secrets.compare_digest(auth[0], value)]
        if not matches:
            return await reject(401, "Unauthorized", {"WWW-Authenticate": "Bearer"})
        user = matches[0]
        if not self.allowed(user):
            return await reject(429, "Request limit reached", {"Retry-After": "60"})
        scope.setdefault("state", {})["identity"] = user
        if scope["method"] == "POST":
            # Bound even chunked JSON before FastAPI parses it. Preserve SSE disconnects.
            body = bytearray()
            while True:
                message = await receive()
                if message["type"] == "http.disconnect":
                    return
                chunk = message.get("body", b"")
                if len(body) + len(chunk) > 65536:
                    return await reject(413, "Request too large")
                body.extend(chunk)
                if not message.get("more_body"):
                    break
            original = receive
            pending = True

            async def replay():
                nonlocal pending
                if pending:
                    pending = False
                    return {"type": "http.request", "body": bytes(body), "more_body": False}
                return await original()

            receive = replay
        await self.app(scope, receive, private)
