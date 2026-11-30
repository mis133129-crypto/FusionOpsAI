# FusionOps AI — Phase 5.1 Security Model

## 1. Zero-Token-in-Frontend & Zero-Secret-in-SQLite Guarantee

- **Windows Credential Manager Only**: OAuth access tokens and refresh tokens are serialized and stored exclusively via `keyring` (`windows-native`) into Windows Credential Manager.
- **SQLite Isolation**: `fusionops.db` stores only public configuration (`oauth_client_id`, `oauth_redirect_uri`, `oauth_scope`, and discovered public endpoint URLs). `db.rs` actively rejects forbidden secret patterns (`client_secret`, `access_token`, `refresh_token`, `password`, `bearer `, private keys).
- **No Raw Tokens Over IPC**: `OracleOAuthStatusSummary`, `OracleDiscoveryOutcome`, and `OracleConnectionTestOutcome` contain boolean flags (`hasToken`, `hasRefreshToken`), timestamps (`tokenExpiresAt`), HTTP status codes, and endpoint paths—never raw tokens. Frontend `oracleConnectionService.ts` additionally validates responses with `assertNoTokenLeakInPayload`.
- **Memory Zeroization**: `StoredOracleToken`, `code_verifier`, `code`, and temporary serialized strings use Rust `zeroize` (`Zeroize`, `ZeroizeOnDrop`, `Zeroizing<String>`).

## 2. OAuth 2.0 PKCE & Loopback Protections

- **Public Client Flow**: Uses Authorization Code + PKCE (`S256`) registered as an Oracle Identity Domain **Mobile Application**. No `client_secret` is collected or transmitted. Client Credentials grant is explicitly blocked for Fusion Applications REST APIs.
- **Discovery Validation**: Discovered `authorization_endpoint` and `token_endpoint` must use HTTPS, have no query strings/fragments/embedded credentials, and match the exact hostname of the configured OCI Identity Domain.
- **Exact-Port Loopback Binding**: The Rust HTTP callback listener binds strictly to `127.0.0.1:<port>` as configured in `oauth_redirect_uri` (default `48920`) and never silently falls back to a random port.
- **CSRF & Replay Defense**:
  - High-entropy `state` verified with `constant_time_eq`.
  - Flow expires automatically after 300 seconds (`PKCE_FLOW_TTL_SECS`).
  - Single-use `consumed` flag rejects duplicate callbacks.
  - Unexpected query parameters (such as injected `access_token` or unknown keys) are rejected immediately.
  - Static HTML callback responses never reflect query parameters or error strings into the DOM (preventing reflected XSS).

## 3. Controlled Read-Only Oracle REST Client

- **Read-Only Enforcement**: `RestMethod` permits `Get` only; `Post`, `Put`, `Patch`, and `Delete` are rejected in code (`ensure_read_only_method`).
- **No Arbitrary URLs from React**: React can only pass a `profile_id` and an enum probe (`FscmDescribe` or `HcmDescribe`), never arbitrary URLs or `Authorization` headers.
- **Transport Hardening**: HTTPS enforced, redirects disabled (`Policy::none()`) to prevent Bearer header forwarding across redirects, 15-second request timeout, and 2 MiB response size cap.
- **Least-Privilege Tauri Capabilities**: `src-tauri/capabilities/default.json` grants `core:default` only; browser launch uses `app.opener().open_url(...)` strictly from Rust for validated HTTPS authorization URLs.
