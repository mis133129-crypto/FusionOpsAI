import React, { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { exportActivityLogsToCsv } from '../../services/activityLogService';
import { ActivityResult } from '../../types';
import { StatusTag } from '../../components/ui/StatusTag';

export const ActivityLogsView: React.FC = () => {
  const { activityLogs } = useApp();
  const [searchQuery, setSearchQuery] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [resultFilter, setResultFilter] = useState<'all' | ActivityResult>('all');

  const modules = useMemo(
    () => Array.from(new Set(activityLogs.map((l) => l.module))),
    [activityLogs]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activityLogs.filter((log) => {
      if (moduleFilter !== 'all' && log.module !== moduleFilter) return false;
      if (resultFilter !== 'all' && log.result !== resultFilter) return false;
      if (q) {
        return (
          log.action.toLowerCase().includes(q) ||
          log.details.toLowerCase().includes(q) ||
          log.user.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activityLogs, searchQuery, moduleFilter, resultFilter]);

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800/90 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search action, user, or details..."
                className="w-full h-8 pl-8 pr-3 text-xs rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/70"
              />
            </div>

            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              aria-label="Filter Activity Logs by Module"
              className="h-8 px-2.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200"
            >
              <option value="all">Module: All</option>
              {modules.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            <select
              value={resultFilter}
              onChange={(e) =>
                setResultFilter(e.target.value as 'all' | ActivityResult)
              }
              aria-label="Filter Activity Logs by Result"
              className="h-8 px-2.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200"
            >
              <option value="all">Result: All</option>
              <option value="Success">Success</option>
              <option value="Info">Info</option>
              <option value="Warning">Warning</option>
              <option value="Blocked">Blocked</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => exportActivityLogsToCsv(filtered)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Audit CSV</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B1221] text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pl-4 pr-3">Timestamp</th>
                <th className="py-2.5 px-3">Module</th>
                <th className="py-2.5 px-3">Action</th>
                <th className="py-2.5 px-3">User</th>
                <th className="py-2.5 px-3">Result</th>
                <th className="py-2.5 pl-3 pr-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    No audit log entries match the selected filters.
                  </td>
                </tr>
              ) : (
                filtered.map((log) => (
                  <tr
                    key={log.id}
                    className="hover:bg-slate-50 dark:hover:bg-[#131F38]/70 transition-colors"
                  >
                    <td className="py-2.5 pl-4 pr-3 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {log.timestamp}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {log.module}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {log.user}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {log.result === 'Success' ? (
                        <StatusTag label="Success" tone="success" icon="check" />
                      ) : log.result === 'Blocked' ? (
                        <StatusTag label="Blocked" tone="danger" icon="blocked" />
                      ) : log.result === 'Warning' ? (
                        <StatusTag label="Warning" tone="warning" icon="warn" />
                      ) : (
                        <StatusTag label="Info" tone="info" icon="info" />
                      )}
                    </td>
                    <td className="py-2.5 pl-3 pr-4 text-slate-600 dark:text-slate-300 max-w-lg">
                      {log.details}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
