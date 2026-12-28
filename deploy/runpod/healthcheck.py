"""One-shot authenticated probe for the HTA container's loopback interface."""
import json
import os
import re
import time

import httpx


def check(client, token):
    if not re.fullmatch(r"[A-Za-z0-9_-]{43,128}", token or ""):
        return "missing_or_invalid_token"
    if client.get("/health").status_code != 401:
        return "anonymous_access_check_failed"
    response = client.get("/health", headers={"Authorization": "Bearer " + token})
    if response.status_code != 200:
        return f"health_http_{response.status_code}"
    data = response.json()
    if data.get("status") != "ok":
        return "degraded"
    if data["grounding"]["strict"] is not True:
        return "grounding_disabled"
    index = data["index"]
    if (index["vectors"], index["dimension"]) != (10330, 1024):
        return "unexpected_index"
    return "ok"


if __name__ == "__main__":
    started = time.monotonic()
    token = os.getenv("RUNPOD_SECRET_HTA_ACCESS_TOKEN") or os.getenv("HTA_ACCESS_TOKEN")
    try:
        with httpx.Client(base_url="http://127.0.0.1:8010", timeout=10,
                          trust_env=False, follow_redirects=False) as client:
            status = check(client, token)
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
        status = "unavailable_or_invalid_response"
    print(json.dumps(dict(status=status, elapsed_ms=round(1000 * (time.monotonic() - started)))))
    raise SystemExit(int(status != "ok"))
