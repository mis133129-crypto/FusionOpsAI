import { invoke } from '@tauri-apps/api/core';
import {
  buildDemoOracleRestPayload,
  ORACLE_REST_CATALOG,
  OracleRestCatalogEntry,
  OracleRestDomain,
  OracleRestModule,
} from '../data/oracleRestCatalog';
import type { ActivityResult, FusionConnection } from '../types';
import { detectTauriRuntime } from './backendBridge';
import {
  assertNoTokenLeakInPayload,
  type OracleOAuthStatusSummary,
} from './oracleConnectionService';
import type {
  CommandResponse,
  PersistenceTransport,
  TauriInvoker,
} from './persistenceService';

export type ExplorerExecutionMode = 'demo' | 'live';

export interface OracleRestQueryRequest {
  resourcePath: string;
  limit?: number;
  offset?: number;
  onlyData?: boolean;
  fields?: string;
  q?: string;
  metadataMode?: 'list' | 'all';
}

export interface OracleRestExecuteOutcome {
  connected: boolean;
  httpStatus: number;
  resourcePath: string;
  requestPathWithQuery: string;
  responseBytes: number;
  durationMs: number;
  outcomeStatus: string;
  message: string;
  payloadJson: unknown | null;
}

export interface ExplorerQueryExecutionResult {
  ok: boolean;
  mode: ExplorerExecutionMode;
  httpStatus: number | null;
  resourcePath: string;
  requestPathWithQuery: string;
  responseBytes: number;
  durationMs: number;
  outcomeStatus: string;
  message: string;
  payloadJson: unknown | null;
  error?: string;
}

export interface ParsedRestCollection {
  rows: Record<string, unknown>[];
  columns: string[];
  count: number;
  totalResults: number | null;
  hasMore: boolean;
  limit: number | null;
  offset: number | null;
  isDescribe: boolean;
}

export interface LiveEligibility {
  allowed: boolean;
  reason: string;
}

const ALLOWLISTED_PATHS = new Set(
  ORACLE_REST_CATALOG.map((entry) => entry.resourcePath)
);

const SENSITIVE_PREVIEW_KEYS = new Set([
  'access_token',
  'accesstoken',
  'refresh_token',
  'refreshtoken',
  'id_token',
  'idtoken',
  'client_secret',
  'clientsecret',
  'code_verifier',
  'codeverifier',
  'password',
  'authorization',
]);

export function getAllowlistedOraclePaths(): string[] {
  return Array.from(ALLOWLISTED_PATHS);
}

export function isAllowlistedOracleResourcePath(resourcePath: string): boolean {
  const trimmed = resourcePath.trim();
  if (!trimmed || trimmed.includes('?') || trimmed.includes('..') || trimmed.includes('#')) {
    return false;
  }
  return ALLOWLISTED_PATHS.has(trimmed);
}

export function ensureGetOnlyMethod(method: string): { ok: boolean; error?: string } {
  if (method.trim().toUpperCase() === 'GET') {
    return { ok: true };
  }
  return {
    ok: false,
    error: `HTTP method "${method}" is blocked. Phase 5.2 allows read-only GET requests only.`,
  };
}

export function filterOracleRestCatalog(
  entries: OracleRestCatalogEntry[],
  options: {
    domain?: 'ALL' | OracleRestDomain;
    module?: 'ALL' | OracleRestModule;
    search?: string;
  }
): OracleRestCatalogEntry[] {
  const q = (options.search ?? '').trim().toLowerCase();
  return entries.filter((entry) => {
    if (options.domain && options.domain !== 'ALL' && entry.domain !== options.domain) {
      return false;
    }
    if (options.module && options.module !== 'ALL' && entry.module !== options.module) {
      return false;
    }
    if (!q) return true;
    return (
      entry.apiName.toLowerCase().includes(q) ||
      entry.module.toLowerCase().includes(q) ||
      entry.resourcePath.toLowerCase().includes(q) ||
      entry.description.toLowerCase().includes(q)
    );
  });
}

export function canUseLiveRestMode(
  isTauri: boolean,
  connection?: FusionConnection | null,
  oauthSummary?: OracleOAuthStatusSummary | null
): LiveEligibility {
  if (!isTauri) {
    return {
      allowed: false,
      reason:
        'Live Oracle REST requests require the Tauri desktop runtime with Windows Credential Manager. Browser Preview runs in Demo Mode only.',
    };
  }
  if (!connection) {
    return {
      allowed: false,
      reason:
        'Select a saved Oracle Fusion environment profile before switching to Live mode.',
    };
  }

  const effectiveStatus = oauthSummary?.status ?? connection.status;
  const hasVerifiedToken = oauthSummary ? oauthSummary.hasToken : false;

  if (
    (effectiveStatus === 'Authenticated' || effectiveStatus === 'Connected') &&
    hasVerifiedToken
  ) {
    return {
      allowed: true,
      reason: `OAuth PKCE session verified for "${connection.environmentName}". Live read-only GET requests are available.`,
    };
  }

  return {
    allowed: false,
    reason: `Live mode is disabled because "${connection.environmentName}" is currently "${effectiveStatus}". Authenticate via OAuth 2.0 PKCE on the Connections screen first.`,
  };
}

