import assert from 'node:assert/strict';
import test from 'node:test';
import { getRuntimeStatus } from '../backendBridge';
import {
  DEFAULT_OAUTH_REDIRECT_URI,
  normalizeFusionBaseUrl,
  normalizeIdentityDomainInput,
  validateConnectionInput,
  validateLoopbackRedirectUri,
  validateOAuthProfileConfig,
} from '../connectionService';
import {
  assertNoTokenLeakInPayload,
  disconnectOracleOAuth,
  discoverOracleOAuth,
  getOracleOAuthStatus,
  getOracleStatusPresentation,
  OracleConnectionTestOutcome,
  OracleDiscoveryOutcome,
  OracleOAuthStatusSummary,
  startOracleOAuth,
  testOracleConnection,
} from '../oracleConnectionService';
import {
  CommandResponse,
  mapConnectionToProfileInput,
  mapProfileRecordToConnection,
  saveConnectionProfile,
  TauriInvoker,
} from '../persistenceService';
import { FusionConnection, OracleConnectionLifecycleStatus } from '../../types';

test('Phase 5.1: URL, identity domain, and loopback redirect URI validation & normalization', () => {
  const baseOk = normalizeFusionBaseUrl(
    'https://EXAMPLE-dev2.fa.ocs.oraclecloud.com/'
  );
  assert.equal(baseOk.ok, true);
  assert.equal(baseOk.value, 'https://example-dev2.fa.ocs.oraclecloud.com');

  assert.equal(
    normalizeFusionBaseUrl('http://example.fa.ocs.oraclecloud.com').ok,
    false
  );
  assert.equal(
    normalizeFusionBaseUrl('https://user:pass@example.fa.ocs.oraclecloud.com').ok,
    false
  );
  assert.equal(
    normalizeFusionBaseUrl('https://example.fa.ocs.oraclecloud.com/fscmRestApi').ok,
    false
  );
  assert.equal(normalizeFusionBaseUrl('https://127.0.0.1').ok, false);

  const domHost = normalizeIdentityDomainInput(
    'https://IDCS-demo.identity.oraclecloud.com/'
  );
  assert.equal(domHost.ok, true);
  assert.equal(domHost.host, 'idcs-demo.identity.oraclecloud.com');

  assert.equal(
    normalizeIdentityDomainInput('http://idcs-demo.identity.oraclecloud.com').ok,
    false
  );
  assert.equal(
    normalizeIdentityDomainInput('idcs-demo.identity.oraclecloud.com/oauth2').ok,
    false
  );

  const redirOk = validateLoopbackRedirectUri(DEFAULT_OAUTH_REDIRECT_URI);
  assert.equal(redirOk.ok, true);
  assert.equal(redirOk.value, 'http://127.0.0.1:48920/oauth/callback');

  assert.equal(
    validateLoopbackRedirectUri('https://127.0.0.1:48920/oauth/callback').ok,
    false
  );
  assert.equal(
    validateLoopbackRedirectUri('http://evil.example.com:48920/oauth/callback').ok,
    false
  );
  assert.equal(
    validateLoopbackRedirectUri('http://127.0.0.1:80/oauth/callback').ok,
    false
  );
  assert.equal(validateLoopbackRedirectUri('http://127.0.0.1:48920/').ok, false);
});

test('Phase 5.1: OAuth profile validation enforces PKCE, public client fields, and zero secrets', () => {
  const validConn: FusionConnection = {
    id: 'conn-1',
    environmentName: 'Fusion DEV2',
    environmentType: 'DEV',
    fusionBaseUrl: 'https://example-dev2.fa.ocs.oraclecloud.com',
    identityDomain: 'idcs-demo.identity.oraclecloud.com',
    authMethod: 'OAuth 2.0 Authorization Code + PKCE',
    status: 'Not Configured',
    lastTestedAt: null,
    lastTestMessage: null,
    pkceRedirectUri: DEFAULT_OAUTH_REDIRECT_URI,
    oauthClientId: 'mobile_public_client_01',
    oauthScope: 'urn:opc:resource:fa:instance:rest offline_access',
  };

  assert.equal(validateOAuthProfileConfig(validConn).valid, true);

  const ccConn: FusionConnection = {
    ...validConn,
    authMethod: 'OAuth 2.0 Client Credentials (Future)',
  };
  assert.equal(validateOAuthProfileConfig(ccConn).valid, false);

  const missingClientConn: FusionConnection = {
    ...validConn,
    oauthClientId: '',
  };
  assert.equal(validateOAuthProfileConfig(missingClientConn).valid, false);

  const secretInScope = validateConnectionInput({
    environmentName: 'Fusion DEV2',
    environmentType: 'DEV',
    fusionBaseUrl: 'https://example-dev2.fa.ocs.oraclecloud.com',
    identityDomain: 'idcs-demo.identity.oraclecloud.com',
    authMethod: 'OAuth 2.0 Authorization Code + PKCE',
    oauthClientId: 'client-id',
    pkceRedirectUri: DEFAULT_OAUTH_REDIRECT_URI,
    oauthScope: 'client_secret=leaked',
  });
  assert.equal(secretInScope.valid, false);
});

