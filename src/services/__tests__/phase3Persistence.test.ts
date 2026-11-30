import assert from 'node:assert/strict';
import test from 'node:test';
import { detectTauriRuntime, getRuntimeStatus } from '../backendBridge';
import { DEMO_CONNECTIONS } from '../../data/mockData';
import {
  addActivityLogRecord,
  bootstrapWorkspaceFromSqlite,
  CommandResponse,
  ConnectionProfileRecord,
  deleteAndReloadConnectionProfile,
  deleteConnectionProfile,
  getAllSettings,
  initializeDatabase,
  listActivityLogs,
  listConnectionProfiles,
  mapActivityRecordToEntry,
  mapConnectionToProfileInput,
  mapProfileRecordToConnection,
  saveAndReloadConnectionProfile,
  saveConnectionProfile,
  saveSetting,
  TauriInvoker,
} from '../persistenceService';
import { FusionConnection } from '../../types';

test('Phase 3: Browser preview fallback never calls Tauri IPC and keeps SQLite unmounted', async () => {
  let invokeCalled = false;
  const mockInvoke: TauriInvoker = async () => {
    invokeCalled = true;
    throw new Error('Should not be called outside Tauri');
  };

  const transport = { isTauri: false, invokeFn: mockInvoke };

  const initRes = await initializeDatabase(transport);
  assert.equal(initRes.ok, true);
  assert.equal(initRes.mode, 'browser-fallback');
  assert.equal(initRes.data?.initialized, false);

  const settingsRes = await getAllSettings(transport);
  assert.equal(settingsRes.ok, true);
  assert.equal(settingsRes.mode, 'browser-fallback');
  assert.deepEqual(settingsRes.data, []);

  const saveSetRes = await saveSetting('theme', 'dark', transport);
  assert.equal(saveSetRes.ok, true);
  assert.equal(saveSetRes.mode, 'browser-fallback');

  const listConnRes = await listConnectionProfiles(transport);
  assert.equal(listConnRes.ok, true);
  assert.equal(listConnRes.mode, 'browser-fallback');

  const logsRes = await listActivityLogs(50, transport);
  assert.equal(logsRes.ok, true);
  assert.equal(logsRes.mode, 'browser-fallback');

  assert.equal(invokeCalled, false);
  assert.equal(getRuntimeStatus({ sqliteStoreReady: true }).sqliteStoreReady, false);
});

