import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import { runMockConnectionTest } from '../connectionService';
import { detectTauriRuntime, getRuntimeStatus } from '../backendBridge';
import {
  isUserEligibleForUnlock,
  parseHcmCsvText,
  parseHcmXlsxBuffer,
  serializeHcmUsersToCsv,
} from '../hcmService';
import { FusionConnection, HcmUserAccount } from '../../types';

test('Case A-F: HCM CSV import safety and strict eligibility rules', () => {
  const csv = [
    'Username,Status,Locked,Display Name',
    'USER1,Active,Yes,Active Locked User',
    'USER2,Inactive,Yes,Inactive Locked User',
    'USER3,Active,No,Active Unlocked User',
    'USER4,,Yes,Missing Status User',
    'USER5,Active,,Missing Lock User',
    'USER6,UnknownValue,Yes,Unrecognized Status User',
  ].join('\r\n');

  const result = parseHcmCsvText(csv, 'cases_a_f.csv');
  assert.equal(result.success, true);
  assert.ok(result.users);
  assert.equal(result.users.length, 6);

  const byUser = new Map(result.users.map((u) => [u.username, u]));

  // Case A: Active + Locked=Yes -> Eligible
  const u1 = byUser.get('USER1')!;
  assert.equal(u1.accountStatus, 'Active');
  assert.equal(u1.locked, true);
  assert.equal(isUserEligibleForUnlock(u1), true);

  // Case B: Inactive + Locked=Yes -> Ineligible
  const u2 = byUser.get('USER2')!;
  assert.equal(u2.accountStatus, 'Inactive');
  assert.equal(u2.locked, true);
  assert.equal(isUserEligibleForUnlock(u2), false);

  // Case C: Active + Locked=No -> Ineligible
  const u3 = byUser.get('USER3')!;
  assert.equal(u3.accountStatus, 'Active');
  assert.equal(u3.locked, false);
  assert.equal(isUserEligibleForUnlock(u3), false);

  // Case D: Status missing + Locked=Yes -> Unknown status, Ineligible
  const u4 = byUser.get('USER4')!;
  assert.equal(u4.accountStatus, 'Unknown');
  assert.equal(u4.locked, true);
  assert.equal(isUserEligibleForUnlock(u4), false);

  // Case E: Status=Active + Locked missing -> Unknown lock state (null), Ineligible
  const u5 = byUser.get('USER5')!;
  assert.equal(u5.accountStatus, 'Active');
  assert.equal(u5.locked, null);
  assert.equal(isUserEligibleForUnlock(u5), false);

  // Case F: Status=UnknownValue + Locked=Yes -> Unknown status, Ineligible
  const u6 = byUser.get('USER6')!;
  assert.equal(u6.accountStatus, 'Unknown');
  assert.equal(u6.locked, true);
  assert.equal(isUserEligibleForUnlock(u6), false);

  // Verify no fabricated email or person numbers
  assert.equal(u1.email, '');
  assert.equal(u1.personNumber, '');
  assert.equal(u1.department, '');
});

test('Case G & H: CSV with UTF-8 BOM, quoted commas, escaped quotes, and multiline fields', () => {
  const csvWithBomAndMultiline =
    '\uFEFF"User Name","Full Name","Account Status","Lock Status","Department"\n' +
    '"J.SMITH","Smith, John ""Jack""","Active","Locked","Supply Chain"\n' +
    '"M.DOE","Doe, Maria\nRegional Lead","Active","Unlocked","Human\nResources"\n' +
    '"j.smith","Duplicate Case","Active","Locked","Audit"\n';

  const result = parseHcmCsvText(csvWithBomAndMultiline, 'complex.csv');
  assert.equal(result.success, true);
  assert.ok(result.users);
  assert.equal(result.users.length, 2);
  assert.equal(result.stats?.duplicateCount, 1);
  assert.equal(result.stats?.skippedCount, 1);

  const smith = result.users[0];
  assert.equal(smith.username, 'J.SMITH');
  assert.equal(smith.displayName, 'Smith, John "Jack"');
  assert.equal(smith.accountStatus, 'Active');
  assert.equal(smith.locked, true);
  assert.equal(isUserEligibleForUnlock(smith), true);

  const doe = result.users[1];
  assert.equal(doe.username, 'M.DOE');
  assert.equal(doe.displayName, 'Doe, Maria\nRegional Lead');
  assert.equal(doe.department, 'Human\nResources');
  assert.equal(doe.locked, false);
  assert.equal(isUserEligibleForUnlock(doe), false);
});

