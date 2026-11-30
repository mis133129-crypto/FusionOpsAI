# Phase 4 Architecture — Local Python Backend & Rust Sidecar Supervision

## Overview

Phase 4 introduces a local Python sidecar runtime supervised exclusively by the Tauri 2 Rust backend, while keeping local SQLite persistence (`fusionops.db`) completely independent.

```text
React + TypeScript Frontend (Vite)
  ├── persistenceService.ts ──▶ Tauri IPC ──▶ src-tauri/src/db.rs ──▶ fusionops.db (SQLite)
  └── pythonBackendService.ts ──▶ Tauri IPC ──▶ src-tauri/src/python_sidecar.rs
                                                      │
                                            stdin/stdout (JSON Lines)
                                            stderr (bounded ring buffer)
                                                      │
                                                      ▼
                                          python-backend/main.py (Python 3.11+)
```

## Key Architectural Decisions

### 1. Independence Between SQLite and Python Sidecar
- SQLite (`db_initialize`, `settings_*`, `connection_profile_*`, `activity_log_*`) continues to run directly in Rust via `rusqlite` and reports **Mounted** regardless of whether the Python sidecar is started, stopped, or unavailable.
- Python sidecar status uses a dedicated 6-state model:
  - `Not Installed`
  - `Not Started`
  - `Starting`
  - `Connected`
  - `Stopped`
  - `Error`

### 2. Local Process Transport (`jsonl-stdio-v1`)
- Communication uses standard `stdin` / `stdout` pipes with newline-delimited JSON (`jsonl-stdio-v1`).
- No local HTTP server or TCP port is opened in Phase 4, avoiding port conflicts, local firewall prompts, and unauthenticated local socket exposure.
- Python sets `PYTHONUNBUFFERED=1` and flushes every `stdout` line; logs go exclusively to `stderr`.

### 3. Deadlock-Free Rust Supervision & Async Non-Blocking Commands
- `PythonSidecarManager` (`src-tauri/src/python_sidecar.rs`) spawns:
  - One background `stdout` reader thread that parses JSON lines and dispatches responses by request `id` through per-request `std::sync::mpsc::Sender` channels.
  - One background `stderr` reader thread that drains `stderr` continuously into a bounded 50-line ring buffer (`VecDeque`), preventing pipe buffer deadlocks.
- Request waits use `recv_timeout` (5 seconds default) so hung subprocesses transition honestly to `Error` rather than hanging the UI.
- All Tauri commands (`python_backend_start`, `python_backend_stop`, `python_backend_status`, `python_backend_health`) execute inside `tauri::async_runtime::spawn_blocking` so the WebView/UI thread never blocks.

### 4. Lifecycle Safety & Process Cleanup
- **Duplicate startup prevention**: `start()` rejects concurrent or duplicate launches when state is already `Starting` or `Connected`.
- **Unexpected exit detection**: `refresh_process_liveness_locked()` polls `child.try_wait()` and the `stdout` reader thread clears pending waiters and transitions state to `Error` upon unexpected EOF.
- **Graceful shutdown + bounded kill fallback**: `stop()` drops `stdin` to signal EOF, waits up to 1,500 ms for clean process exit, and falls back to `child.kill()` + `child.wait()`.
- **App exit cleanup**: `RunEvent::Exit` in `src-tauri/src/lib.rs` and `Drop` on `PythonSidecarManager` terminate any running child process on shutdown.
- **Windows console suppression**: `CommandExt::creation_flags(0x08000000)` (`CREATE_NO_WINDOW`) prevents console window flashing on Windows.

### 5. Development Discovery & Future Packaging Hook
- **Development mode (`development-python`)**: Searches in controlled order:
  1. `python-backend/.venv`
  2. Active `VIRTUAL_ENV`
  3. Windows `py -3`, `python`, `python3` (or `python3`/`python` on Unix)
  Verifies Python `>= 3.11` before accepting an interpreter.
- **Future production packaging hook (`external-sidecar-hook`)**: Checks `<resource_dir>/sidecar/fusionops-backend.exe` (Windows) if present in a future bundled distribution. No bundled Python executable is claimed in Phase 4.

### 6. Playwright Architectural Placeholder
- `python-backend/fusionops_backend/automation_placeholder.py` exposes static metadata (`implemented: false`, `browserLaunched: false`, `requiresExplicitUserConfirmation: true`).
- Playwright is not installed or imported, and no browser automation executes in Phase 4.
