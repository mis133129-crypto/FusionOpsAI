import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Columns3,
  Database,
  Loader2,
  Search,
  Table2,
} from 'lucide-react';
import type { ParsedRestCollection } from '../../services/oracleRestExplorerService';

export interface ReadOnlyDataViewerProps {
  title?: string;
  parsed: ParsedRestCollection | null;
  rawJson: unknown | null;
  recommendedColumns?: string[];
  loading?: boolean;
  error?: string | null;
  emptyTitle?: string;
  emptyDescription?: string;
  modeLabel?: 'Demo Mode' | 'Live Oracle';
  limit: number;
  offset: number;
  onPageChange?: (nextOffset: number, nextLimit: number) => void;
}

type ViewerTab = 'table' | 'json';

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return value.toLocaleString();
  return String(value);
}

export const ReadOnlyDataViewer: React.FC<ReadOnlyDataViewerProps> = ({
  title = 'Response Data Viewer',
  parsed,
  rawJson,
  recommendedColumns,
  loading = false,
  error = null,
  emptyTitle = 'No query executed yet',
  emptyDescription = 'Select an Oracle Fusion REST resource and execute a read-only GET request to inspect rows or JSON metadata.',
  modeLabel = 'Demo Mode',
  limit,
  offset,
  onPageChange,
}) => {
  const [activeTab, setActiveTab] = useState<ViewerTab>('table');
  const [rowSearch, setRowSearch] = useState('');
  const [columnPickerOpen, setColumnPickerOpen] = useState(false);
  const [selectedColumns, setSelectedColumns] = useState<string[]>([]);
  const [copiedJson, setCopiedJson] = useState(false);

  const availableColumns = useMemo(() => parsed?.columns ?? [], [parsed]);

  useEffect(() => {
    if (availableColumns.length === 0) {
      setSelectedColumns([]);
      return;
    }
    if (recommendedColumns && recommendedColumns.length > 0) {
      const preferred = recommendedColumns.filter((c) =>
        availableColumns.includes(c)
      );
      setSelectedColumns(
        preferred.length > 0 ? preferred : availableColumns.slice(0, 8)
      );
    } else {
      setSelectedColumns(availableColumns.slice(0, 8));
    }
    setRowSearch('');
  }, [availableColumns, recommendedColumns]);

  const visibleColumns = useMemo(() => {
    const active = availableColumns.filter((c) => selectedColumns.includes(c));
    return active.length > 0 ? active : availableColumns.slice(0, 6);
  }, [availableColumns, selectedColumns]);

  const filteredRows = useMemo(() => {
    const rows = parsed?.rows ?? [];
    const q = rowSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) =>
      Object.values(row).some((val) =>
        String(val ?? '')
          .toLowerCase()
          .includes(q)
      )
    );
  }, [parsed, rowSearch]);

  const formattedJson = useMemo(() => {
    if (rawJson === null || rawJson === undefined) return '';
    try {
      return JSON.stringify(rawJson, null, 2);
    } catch {
      return String(rawJson);
    }
  }, [rawJson]);

  const toggleColumn = (col: string) => {
    setSelectedColumns((prev) => {
      if (prev.includes(col)) {
        if (prev.length <= 1) return prev;
        return prev.filter((c) => c !== col);
      }
      return [...prev, col];
    });
  };

  const handleCopyJson = async () => {
    if (!formattedJson) return;
    try {
      await navigator.clipboard.writeText(formattedJson);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // clipboard unavailable in restricted environments
    }
  };

  const canGoPrev = offset > 0 && !loading;
  const canGoNext = Boolean(parsed?.hasMore) && !loading;

  return (
    <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg overflow-hidden">
      {/* Toolbar */}
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800/90 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {title}
          </span>
          <span
            className={`px-2 py-0.5 text-[11px] font-medium rounded border ${
              modeLabel === 'Live Oracle'
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                : 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25'
            }`}
          >
            {modeLabel}
          </span>
          {parsed && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {filteredRows.length}
              {parsed.totalResults !== null ? ` / ${parsed.totalResults}` : ''} rows
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'table' && availableColumns.length > 0 && (
            <>
              <div className="relative w-52">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={rowSearch}
                  onChange={(e) => setRowSearch(e.target.value)}
                  placeholder="Filter returned rows..."
                  aria-label="Filter returned rows"
                  className="w-full h-8 pl-8 pr-2.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/70"
                />
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setColumnPickerOpen((o) => !o)}
                  className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1221] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  <Columns3 className="w-3.5 h-3.5" />
                  <span>
                    Columns ({visibleColumns.length}/{availableColumns.length})
                  </span>
                </button>

                {columnPickerOpen && (
                  <div className="absolute right-0 mt-1.5 w-64 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl z-40 p-2.5">
                    <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-200 dark:border-slate-800">
                      <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        Visible Columns
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedColumns(availableColumns)}
                          className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          All
                        </button>
                        {recommendedColumns && recommendedColumns.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const rec = recommendedColumns.filter((c) =>
                                availableColumns.includes(c)
                              );
                              if (rec.length > 0) setSelectedColumns(rec);
                            }}
                            className="text-[11px] text-slate-500 dark:text-slate-400 hover:underline"
                          >
                            Default
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="max-h-56 overflow-y-auto space-y-1">
                      {availableColumns.map((col) => {
                        const checked = visibleColumns.includes(col);
                        return (
                          <label
                            key={col}
                            className="flex items-center gap-2 px-1.5 py-1 rounded hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer text-xs text-slate-700 dark:text-slate-300"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleColumn(col)}
                              className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
                            />
                            <span className="font-mono text-[11px] truncate">
                              {col}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Table / JSON Switch */}
          <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1221] p-0.5">
            <button
              type="button"
              onClick={() => setActiveTab('table')}
              className={`h-7 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded transition-colors ${
                activeTab === 'table'
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>Table</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('json')}
              className={`h-7 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded transition-colors ${
                activeTab === 'json'
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>JSON Preview</span>
            </button>
          </div>
        </div>
      </div>

      {/* Body States */}
      {loading ? (
        <div className="py-14 px-6 flex flex-col items-center justify-center text-center">
          <Loader2 className="w-6 h-6 text-blue-600 dark:text-blue-400 animate-spin mb-2.5" />
          <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
            Executing read-only Oracle GET request...
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Validating allowlist, enforcing HTTPS-only transport, and parsing response.
          </p>
        </div>
      ) : error ? (
        <div className="p-6">
          <div className="p-4 rounded-lg border border-rose-500/30 bg-rose-500/5 flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-xs font-semibold text-rose-700 dark:text-rose-400">
                Read-Only Request Could Not Complete
              </h4>
              <p className="mt-1 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {error}
              </p>
            </div>
          </div>
        </div>
      ) : !parsed || (parsed.rows.length === 0 && !formattedJson) ? (
        <div className="py-12 px-6 flex flex-col items-center justify-center text-center">
          <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-center mb-3">
            <Database className="w-5 h-5 text-slate-500 dark:text-slate-400" />
          </div>
          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {emptyTitle}
          </h4>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md">
            {emptyDescription}
          </p>
        </div>
      ) : activeTab === 'json' ? (
        <div className="p-4 bg-slate-50/70 dark:bg-[#0B1221]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Sanitized JSON Response Preview (read-only)
            </span>
            <button
              type="button"
              onClick={handleCopyJson}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {copiedJson ? (
                <>
                  <Check className="w-3 h-3 text-emerald-500" />
                  <span>Copied</span>
                </>
              ) : (
                <span>Copy JSON</span>
              )}
            </button>
          </div>
          <pre className="max-h-[420px] overflow-auto p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#090F1C] text-[11px] leading-relaxed font-mono text-slate-800 dark:text-slate-200">
            <code>{formattedJson}</code>
          </pre>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="py-10 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
          {parsed.rows.length === 0
            ? 'Endpoint returned 0 items for the current query parameters.'
            : 'No returned rows match the current table filter.'}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B1221] text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {visibleColumns.map((col) => (
                  <th
                    key={col}
                    className="py-2.5 px-3 font-mono whitespace-nowrap"
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {filteredRows.map((row, idx) => (
                <tr
                  key={idx}
                  className="hover:bg-slate-50 dark:hover:bg-[#131F38]/70 transition-colors"
                >
                  {visibleColumns.map((col) => (
                    <td
                      key={col}
                      className="py-2.5 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap max-w-[260px] truncate font-mono text-[11px]"
                      title={formatCellValue(row[col])}
                    >
                      {formatCellValue(row[col])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination Footer */}
      {parsed && !parsed.isDescribe && (
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800/90 bg-slate-50/60 dark:bg-[#0B1221]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            offset={offset} · limit={limit} · count={parsed.count}
            {parsed.hasMore ? ' · hasMore=true' : ' · hasMore=false'}
          </div>

          {onPageChange && (
            <div className="flex items-center gap-2">
              <label className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <span>Page size</span>
                <select
                  value={limit}
                  onChange={(e) => onPageChange(0, Number(e.target.value))}
                  className="h-7 px-2 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-800 dark:text-slate-200"
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                </select>
              </label>

              <button
                type="button"
                disabled={!canGoPrev}
                onClick={() => onPageChange(Math.max(0, offset - limit), limit)}
                className="h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={!canGoNext}
                onClick={() => onPageChange(offset + limit, limit)}
                className="h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