test('Phase 3: Tauri IPC lifecycle for db_initialize, settings, connection profiles, and activity logs', async () => {
  const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];

  const mockInvoke: TauriInvoker = async <T,>(
    cmd: string,
    args?: Record<string, unknown>
  ): Promise<T> => {
    calls.push({ cmd, args });

    switch (cmd) {
      case 'db_initialize':
        return {
          ok: true,
          data: { initialized: true, schemaVersion: 1, databaseName: 'fusionops.db' },
          error: null,
        } satisfies CommandResponse<unknown> as T;

      case 'settings_save':
        return {
          ok: true,
          data: {
            id: 1,
            settingKey: String(args?.settingKey ?? ''),
            settingValue: String(args?.settingValue ?? ''),
            updatedAt: '2026-11-30T04:00:00Z',
          },
          error: null,
        } satisfies CommandResponse<unknown> as T;

      case 'settings_get_all':
        return {
          ok: true,
          data: [
            {
              id: 1,
              settingKey: 'theme',
              settingValue: 'light',
              updatedAt: '2026-11-30T04:00:00Z',
            },
          ],
          error: null,
        } satisfies CommandResponse<unknown> as T;

      case 'connection_profile_save': {
        const profile = (args?.profile ?? {}) as Record<string, unknown>;
        return {
          ok: true,
          data: {
            id: String(profile.id),
            profileName: String(profile.profileName),
            environmentName: String(profile.environmentName),
            baseUrl: String(profile.baseUrl),
            authType: String(profile.authType),
            identityDomain: String(profile.identityDomain),
            isDefault: Boolean(profile.isDefault),
            createdAt: '2026-11-30T04:00:00Z',
            updatedAt: '2026-11-30T04:00:00Z',
          },
          error: null,
        } satisfies CommandResponse<unknown> as T;
      }

      case 'connection_profiles_list':
        return {
          ok: true,
          data: [
            {
              id: 'conn-uat3',
              profileName: 'Fusion UAT3',
              environmentName: 'TEST',
              baseUrl: 'https://uat3.fa.ocs.oraclecloud.com',
              authType: 'OAuth 2.0 Authorization Code + PKCE',
              identityDomain: 'idcs-uat3.identity.oraclecloud.com',
              isDefault: true,
              createdAt: '2026-11-30T04:00:00Z',
              updatedAt: '2026-11-30T04:00:00Z',
            },
          ],
          error: null,
        } satisfies CommandResponse<unknown> as T;

      case 'connection_profile_delete':
        return {
          ok: true,
          data: true,
          error: null,
        } satisfies CommandResponse<unknown> as T;

      case 'activity_log_add': {
        const entry = (args?.entry ?? {}) as Record<string, unknown>;
        return {
          ok: true,
          data: {
            id: 42,
            actionType: String(entry.actionType),
            moduleName: String(entry.moduleName),
            description: String(entry.description),
            status: String(entry.status),
            createdAt: '2026-11-30 04:05:00',
          },
          error: null,
        } satisfies CommandResponse<unknown> as T;
      }

      case 'activity_logs_list':
        return {
          ok: true,
          data: [
            {
              id: 42,
              actionType: 'Added Environment Profile',
              moduleName: 'Connections',
              description: 'Created "Fusion UAT3" (Disconnected).',
              status: 'Info',
              createdAt: '2026-11-30 04:05:00',
            },
          ],
          error: null,
        } satisfies CommandResponse<unknown> as T;

      default:
        throw new Error(`Unexpected command ${cmd}`);
    }
  };

  const transport = { isTauri: true, invokeFn: mockInvoke };

  const initRes = await initializeDatabase(transport);
  assert.equal(initRes.ok, true);
  assert.equal(initRes.mode, 'sqlite');
  assert.equal(initRes.data?.databaseName, 'fusionops.db');

  const saveSet = await saveSetting('theme', 'light', transport);
  assert.equal(saveSet.ok, true);
  assert.equal(saveSet.data?.settingValue, 'light');

  const allSet = await getAllSettings(transport);
  assert.equal(allSet.ok, true);
  assert.equal(allSet.data?.[0].settingKey, 'theme');

  const conn: FusionConnection = {
    id: 'conn-uat3',
    environmentName: 'Fusion UAT3',
    environmentType: 'TEST',
    fusionBaseUrl: 'https://uat3.fa.ocs.oraclecloud.com/',
    identityDomain: 'idcs-uat3.identity.oraclecloud.com',
    authMethod: 'OAuth 2.0 Authorization Code + PKCE',
    status: 'Disconnected',
    lastTestedAt: null,
    lastTestMessage: null,
    pkceRedirectUri: 'http://127.0.0.1:48920/oauth/callback',
  };

  const savedConn = await saveConnectionProfile(
    mapConnectionToProfileInput(conn, true),
    transport
  );
  assert.equal(savedConn.ok, true);
  assert.equal(savedConn.data?.baseUrl, 'https://uat3.fa.ocs.oraclecloud.com');

  const listed = await listConnectionProfiles(transport);
  assert.equal(listed.ok, true);
  const mappedConn = mapProfileRecordToConnection(listed.data![0]);
  assert.equal(mappedConn.status, 'Disconnected');
  assert.equal(mappedConn.environmentName, 'Fusion UAT3');

  const deleted = await deleteConnectionProfile('conn-uat3', transport);
  assert.equal(deleted.ok, true);
  assert.equal(deleted.data, true);

  const addedLog = await addActivityLogRecord(
    {
      moduleName: 'Connections',
      actionType: 'Added Environment Profile',
      description: 'Created "Fusion UAT3" (Disconnected).',
      status: 'Info',
    },
    transport
  );
  assert.equal(addedLog.ok, true);

  const logs = await listActivityLogs(50, transport);
  assert.equal(logs.ok, true);
  const mappedLog = mapActivityRecordToEntry(logs.data![0]);
  assert.equal(mappedLog.module, 'Connections');
  assert.equal(mappedLog.result, 'Info');
  assert.equal(calls.length, 8);
});