test('Missing Status or Locked column marks records Unknown and never creates eligible accounts', () => {
  const csvMissingColumns = ['Username,Display Name', 'ALICE,Alice Carter'].join('\n');
  const result = parseHcmCsvText(csvMissingColumns, 'missing_cols.csv');
  assert.equal(result.success, true);
  assert.ok(result.users);
  assert.equal(result.users[0].accountStatus, 'Unknown');
  assert.equal(result.users[0].locked, null);
  assert.equal(isUserEligibleForUnlock(result.users[0]), false);
  assert.ok(result.warnings.some((w) => w.includes('Missing "Account Status"')));
  assert.ok(result.warnings.some((w) => w.includes('Missing "Locked"')));
});

test('Case I: XLSX workbook parsing preserves text and enforces safety rules', () => {
  const sheetData = [
    ['User Name', 'Display Name', 'Account Status', 'Is Locked', 'Person Number'],
    ['XLSX_USER1', 'Valid Locked User', 'Active', 'Locked', '004210'],
    ['XLSX_USER2', 'Inactive User', 'Inactive', 'Yes', '004211'],
    ['XLSX_USER3', 'Missing Lock User', 'Active', '', '004212'],
    ['XLSX_USER4', 'Bad Status User', 'Pending', 'True', '004213'],
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  XLSX.utils.book_append_sheet(wb, ws, 'HCM_Extract');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

  const result = parseHcmXlsxBuffer(out, 'hcm_users.xlsx');
  assert.equal(result.success, true);
  assert.equal(result.format, 'xlsx');
  assert.ok(result.users);
  assert.equal(result.users.length, 4);

  assert.equal(result.users[0].personNumber, '004210');
  assert.equal(isUserEligibleForUnlock(result.users[0]), true);
  assert.equal(isUserEligibleForUnlock(result.users[1]), false);
  assert.equal(result.users[2].locked, null);
  assert.equal(isUserEligibleForUnlock(result.users[2]), false);
  assert.equal(result.users[3].accountStatus, 'Unknown');
  assert.equal(isUserEligibleForUnlock(result.users[3]), false);
});

test('CSV export includes UTF-8 BOM, preserves Unknown states, and neutralizes formula injection', () => {
  const sample: HcmUserAccount[] = [
    {
      id: '1',
      username: '=CMD|calc',
      displayName: '+SUM(A1:A2)',
      personNumber: '-100',
      department: '@Malicious',
      email: '',
      accountStatus: 'Unknown',
      locked: null,
      lastLogin: null,
      roleCount: 0,
      source: 'Imported File',
    },
  ];

  const csv = serializeHcmUsersToCsv(sample);
  assert.ok(csv.startsWith('\uFEFF'), 'Must prepend UTF-8 BOM');
  assert.ok(csv.includes("'=CMD|calc"));
  assert.ok(csv.includes("'+SUM(A1:A2)"));
  assert.ok(csv.includes("'-100"));
  assert.ok(csv.includes("'@Malicious"));
  assert.ok(csv.includes(',Unknown,Unknown,Ineligible,'));
});

test('Case J: Connection validation separates format check from Not Configured OAuth and Not Tested connectivity', () => {
  const conn: FusionConnection = {
    id: 'conn-1',
    environmentName: 'DEV2',
    environmentType: 'DEV',
    fusionBaseUrl: 'https://example-dev2.fa.ocs.oraclecloud.com',
    identityDomain: 'idcs-demo-dev2.identity.oraclecloud.com',
    authMethod: 'OAuth 2.0 Authorization Code + PKCE',
    status: 'Disconnected',
    lastTestedAt: null,
    lastTestMessage: null,
    pkceRedirectUri: 'http://127.0.0.1:48920/oauth/callback',
  };

  const res = runMockConnectionTest(conn);
  assert.equal(res.profileFormatValid, true);
  assert.equal(res.oauthConfigured, false);
  assert.equal(res.liveConnected, false);

  const oauthCheck = res.checks.find(
    (c) => c.category === 'OAuth Configuration Readiness'
  );
  assert.ok(oauthCheck);
  assert.equal(oauthCheck.state, 'Not Configured');

  const liveCheck = res.checks.find((c) =>
    c.label.includes('Live Oracle Fusion Handshake')
  );
  assert.ok(liveCheck);
  assert.equal(liveCheck.state, 'Not Tested');
});

test('Phase 2: Runtime bridge reports Tauri undetected and Demo Mode outside Tauri webview', () => {
  assert.equal(detectTauriRuntime(), false);
  const status = getRuntimeStatus();
  assert.deepEqual(status, {
    tauriShellDetected: false,
    pythonSidecarConnected: false,
    sqliteStoreReady: false,
    playwrightEngineReady: false,
    oracleFusionConnected: false,
    mode: 'Demo Mode',
  });
});
