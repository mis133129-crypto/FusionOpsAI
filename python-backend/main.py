"""Entry point for the FusionOps AI local Python backend."""

from __future__ import annotations

from pathlib import Path
import sys

# Ensure the python-backend directory is importable regardless of current working directory.
BACKEND_ROOT = Path(__file__).resolve().parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from fusionops_backend.server import configure_stderr_logging, serve_stdio  # noqa: E402


def main() -> int:
    configure_stderr_logging()
    return serve_stdio()


if __name__ == "__main__":
    raise SystemExit(main())