test('Phase 5.1: getOracleStatusPresentation supports all 11 lifecycle statuses', () => {
  const allStatuses: OracleConnectionLifecycleStatus[] = [
    'Not Configured',
    'Configuration Invalid',
    'OAuth Discovery Failed',
    'Ready to Authenticate',
    'Authenticating',
    'Authenticated',
    'Connected',
    'Authentication Expired',
    'Access Denied',
    'Disconnected',
    'Error',
  ];

  for (const st of allStatuses) {
    const pres = getOracleStatusPresentation(st);
    assert.equal(pres.label, st);
    assert.ok(['success', 'warning', 'danger', 'info', 'neutral'].includes(pres.tone));
  }
});

test('Phase 5.1: Browser preview fallback never invokes OAuth/REST Tauri IPC commands', async () => {
  let called = false;
  const mockInvoke: TauriInvoker = async () => {
    called = true;
    throw new Error('Must not invoke IPC in Browser Preview');
  };
  const transport = { isTauri: false, invokeFn: mockInvoke };

  const disc = await discoverOracleOAuth('conn-1', transport);
  const start = await startOracleOAuth('conn-1', transport);
  const status = await getOracleOAuthStatus('conn-1', transport);
  const testRes = await testOracleConnection('conn-1', 'fscmDescribe', transport);
  const discConn = await disconnectOracleOAuth('conn-1', transport);

  assert.equal(disc.ok, false);
  assert.equal(start.ok, false);
  assert.equal(status.ok, false);
  assert.equal(testRes.ok, false);
  assert.equal(discConn.ok, false);
  assert.equal(called, false);
});

