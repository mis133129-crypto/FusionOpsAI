import { invoke } from '@tauri-apps/api/core';
import {
  ActivityLogEntry,
  ActivityResult,
  AuthMethod,
  FusionConnection,
} from '../types';
import { detectTauriRuntime } from './backendBridge';

export interface CommandResponse<T> {
  ok: boolean;
  data: T | null;
  error: string | null;
}

export interface DbInitResult {
  initialized: boolean;
  schemaVersion: number;
  databaseName: string;
}

export interface AppSettingRecord {
  id: number;
  settingKey: string;
  settingValue: string;
  updatedAt: string;
}

export interface ConnectionProfileRecord {
  id: string;
  profileName: string;
  environmentName: string;
  baseUrl: string;
  authType: string;
  identityDomain: string;
  oauthClientId?: string;
  oauthRedirectUri?: string;
  oauthScope?: string;
  discoveredAuthEndpoint?: string;
  discoveredTokenEndpoint?: string;
  discoveredIssuer?: string;
  discoveredAt?: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SaveConnectionProfileInput {
  id: string;
  profileName: string;
  environmentName: string;
  baseUrl: string;
  authType: string;
  identityDomain: string;
  oauthClientId?: string;
  oauthRedirectUri?: string;
  oauthScope?: string;
  isDefault: boolean;
}

export interface ActivityLogRecord {
  id: number;
  actionType: string;
  moduleName: string;
  description: string;
  status: string;
  createdAt: string;
}

export interface AddActivityLogInput {
  actionType: string;
  moduleName: string;
  description: string;
  status: ActivityResult;
}

export type PersistenceChannel = 'sqlite' | 'browser-fallback';

export interface PersistenceResult<T> {
  ok: boolean;
  mode: PersistenceChannel;
  data?: T;
  error?: string;
}

export type TauriInvoker = <T>(
  cmd: string,
  args?: Record<string, unknown>
) => Promise<T>;

export interface PersistenceTransport {
  invokeFn?: TauriInvoker;
  isTauri?: boolean;
}

const FORBIDDEN_SECRET_PATTERNS = [
  'password',
  'passwd',
  'secret',
  'client_secret',
  'access_token',
  'refresh_token',
  'id_token',
  'private_key',
  'api_key',
  'apikey',
  'bearer ',
  '-----begin ',
  'authorization:',
];

export function containsForbiddenSecret(value: string): boolean {
  const lower = value.toLowerCase();
  return FORBIDDEN_SECRET_PATTERNS.some((pattern) => lower.includes(pattern));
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

async function invokeTypedCommand<T>(
  invokeFn: TauriInvoker,
  command: string,
  args?: Record<string, unknown>
): Promise<PersistenceResult<T>> {
  try {
    const response = await invokeFn<CommandResponse<T>>(command, args);
    if (!response || typeof response !== 'object') {
      return {
        ok: false,
        mode: 'sqlite',
        error: `Unexpected empty response from desktop command "${command}".`,
      };
    }
    if (!response.ok || response.data === null || response.data === undefined) {
      return {
        ok: false,
        mode: 'sqlite',
        error: response.error || `Desktop command "${command}" failed.`,
      };
    }
    return {
      ok: true,
      mode: 'sqlite',
      data: response.data,
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'sqlite',
      error: normalizeError(err, `Failed to execute desktop command "${command}".`),
    };
  }
}

export async function initializeDatabase(
  transport?: PersistenceTransport
): Promise<PersistenceResult<DbInitResult>> {
  const { isTauri, invokeFn } = getTransport(transport);
  if (!isTauri) {
    return {
      ok: true,
      mode: 'browser-fallback',
      data: {
        initialized: false,
        schemaVersion: 0,
        databaseName: 'browser-preview',
      },
    };
  }
  return invokeTypedCommand<DbInitResult>(invokeFn, 'db_initialize');
}

export async function getAllSettings(
  transport?: PersistenceTransport
): Promise<PersistenceResult<AppSettingRecord[]>> {
  const { isTauri, invokeFn } = getTransport(transport);
  if (!isTauri) {
    return {
      ok: true,
      mode: 'browser-fallback',
      data: [],
    };
  }
  return invokeTypedCommand<AppSettingRecord[]>(invokeFn, 'settings_get_all');
}

export async function saveSetting(
  settingKey: string,
  settingValue: string,
  transport?: PersistenceTransport
): Promise<PersistenceResult<AppSettingRecord>> {
  const cleanKey = settingKey.trim();
  if (!cleanKey || cleanKey.length > 100) {
    return {
      ok: false,
      mode: getTransport(transport).isTauri ? 'sqlite' : 'browser-fallback',
      error: 'Setting key must be between 1 and 100 characters.',
    };
  }
  if (containsForbiddenSecret(cleanKey) || containsForbiddenSecret(settingValue)) {
    return {
      ok: false,
      mode: getTransport(transport).isTauri ? 'sqlite' : 'browser-fallback',
      error: 'Credentials, secrets, and tokens cannot be saved to local settings.',
    };
  }

  const { isTauri, invokeFn } = getTransport(transport);
  if (!isTauri) {
    return {
      ok: true,
      mode: 'browser-fallback',
      data: {
        id: 0,
        settingKey: cleanKey,
        settingValue,
        updatedAt: new Date().toISOString(),
      },
    };
  }

  return invokeTypedCommand<AppSettingRecord>(invokeFn, 'settings_save', {
    settingKey: cleanKey,
    settingValue,
  });
}

export async function listConnectionProfiles(
  transport?: PersistenceTransport
): Promise<PersistenceResult<ConnectionProfileRecord[]>> {
  const { isTauri, invokeFn } = getTransport(transport);
  if (!isTauri) {
    return {
      ok: true,
      mode: 'browser-fallback',
      data: [],
    };
  }
  return invokeTypedCommand<ConnectionProfileRecord[]>(
    invokeFn,
    'connection_profiles_list'
  );
}

export async function saveConnectionProfile(
  input: SaveConnectionProfileInput,
  transport?: PersistenceTransport
): Promise<PersistenceResult<ConnectionProfileRecord>> {
  const { isTauri, invokeFn } = getTransport(transport);
  const channel: PersistenceChannel = isTauri ? 'sqlite' : 'browser-fallback';

  const trimmedId = input.id.trim();
  const trimmedName = input.profileName.trim();
  const trimmedEnv = input.environmentName.trim();
  const trimmedUrl = input.baseUrl.trim().replace(/\/+$/, '');
  const trimmedDomain = input.identityDomain.trim().replace(/\/+$/, '');
  const trimmedAuth = input.authType.trim();
  const trimmedClientId = (input.oauthClientId ?? '').trim();
  const trimmedRedirectUri =
    (input.oauthRedirectUri ?? '').trim() ||
    'http://127.0.0.1:48920/oauth/callback';
  const trimmedScope = (input.oauthScope ?? '').trim();

  if (!trimmedId || !trimmedName || !trimmedEnv || !trimmedDomain) {
    return {
      ok: false,
      mode: channel,
      error: 'Connection profile ID, name, tier, and identity domain are required.',
    };
  }
  if (!trimmedUrl.startsWith('https://')) {
    return {
      ok: false,
      mode: channel,
      error: 'Connection profile Base URL must use HTTPS.',
    };
  }
  if (
    containsForbiddenSecret(trimmedName) ||
    containsForbiddenSecret(trimmedUrl) ||
    containsForbiddenSecret(trimmedDomain) ||
    containsForbiddenSecret(trimmedClientId) ||
    containsForbiddenSecret(trimmedRedirectUri) ||
    containsForbiddenSecret(trimmedScope)
  ) {
    return {
      ok: false,
      mode: channel,
      error: 'Connection profiles must not contain passwords, tokens, or secrets.',
    };
  }

  const payload: SaveConnectionProfileInput = {
    id: trimmedId,
    profileName: trimmedName,
    environmentName: trimmedEnv,
    baseUrl: trimmedUrl,
    authType: trimmedAuth,
    identityDomain: trimmedDomain,
    oauthClientId: trimmedClientId,
    oauthRedirectUri: trimmedRedirectUri,
    oauthScope: trimmedScope,
    isDefault: Boolean(input.isDefault),
  };

  if (!isTauri) {
    const now = new Date().toISOString();
    return {
      ok: true,
      mode: 'browser-fallback',
      data: {
        ...payload,
        discoveredAuthEndpoint: '',
        discoveredTokenEndpoint: '',
        discoveredIssuer: '',
        discoveredAt: '',
        createdAt: now,
        updatedAt: now,
      },
    };
  }

  return invokeTypedCommand<ConnectionProfileRecord>(
    invokeFn,
    'connection_profile_save',
    { profile: payload }
  );
}

export async function deleteConnectionProfile(
  id: string,
  transport?: PersistenceTransport
): Promise<PersistenceResult<boolean>> {
  const trimmedId = id.trim();
  const { isTauri, invokeFn } = getTransport(transport);
  if (!trimmedId) {
    return {
      ok: false,
      mode: isTauri ? 'sqlite' : 'browser-fallback',
      error: 'Connection profile ID is required for deletion.',
    };
  }

  if (!isTauri) {
    return {
      ok: true,
      mode: 'browser-fallback',
      data: true,
    };
  }

  return invokeTypedCommand<boolean>(invokeFn, 'connection_profile_delete', {
    id: trimmedId,
  });
}

export async function listActivityLogs(
  limit = 200,
  transport?: PersistenceTransport
): Promise<PersistenceResult<ActivityLogRecord[]>> {
  const { isTauri, invokeFn } = getTransport(transport);
  if (!isTauri) {
    return {
      ok: true,
      mode: 'browser-fallback',
      data: [],
    };
  }
  return invokeTypedCommand<ActivityLogRecord[]>(invokeFn, 'activity_logs_list', {
    limit,
  });
}

export async function addActivityLogRecord(
  entry: AddActivityLogInput,
  transport?: PersistenceTransport
): Promise<PersistenceResult<ActivityLogRecord>> {
  const { isTauri, invokeFn } = getTransport(transport);
  const channel: PersistenceChannel = isTauri ? 'sqlite' : 'browser-fallback';

  const cleanAction = entry.actionType.trim();
  const cleanModule = entry.moduleName.trim();
  const cleanDesc = entry.description.trim();

  if (!cleanAction || !cleanModule || !cleanDesc) {
    return {
      ok: false,
      mode: channel,
      error: 'Activity log action, module, and description are required.',
    };
  }
  if (containsForbiddenSecret(cleanAction) || containsForbiddenSecret(cleanDesc)) {
    return {
      ok: false,
      mode: channel,
      error: 'Activity logs must not include passwords, tokens, or private keys.',
    };
  }

  const payload: AddActivityLogInput = {
    actionType: cleanAction,
    moduleName: cleanModule,
    description: cleanDesc,
    status: entry.status,
  };

  if (!isTauri) {
    return {
      ok: true,
      mode: 'browser-fallback',
      data: {
        id: Date.now(),
        ...payload,
        createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
      },
    };
  }

  return invokeTypedCommand<ActivityLogRecord>(invokeFn, 'activity_log_add', {
    entry: payload,
  });
}

const VALID_ENV_TYPES: FusionConnection['environmentType'][] = [
  'Sandbox',
  'DEV',
  'TEST',
  'PROD',
];

const VALID_AUTH_METHODS: AuthMethod[] = [
  'OAuth 2.0 Authorization Code + PKCE',
  'OAuth 2.0 Client Credentials (Future)',
];

export function mapProfileRecordToConnection(
  record: ConnectionProfileRecord
): FusionConnection {
  const envType = VALID_ENV_TYPES.includes(
    record.environmentName as FusionConnection['environmentType']
  )
    ? (record.environmentName as FusionConnection['environmentType'])
    : 'Sandbox';

  const authMethod = VALID_AUTH_METHODS.includes(record.authType as AuthMethod)
    ? (record.authType as AuthMethod)
    : 'OAuth 2.0 Authorization Code + PKCE';

  const hasDiscovery =
    Boolean(record.discoveredAuthEndpoint?.trim()) &&
    Boolean(record.discoveredTokenEndpoint?.trim());
  const hasOAuthClient =
    Boolean(record.oauthClientId?.trim()) && Boolean(record.oauthScope?.trim());

  return {
    id: record.id,
    environmentName: record.profileName,
    environmentType: envType,
    fusionBaseUrl: record.baseUrl,
    identityDomain: record.identityDomain,
    authMethod,
    status: hasDiscovery && hasOAuthClient ? 'Ready to Authenticate' : 'Disconnected',
    lastTestedAt: null,
    lastTestMessage: record.isDefault
      ? 'Default profile loaded from local SQLite.'
      : 'Loaded from local SQLite.',
    pkceRedirectUri:
      record.oauthRedirectUri?.trim() || 'http://127.0.0.1:48920/oauth/callback',
    oauthClientId: record.oauthClientId ?? '',
    oauthScope: record.oauthScope ?? '',
    discoveredAuthEndpoint: record.discoveredAuthEndpoint ?? '',
    discoveredTokenEndpoint: record.discoveredTokenEndpoint ?? '',
    discoveredIssuer: record.discoveredIssuer ?? '',
    discoveredAt: record.discoveredAt ?? '',
  };
}

export function mapConnectionToProfileInput(
  conn: FusionConnection,
  isDefault = false
): SaveConnectionProfileInput {
  return {
    id: conn.id,
    profileName: conn.environmentName,
    environmentName: conn.environmentType,
    baseUrl: conn.fusionBaseUrl,
    authType: conn.authMethod,
    identityDomain: conn.identityDomain,
    oauthClientId: conn.oauthClientId ?? '',
    oauthRedirectUri:
      conn.pkceRedirectUri || 'http://127.0.0.1:48920/oauth/callback',
    oauthScope: conn.oauthScope ?? '',
    isDefault,
  };
}

const VALID_ACTIVITY_RESULTS: ActivityResult[] = [
  'Success',
  'Blocked',
  'Info',
  'Warning',
];

export function mapActivityRecordToEntry(
  record: ActivityLogRecord
): ActivityLogEntry {
  const result = VALID_ACTIVITY_RESULTS.includes(record.status as ActivityResult)
    ? (record.status as ActivityResult)
    : 'Info';

  return {
    id: `sqlite-log-${record.id}`,
    timestamp: record.createdAt,
    module: record.moduleName,
    action: record.actionType,
    user: 'Local Operator',
    result,
    details: record.description,
  };
}

export const INITIAL_SEED_SETTING_KEY = 'initial_seed_v1';

export interface WorkspaceBootstrapResult {
  ok: boolean;
  error?: string;
  warning?: string;
  settingsMap?: Record<string, string>;
  connections?: FusionConnection[];
  activityLogs?: ActivityLogEntry[];
}

export interface ConnectionMutationResult {
  ok: boolean;
  error?: string;
  connections?: FusionConnection[];
}

export async function bootstrapWorkspaceFromSqlite(
  seedConnections: FusionConnection[],
  transport?: PersistenceTransport
): Promise<WorkspaceBootstrapResult> {
  const initRes = await initializeDatabase(transport);
  if (!initRes.ok) {
    return {
      ok: false,
      error: initRes.error || 'Failed to initialize local SQLite database.',
    };
  }

  const [settingsRes, profilesRes, logsRes] = await Promise.all([
    getAllSettings(transport),
    listConnectionProfiles(transport),
    listActivityLogs(200, transport),
  ]);

  if (!profilesRes.ok || !profilesRes.data) {
    return {
      ok: false,
      error:
        profilesRes.error ||
        'Failed to load connection profiles from local SQLite.',
    };
  }

  const warning =
    !settingsRes.ok || !logsRes.ok
      ? settingsRes.error ||
        logsRes.error ||
        'Some workspace records failed to load from local SQLite.'
      : undefined;

  const settingsMap: Record<string, string> = {};
  for (const rec of settingsRes.data ?? []) {
    settingsMap[rec.settingKey] = rec.settingValue;
  }

  const existingProfiles = profilesRes.data;
  const existingLogs = logsRes.data ?? [];
  const alreadySeeded = settingsMap[INITIAL_SEED_SETTING_KEY] === 'true';

  // Only seed demo connections on a completely fresh database; never overwrite existing profiles.
  if (
    !alreadySeeded &&
    existingProfiles.length === 0 &&
    existingLogs.length === 0
  ) {
    for (let i = 0; i < seedConnections.length; i += 1) {
      const seedRes = await saveConnectionProfile(
        mapConnectionToProfileInput(seedConnections[i], i === 0),
        transport
      );
      if (!seedRes.ok) {
        return {
          ok: false,
          error:
            seedRes.error ||
            'Failed to seed initial connection profile in local SQLite.',
        };
      }
    }

    const logSeedRes = await addActivityLogRecord(
      {
        moduleName: 'System',
        actionType: 'Application Initialized',
        status: 'Info',
        description:
          'Local SQLite database initialized in application data directory (Demo Data Mode).',
      },
      transport
    );
    if (!logSeedRes.ok) {
      return {
        ok: false,
        error:
          logSeedRes.error ||
          'Failed to write initial activity log to local SQLite.',
      };
    }

    const flagRes = await saveSetting(
      INITIAL_SEED_SETTING_KEY,
      'true',
      transport
    );
    if (!flagRes.ok) {
      return {
        ok: false,
        error:
          flagRes.error ||
          'Failed to record initial database seed marker in local SQLite.',
      };
    }
    settingsMap[INITIAL_SEED_SETTING_KEY] = 'true';

    const [seededProfilesRes, seededLogsRes] = await Promise.all([
      listConnectionProfiles(transport),
      listActivityLogs(200, transport),
    ]);

    if (!seededProfilesRes.ok || !seededProfilesRes.data) {
      return {
        ok: false,
        error:
          seededProfilesRes.error ||
          'Failed to reload seeded connection profiles from local SQLite.',
      };
    }

    return {
      ok: true,
      warning,
      settingsMap,
      connections: seededProfilesRes.data.map(mapProfileRecordToConnection),
      activityLogs: (seededLogsRes.data ?? []).map(mapActivityRecordToEntry),
    };
  }

  return {
    ok: true,
    warning,
    settingsMap,
    connections: existingProfiles.map(mapProfileRecordToConnection),
    activityLogs: existingLogs.map(mapActivityRecordToEntry),
  };
}

export async function saveAndReloadConnectionProfile(
  conn: FusionConnection,
  isDefault = false,
  transport?: PersistenceTransport
): Promise<ConnectionMutationResult> {
  const saveRes = await saveConnectionProfile(
    mapConnectionToProfileInput(conn, isDefault),
    transport
  );
  if (!saveRes.ok || !saveRes.data) {
    return {
      ok: false,
      error:
        saveRes.error || 'Failed to save connection profile to local SQLite.',
    };
  }

  const listRes = await listConnectionProfiles(transport);
  if (!listRes.ok || !listRes.data) {
    return {
      ok: false,
      error:
        listRes.error ||
        'Connection profile write returned, but reloading profiles from local SQLite failed.',
    };
  }

  return {
    ok: true,
    connections: listRes.data.map(mapProfileRecordToConnection),
  };
}

export async function deleteAndReloadConnectionProfile(
  id: string,
  transport?: PersistenceTransport
): Promise<ConnectionMutationResult> {
  const delRes = await deleteConnectionProfile(id, transport);
  if (!delRes.ok) {
    return {
      ok: false,
      error:
        delRes.error ||
        'Failed to delete connection profile from local SQLite.',
    };
  }

  const listRes = await listConnectionProfiles(transport);
  if (!listRes.ok || !listRes.data) {
    return {
      ok: false,
      error:
        listRes.error ||
        'Connection profile deleted, but reloading profiles from local SQLite failed.',
    };
  }

  return {
    ok: true,
    connections: listRes.data.map(mapProfileRecordToConnection),
  };
}