test('Phase 3: Credential and invalid input checks reject before IPC', async () => {
  let invokeCalled = false;
  const mockInvoke: TauriInvoker = async () => {
    invokeCalled = true;
    throw new Error('Should not reach IPC on invalid/secret inputs');
  };
  const transport = { isTauri: true, invokeFn: mockInvoke };

  const secretKeyRes = await saveSetting('oracle_password', 'secret123', transport);
  assert.equal(secretKeyRes.ok, false);

  const secretValRes = await saveSetting('notes', 'access_token=abc', transport);
  assert.equal(secretValRes.ok, false);

  const emptyKeyRes = await saveSetting('   ', 'dark', transport);
  assert.equal(emptyKeyRes.ok, false);

  const insecureConnRes = await saveConnectionProfile(
    {
      id: 'conn-bad',
      profileName: 'Bad Env',
      environmentName: 'DEV',
      baseUrl: 'http://insecure.example.com',
      authType: 'OAuth 2.0 Authorization Code + PKCE',
      identityDomain: 'idcs.example.com',
      isDefault: false,
    },
    transport
  );
  assert.equal(insecureConnRes.ok, false);

  const secretLogRes = await addActivityLogRecord(
    {
      moduleName: 'Auth',
      actionType: 'Token Check',
      description: 'refresh_token=xyz123',
      status: 'Warning',
    },
    transport
  );
  assert.equal(secretLogRes.ok, false);
  assert.equal(invokeCalled, false);
});

test('Phase 3: Database failure handling reports errors honestly without pretending success', async () => {
  const failingInvoke: TauriInvoker = async <T,>(cmd: string): Promise<T> => {
    if (cmd === 'db_initialize') {
      return {
        ok: false,
        data: null,
        error: 'Unable to open local SQLite database.',
      } satisfies CommandResponse<unknown> as T;
    }
    throw new Error('IPC transport error');
  };

  const transport = { isTauri: true, invokeFn: failingInvoke };

  const initRes = await initializeDatabase(transport);
  assert.equal(initRes.ok, false);
  assert.equal(initRes.mode, 'sqlite');
  assert.equal(initRes.error, 'Unable to open local SQLite database.');

  const saveRes = await saveSetting('theme', 'dark', transport);
  assert.equal(saveRes.ok, false);
  assert.equal(saveRes.mode, 'sqlite');
  assert.equal(saveRes.error, 'IPC transport error');
});

