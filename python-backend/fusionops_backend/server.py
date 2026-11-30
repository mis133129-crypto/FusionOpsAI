"""Stdin/Stdout JSON Lines sidecar server loop."""

from __future__ import annotations

import json
import logging
import sys
from typing import TextIO

from .protocol import RequestDispatcher

logger = logging.getLogger("fusionops_backend.server")


def configure_stderr_logging() -> None:
    """Ensure all diagnostic logs go exclusively to stderr, never stdout."""
    root = logging.getLogger("fusionops_backend")
    root.setLevel(logging.INFO)
    root.handlers.clear()
    handler = logging.StreamHandler(sys.stderr)
    handler.setFormatter(
        logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s")
    )
    root.addHandler(handler)
    root.propagate = False


def serve_stdio(
    stdin: TextIO | None = None,
    stdout: TextIO | None = None,
) -> int:
    """Process one JSON request per line from stdin and emit one JSON response per line on stdout."""
    in_stream = stdin if stdin is not None else sys.stdin
    out_stream = stdout if stdout is not None else sys.stdout
    dispatcher = RequestDispatcher()

    logger.info("FusionOps AI Python backend ready on stdio (jsonl-stdio-v1).")

    try:
        for raw_line in in_stream:
            if not raw_line.strip():
                continue
            response = dispatcher.handle_line(raw_line)
            serialized = json.dumps(response, separators=(",", ":"))
            out_stream.write(serialized + "\n")
            out_stream.flush()
    except KeyboardInterrupt:
        logger.info("Python backend interrupted; shutting down.")
        return 0
    except BrokenPipeError:
        logger.info("Stdio pipe closed; shutting down.")
        return 0

    logger.info("Stdin EOF reached; Python backend shutting down cleanly.")
    return 0