export function sanitizePayloadForViewer(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map(sanitizePayloadForViewer);
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_PREVIEW_KEYS.has(key.toLowerCase())) {
        continue;
      }
      out[key] = sanitizePayloadForViewer(val);
    }
    return out;
  }
  return value;
}

export function parseOracleRestResponse(rawPayload: unknown): ParsedRestCollection {
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    if (Array.isArray(rawPayload)) {
      const objectRows = rawPayload.filter(
        (r): r is Record<string, unknown> =>
          Boolean(r) && typeof r === 'object' && !Array.isArray(r)
      );
      return {
        rows: objectRows,
        columns: discoverColumns(objectRows),
        count: objectRows.length,
        totalResults: objectRows.length,
        hasMore: false,
        limit: null,
        offset: null,
        isDescribe: false,
      };
    }
    return {
      rows: [],
      columns: [],
      count: 0,
      totalResults: 0,
      hasMore: false,
      limit: null,
      offset: null,
      isDescribe: false,
    };
  }

  const obj = sanitizePayloadForViewer(rawPayload) as Record<string, unknown>;

  // Handle /describe metadata shape: { Resources: { resourceName: { links: [...] } } }
  if (
    obj.Resources &&
    typeof obj.Resources === 'object' &&
    !Array.isArray(obj.Resources)
  ) {
    const describeRows: Record<string, unknown>[] = Object.entries(
      obj.Resources as Record<string, unknown>
    ).map(([resourceName, meta]) => {
      let href = '';
      if (meta && typeof meta === 'object' && !Array.isArray(meta)) {
        const links = (meta as Record<string, unknown>).links;
        if (Array.isArray(links) && links.length > 0 && typeof links[0] === 'object') {
          href = String((links[0] as Record<string, unknown>).href ?? '');
        }
      }
      return {
        ResourceName: resourceName,
        Href: href,
      };
    });
    return {
      rows: describeRows,
      columns: ['ResourceName', 'Href'],
      count: describeRows.length,
      totalResults: describeRows.length,
      hasMore: false,
      limit: null,
      offset: null,
      isDescribe: true,
    };
  }

  if (Array.isArray(obj.items)) {
    const rows = obj.items
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === 'object' && !Array.isArray(item)
      )
      .map(flattenRowScalars);

    const count =
      typeof obj.count === 'number' ? obj.count : rows.length;
    const totalResults =
      typeof obj.totalResults === 'number' ? obj.totalResults : null;
    const hasMore = Boolean(obj.hasMore);
    const limit = typeof obj.limit === 'number' ? obj.limit : null;
    const offset = typeof obj.offset === 'number' ? obj.offset : null;

    return {
      rows,
      columns: discoverColumns(rows),
      count,
      totalResults,
      hasMore,
      limit,
      offset,
      isDescribe: false,
    };
  }

  // Fallback single-resource object response (omit metadata noise like links/_demoNotice)
  const singleRow = flattenRowScalars(obj);
  const meaningfulKeys = Object.keys(singleRow).filter(
    (k) => k !== 'links' && k !== '_demoNotice'
  );
  if (meaningfulKeys.length === 0) {
    return {
      rows: [],
      columns: [],
      count: 0,
      totalResults: 0,
      hasMore: false,
      limit: null,
      offset: null,
      isDescribe: false,
    };
  }
  const filteredSingle: Record<string, unknown> = {};
  for (const k of meaningfulKeys) {
    filteredSingle[k] = singleRow[k];
  }
  return {
    rows: [filteredSingle],
    columns: meaningfulKeys,
    count: 1,
    totalResults: 1,
    hasMore: false,
    limit: 1,
    offset: 0,
    isDescribe: false,
  };
}

function flattenRowScalars(row: Record<string, unknown>): Record<string, unknown> {
  const flat: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (k === 'links' || SENSITIVE_PREVIEW_KEYS.has(k.toLowerCase())) {
      continue;
    }
    if (v === null || v === undefined) {
      flat[k] = null;
    } else if (typeof v === 'object') {
      flat[k] = Array.isArray(v) ? `[${v.length} items]` : '[Object]';
    } else {
      flat[k] = v;
    }
  }
  return flat;
}

