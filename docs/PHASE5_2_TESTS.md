# FusionOps AI — Phase 5.2 Test Matrix & Verification

## 1. Frontend Automated Tests (`npm test`)

Test file: `src/services/__tests__/phase5_2RestExplorer.test.ts` (executed alongside Phase 1, 3, 4, and 5.1 suites):

1. **API Catalog Validation**: Confirms SCM Inventory, SCM Purchasing, SCM Order Management, and HCM Workers entries exist, are `GET`-only, match the allowlist, and explicitly label unverified endpoints (`inventoryCompletedTransactions` -> `Needs Tenant Verification`).
2. **Endpoint Allowlisting & GET-Only Enforcement**: Confirms unlisted paths, path traversal (`..`), external URLs, and `POST`/`PUT`/`PATCH`/`DELETE` methods are blocked before Tauri IPC.
3. **Demo vs Live Mode Separation**: Confirms `canUseLiveRestMode` blocks Live mode in Browser Preview and when OAuth status is not `Authenticated`/`Connected` with `hasToken: true`.
4. **Pagination & Query Validation**: Confirms `limit`/`offset`/`hasMore` pagination slicing in Demo Mode and rejection of out-of-range limits (`>100`) or invalid `fields` expressions.
5. **Response Parsing & Secret Scrubbing**: Confirms standard Oracle `{ items, count, hasMore }` and `/describe` `{ Resources }` parsing, plus removal of accidental secret keys.
6. **Token Isolation, Error Handling & Safe Logging**: Confirms token-leak IPC responses are blocked, HTTP 403/network failures propagate honestly, and `buildSafeRestActivityLog` logs only safe operational metadata.

## 2. Rust Backend Unit Tests (`src-tauri/src/oracle_rest.rs`)

Added to `oracle_rest::tests`:

- `test_allowlist_path_and_query_validation`: Verifies `ALLOWED_READ_ONLY_ORACLE_PATHS` matching, traversal/injection rejection, and strict query parameter validation (`limit`, `offset`, `fields`).
- `test_allowlisted_catalog_get_parses_json_and_blocks_non_get_and_leaks`: Uses a local loopback mock HTTP server to verify `execute_allowlisted_get_with_url` parses JSON payloads, strips sensitive keys (`access_token`), records `duration_ms`, and rejects `RestMethod::Post`.

## 3. Features Requiring a Real Oracle Fusion Tenant

- Live OCI Identity Domain OAuth 2.0 PKCE login and token exchange (`Mobile Application` client).
- Live `/fscmRestApi/resources/latest/describe` and `/hcmRestApi/resources/latest/describe` introspection.
- Live tenant verification of `inventoryCompletedTransactions` and tenant-specific mandatory query filters (e.g., `OrganizationCode` / `ItemNumber` on `inventoryOnhandBalances`).
