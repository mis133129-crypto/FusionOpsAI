# FusionOps AI — Phase 5.2 Implementation Summary

## 1. Architecture Overview

Phase 5.2 adds the **Oracle REST Explorer** and reusable **Read-Only Data Viewer** on top of the Phase 5.1 OAuth 2.0 PKCE + Windows Credential Manager + Rust `oracle_rest.rs` foundation.

```text
React Frontend (OracleRestExplorerView + ReadOnlyDataViewer)
  ├── Demo Mode (Explicit Default without OAuth)
  │     └── src/data/oracleRestCatalog.ts (synthetic Oracle-shaped fixtures)
  └── Live Mode (Locked until OAuth Authenticated/Connected in Tauri)
        └── invoke('oracle_rest_execute_get', { profileId, request })
              └── Rust Tauri Backend (oracle_oauth.rs -> oracle_rest.rs)
                    ├── Load SQLite profile origin (HTTPS only)
                    ├── Load/refresh Bearer token from Windows Credential Manager
                    ├── Validate resourcePath against ALLOWED_READ_ONLY_ORACLE_PATHS
                    └── Execute bounded GET request (redirects disabled, 15s timeout, 2 MiB cap)
```

## 2. API Catalog Coverage

`src/data/oracleRestCatalog.ts` organizes 12 read-only `GET` endpoints across SCM and HCM:

- **SCM Inventory**:
  - `/fscmRestApi/resources/latest/inventoryOnhandBalances` (Verified Oracle Path)
  - `/fscmRestApi/resources/latest/itemsV2` (Verified Oracle Path)
  - `/fscmRestApi/resources/latest/inventoryCompletedTransactions` (**Needs Tenant Verification** — unverified schema until checked against a live tenant `/describe`)
- **SCM Purchasing**:
  - `/fscmRestApi/resources/latest/purchaseOrders` (Verified Oracle Path)
  - `/fscmRestApi/resources/latest/purchaseRequisitions` (Verified Oracle Path)
  - `/fscmRestApi/resources/latest/suppliers` (Verified Oracle Path)
- **SCM Order Management**:
  - `/fscmRestApi/resources/latest/salesOrdersForOrderHub` (Verified Oracle Path)
- **HCM Workers**:
  - `/hcmRestApi/resources/latest/workers` (Verified Oracle Path)
  - `/hcmRestApi/resources/latest/publicWorkers` (Verified Oracle Path)
  - `/hcmRestApi/resources/latest/userAccounts` (Verified Oracle Path)
- **Metadata**:
  - `/fscmRestApi/resources/latest/describe` (Verified Oracle Path)
  - `/hcmRestApi/resources/latest/describe` (Verified Oracle Path)

## 3. UI Components & Navigation

- **`src/components/ui/ReadOnlyDataViewer.tsx`**: Reusable table & JSON preview viewer with column selection, client-side row search, pagination controls (`limit`, `offset`, `hasMore`), loading spinner, empty state, and error banner.
- **`src/modules/explorer/OracleRestExplorerView.tsx`**: Two-pane REST Explorer with environment selector, OAuth connection status tag, explicit `Demo Mode (Mock)` vs `Live Oracle (Read-Only)` toggle, catalog domain/module filters, safe query parameters (`limit`, `offset`, `fields`, `q`, `onlyData`), and safe Activity Log recording.
- **Navigation**: Added `REST Explorer` (`rest-explorer`) to `Sidebar.tsx`, `App.tsx`, `src/types/index.ts`, and `src/data/mockData.ts` while preserving all Phase 1–5.1 modules and themes.
