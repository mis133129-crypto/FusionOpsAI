import assert from 'node:assert/strict';
import test from 'node:test';
import { ORACLE_REST_CATALOG } from '../../data/oracleRestCatalog';
import type { FusionConnection } from '../../types';
import type { OracleOAuthStatusSummary } from '../oracleConnectionService';
import {
  buildSafeRestActivityLog,
  canUseLiveRestMode,
  ensureGetOnlyMethod,
  executeDemoOracleRestGet,
  executeLiveOracleRestGet,
  filterOracleRestCatalog,
  getAllowlistedOraclePaths,
  isAllowlistedOracleResourcePath,
  parseOracleRestResponse,
  sanitizePayloadForViewer,
  validateRestQueryRequest,
} from '../oracleRestExplorerService';

const SAMPLE_CONNECTION: FusionConnection = {
  id: 'conn-dev2',
  environmentName: 'Fusion DEV2',
  environmentType: 'DEV',
  fusionBaseUrl: 'https://example-dev2.fa.ocs.oraclecloud.com',
  identityDomain: 'idcs-demo.identity.oraclecloud.com',
  authMethod: 'OAuth 2.0 Authorization Code + PKCE',
  status: 'Authenticated',
  lastTestedAt: null,
  lastTestMessage: null,
  pkceRedirectUri: 'http://127.0.0.1:48920/oauth/callback',
  oauthClientId: 'client-id-123',
  oauthScope: 'urn:opc:resource:fa:instance:rest',
};

function makeOAuthSummary(
  status: OracleOAuthStatusSummary['status'],
  hasToken: boolean
): OracleOAuthStatusSummary {
  return {
    profileId: 'conn-dev2',
    status,
    hasToken,
    hasRefreshToken: hasToken,
    tokenExpiresAt: hasToken ? '2026-12-01T00:00:00Z' : null,
    discoveredAuthEndpoint:
      'https://idcs-demo.identity.oraclecloud.com/oauth2/v1/authorize',
    discoveredTokenEndpoint:
      'https://idcs-demo.identity.oraclecloud.com/oauth2/v1/token',
    discoveredIssuer: 'https://identity.oraclecloud.com/',
    discoveredAt: '2026-11-30T00:00:00Z',
    lastCheckedAt: null,
    lastProbeEndpoint: null,
    lastHttpStatus: null,
    lastMessage: 'Status summary',
    errorDetail: null,
  };
}

test('Phase 5.2: API catalog covers SCM & HCM modules, GET-only, and labels unverified paths', () => {
  const modules = new Set(ORACLE_REST_CATALOG.map((c) => c.module));
  assert.equal(modules.has('SCM Inventory'), true);
  assert.equal(modules.has('SCM Purchasing'), true);
  assert.equal(modules.has('SCM Order Management'), true);
  assert.equal(modules.has('HCM Workers'), true);

  for (const entry of ORACLE_REST_CATALOG) {
    assert.equal(entry.httpMethod, 'GET');
    assert.equal(entry.resourcePath.startsWith('/'), true);
    assert.equal(isAllowlistedOracleResourcePath(entry.resourcePath), true);
    assert.ok(entry.description.length > 10);
  }

  const unverified = ORACLE_REST_CATALOG.filter(
    (e) => e.verificationStatus === 'Needs Tenant Verification'
  );
  assert.equal(unverified.length >= 1, true);
  assert.equal(
    unverified.some((u) => u.id === 'scm-inv-completed-tx'),
    true
  );

  const scmOnly = filterOracleRestCatalog(ORACLE_REST_CATALOG, {
    domain: 'SCM',
    search: 'purchase',
  });
  assert.equal(scmOnly.length >= 2, true);
  assert.equal(
    scmOnly.every((e) => e.domain === 'SCM'),
    true
  );
});

