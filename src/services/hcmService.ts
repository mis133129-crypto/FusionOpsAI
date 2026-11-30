import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { DEMO_HCM_USERS } from '../data/mockData';
import { HcmAccountStatus, HcmUserAccount } from '../types';
import { BackendOperationResult, buildNotConfiguredResponse } from './backendBridge';

export type HcmLockFilter = 'all' | 'locked' | 'unlocked' | 'unknown';
export type HcmActiveFilter = 'all' | 'active' | 'inactive' | 'eligible';

export interface HcmUserFilterCriteria {
  searchQuery: string;
  lockFilter: HcmLockFilter;
  statusFilter: 'all' | HcmAccountStatus;
  eligibilityOnly: boolean;
}

export interface HcmImportStats {
  totalDataRows: number;
  importedCount: number;
  skippedCount: number;
  duplicateCount: number;
  unknownStatusCount: number;
  unknownLockCount: number;
  eligibleCount: number;
}

export interface HcmImportResult {
  success: boolean;
  users?: HcmUserAccount[];
  message: string;
  fileName: string;
  format: 'csv' | 'xlsx' | 'unsupported';
  stats?: HcmImportStats;
  warnings: string[];
}

/**
 * Critical Safety Rule:
 * - Never automatically unlock users.
 * - Never unlock Inactive, Suspended, or Unknown accounts.
 * - Eligibility requires confirmed Active status AND confirmed locked === true.
 */
export function isUserEligibleForUnlock(user: HcmUserAccount): boolean {
  return user.accountStatus === 'Active' && user.locked === true;
}

export function isUserRequiringReview(user: HcmUserAccount): boolean {
  return user.accountStatus === 'Unknown' || user.locked === null;
}

export function getIneligibilityReason(user: HcmUserAccount): string | null {
  if (user.accountStatus === 'Unknown') {
    return 'Account status is Unknown (missing or unrecognized). Manual verification is required before any unlock eligibility can be determined.';
  }
  if (user.accountStatus !== 'Active') {
    return `Account status is ${user.accountStatus}. Inactive or suspended accounts are permanently blocked from unlock operations.`;
  }
  if (user.locked === null) {
    return 'Lock state is Unknown (missing or unrecognized). Only confirmed locked accounts are eligible.';
  }
  if (user.locked === false) {
    return 'Account is confirmed unlocked and requires no unlock action.';
  }
  return null;
}

export function filterHcmUsers(
  users: HcmUserAccount[],
  criteria: HcmUserFilterCriteria
): HcmUserAccount[] {
  const q = criteria.searchQuery.trim().toLowerCase();

  return users.filter((user) => {
    if (q) {
      const matchesSearch =
        user.username.toLowerCase().includes(q) ||
        user.displayName.toLowerCase().includes(q) ||
        user.department.toLowerCase().includes(q) ||
        user.personNumber.toLowerCase().includes(q);
      if (!matchesSearch) return false;
    }

    if (criteria.lockFilter === 'locked' && user.locked !== true) return false;
    if (criteria.lockFilter === 'unlocked' && user.locked !== false) return false;
    if (criteria.lockFilter === 'unknown' && user.locked !== null) return false;

    if (criteria.statusFilter !== 'all' && user.accountStatus !== criteria.statusFilter) {
      return false;
    }

    if (criteria.eligibilityOnly && !isUserEligibleForUnlock(user)) {
      return false;
    }

    return true;
  });
}

export function getDemoHcmUsers(): HcmUserAccount[] {
  return DEMO_HCM_USERS.map((u) => ({ ...u }));
}

