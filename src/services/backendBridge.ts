import { isTauri } from '@tauri-apps/api/core';

/**
 * Service Abstraction Layer: Local Desktop & Python Sidecar Bridge
 *
 * Intended Future Architecture (Phase 3+):
 *   Tauri Frontend (React + TypeScript)
 *     -> Tauri IPC (controlled Rust commands via `@tauri-apps/api/core`)
 *     -> Local Python Sidecar (packaged and supervised exclusively by Rust)
 *     -> SQLite (encrypted/local audit & workspace persistence)
 *     -> Oracle Fusion REST APIs / Playwright Automation
 *
 * Security Boundary:
 * - The frontend NEVER spawns arbitrary OS processes or shells.
 * - Future sidecar lifecycle management will live strictly in `src-tauri/src/`
 *   using a controlled, packaged sidecar executable.
 *
 * Phase 3 Persistence Boundaries:
 * - In Tauri 2 desktop mode, local SQLite (`fusionops.db`) is managed strictly by
 *   the Rust backend (`src-tauri/src/db.rs`) under Tauri's app data directory.
 * - In browser preview mode, SQLite is not mounted and session state falls back
 *   to Demo Mode fixtures and UI preferences only.
 * - Static demo operational datasets (HCM/SCM fixtures) live in `src/data/mockData.ts`.
 * - Imported HCM worker files remain session-only and are never stored in SQLite.
 * - Passwords, OAuth tokens, and secrets are never stored in SQLite or Local Storage.
 */

export interface BackendRuntimeStatus {
  tauriShellDetected: boolean;
  pythonSidecarConnected: boolean;
  sqliteStoreReady: boolean;
  playwrightEngineReady: boolean;
  oracleFusionConnected: boolean;
  mode: 'Demo Mode' | 'Live Mode';
}

export interface BackendOperationResult<T = unknown> {
  ok: boolean;
  mode: 'Demo Mode' | 'Backend Unconfigured';
  message: string;
  data?: T;
}

export function detectTauriRuntime(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  try {
    if (isTauri()) {
      return true;
    }
  } catch {
    // Fall through to Tauri internals check
  }

  const win = window as unknown as {
    __TAURI_INTERNALS__?: { invoke?: unknown };
  };
  return Boolean(
    win.__TAURI_INTERNALS__ &&
      (typeof win.__TAURI_INTERNALS__.invoke === 'function' ||
        '__TAURI_INTERNALS__' in window)
  );
}

export function getRuntimeStatus(options?: {
  sqliteStoreReady?: boolean;
  pythonSidecarConnected?: boolean;
  oracleFusionConnected?: boolean;
}): BackendRuntimeStatus {
  const tauriDetected = detectTauriRuntime();
  return {
    tauriShellDetected: tauriDetected,
    pythonSidecarConnected: Boolean(
      tauriDetected && options?.pythonSidecarConnected
    ),
    sqliteStoreReady: Boolean(tauriDetected && options?.sqliteStoreReady),
    playwrightEngineReady: false,
    oracleFusionConnected: Boolean(
      tauriDetected && options?.oracleFusionConnected
    ),
    mode: 'Demo Mode',
  };
}

export function buildNotConfiguredResponse(
  operationName: string,
  requiredCapability: string
): BackendOperationResult {
  return {
    ok: false,
    mode: 'Backend Unconfigured',
    message: `Backend integration is not yet configured. "${operationName}" requires ${requiredCapability} via the local Python runtime.`,
  };
}