function discoverColumns(rows: Record<string, unknown>[]): string[] {
  const seen = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key);
      }
    }
  }
  return Array.from(seen);
}

export function validateRestQueryRequest(
  request: OracleRestQueryRequest
): { ok: boolean; error?: string } {
  if (!isAllowlistedOracleResourcePath(request.resourcePath)) {
    return {
      ok: false,
      error: `Resource path "${request.resourcePath}" is not in the read-only Oracle REST allowlist.`,
    };
  }
  if (request.limit !== undefined && (request.limit < 1 || request.limit > 100 || !Number.isInteger(request.limit))) {
    return {
      ok: false,
      error: 'Pagination limit must be an integer between 1 and 100.',
    };
  }
  if (request.offset !== undefined && (request.offset < 0 || request.offset > 100_000 || !Number.isInteger(request.offset))) {
    return {
      ok: false,
      error: 'Pagination offset must be an integer between 0 and 100000.',
    };
  }
  if (request.fields !== undefined && request.fields.trim().length > 0) {
    const trimmed = request.fields.trim();
    if (trimmed.length > 256 || trimmed.includes('..') || !/^[A-Za-z0-9_.,]+$/.test(trimmed)) {
      return {
        ok: false,
        error: 'Fields parameter may only contain letters, numbers, underscores, dots, and commas.',
      };
    }
  }
  if (request.q !== undefined && request.q.trim().length > 256) {
    return {
      ok: false,
      error: 'Filter query (q) exceeds 256 character limit.',
    };
  }
  return { ok: true };
}

export function executeDemoOracleRestGet(
  entry: OracleRestCatalogEntry,
  request: OracleRestQueryRequest
): ExplorerQueryExecutionResult {
  const methodCheck = ensureGetOnlyMethod(entry.httpMethod);
  if (!methodCheck.ok) {
    return {
      ok: false,
      mode: 'demo',
      httpStatus: null,
      resourcePath: entry.resourcePath,
      requestPathWithQuery: entry.resourcePath,
      responseBytes: 0,
      durationMs: 0,
      outcomeStatus: 'Blocked',
      message: methodCheck.error || 'Only GET requests are permitted.',
      payloadJson: null,
      error: methodCheck.error,
    };
  }

  const validation = validateRestQueryRequest(request);
  if (!validation.ok) {
    return {
      ok: false,
      mode: 'demo',
      httpStatus: null,
      resourcePath: request.resourcePath,
      requestPathWithQuery: request.resourcePath,
      responseBytes: 0,
      durationMs: 0,
      outcomeStatus: 'Blocked',
      message: validation.error || 'Invalid read-only REST query.',
      payloadJson: null,
      error: validation.error,
    };
  }

  const started = performance.now();
  const payload = buildDemoOracleRestPayload(entry, {
    limit: request.limit ?? entry.defaultLimit,
    offset: request.offset ?? 0,
  });

  const params = new URLSearchParams();
  if (entry.resourcePath.endsWith('/describe')) {
    params.set('metadataMode', request.metadataMode ?? 'list');
  } else {
    params.set('limit', String(request.limit ?? entry.defaultLimit));
    params.set('offset', String(request.offset ?? 0));
    if (request.onlyData) params.set('onlyData', 'true');
    if (request.fields?.trim()) params.set('fields', request.fields.trim());
    if (request.q?.trim()) params.set('q', request.q.trim());
  }

  const serialized = JSON.stringify(payload);
  const durationMs = Math.max(1, Math.round(performance.now() - started));

  return {
    ok: true,
    mode: 'demo',
    httpStatus: 200,
    resourcePath: entry.resourcePath,
    requestPathWithQuery: `${entry.resourcePath}?${params.toString()}`,
    responseBytes: serialized.length,
    durationMs,
    outcomeStatus: 'Demo Sample',
    message: `Returned synthetic Demo Mode fixture for ${entry.apiName} (${entry.resourcePath}).`,
    payloadJson: payload,
  };
}

function getTransport(transport?: PersistenceTransport): {
  isTauri: boolean;
  invokeFn: TauriInvoker;
} {
  return {
    isTauri: transport?.isTauri ?? detectTauriRuntime(),
    invokeFn: transport?.invokeFn ?? invoke,
  };
}