export function computeHcmSummary(users: HcmUserAccount[]) {
  const total = users.length;
  const active = users.filter((u) => u.accountStatus === 'Active').length;
  const locked = users.filter((u) => u.locked === true).length;
  const eligible = users.filter(isUserEligibleForUnlock).length;
  const inactiveOrSuspended = users.filter(
    (u) => u.accountStatus === 'Inactive' || u.accountStatus === 'Suspended'
  ).length;
  const unknownStatus = users.filter((u) => u.accountStatus === 'Unknown').length;
  const unknownLock = users.filter((u) => u.locked === null).length;
  const requiresReview = users.filter(isUserRequiringReview).length;

  return {
    total,
    active,
    locked,
    eligible,
    inactiveOrSuspended,
    unknownStatus,
    unknownLock,
    requiresReview,
  };
}

/**
 * Normalize a column header for exact alias matching without ambiguous substrings.
 */
function normalizeHeaderKey(rawHeader: string): string {
  return rawHeader
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const HEADER_ALIASES = {
  username: new Set(['username', 'userid', 'login', 'userlogin']),
  accountStatus: new Set(['accountstatus', 'status', 'userstatus']),
  locked: new Set(['locked', 'islocked', 'lockstatus', 'accountlocked']),
  displayName: new Set(['displayname', 'fullname', 'name', 'personname']),
  lastLogin: new Set(['lastlogin', 'lastsignin', 'lastlogindate', 'lastsignindate']),
  department: new Set(['department', 'dept', 'departmentname']),
  email: new Set(['email', 'emailaddress', 'workemail']),
  personNumber: new Set(['personnumber', 'personnum', 'employeenumber']),
};

function findExactAliasIndex(normalizedHeaders: string[], aliases: Set<string>): number {
  return normalizedHeaders.findIndex((h) => aliases.has(h));
}

export function parseAccountStatusValue(raw: unknown): HcmAccountStatus {
  const normalized = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

  if (normalized === 'active') return 'Active';
  if (normalized === 'inactive') return 'Inactive';
  if (normalized === 'suspended') return 'Suspended';

  return 'Unknown';
}

export function parseLockStatusValue(raw: unknown): boolean | null {
  const normalized = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

  if (
    normalized === 'yes' ||
    normalized === 'true' ||
    normalized === '1' ||
    normalized === 'locked'
  ) {
    return true;
  }

  if (
    normalized === 'no' ||
    normalized === 'false' ||
    normalized === '0' ||
    normalized === 'unlocked'
  ) {
    return false;
  }

  return null;
}

function normalizeCellString(raw: unknown): string {
  return String(raw ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
}

function processTabularHcmRows(
  rows: unknown[][],
  fileName: string,
  format: 'csv' | 'xlsx',
  parserWarnings: string[] = []
): HcmImportResult {
  const warnings = [...parserWarnings];

  const nonEmptyRows = rows.filter((row) =>
    row.some((cell) => normalizeCellString(cell) !== '')
  );

  if (nonEmptyRows.length < 2) {
    return {
      success: false,
      fileName,
      format,
      warnings,
      message:
        'Report must contain a header row and at least one non-empty user data row.',
    };
  }

  const headerRow = nonEmptyRows[0].map((cell) => normalizeCellString(cell));
  const normalizedHeaders = headerRow.map(normalizeHeaderKey);

  const usernameIdx = findExactAliasIndex(normalizedHeaders, HEADER_ALIASES.username);
  const statusIdx = findExactAliasIndex(normalizedHeaders, HEADER_ALIASES.accountStatus);
  const lockedIdx = findExactAliasIndex(normalizedHeaders, HEADER_ALIASES.locked);
  const displayNameIdx = findExactAliasIndex(normalizedHeaders, HEADER_ALIASES.displayName);
  const lastLoginIdx = findExactAliasIndex(normalizedHeaders, HEADER_ALIASES.lastLogin);
  const deptIdx = findExactAliasIndex(normalizedHeaders, HEADER_ALIASES.department);
  const emailIdx = findExactAliasIndex(normalizedHeaders, HEADER_ALIASES.email);
  const personNumIdx = findExactAliasIndex(normalizedHeaders, HEADER_ALIASES.personNumber);

  if (usernameIdx === -1) {
    return {
      success: false,
      fileName,
      format,
      warnings,
      message:
        'Required column missing: Header must include a recognized username column (Username, User Name, User ID, or Login).',
    };
  }

  if (statusIdx === -1) {
    warnings.push(
      'Missing "Account Status" / "Status" column: all imported records are marked as Unknown status and cannot be eligible for unlock.'
    );
  }

  if (lockedIdx === -1) {
    warnings.push(
      'Missing "Locked" / "Is Locked" / "Lock Status" column: all imported lock states are marked as Unknown and cannot be eligible for unlock.'
    );
  }

  const dataRows = nonEmptyRows.slice(1);
  const seenUsernames = new Set<string>();
  const importedUsers: HcmUserAccount[] = [];
  const snapshotTimestamp = new Date().toISOString();

  let skippedCount = 0;
  let duplicateCount = 0;
  let unknownStatusCount = 0;
  let unknownLockCount = 0;

  for (let i = 0; i < dataRows.length; i++) {
    const rowNumber = i + 2; // 1-indexed spreadsheet/CSV row number
    const row = dataRows[i];

    if (row.length > headerRow.length) {
      warnings.push(
        `Row ${rowNumber}: contained ${row.length} columns (expected ${headerRow.length}); extra trailing cells were ignored.`
      );
    } else if (row.length < headerRow.length && row.length <= usernameIdx) {
      skippedCount++;
      warnings.push(`Row ${rowNumber}: malformed or truncated row before Username column; skipped.`);
      continue;
    }

    const rawUsername = normalizeCellString(row[usernameIdx]);
    if (!rawUsername) {
      skippedCount++;
      warnings.push(`Row ${rowNumber}: missing Username; row skipped.`);
      continue;
    }

    const canonicalKey = rawUsername.toLowerCase();
    if (seenUsernames.has(canonicalKey)) {
      duplicateCount++;
      skippedCount++;
      warnings.push(
        `Row ${rowNumber}: duplicate username "${rawUsername}" detected; duplicate row skipped.`
      );
      continue;
    }
    seenUsernames.add(canonicalKey);

    const rowWarnings: string[] = [];
    const rawStatusCell = statusIdx >= 0 ? normalizeCellString(row[statusIdx]) : '';
    const accountStatus =
      statusIdx >= 0 ? parseAccountStatusValue(rawStatusCell) : 'Unknown';

    if (accountStatus === 'Unknown') {
      unknownStatusCount++;
      if (statusIdx >= 0) {
        rowWarnings.push(
          rawStatusCell
            ? `Unrecognized Account Status "${rawStatusCell}" mapped to Unknown.`
            : 'Missing Account Status mapped to Unknown.'
        );
      }
    }

    const rawLockedCell = lockedIdx >= 0 ? normalizeCellString(row[lockedIdx]) : '';
    const locked = lockedIdx >= 0 ? parseLockStatusValue(rawLockedCell) : null;

    if (locked === null) {
      unknownLockCount++;
      if (lockedIdx >= 0) {
        rowWarnings.push(
          rawLockedCell
            ? `Unrecognized Lock Status "${rawLockedCell}" mapped to Unknown.`
            : 'Missing Lock Status mapped to Unknown.'
        );
      }
    }

    const displayName =
      displayNameIdx >= 0 ? normalizeCellString(row[displayNameIdx]) : '';
    const email = emailIdx >= 0 ? normalizeCellString(row[emailIdx]) : '';
    const department = deptIdx >= 0 ? normalizeCellString(row[deptIdx]) : '';
    const personNumber =
      personNumIdx >= 0 ? normalizeCellString(row[personNumIdx]) : '';
    const lastLoginRaw =
      lastLoginIdx >= 0 ? normalizeCellString(row[lastLoginIdx]) : '';

    importedUsers.push({
      id: `imp-${rowNumber}-${canonicalKey}`,
      username: rawUsername,
      displayName,
      email,
      personNumber,
      department,
      accountStatus,
      locked,
      lastLogin: lastLoginRaw || null,
      roleCount: 0,
      source: 'Imported File',
      importWarnings: rowWarnings.length > 0 ? rowWarnings : undefined,
      importedAt: snapshotTimestamp,
    });
  }

  if (importedUsers.length === 0) {
    return {
      success: false,
      fileName,
      format,
      warnings,
      stats: {
        totalDataRows: dataRows.length,
        importedCount: 0,
        skippedCount,
        duplicateCount,
        unknownStatusCount,
        unknownLockCount,
        eligibleCount: 0,
      },
      message: 'No valid user records could be imported from this file.',
    };
  }

  const eligibleCount = importedUsers.filter(isUserEligibleForUnlock).length;
  const stats: HcmImportStats = {
    totalDataRows: dataRows.length,
    importedCount: importedUsers.length,
    skippedCount,
    duplicateCount,
    unknownStatusCount,
    unknownLockCount,
    eligibleCount,
  };

  return {
    success: true,
    fileName,
    format,
    users: importedUsers,
    stats,
    warnings,
    message: `Imported ${stats.importedCount} record(s) from "${fileName}" (${stats.eligibleCount} eligible for unlock, ${stats.unknownStatusCount} unknown status, ${stats.unknownLockCount} unknown lock, ${stats.duplicateCount} duplicate skipped).`,
  };
}

export function parseHcmCsvText(
  csvText: string,
  fileName = 'report.csv'
): HcmImportResult {
  const cleanedText = csvText.replace(/^\uFEFF/, '');
  if (!cleanedText.trim()) {
    return {
      success: false,
      fileName,
      format: 'csv',
      warnings: [],
      message: 'CSV file is empty.',
    };
  }

  const parsed = Papa.parse<string[]>(cleanedText, {
    header: false,
    skipEmptyLines: 'greedy',
    delimitersToGuess: [',', ';', '\t', '|'],
  });

  const parserWarnings: string[] = [];
  if (parsed.errors && parsed.errors.length > 0) {
    parsed.errors.forEach((err) => {
      const rowLabel = typeof err.row === 'number' ? `Row ${err.row + 1}` : 'CSV';
      parserWarnings.push(`${rowLabel}: ${err.message} (${err.code})`);
    });
  }

  if (!parsed.data || parsed.data.length === 0) {
    return {
      success: false,
      fileName,
      format: 'csv',
      warnings: parserWarnings,
      message: 'Unable to parse any rows from CSV file.',
    };
  }

  return processTabularHcmRows(parsed.data, fileName, 'csv', parserWarnings);
}

export function parseHcmXlsxBuffer(
  buffer: ArrayBuffer,
  fileName = 'report.xlsx'
): HcmImportResult {
  if (!buffer || buffer.byteLength === 0) {
    return {
      success: false,
      fileName,
      format: 'xlsx',
      warnings: [],
      message: 'Workbook file is empty.',
    };
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, {
      type: 'array',
      raw: false,
      cellDates: false,
    });
  } catch (err) {
    return {
      success: false,
      fileName,
      format: 'xlsx',
      warnings: [],
      message: `Failed to read XLSX workbook: ${
        err instanceof Error ? err.message : 'Invalid or corrupted Excel file.'
      }`,
    };
  }

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    return {
      success: false,
      fileName,
      format: 'xlsx',
      warnings: [],
      message: 'Workbook contains no worksheets.',
    };
  }

  const firstSheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[firstSheetName];
  if (!worksheet) {
    return {
      success: false,
      fileName,
      format: 'xlsx',
      warnings: [],
      message: `Unable to access worksheet "${firstSheetName}".`,
    };
  }

  const warnings: string[] = [];
  if (workbook.SheetNames.length > 1) {
    warnings.push(
      `Workbook contains ${workbook.SheetNames.length} worksheets; parsed first worksheet "${firstSheetName}".`
    );
  }

  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    raw: false,
    defval: '',
    blankrows: false,
  });

  if (!rawRows || rawRows.length === 0) {
    return {
      success: false,
      fileName,
      format: 'xlsx',
      warnings,
      message: `Worksheet "${firstSheetName}" is empty.`,
    };
  }

  return processTabularHcmRows(rawRows, fileName, 'xlsx', warnings);
}