test('Phase 5.2: Endpoint allowlisting and GET-only enforcement block unsafe requests', async () => {
  assert.equal(ensureGetOnlyMethod('GET').ok, true);
  assert.equal(ensureGetOnlyMethod('get').ok, true);
  assert.equal(ensureGetOnlyMethod('POST').ok, false);
  assert.equal(ensureGetOnlyMethod('PUT').ok, false);
  assert.equal(ensureGetOnlyMethod('PATCH').ok, false);
  assert.equal(ensureGetOnlyMethod('DELETE').ok, false);

  assert.equal(
    isAllowlistedOracleResourcePath('/fscmRestApi/resources/latest/purchaseOrders'),
    true
  );
  assert.equal(
    isAllowlistedOracleResourcePath('/fscmRestApi/resources/latest/invoices'),
    false
  );
  assert.equal(
    isAllowlistedOracleResourcePath('/fscmRestApi/resources/latest/../workers'),
    false
  );
  assert.equal(
    isAllowlistedOracleResourcePath('https://evil.example.com/workers'),
    false
  );
  assert.equal(getAllowlistedOraclePaths().length, ORACLE_REST_CATALOG.length);

  let invoked = false;
  const blocked = await executeLiveOracleRestGet(
    'conn-dev2',
    { resourcePath: '/fscmRestApi/resources/latest/unlistedEndpoint' },
    {
      isTauri: true,
      invokeFn: async <T,>() => {
        invoked = true;
        return { ok: true, data: null, error: null } as unknown as T;
      },
    }
  );
  assert.equal(blocked.ok, false);
  assert.equal(blocked.outcomeStatus, 'Blocked');
  assert.equal(invoked, false);
});

test('Phase 5.2: Demo and Live modes are strictly separated until verified OAuth exists', () => {
  // Browser preview can never enter Live mode
  assert.equal(
    canUseLiveRestMode(
      false,
      SAMPLE_CONNECTION,
      makeOAuthSummary('Authenticated', true)
    ).allowed,
    false
  );

  // Desktop without token / unauthenticated is blocked
  assert.equal(
    canUseLiveRestMode(
      true,
      SAMPLE_CONNECTION,
      makeOAuthSummary('Ready to Authenticate', false)
    ).allowed,
    false
  );
  assert.equal(
    canUseLiveRestMode(
      true,
      SAMPLE_CONNECTION,
      makeOAuthSummary('Authentication Expired', true)
    ).allowed,
    false
  );

  // Desktop with verified Authenticated or Connected + hasToken is allowed
  assert.equal(
    canUseLiveRestMode(
      true,
      SAMPLE_CONNECTION,
      makeOAuthSummary('Authenticated', true)
    ).allowed,
    true
  );
  assert.equal(
    canUseLiveRestMode(
      true,
      SAMPLE_CONNECTION,
      makeOAuthSummary('Connected', true)
    ).allowed,
    true
  );
});

test('Phase 5.2: Demo execution, pagination, and query parameter validation', () => {
  const poEntry = ORACLE_REST_CATALOG.find((e) => e.id === 'scm-po-headers')!;
  const page1 = executeDemoOracleRestGet(poEntry, {
    resourcePath: poEntry.resourcePath,
    limit: 2,
    offset: 0,
    onlyData: true,
  });
  assert.equal(page1.ok, true);
  assert.equal(page1.mode, 'demo');
  assert.equal(page1.outcomeStatus, 'Demo Sample');

  const parsed1 = parseOracleRestResponse(page1.payloadJson);
  assert.equal(parsed1.count, 2);
  assert.equal(parsed1.hasMore, true);
  assert.equal(parsed1.rows.length, 2);
  assert.equal(parsed1.columns.includes('OrderNumber'), true);

  const page2 = executeDemoOracleRestGet(poEntry, {
    resourcePath: poEntry.resourcePath,
    limit: 2,
    offset: 2,
    onlyData: true,
  });
  const parsed2 = parseOracleRestResponse(page2.payloadJson);
  assert.equal(parsed2.count, 1);
  assert.equal(parsed2.hasMore, false);

  assert.equal(
    validateRestQueryRequest({
      resourcePath: poEntry.resourcePath,
      limit: 500,
    }).ok,
    false
  );
  assert.equal(
    validateRestQueryRequest({
      resourcePath: poEntry.resourcePath,
      fields: 'OrderNumber;DROP',
    }).ok,
    false
  );
});

test('Phase 5.2: Response parser handles /describe metadata and scrubs secret keys', () => {
  const describeEntry = ORACLE_REST_CATALOG.find(
    (e) => e.id === 'meta-hcm-describe'
  )!;
  const demoDescribe = executeDemoOracleRestGet(describeEntry, {
    resourcePath: describeEntry.resourcePath,
    metadataMode: 'list',
  });
  const parsedDescribe = parseOracleRestResponse(demoDescribe.payloadJson);
  assert.equal(parsedDescribe.isDescribe, true);
  assert.deepEqual(parsedDescribe.columns, ['ResourceName', 'Href']);
  assert.equal(parsedDescribe.rows.length >= 2, true);

  const scrubbed = sanitizePayloadForViewer({
    items: [
      {
        OrderNumber: 'PO-1',
        access_token: 'secret-tok',
        refresh_token: 'secret-rt',
      },
    ],
  }) as { items: Array<Record<string, unknown>> };
  assert.equal(scrubbed.items[0].OrderNumber, 'PO-1');
  assert.equal('access_token' in scrubbed.items[0], false);
  assert.equal('refresh_token' in scrubbed.items[0], false);
});