export async function executeLiveOracleRestGet(
  profileId: string,
  request: OracleRestQueryRequest,
  transport?: PersistenceTransport
): Promise<ExplorerQueryExecutionResult> {
  const validation = validateRestQueryRequest(request);
  if (!validation.ok) {
    return {
      ok: false,
      mode: 'live',
      httpStatus: null,
      resourcePath: request.resourcePath,
      requestPathWithQuery: request.resourcePath,
      responseBytes: 0,
      durationMs: 0,
      outcomeStatus: 'Blocked',
      message: validation.error || 'Invalid REST query.',
      payloadJson: null,
      error: validation.error,
    };
  }

  const { isTauri, invokeFn } = getTransport(transport);
  if (!isTauri) {
    const msg =
      'Live Oracle REST requests require the Tauri Windows desktop runtime (unavailable in Browser Preview).';
    return {
      ok: false,
      mode: 'live',
      httpStatus: null,
      resourcePath: request.resourcePath,
      requestPathWithQuery: request.resourcePath,
      responseBytes: 0,
      durationMs: 0,
      outcomeStatus: 'Blocked',
      message: msg,
      payloadJson: null,
      error: msg,
    };
  }

  try {
    const response = await invokeFn<CommandResponse<OracleRestExecuteOutcome>>(
      'oracle_rest_execute_get',
      {
        profileId,
        request: {
          resourcePath: request.resourcePath,
          limit: request.limit ?? null,
          offset: request.offset ?? null,
          onlyData: request.onlyData ?? true,
          fields: request.fields?.trim() || null,
          q: request.q?.trim() || null,
          metadataMode: request.metadataMode ?? null,
        },
      }
    );

    if (!response || typeof response !== 'object') {
      const msg = 'Unexpected empty response from oracle_rest_execute_get.';
      return {
        ok: false,
        mode: 'live',
        httpStatus: null,
        resourcePath: request.resourcePath,
        requestPathWithQuery: request.resourcePath,
        responseBytes: 0,
        durationMs: 0,
        outcomeStatus: 'Error',
        message: msg,
        payloadJson: null,
        error: msg,
      };
    }

    if (!response.ok || !response.data) {
      const msg = response.error || 'Live Oracle REST request failed.';
      return {
        ok: false,
        mode: 'live',
        httpStatus: null,
        resourcePath: request.resourcePath,
        requestPathWithQuery: request.resourcePath,
        responseBytes: 0,
        durationMs: 0,
        outcomeStatus: 'Error',
        message: msg,
        payloadJson: null,
        error: msg,
      };
    }

    if (!assertNoTokenLeakInPayload(response.data)) {
      const msg =
        'Blocked unexpected credential material in Oracle REST IPC response.';
      return {
        ok: false,
        mode: 'live',
        httpStatus: null,
        resourcePath: request.resourcePath,
        requestPathWithQuery: request.resourcePath,
        responseBytes: 0,
        durationMs: 0,
        outcomeStatus: 'Blocked',
        message: msg,
        payloadJson: null,
        error: msg,
      };
    }

    const data = response.data;
    return {
      ok: data.connected,
      mode: 'live',
      httpStatus: data.httpStatus,
      resourcePath: data.resourcePath,
      requestPathWithQuery: data.requestPathWithQuery,
      responseBytes: data.responseBytes,
      durationMs: data.durationMs,
      outcomeStatus: data.outcomeStatus,
      message: data.message,
      payloadJson: data.payloadJson ? sanitizePayloadForViewer(data.payloadJson) : null,
      error: data.connected ? undefined : data.message,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.message.trim()
        ? err.message.trim()
        : 'Failed to invoke oracle_rest_execute_get.';
    return {
      ok: false,
      mode: 'live',
      httpStatus: null,
      resourcePath: request.resourcePath,
      requestPathWithQuery: request.resourcePath,
      responseBytes: 0,
      durationMs: 0,
      outcomeStatus: 'Error',
      message: msg,
      payloadJson: null,
      error: msg,
    };
  }
}

export function buildSafeRestActivityLog(input: {
  module: OracleRestModule;
  resourcePath: string;
  httpMethod: 'GET';
  result: ActivityResult;
  httpStatus: number | null;
  durationMs: number;
  mode: ExplorerExecutionMode;
  rowCount?: number;
}): {
  module: string;
  action: string;
  result: ActivityResult;
  details: string;
} {
  const modeLabel = input.mode === 'live' ? 'Live' : 'Demo';
  const statusLabel = input.httpStatus !== null ? `HTTP ${input.httpStatus}` : input.result;
  const rowsSuffix =
    typeof input.rowCount === 'number' ? `, rows=${input.rowCount}` : '';

  return {
    module: `REST Explorer (${input.module})`,
    action: `${input.httpMethod} ${input.resourcePath} [${modeLabel}]`,
    result: input.result,
    details: `method=${input.httpMethod}, resource=${input.resourcePath}, status=${statusLabel}, duration=${input.durationMs}ms, mode=${modeLabel}${rowsSuffix}`,
  };
}