export async function parseHcmReportFile(file: File): Promise<HcmImportResult> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.csv')) {
    const text = await file.text();
    return parseHcmCsvText(text, file.name);
  }

  if (lower.endsWith('.xlsx')) {
    const buffer = await file.arrayBuffer();
    return parseHcmXlsxBuffer(buffer, file.name);
  }

  if (lower.endsWith('.xls')) {
    return {
      success: false,
      fileName: file.name,
      format: 'unsupported',
      warnings: [],
      message:
        'Legacy binary .xls files are not supported in browser preview. Please save the report as .xlsx or UTF-8 .csv.',
    };
  }

  return {
    success: false,
    fileName: file.name,
    format: 'unsupported',
    warnings: [],
    message: 'Unsupported file format. Please select a .csv or .xlsx Oracle HCM user report.',
  };
}

/**
 * Formula Injection Protection:
 * Neutralize cells starting with =, +, -, @, tab, or carriage return
 * so Excel does not evaluate untrusted imported text as formulas.
 */
export function sanitizeSpreadsheetCell(value: string | number | boolean | null): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.length === 0) return '';

  const firstChar = str.charAt(0);
  const trimmedFirstChar = str.trimStart().charAt(0);
  if (
    firstChar === '=' ||
    firstChar === '+' ||
    firstChar === '-' ||
    firstChar === '@' ||
    firstChar === '\t' ||
    firstChar === '\r' ||
    trimmedFirstChar === '=' ||
    trimmedFirstChar === '+' ||
    trimmedFirstChar === '-' ||
    trimmedFirstChar === '@'
  ) {
    return `'${str}`;
  }
  return str;
}

