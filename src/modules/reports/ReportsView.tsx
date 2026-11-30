import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  Eye,
  FileSpreadsheet,
  Search,
  Upload,
} from 'lucide-react';
import { DEMO_REPORTS } from '../../data/mockData';
import { useApp } from '../../context/AppContext';
import { ReportCategory, ReportDefinition } from '../../types';
import { Modal } from '../../components/ui/Modal';
import { StatusTag } from '../../components/ui/StatusTag';

export const ReportsView: React.FC = () => {
  const { addActivityLog } = useApp();
  const importInputRef = useRef<HTMLInputElement>(null);

  const [reports, setReports] = useState<ReportDefinition[]>(DEMO_REPORTS);
  const [category, setCategory] = useState<'all' | ReportCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewReport, setPreviewReport] = useState<ReportDefinition | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports.filter((r) => {
      if (category !== 'all' && r.category !== category) return false;
      if (q) {
        return (
          r.name.toLowerCase().includes(q) ||
          r.code.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [reports, category, searchQuery]);

  const handleExportCatalog = () => {
    const headers = ['Code', 'Name', 'Category', 'Source Type', 'Format', 'Last Generated'];
    const rows = filtered.map((r) => [
      r.code,
      `"${r.name}"`,
      r.category,
      r.sourceType,
      r.format,
      r.lastGenerated ?? 'Not Generated',
    ]);
    const csv = [headers, ...rows].map((row) => row.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fusionops_reports_catalog_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    addActivityLog(
      'Reports',
      'Exported Report Catalog',
      'Success',
      `Exported ${filtered.length} report definitions to CSV.`
    );
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const importedDef: ReportDefinition = {
      id: `rep-imp-${Date.now()}`,
      name: file.name.replace(/\.[^.]+$/, ''),
      code: `LOCAL_IMPORT_${Date.now().toString().slice(-4)}`,
      category: 'Security & Audit',
      sourceType: 'Local Export',
      format: file.name.toLowerCase().endsWith('.xlsx') ? 'XLSX' : 'CSV',
      lastGenerated: 'Imported Locally (Phase 1)',
      rowCountSample: 0,
      description: `Local report file staged for inspection (${Math.max(
        1,
        Math.round(file.size / 1024)
      )} KB).`,
      columns: ['Detected upon Python backend parsing'],
    };

    setReports((prev) => [importedDef, ...prev]);
    setImportNotice(`Staged "${file.name}" into local Reports Library.`);
    addActivityLog(
      'Reports',
      'Staged Local Report',
      'Success',
      `Added "${file.name}" to local report library.`
    );
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search report name or code..."
              className="w-full h-8 pl-8 pr-3 text-xs rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/70"
            />
          </div>

          <div className="inline-flex flex-wrap items-center p-0.5 rounded-md bg-slate-100 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800">
            {(
              ['all', 'SCM', 'HCM', 'Security & Audit', 'Financial Controls'] as const
            ).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  category === cat
                    ? 'bg-white dark:bg-[#162238] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {cat === 'all' ? 'All Categories' : cat}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={importInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import Report</span>
          </button>
          <button
            type="button"
            onClick={handleExportCatalog}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Catalog CSV</span>
          </button>
        </div>
      </div>

      {importNotice && (
        <div className="rounded-lg px-4 py-2.5 text-xs bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
          <span>{importNotice}</span>
          <button
            type="button"
            onClick={() => setImportNotice(null)}
            className="underline font-medium"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((rep) => (
          <div
            key={rep.id}
            className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 flex flex-col justify-between space-y-4"
          >
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-blue-500 shrink-0" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
                    {rep.name}
                  </h3>
                </div>
                <StatusTag label={rep.category} tone="neutral" />
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                <span>{rep.code}</span>
                <span aria-hidden="true">·</span>
                <span className="font-sans">{rep.sourceType}</span>
                <span aria-hidden="true">·</span>
                <span>{rep.format}</span>
              </div>

              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {rep.description}
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-3 text-xs">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {rep.lastGenerated ?? 'Not generated yet'}
              </span>
              <button
                type="button"
                onClick={() => setPreviewReport(rep)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Schema Preview</span>
              </button>
            </div>
          </div>
        ))}
      </div>

      <Modal
        open={Boolean(previewReport)}
        onClose={() => setPreviewReport(null)}
        title={previewReport?.name ?? ''}
        subtitle={previewReport ? `${previewReport.code} · ${previewReport.sourceType}` : undefined}
        maxWidthClass="max-w-lg"
        footer={
          <button
            type="button"
            onClick={() => setPreviewReport(null)}
            className="px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white"
          >
            Close
          </button>
        }
      >
        {previewReport && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600 dark:text-slate-300">
              {previewReport.description}
            </p>
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 mb-2">
                Expected Output Columns
              </div>
              <div className="flex flex-wrap gap-1.5">
                {previewReport.columns.map((col) => (
                  <span
                    key={col}
                    className="px-2 py-1 rounded bg-slate-100 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 font-mono text-[11px]"
                  >
                    {col}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