test('Phase 3.1: Connection profile lifecycle persists across restarts, multiple saves, deletes, and failed writes', async () => {
  // Stateful simulated SQLite backend persisting across simulated app restarts
  const sqliteSettings = new Map<string, string>();
  const sqliteProfiles = new Map<string, ConnectionProfileRecord>();
  const sqliteLogs: Array<{
    id: number;
    actionType: string;
    moduleName: string;
    description: string;
    status: string;
    createdAt: string;
  }> = [];
  let failNextProfileWrite = false;
  let nextLogId = 1;

  const createSessionInvoke = (): TauriInvoker => {
    return async <T,>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
      switch (cmd) {
        case 'db_initialize':
          return {
            ok: true,
            data: { initialized: true, schemaVersion: 1, databaseName: 'fusionops.db' },
            error: null,
          } satisfies CommandResponse<unknown> as T;

        case 'settings_get_all':
          return {
            ok: true,
            data: Array.from(sqliteSettings.entries()).map(([k, v], idx) => ({
              id: idx + 1,
              settingKey: k,
              settingValue: v,
              updatedAt: '2026-11-30T05:00:00Z',
            })),
            error: null,
          } satisfies CommandResponse<unknown> as T;

        case 'settings_save': {
          const k = String(args?.settingKey ?? '');
          const v = String(args?.settingValue ?? '');
          sqliteSettings.set(k, v);
          return {
            ok: true,
            data: {
              id: 1,
              settingKey: k,
              settingValue: v,
              updatedAt: '2026-11-30T05:00:00Z',
            },
            error: null,
          } satisfies CommandResponse<unknown> as T;
        }

        case 'connection_profile_save': {
          if (failNextProfileWrite) {
            failNextProfileWrite = false;
            return {
              ok: false,
              data: null,
              error: 'Simulated SQLite disk write failure.',
            } satisfies CommandResponse<unknown> as T;
          }
          const profile = (args?.profile ?? {}) as Record<string, unknown>;
          if (Boolean(profile.isDefault)) {
            for (const [key, existing] of sqliteProfiles.entries()) {
              sqliteProfiles.set(key, { ...existing, isDefault: false });
            }
          }
          const record: ConnectionProfileRecord = {
            id: String(profile.id),
            profileName: String(profile.profileName),
            environmentName: String(profile.environmentName),
            baseUrl: String(profile.baseUrl),
            authType: String(profile.authType),
            identityDomain: String(profile.identityDomain),
            isDefault: Boolean(profile.isDefault),
            createdAt: '2026-11-30T05:00:00Z',
            updatedAt: new Date().toISOString(),
          };
          sqliteProfiles.set(record.id, record);
          return {
            ok: true,
            data: record,
            error: null,
          } satisfies CommandResponse<unknown> as T;
        }

        case 'connection_profiles_list':
          return {
            ok: true,
            data: Array.from(sqliteProfiles.values()).sort(
              (a, b) => Number(b.isDefault) - Number(a.isDefault)
            ),
            error: null,
          } satisfies CommandResponse<unknown> as T;

        case 'connection_profile_delete': {
          const id = String(args?.id ?? '');
          const existed = sqliteProfiles.delete(id);
          return {
            ok: true,
            data: existed,
            error: null,
          } satisfies CommandResponse<unknown> as T;
        }

        case 'activity_log_add': {
          const entry = (args?.entry ?? {}) as Record<string, unknown>;
          const rec = {
            id: nextLogId++,
            actionType: String(entry.actionType),
            moduleName: String(entry.moduleName),
            description: String(entry.description),
            status: String(entry.status),
            createdAt: '2026-11-30 05:00:00',
          };
          sqliteLogs.unshift(rec);
          return {
            ok: true,
            data: rec,
            error: null,
          } satisfies CommandResponse<unknown> as T;
        }

        case 'activity_logs_list':
          return {
            ok: true,
            data: [...sqliteLogs],
            error: null,
          } satisfies CommandResponse<unknown> as T;

        default:
          throw new Error(`Unexpected command: ${cmd}`);
      }
    };
  };

  // Launch 1: initial startup seeds demo connections
  const session1Transport = { isTauri: true, invokeFn: createSessionInvoke() };
  const boot1 = await bootstrapWorkspaceFromSqlite(DEMO_CONNECTIONS, session1Transport);
  assert.equal(boot1.ok, true);
  assert.equal(boot1.connections?.length, 2);

  // 1 & 2: Save a new connection profile and confirm reload returns it
  const custom1: FusionConnection = {
    id: 'conn-custom-1',
    environmentName: 'Oracle UAT5',
    environmentType: 'TEST',
    fusionBaseUrl: 'https://uat5.fa.ocs.oraclecloud.com',
    identityDomain: 'idcs-uat5.identity.oraclecloud.com',
    authMethod: 'OAuth 2.0 Authorization Code + PKCE',
    status: 'Disconnected',
    lastTestedAt: null,
    lastTestMessage: null,
    pkceRedirectUri: 'http://127.0.0.1:48920/oauth/callback',
  };
  const save1 = await saveAndReloadConnectionProfile(custom1, false, session1Transport);
  assert.equal(save1.ok, true);
  assert.equal(save1.connections?.length, 3);
  assert.ok(save1.connections?.some((c) => c.id === 'conn-custom-1' && c.environmentName === 'Oracle UAT5'));

  // 3 & 4: Simulate full application restart with fresh frontend transport/state
  const session2Transport = { isTauri: true, invokeFn: createSessionInvoke() };
  const boot2 = await bootstrapWorkspaceFromSqlite(DEMO_CONNECTIONS, session2Transport);
  assert.equal(boot2.ok, true);
  assert.equal(boot2.connections?.length, 3);
  assert.ok(boot2.connections?.some((c) => c.id === 'conn-custom-1' && c.environmentName === 'Oracle UAT5'));

  // 5: Save a second custom profile, restart again, and confirm all remain (demo seed does not overwrite)
  const custom2: FusionConnection = {
    id: 'conn-custom-2',
    environmentName: 'Oracle PROD Mirror',
    environmentType: 'PROD',
    fusionBaseUrl: 'https://prod-mirror.fa.ocs.oraclecloud.com',
    identityDomain: 'idcs-prod.identity.oraclecloud.com',
    authMethod: 'OAuth 2.0 Authorization Code + PKCE',
    status: 'Disconnected',
    lastTestedAt: null,
    lastTestMessage: null,
    pkceRedirectUri: 'http://127.0.0.1:48920/oauth/callback',
  };
  const save2 = await saveAndReloadConnectionProfile(custom2, false, session2Transport);
  assert.equal(save2.ok, true);
  assert.equal(save2.connections?.length, 4);

  const session3Transport = { isTauri: true, invokeFn: createSessionInvoke() };
  const boot3 = await bootstrapWorkspaceFromSqlite(DEMO_CONNECTIONS, session3Transport);
  assert.equal(boot3.ok, true);
  assert.equal(boot3.connections?.length, 4);
  assert.ok(boot3.connections?.some((c) => c.id === 'conn-custom-1'));
  assert.ok(boot3.connections?.some((c) => c.id === 'conn-custom-2'));

  // 6: Delete one profile and confirm it stays deleted after restart
  const delRes = await deleteAndReloadConnectionProfile('conn-custom-1', session3Transport);
  assert.equal(delRes.ok, true);
  assert.equal(delRes.connections?.length, 3);
  assert.ok(!delRes.connections?.some((c) => c.id === 'conn-custom-1'));

  const session4Transport = { isTauri: true, invokeFn: createSessionInvoke() };
  const boot4 = await bootstrapWorkspaceFromSqlite(DEMO_CONNECTIONS, session4Transport);
  assert.equal(boot4.ok, true);
  assert.equal(boot4.connections?.length, 3);
  assert.ok(!boot4.connections?.some((c) => c.id === 'conn-custom-1'));
  assert.ok(boot4.connections?.some((c) => c.id === 'conn-custom-2'));

  // 7: Failed write reports clear error to UI and preserves existing persisted profiles
  failNextProfileWrite = true;
  const failedSave = await saveAndReloadConnectionProfile(
    {
      ...custom1,
      id: 'conn-should-fail',
    },
    false,
    session4Transport
  );
  assert.equal(failedSave.ok, false);
  assert.equal(failedSave.error, 'Simulated SQLite disk write failure.');
  const afterFailureList = await listConnectionProfiles(session4Transport);
  assert.equal(afterFailureList.data?.length, 3);
  assert.ok(!afterFailureList.data?.some((c) => c.id === 'conn-should-fail'));
});

test('Phase 3.1: detectTauriRuntime detects __TAURI_INTERNALS__ even when window.isTauri is absent', () => {
  const originalWindow = (globalThis as Record<string, unknown>).window;
  try {
    (globalThis as Record<string, unknown>).window = {
      __TAURI_INTERNALS__: {
        invoke: async () => null,
      },
    };
    assert.equal(detectTauriRuntime(), true);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = originalWindow;
    }
  }
});