export function serializeHcmUsersToCsv(users: HcmUserAccount[]): string {
  const headers = [
    'Username',
    'Display Name',
    'Person Number',
    'Department',
    'Account Status',
    'Locked',
    'Unlock Eligible',
    'Last Login',
    'Source',
  ];

  const escapeCsvCell = (rawVal: string | number | boolean | null) => {
    const safeStr = sanitizeSpreadsheetCell(rawVal);
    if (
      safeStr.includes(',') ||
      safeStr.includes('"') ||
      safeStr.includes('\n') ||
      safeStr.includes('\r')
    ) {
      return `"${safeStr.replace(/"/g, '""')}"`;
    }
    return safeStr;
  };

  const formatLockedExport = (locked: boolean | null) => {
    if (locked === true) return 'Locked';
    if (locked === false) return 'Unlocked';
    return 'Unknown';
  };

  const rows = users.map((u) => [
    u.username,
    u.displayName,
    u.personNumber,
    u.department,
    u.accountStatus,
    formatLockedExport(u.locked),
    isUserEligibleForUnlock(u) ? 'Eligible' : 'Ineligible',
    u.lastLogin ?? '',
    u.source,
  ]);

  const csvBody = [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\r\n');

  // Prepend UTF-8 BOM for reliable Excel encoding
  return `\uFEFF${csvBody}`;
}

export function exportHcmUsersToCsv(
  users: HcmUserAccount[],
  filenamePrefix = 'fusionops_hcm_users'
): void {
  const csvContent = serializeHcmUsersToCsv(users);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenamePrefix}_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function executeBulkUnlockPlaceholder(
  selectedUsers: HcmUserAccount[]
): BackendOperationResult {
  const eligibleCount = selectedUsers.filter(isUserEligibleForUnlock).length;
  return buildNotConfiguredResponse(
    `Bulk Unlock (${eligibleCount} eligible account${eligibleCount === 1 ? '' : 's'})`,
    'the local Python Fusion HCM REST / Security Console service and an authenticated Fusion connection'
  );
}
