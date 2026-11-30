# FusionOps AI — Local Python Backend (`python-backend`)

Phase 4 establishes the supervised local Python sidecar foundation for **FusionOps AI**.  
In this phase, the Python backend runs strictly as a local `stdin`/`stdout` JSON Lines service supervised by the Tauri/Rust desktop backend (`src-tauri/src/python_sidecar.rs`). It does **not** expose any HTTP ports, does **not** connect to Oracle Fusion Cloud, and does **not** launch Playwright browsers.

## Requirements

- **Python**: 3.11 or newer (`python --version` / `py -3 --version` on Windows)
- **External packages**: None required in Phase 4 (100% Python standard library)

## Directory Layout

```text
python-backend/
├── main.py                              # CLI entry point (reads stdin, writes stdout, logs to stderr)
├── fusionops_backend/
│   ├── __init__.py                      # Package version metadata
│   ├── protocol.py                      # JSON Lines validator and allowlisted command dispatcher
│   ├── server.py                        # stdio JSON Lines request loop & stderr logger configuration
│   └── automation_placeholder.py        # Static Playwright placeholder metadata (disabled in Phase 4)
├── tests/
│   └── test_backend.py                  # Unit and subprocess stdio protocol tests
└── README.md
```

## Supported Protocol (`jsonl-stdio-v1`)

Each request is a single UTF-8 JSON object followed by `\n` on `stdin`.  
Each response is a single compact JSON object followed by `\n` (and immediately flushed) on `stdout`.  
All diagnostic logging goes strictly to `stderr` so `stdout` remains clean JSON Lines.

### Allowlisted Commands

1. `ping`
   - Request: `{"id": "1", "command": "ping", "params": {}}`
   - Response: `{"id": "1", "ok": true, "result": {"pong": true, "timestamp": "..."}, "error": null}`

2. `health`
   - Request: `{"id": "2", "command": "health", "params": {}}`
   - Response: `{"id": "2", "ok": true, "result": {"status": "healthy", "pid": 1234, "uptimeSeconds": 0.42, "pythonVersion": "3.11.8", "oracleIntegration": "not_configured", "playwrightEngine": "placeholder_only", "timestamp": "..."}, "error": null}`

3. `get_runtime_info`
   - Request: `{"id": "3", "command": "get_runtime_info", "params": {}}`
   - Response includes protocol version, OS/architecture, Python version, supported commands, `oracleIntegrationConfigured: false`, and `playwrightPlaceholder`.

Any unknown command returns `ok: false` with `error.code = "UNKNOWN_COMMAND"`.  
Any malformed JSON line returns `ok: false` with `error.code = "INVALID_JSON"`.

## Running Manually (for Local Diagnostics)

From the repository root:

```powershell
python python-backend\main.py
```

Then type a JSON line and press Enter:

```json
{"id":"manual-1","command":"health","params":{}}
```

Press `Ctrl+Z` + Enter (Windows) or `Ctrl+D` (Linux/macOS) to close `stdin` and exit gracefully.

## Running Python Unit & Subprocess Tests

From the repository root:

```powershell
python -m unittest discover -s python-backend/tests -v
```