test('Phase 5.1: Tauri OAuth discovery, PKCE start, status, read-only test, disconnect, and token-leak blocking', async () => {
  const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
  const baseSummary: OracleOAuthStatusSummary = {
    profileId: 'conn-dev2',
    status: 'Ready to Authenticate',
    hasToken: false,
    hasRefreshToken: false,
    tokenExpiresAt: null,
    discoveredAuthEndpoint:
      'https://idcs-demo.identity.oraclecloud.com/oauth2/v1/authorize',
    discoveredTokenEndpoint:
      'https://idcs-demo.identity.oraclecloud.com/oauth2/v1/token',
    discoveredIssuer: 'https://identity.oraclecloud.com/',
    discoveredAt: '2026-11-30T12:00:00Z',
    lastCheckedAt: null,
    lastProbeEndpoint: null,
    lastHttpStatus: null,
    lastMessage: 'OAuth endpoints discovered.',
    errorDetail: null,
  };

  const mockInvoke: TauriInvoker = async <T,>(
    cmd: string,
    args?: Record<string, unknown>
  ): Promise<T> => {
    calls.push({ cmd, args });

    switch (cmd) {
      case 'oracle_oauth_discover': {
        const outcome: OracleDiscoveryOutcome = {
          profile: {
            id: 'conn-dev2',
            profileName: 'Fusion DEV2',
            environmentName: 'DEV',
            baseUrl: 'https://example-dev2.fa.ocs.oraclecloud.com',
            authType: 'OAuth 2.0 Authorization Code + PKCE',
            identityDomain: 'idcs-demo.identity.oraclecloud.com',
            oauthClientId: 'mobile-client-1',
            oauthRedirectUri: DEFAULT_OAUTH_REDIRECT_URI,
            oauthScope: 'urn:opc:resource:fa:instance:rest',
            discoveredAuthEndpoint: baseSummary.discoveredAuthEndpoint!,
            discoveredTokenEndpoint: baseSummary.discoveredTokenEndpoint!,
            discoveredIssuer: baseSummary.discoveredIssuer!,
            discoveredAt: baseSummary.discoveredAt!,
            isDefault: true,
            createdAt: '2026-11-30T12:00:00Z',
            updatedAt: '2026-11-30T12:00:00Z',
          },
          status: baseSummary,
        };
        return { ok: true, data: outcome, error: null } satisfies CommandResponse<OracleDiscoveryOutcome> as T;
      }

      case 'oracle_oauth_start':
        return {
          ok: true,
          data: {
            ...baseSummary,
            status: 'Authenticating',
            lastMessage: 'Waiting for browser callback.',
          },
          error: null,
        } satisfies CommandResponse<OracleOAuthStatusSummary> as T;

      case 'oracle_oauth_status':
        return {
          ok: true,
          data: {
            ...baseSummary,
            status: 'Authenticated',
            hasToken: true,
            tokenExpiresAt: '2026-11-30T13:00:00Z',
          },
          error: null,
        } satisfies CommandResponse<OracleOAuthStatusSummary> as T;

      case 'oracle_connection_test': {
        const outcome: OracleConnectionTestOutcome = {
          status: {
            ...baseSummary,
            status: 'Connected',
            hasToken: true,
            tokenExpiresAt: '2026-11-30T13:00:00Z',
            lastCheckedAt: '2026-11-30T12:05:00Z',
            lastProbeEndpoint:
              '/fscmRestApi/resources/latest/describe?metadataMode=list',
            lastHttpStatus: 200,
            lastMessage: 'Verified read-only Oracle Fusion REST access.',
          },
          probeEndpoint:
            '/fscmRestApi/resources/latest/describe?metadataMode=list',
          httpStatus: 200,
          responseBytes: 1024,
        };
        return { ok: true, data: outcome, error: null } satisfies CommandResponse<OracleConnectionTestOutcome> as T;
      }

      case 'oracle_oauth_disconnect':
        return {
          ok: true,
          data: {
            ...baseSummary,
            status: 'Disconnected',
            hasToken: false,
            lastMessage: 'Disconnected.',
          },
          error: null,
        } satisfies CommandResponse<OracleOAuthStatusSummary> as T;

      default:
        throw new Error(`Unexpected command ${cmd}`);
    }
  };

  const transport = { isTauri: true, invokeFn: mockInvoke };

  const discRes = await discoverOracleOAuth('conn-dev2', transport);
  assert.equal(discRes.ok, true);
  assert.equal(discRes.data?.status.status, 'Ready to Authenticate');

  const startRes = await startOracleOAuth('conn-dev2', transport);
  assert.equal(startRes.ok, true);
  assert.equal(startRes.data?.status, 'Authenticating');

  const statusRes = await getOracleOAuthStatus('conn-dev2', transport);
  assert.equal(statusRes.ok, true);
  assert.equal(statusRes.data?.status, 'Authenticated');
  assert.equal(statusRes.data?.hasToken, true);

  const testRes = await testOracleConnection(
    'conn-dev2',
    'fscmDescribe',
    transport
  );
  assert.equal(testRes.ok, true);
  assert.equal(testRes.data?.status.status, 'Connected');
  assert.equal(testRes.data?.httpStatus, 200);

  const disconnectRes = await disconnectOracleOAuth('conn-dev2', transport);
  assert.equal(disconnectRes.ok, true);
  assert.equal(disconnectRes.data?.status, 'Disconnected');
  assert.equal(disconnectRes.data?.hasToken, false);

  assert.deepEqual(
    calls.map((c) => c.cmd),
    [
      'oracle_oauth_discover',
      'oracle_oauth_start',
      'oracle_oauth_status',
      'oracle_connection_test',
      'oracle_oauth_disconnect',
    ]
  );

  // Verify token leak detector rejects any accidental token exposure
  assert.equal(assertNoTokenLeakInPayload({ access_token: 'abc' }), false);
  assert.equal(assertNoTokenLeakInPayload({ note: 'Bearer xyz123' }), false);
  assert.equal(assertNoTokenLeakInPayload(testRes.data), true);

  // Verify non-secret SQLite persistence mapping keeps OAuth metadata cleanly
  const mappedConn = mapProfileRecordToConnection(discRes.data!.profile);
  assert.equal(mappedConn.oauthClientId, 'mobile-client-1');
  assert.equal(mappedConn.status, 'Ready to Authenticate');
  const saveInput = mapConnectionToProfileInput(mappedConn, true);
  assert.equal(saveInput.oauthClientId, 'mobile-client-1');

  const secretReject = await saveConnectionProfile(
    {
      ...saveInput,
      oauthClientId: 'access_token=bad',
    },
    transport
  );
  assert.equal(secretReject.ok, false);
});

test('Phase 5.1: Runtime status sets oracleFusionConnected only inside Tauri when verified', () => {
  const originalWindow = (globalThis as Record<string, unknown>).window;
  try {
    (globalThis as Record<string, unknown>).window = {
      __TAURI_INTERNALS__: {
        invoke: async () => null,
      },
    };
    const connected = getRuntimeStatus({
      sqliteStoreReady: true,
      oracleFusionConnected: true,
    });
    assert.equal(connected.oracleFusionConnected, true);

    const idle = getRuntimeStatus({
      sqliteStoreReady: true,
      oracleFusionConnected: false,
    });
    assert.equal(idle.oracleFusionConnected, false);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = originalWindow;
    }
  }
});
