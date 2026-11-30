import { ActivityLogEntry, ActivityResult } from '../types';
import { sanitizeSpreadsheetCell } from './hcmService';

/**
 * Phase 1 Local Audit Logging Service:
 * - Entries created via `createActivityLogEntry` live in React in-memory state
 *   inside `AppContext` (`INITIAL_ACTIVITY_LOGS` + session actions) and reset on reload.
 * - Browser Local Storage is intentionally NOT used as a secure audit store.
 * - Phase 2 will persist audit records to local SQLite via the Python backend.
 */
export function createActivityLogEntry(
  module: string,
  action: string,
  result: ActivityResult,
  details: string,
  user = 'Local Operator'
): ActivityLogEntry {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const timestamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
    now.getDate()
  )} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

  return {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp,
    module,
    action,
    user,
    result,
    details,
  };
}

export function exportActivityLogsToCsv(logs: ActivityLogEntry[]): void {
  const headers = ['Timestamp', 'Module', 'Action', 'User', 'Result', 'Details'];
  const escapeCsv = (val: string) => {
    const safe = sanitizeSpreadsheetCell(val);
    if (
      safe.includes(',') ||
      safe.includes('"') ||
      safe.includes('\n') ||
      safe.includes('\r')
    ) {
      return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
  };

  const rows = logs.map((l) => [
    l.timestamp,
    l.module,
    l.action,
    l.user,
    l.result,
    l.details,
  ]);

  const csvBody = [headers, ...rows]
    .map((r) => r.map(escapeCsv).join(','))
    .join('\r\n');
  const csv = `\uFEFF${csvBody}`;

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `fusionops_activity_logs_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
