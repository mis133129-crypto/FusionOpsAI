# Phase 4 Security Boundaries & Operational Guardrails

## Threat Model & Hardening Controls

### 1. Controlled Process Execution Only
- The React/TypeScript frontend **never** spawns processes, executes shell commands, or reads filesystem paths directly.
- `@tauri-apps/plugin-shell` and wildcard process capabilities are **not** enabled (`src-tauri/capabilities/default.json` retains `"core:default"` only).
- Rust (`src-tauri/src/python_sidecar.rs`) invokes only validated Python 3.11+ interpreters or the designated `<resource_dir>/sidecar/fusionops-backend(.exe)` executable against the fixed `python-backend/main.py` entry point.

### 2. Strict Command Allowlist (No Arbitrary Code Execution)
- `RequestDispatcher` (`python-backend/fusionops_backend/protocol.py`) enforces an explicit allowlist:
  - `ping`
  - `health`
  - `get_runtime_info`
- Requests missing `id`, missing `command`, passing non-object `params`, containing malformed JSON, or naming any unallowlisted command are rejected with structured errors (`INVALID_REQUEST`, `INVALID_JSON`, `UNKNOWN_COMMAND`).
- No `eval`, `exec`, dynamic module importing, or shell subprocess delegation exists in the backend.

### 3. Zero Network Exposure & Zero Telemetry
- No HTTP server, WebSocket listener, or local TCP socket is opened in Phase 4.
- Communication is confined to anonymous OS pipes (`stdin`/`stdout`) owned directly by the parent Tauri process.
- No telemetry, analytics, or outbound network calls occur.

### 4. Secrets, Credentials, and HCM PII Isolation
- Neither SQLite (`fusionops.db`), Python backend logs (`stderr`), nor `localStorage` ever store:
  - Passwords, API keys, client secrets, OAuth access/refresh tokens, or session cookies.
  - Imported HCM worker CSV/XLSX records or PII.
- `src/services/persistenceService.ts` and `src-tauri/src/db.rs` maintain explicit secret-rejection guards.

### 5. Future Integration Guardrails (Out of Scope in Phase 4)
- **Oracle Fusion REST APIs**: Disabled (`oracleIntegration: "not_configured"`). Future phases will use OAuth 2.0 Authorization Code + PKCE with OS credential storage.
- **Playwright Browser Automation**: Placeholder only (`playwrightEngine: "placeholder_only"`). Future browser workflows must never read browser cookies, bypass MFA, or perform bulk HCM unlocks without explicit manual user confirmation and eligibility verification (Active + Locked confirmed).
