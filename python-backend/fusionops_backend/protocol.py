"""JSON Lines request validation and allowlisted command dispatch."""

from __future__ import annotations

from datetime import datetime, timezone
import json
import logging
import os
import platform
import sys
import time
from typing import Any

from .automation_placeholder import get_playwright_placeholder_info

logger = logging.getLogger("fusionops_backend.protocol")

ALLOWED_COMMANDS = frozenset({"ping", "health", "get_runtime_info"})


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def make_success_response(request_id: str, result: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": request_id,
        "ok": True,
        "result": result,
        "error": None,
    }


def make_error_response(
    request_id: str | None, code: str, message: str
) -> dict[str, Any]:
    return {
        "id": request_id,
        "ok": False,
        "result": None,
        "error": {
            "code": code,
            "message": message,
        },
    }


class RequestDispatcher:
    """Validates and handles allowlisted JSON Lines requests."""

    def __init__(self, start_time_monotonic: float | None = None) -> None:
        self._start_time = (
            start_time_monotonic
            if start_time_monotonic is not None
            else time.monotonic()
        )

    def handle_line(self, raw_line: str) -> dict[str, Any]:
        stripped = raw_line.strip()
        if not stripped:
            return make_error_response(
                None, "EMPTY_REQUEST", "Empty request line is not valid JSON."
            )

        try:
            payload = json.loads(stripped)
        except json.JSONDecodeError as exc:
            logger.warning("Rejected malformed JSON line: %s", exc.msg)
            return make_error_response(
                None, "INVALID_JSON", f"Malformed JSON request: {exc.msg}."
            )

        if not isinstance(payload, dict):
            return make_error_response(
                None, "INVALID_REQUEST", "Request payload must be a JSON object."
            )

        request_id = payload.get("id")
        if not isinstance(request_id, str) or not request_id.strip():
            return make_error_response(
                None,
                "INVALID_REQUEST_ID",
                "Request 'id' must be a non-empty string.",
            )
        clean_id = request_id.strip()

        command = payload.get("command")
        if not isinstance(command, str) or not command.strip():
            return make_error_response(
                clean_id,
                "INVALID_COMMAND",
                "Request 'command' must be a non-empty string.",
            )
        clean_cmd = command.strip()

        params = payload.get("params")
        if params is not None and not isinstance(params, dict):
            return make_error_response(
                clean_id,
                "INVALID_PARAMS",
                "Optional 'params' field must be a JSON object.",
            )

        if clean_cmd not in ALLOWED_COMMANDS:
            logger.warning("Rejected unknown command: %s", clean_cmd)
            return make_error_response(
                clean_id,
                "UNKNOWN_COMMAND",
                f"Command '{clean_cmd}' is not supported.",
            )

        if clean_cmd == "ping":
            return make_success_response(
                clean_id,
                {
                    "pong": True,
                    "timestamp": _utc_now_iso(),
                },
            )

        if clean_cmd == "health":
            uptime = round(max(0.0, time.monotonic() - self._start_time), 3)
            return make_success_response(
                clean_id,
                {
                    "status": "healthy",
                    "pid": os.getpid(),
                    "uptimeSeconds": uptime,
                    "pythonVersion": platform.python_version(),
                    "oracleIntegration": "not_configured",
                    "playwrightEngine": "placeholder_only",
                    "timestamp": _utc_now_iso(),
                },
            )

        # clean_cmd == "get_runtime_info"
        return make_success_response(
            clean_id,
            {
                "backendName": "fusionops-python-sidecar",
                "protocol": "jsonl-stdio-v1",
                "pythonVersion": platform.python_version(),
                "platform": platform.system(),
                "architecture": platform.machine(),
                "executable": sys.executable,
                "pid": os.getpid(),
                "supportedCommands": sorted(ALLOWED_COMMANDS),
                "oracleIntegrationConfigured": False,
                "playwrightPlaceholder": get_playwright_placeholder_info(),
            },
        )
