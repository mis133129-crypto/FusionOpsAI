# FusionOps AI — Phase 5.2 Security Controls

## 1. Read-Only & Allowlist Enforcement

- **Strict GET-Only Method**: `oracle_rest.rs` (`ensure_read_only_method`) and `oracleRestExplorerService.ts` (`ensureGetOnlyMethod`) permit `GET` requests only. No `POST`, `PUT`, `PATCH`, or `DELETE` execution path exists.
- **Explicit Endpoint Allowlist**: React never supplies arbitrary URLs. `oracle_rest_execute_get` accepts only a `profileId` and a relative `resourcePath` validated against `ALLOWED_READ_ONLY_ORACLE_PATHS` (`validate_allowlisted_resource_path`). Paths containing `?`, `#`, `..`, `%`, `@`, `://`, whitespace, or control characters are rejected.
- **Origin & Query Validation**: `build_allowlisted_rest_url` reconstructs the target URL strictly from the persisted SQLite profile's HTTPS origin (`validate_https_oracle_origin`) and appends only validated query parameters (`limit` 1..=100, `offset` 0..=100000, `onlyData`, `[A-Za-z0-9_.,]+` `fields`, printable `q` max 256 chars, or `metadataMode` for `/describe`).

## 2. Token Isolation & Credential Boundaries

- **Windows Credential Manager Only**: Access and refresh tokens remain inside Rust (`OracleOAuthManager::execute_read_only_rest_get` reading via `keyring`) and are attached via `.bearer_auth(...)` strictly on the Rust `reqwest` request.
- **No Token Exposure or Persistence**:
  - React never handles raw tokens or `Authorization` headers.
  - `redact_unexpected_secret_keys` in Rust and `sanitizePayloadForViewer` / `assertNoTokenLeakInPayload` on the frontend strip and block any accidental `access_token`, `refresh_token`, `id_token`, `client_secret`, or `code_verifier` fields.
  - Live Oracle REST responses (including HCM worker records) remain strictly in volatile React memory and are **never** written to SQLite (`fusionops.db`).

## 3. Transport Hardening & Audit Logging

- **Network Guardrails**: Reuses `build_secure_http_client` with `Policy::none()` (automatic redirects disabled so Bearer headers cannot follow redirects), 15-second timeout (`DEFAULT_REST_TIMEOUT_SECS`), and 2 MiB maximum response cap (`MAX_REST_RESPONSE_BYTES`).
- **Demo vs Live Mode Separation**: Live mode stays locked in the UI and blocked in `canUseLiveRestMode` unless running inside Tauri with a verified `Authenticated` or `Connected` OAuth session (`hasToken === true`). Demo Mode never masquerades as live Oracle data.
- **Safe Activity Logs**: `buildSafeRestActivityLog` records only module, resource path, `GET`, HTTP status/result, duration in ms, execution mode, and row count—never tokens, credentials, or response payloads.
