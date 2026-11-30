import { invoke } from '@tauri-apps/api/core';
import type { SemanticTone } from '../components/ui/StatusTag';
import type { OracleConnectionLifecycleStatus } from '../types';
import { detectTauriRuntime } from './backendBridge';
import type {
  CommandResponse,
  ConnectionProfileRecord,
  PersistenceTransport,
  TauriInvoker,
} from './persistenceService';

export type OracleReadOnlyProbe = 'fscmDescribe' | 'hcmDescribe';

export interface OracleOAuthStatusSummary {
  profileId: string;
  status: OracleConnectionLifecycleStatus;
  hasToken: boolean;
  hasRefreshToken: boolean;
  tokenExpiresAt: string | null;
  discoveredAuthEndpoint: string | null;
  discoveredTokenEndpoint: string | null;
  discoveredIssuer: string | null;
  discoveredAt: string | null;
  lastCheckedAt: string | null;
  lastProbeEndpoint: string | null;
  lastHttpStatus: number | null;
  lastMessage: string;
  errorDetail: string | null;
}

export interface OracleDiscoveryOutcome {
  profile: ConnectionProfileRecord;
  status: OracleOAuthStatusSummary;
}

export interface OracleConnectionTestOutcome {
  status: OracleOAuthStatusSummary;
  probeEndpoint: string;
  httpStatus: number | null;
  responseBytes: number | null;
}

export interface OracleCommandResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface OracleStatusPresentation {
  label: OracleConnectionLifecycleStatus;
  tone: SemanticTone;
  icon:
    | 'check'
    | 'warn'
    | 'error'
    | 'info'
    | 'lock'
    | 'unlock'
    | 'disconnected'
    | 'blocked';
}

const SENSITIVE_KEY_NAMES = new Set([
  'access_token',
  'accesstoken',
  'refresh_token',
  'refreshtoken',
  'id_token',
  'idtoken',
  'code_verifier',
  'codeverifier',
  'client_secret',
  'clientsecret',
  'authorization',
]);

export function assertNoTokenLeakInPayload(payload: unknown): boolean {
  if (payload === null || payload === undefined) return true;
  if (typeof payload === 'string') {
    const lower = payload.toLowerCase();
    return (
      !lower.includes('bearer ') &&
      !lower.includes('access_token=') &&
      !lower.includes('refresh_token=')
    );
  }
  if (Array.isArray(payload)) {
    return payload.every(assertNoTokenLeakInPayload);
  }
  if (typeof payload === 'object') {
    for (const [k, v] of Object.entries(payload as Record<string, unknown>)) {
      if (SENSITIVE_KEY_NAMES.has(k.toLowerCase())) {
        return false;
      }
      if (!assertNoTokenLeakInPayload(v)) {
        return false;
      }
    }
  }
  return true;
}

export function getOracleStatusPresentation(
  status: OracleConnectionLifecycleStatus
): OracleStatusPresentation {
  switch (status) {
    case 'Connected':
      return { label: 'Connected', tone: 'success', icon: 'check' };
    case 'Authenticated':
      return { label: 'Authenticated', tone: 'info', icon: 'lock' };
    case 'Ready to Authenticate':
      return { label: 'Ready to Authenticate', tone: 'info', icon: 'info' };
    case 'Authenticating':
      return { label: 'Authenticating', tone: 'info', icon: 'info' };
    case 'Not Configured':
      return { label: 'Not Configured', tone: 'neutral', icon: 'info' };
    case 'Configuration Invalid':
      return { label: 'Configuration Invalid', tone: 'warning', icon: 'warn' };
    case 'OAuth Discovery Failed':
      return { label: 'OAuth Discovery Failed', tone: 'danger', icon: 'error' };
    case 'Authentication Expired':
      return { label: 'Authentication Expired', tone: 'warning', icon: 'warn' };
    case 'Access Denied':
      return { label: 'Access Denied', tone: 'danger', icon: 'blocked' };
    case 'Disconnected':
      return { label: 'Disconnected', tone: 'neutral', icon: 'disconnected' };
    case 'Error':
    default:
      return { label: 'Error', tone: 'danger', icon: 'error' };
  }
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

function normalizeError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  if (typeof err === 'string' && err.trim()) {
    return err.trim();
  }
  return fallback;
}

async function invokeOracleCommand<T>(
  command: string,
  args: Record<string, unknown>,
  transport?: PersistenceTransport
): Promise<OracleCommandResult<T>> {
  const { isTauri, invokeFn } = getTransport(transport);
  if (!isTauri) {
    return {
      ok: false,
      error:
        'Live Oracle OAuth PKCE authentication and REST connectivity require the Tauri Windows desktop runtime (unavailable in Browser Preview).',
    };
  }

  try {
    const response = await invokeFn<CommandResponse<T>>(command, args);
    if (!response || typeof response !== 'object') {
      return {
        ok: false,
        error: `Unexpected empty response from desktop command "${command}".`,
      };
    }
    if (!response.ok || response.data === null || response.data === undefined) {
      return {
        ok: false,
        error: response.error || `Desktop command "${command}" failed.`,
      };
    }
    if (!assertNoTokenLeakInPayload(response.data)) {
      return {
        ok: false,
        error: 'Blocked unexpected credential material in desktop response.',
      };
    }
    return {
      ok: true,
      data: response.data,
    };
  } catch (err) {
    return {
      ok: false,
      error: normalizeError(err, `Failed to execute desktop command "${command}".`),
    };
  }
}

export async function discoverOracleOAuth(
  profileId: string,
  transport?: PersistenceTransport
): Promise<OracleCommandResult<OracleDiscoveryOutcome>> {
  return invokeOracleCommand<OracleDiscoveryOutcome>(
    'oracle_oauth_discover',
    { profileId },
    transport
  );
}

export async function startOracleOAuth(
  profileId: string,
  transport?: PersistenceTransport
): Promise<OracleCommandResult<OracleOAuthStatusSummary>> {
  return invokeOracleCommand<OracleOAuthStatusSummary>(
    'oracle_oauth_start',
    { profileId },
    transport
  );
}

export async function getOracleOAuthStatus(
  profileId: string,
  transport?: PersistenceTransport
): Promise<OracleCommandResult<OracleOAuthStatusSummary>> {
  return invokeOracleCommand<OracleOAuthStatusSummary>(
    'oracle_oauth_status',
    { profileId },
    transport
  );
}

export async function disconnectOracleOAuth(
  profileId: string,
  transport?: PersistenceTransport
): Promise<OracleCommandResult<OracleOAuthStatusSummary>> {
  return invokeOracleCommand<OracleOAuthStatusSummary>(
    'oracle_oauth_disconnect',
    { profileId },
    transport
  );
}

export async function testOracleConnection(
  profileId: string,
  probe?: OracleReadOnlyProbe,
  transport?: PersistenceTransport
): Promise<OracleCommandResult<OracleConnectionTestOutcome>> {
  return invokeOracleCommand<OracleConnectionTestOutcome>(
    'oracle_connection_test',
    { profileId, probe: probe ?? null },
    transport
  );
}
