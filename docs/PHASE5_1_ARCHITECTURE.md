# FusionOps AI — Phase 5.1 Architecture: Oracle Fusion OAuth 2.0 PKCE & Read-Only REST Foundation

## 1. Architectural Overview

Phase 5.1 establishes a secure, desktop-native Oracle Fusion Cloud connection foundation inside the Tauri 2 Rust backend:

- **Frontend (React + TypeScript)**: Manages non-secret environment profiles, renders live OAuth lifecycle status, triggers controlled Tauri IPC commands, and receives asynchronous status updates via `"oracle-oauth-status-updated"` events. React never sees OAuth `code_verifier`, authorization `code`, `access_token`, or `refresh_token` values.
- **SQLite (`fusionops.db`, Schema v2)**: Persists non-secret profile metadata (`oauth_client_id`, `oauth_redirect_uri`, `oauth_scope`) and validated discovery endpoints (`discovered_auth_endpoint`, `discovered_token_endpoint`, `discovered_issuer`, `discovered_at`). If `identity_domain` changes, stale discovered endpoints are automatically cleared.
- **Rust OAuth Manager (`src-tauri/src/oracle_oauth.rs`)**:
  1. **OAuth Discovery**: Fetches `https://<identity-domain>/.well-known/idcs-configuration` and validates that `authorization_endpoint` and `token_endpoint` use HTTPS, match the configured identity domain host, and have expected OAuth paths.
  2. **PKCE S256 & Loopback Listener**: Generates a high-entropy `code_verifier` (`OsRng`), computes `code_challenge = BASE64URL_NO_PAD(SHA256(code_verifier))`, generates a CSPRNG `state`, binds an exact loopback TCP listener to `127.0.0.1:<port>` matching the configured `oauth_redirect_uri` (default `http://127.0.0.1:48920/oauth/callback`), and launches the system browser via `tauri-plugin-opener`.
  3. **Callback Validation & Code Exchange**: Validates HTTP `GET`, callback path, allowed query keys, single-use `flow.consumed` guard, 300-second TTL, and constant-time `state` match; handles `error=access_denied` cleanly; exchanges the code at `token_endpoint` with `code_verifier` and `client_id` (public Mobile Application client, no `client_secret`).
  4. **OS Credential Storage (`keyring`)**: Saves `StoredOracleToken` (zeroized on drop) strictly in **Windows Credential Manager** under service `"FusionOpsAI.OracleOAuth"`.
- **Rust Read-Only Oracle REST Client (`src-tauri/src/oracle_rest.rs`)**:
  - Enforces **HTTP `GET` only** and **HTTPS only** (with `reqwest::redirect::Policy::none()`).
  - Injects `Authorization: Bearer <token>` strictly inside Rust.
  - Enforces 15-second timeout and 2 MiB maximum response body size.
  - Connection Test probes documented read-only Fusion metadata endpoints:
    - `/fscmRestApi/resources/latest/describe?metadataMode=list`
    - `/hcmRestApi/resources/latest/describe?metadataMode=list`

## 2. Tauri IPC Commands

| Command | Purpose | Returns Tokens? |
|---|---|---|
| `oracle_oauth_discover` | Fetch and validate `/.well-known/idcs-configuration`, persist endpoints in SQLite | Never |
| `oracle_oauth_start` | Bind exact loopback port, generate PKCE S256 + `state`, open system browser | Never |
| `oracle_oauth_status` | Compute current 11-state lifecycle summary from config + keyring presence | Never |
| `oracle_oauth_disconnect` | Cancel active flow, delete Windows Credential Manager entry, set `Disconnected` | Never |
| `oracle_connection_test` | Refresh expired token (if refresh token exists) and execute read-only `GET /describe` probe | Never |

## 3. Connection Lifecycle States (11 States)

1. `Not Configured` — Profile saved, missing Client ID / Scope or discovery not yet run.
2. `Configuration Invalid` — Invalid HTTPS Base URL, Identity Domain, Redirect URI, or unsupported grant method.
3. `OAuth Discovery Failed` — Failed fetching or validating `/.well-known/idcs-configuration`.
4. `Ready to Authenticate` — Valid PKCE config + discovered endpoints; ready for browser login.
5. `Authenticating` — Loopback listener active and waiting for browser redirect callback.
6. `Authenticated` — Authorization code exchanged and valid token saved in Windows Credential Manager.
7. `Connected` — Read-only Fusion REST `/describe` probe succeeded (`HTTP 2xx`).
8. `Authentication Expired` — Stored token expired or Fusion returned `HTTP 401 Unauthorized`.
9. `Access Denied` — User/IAM denied consent (`access_denied`) or Fusion returned `HTTP 403 Forbidden`.
10. `Disconnected` — Explicitly disconnected and credential deleted from Windows Credential Manager.
11. `Error` — Listener failure, state/callback validation error, HTTP `404`/`429`/`5xx`, timeout, or keyring failure.
