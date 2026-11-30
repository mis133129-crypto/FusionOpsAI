"""Unit and process integration tests for the FusionOps AI Python backend."""

from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys
import unittest

BACKEND_DIR = Path(__file__).resolve().parents[1]
MAIN_PY = BACKEND_DIR / "main.py"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fusionops_backend.protocol import RequestDispatcher  # noqa: E402
from fusionops_backend.server import configure_stderr_logging  # noqa: E402


class PythonBackendUnitTests(unittest.TestCase):
    def test_ping_response(self) -> None:
        dispatcher = RequestDispatcher()
        resp = dispatcher.handle_line('{"id":"req-1","command":"ping"}')
        self.assertEqual(resp["id"], "req-1")
        self.assertTrue(resp["ok"])
        self.assertIsNone(resp["error"])
        self.assertTrue(resp["result"]["pong"])
        self.assertIsInstance(resp["result"]["timestamp"], str)

    def test_health_response(self) -> None:
        dispatcher = RequestDispatcher()
        resp = dispatcher.handle_line('{"id":"req-2","command":"health"}')
        self.assertEqual(resp["id"], "req-2")
        self.assertTrue(resp["ok"])
        self.assertEqual(resp["result"]["status"], "healthy")
        self.assertEqual(resp["result"]["oracleIntegration"], "not_configured")
        self.assertEqual(resp["result"]["playwrightEngine"], "placeholder_only")

    def test_runtime_info_response(self) -> None:
        dispatcher = RequestDispatcher()
        resp = dispatcher.handle_line('{"id":"req-3","command":"get_runtime_info"}')
        self.assertEqual(resp["id"], "req-3")
        self.assertTrue(resp["ok"])
        self.assertEqual(resp["result"]["backendName"], "fusionops-python-sidecar")
        self.assertEqual(resp["result"]["protocol"], "jsonl-stdio-v1")
        self.assertFalse(resp["result"]["oracleIntegrationConfigured"])
        self.assertFalse(resp["result"]["playwrightPlaceholder"]["implemented"])
        self.assertFalse(resp["result"]["playwrightPlaceholder"]["browserLaunched"])
        self.assertEqual(
            resp["result"]["supportedCommands"],
            ["get_runtime_info", "health", "ping"],
        )

    def test_malformed_json_handled_safely(self) -> None:
        dispatcher = RequestDispatcher()
        resp = dispatcher.handle_line("{not valid json")
        self.assertIsNone(resp["id"])
        self.assertFalse(resp["ok"])
        self.assertEqual(resp["error"]["code"], "INVALID_JSON")

    def test_unknown_command_rejected_safely(self) -> None:
        dispatcher = RequestDispatcher()
        resp = dispatcher.handle_line('{"id":"req-4","command":"exec_shell"}')
        self.assertEqual(resp["id"], "req-4")
        self.assertFalse(resp["ok"])
        self.assertEqual(resp["error"]["code"], "UNKNOWN_COMMAND")


class PythonBackendSubprocessTests(unittest.TestCase):
    def test_multiple_requests_and_no_diagnostic_output_on_stdout(self) -> None:
        configure_stderr_logging()
        requests_text = "\n".join(
            [
                '{"id":"1","command":"ping"}',
                "{bad-json",
                '{"id":"2","command":"unknown_cmd"}',
                '{"id":"3","command":"health"}',
                '{"id":"4","command":"get_runtime_info"}',
            ]
        ) + "\n"

        proc = subprocess.run(
            [sys.executable, str(MAIN_PY)],
            input=requests_text,
            text=True,
            capture_output=True,
            timeout=10,
            check=False,
        )

        self.assertEqual(proc.returncode, 0, msg=f"stderr: {proc.stderr}")
        # Diagnostic logs must exist on stderr and never contaminate stdout
        self.assertIn("FusionOps AI Python backend ready", proc.stderr)

        stdout_lines = [line for line in proc.stdout.splitlines() if line.strip()]
        self.assertEqual(len(stdout_lines), 5)

        parsed = [json.loads(line) for line in stdout_lines]
        self.assertEqual(parsed[0]["id"], "1")
        self.assertTrue(parsed[0]["ok"])
        self.assertTrue(parsed[0]["result"]["pong"])

        self.assertFalse(parsed[1]["ok"])
        self.assertEqual(parsed[1]["error"]["code"], "INVALID_JSON")

        self.assertEqual(parsed[2]["id"], "2")
        self.assertFalse(parsed[2]["ok"])
        self.assertEqual(parsed[2]["error"]["code"], "UNKNOWN_COMMAND")

        self.assertEqual(parsed[3]["id"], "3")
        self.assertTrue(parsed[3]["ok"])
        self.assertEqual(parsed[3]["result"]["status"], "healthy")

        self.assertEqual(parsed[4]["id"], "4")
        self.assertTrue(parsed[4]["ok"])
        self.assertEqual(parsed[4]["result"]["protocol"], "jsonl-stdio-v1")


if __name__ == "__main__":
    unittest.main()