test('Phase 5.2: Live IPC blocks token leaks, handles HTTP/network errors, and emits safe audit logs', async () => {
  // Browser fallback blocks live IPC
  const browserRes = await executeLiveOracleRestGet(
    'conn-dev2',
    { resourcePath: '/hcmRestApi/resources/latest/workers', limit: 10, offset: 0 },
    {
      isTauri: false,
      invokeFn: async () => {
        throw new Error('Must not invoke outside Tauri');
      },
    }
  );
  assert.equal(browserRes.ok, false);
  assert.equal(browserRes.outcomeStatus, 'Blocked');

  // Token leak in IPC payload is blocked
  const leakRes = await executeLiveOracleRestGet(
    'conn-dev2',
    { resourcePath: '/hcmRestApi/resources/latest/workers', limit: 10, offset: 0 },
    {
      isTauri: true,
      invokeFn: async <T,>() =>
        ({
          ok: true,
          data: {
            connected: true,
            httpStatus: 200,
            resourcePath: '/hcmRestApi/resources/latest/workers',
            requestPathWithQuery: '/hcmRestApi/resources/latest/workers?limit=10',
            responseBytes: 120,
            durationMs: 42,
            outcomeStatus: 'Connected',
            message: 'OK',
            payloadJson: { access_token: 'leaked-token' },
          },
          error: null,
        }) as unknown as T,
    }
  );
  assert.equal(leakRes.ok, false);
  assert.equal(leakRes.outcomeStatus, 'Blocked');

  // Valid live response + HTTP 403 error classification
  const okLive = await executeLiveOracleRestGet(
    'conn-dev2',
    { resourcePath: '/fscmRestApi/resources/latest/purchaseOrders', limit: 25, offset: 0 },
    {
      isTauri: true,
      invokeFn: async <T,>() =>
        ({
          ok: true,
          data: {
            connected: true,
            httpStatus: 200,
            resourcePath: '/fscmRestApi/resources/latest/purchaseOrders',
            requestPathWithQuery:
              '/fscmRestApi/resources/latest/purchaseOrders?limit=25&offset=0',
            responseBytes: 256,
            durationMs: 118,
            outcomeStatus: 'Connected',
            message: 'OK',
            payloadJson: {
              items: [{ OrderNumber: 'PO-LIVE-1', Status: 'OPEN' }],
              count: 1,
              hasMore: false,
              limit: 25,
              offset: 0,
            },
          },
          error: null,
        }) as unknown as T,
    }
  );
  assert.equal(okLive.ok, true);
  assert.equal(okLive.durationMs, 118);

  const err403 = await executeLiveOracleRestGet(
    'conn-dev2',
    { resourcePath: '/fscmRestApi/resources/latest/purchaseOrders', limit: 25, offset: 0 },
    {
      isTauri: true,
      invokeFn: async <T,>() =>
        ({
          ok: true,
          data: {
            connected: false,
            httpStatus: 403,
            resourcePath: '/fscmRestApi/resources/latest/purchaseOrders',
            requestPathWithQuery: '/fscmRestApi/resources/latest/purchaseOrders',
            responseBytes: 0,
            durationMs: 85,
            outcomeStatus: 'Access Denied',
            message: 'HTTP 403 Forbidden',
            payloadJson: null,
          },
          error: null,
        }) as unknown as T,
    }
  );
  assert.equal(err403.ok, false);
  assert.equal(err403.httpStatus, 403);

  // Safe activity log formatting contains only metadata, zero payloads/tokens
  const safeLog = buildSafeRestActivityLog({
    module: 'HCM Workers',
    resourcePath: '/hcmRestApi/resources/latest/workers',
    httpMethod: 'GET',
    result: 'Success',
    httpStatus: 200,
    durationMs: 118,
    mode: 'live',
    rowCount: 1,
  });
  assert.equal(safeLog.details.includes('method=GET'), true);
  assert.equal(safeLog.details.includes('status=HTTP 200'), true);
  assert.equal(safeLog.details.includes('duration=118ms'), true);
  assert.equal(safeLog.details.includes('DisplayName'), false);
  assert.equal(safeLog.details.includes('Bearer'), false);
});
