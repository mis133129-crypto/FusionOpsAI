import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  Download,
  Eye,
  HelpCircle,
  Lock,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  Upload,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  computeHcmSummary,
  executeBulkUnlockPlaceholder,
  exportHcmUsersToCsv,
  filterHcmUsers,
  getDemoHcmUsers,
  getIneligibilityReason,
  HcmImportStats,
  HcmLockFilter,
  isUserEligibleForUnlock,
  isUserRequiringReview,
  parseHcmReportFile,
} from '../../services/hcmService';
import { HcmAccountStatus, HcmUserAccount } from '../../types';
import { Modal } from '../../components/ui/Modal';
import { StatusTag } from '../../components/ui/StatusTag';

interface ImportBannerState {
  type: 'success' | 'warning' | 'error';
  message: string;
  stats?: HcmImportStats;
  warnings?: string[];
}

export const ActiveLockedUsersView: React.FC = () => {
  const { addActivityLog } = useApp();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [users, setUsers] = useState<HcmUserAccount[]>(() => getDemoHcmUsers());
  const [searchQuery, setSearchQuery] = useState('');
  const [lockFilter, setLockFilter] = useState<HcmLockFilter>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | HcmAccountStatus>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [importBanner, setImportBanner] = useState<ImportBannerState | null>(null);
  const [showAllWarnings, setShowAllWarnings] = useState(false);

  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewTargetUsers, setPreviewTargetUsers] = useState<HcmUserAccount[]>([]);
  const [backendNotice, setBackendNotice] = useState<string | null>(null);

  const summary = useMemo(() => computeHcmSummary(users), [users]);
  const hasImportedRows = users.some((u) => u.source === 'Imported File');

  const filteredUsers = useMemo(
    () =>
      filterHcmUsers(users, {
        searchQuery,
        lockFilter,
        statusFilter,
        eligibilityOnly: false,
      }),
    [users, searchQuery, lockFilter, statusFilter]
  );

  const eligibleFilteredUsers = useMemo(
    () => filteredUsers.filter(isUserEligibleForUnlock),
    [filteredUsers]
  );

  const allEligibleSelected =
    eligibleFilteredUsers.length > 0 &&
    eligibleFilteredUsers.every((u) => selectedIds.has(u.id));

  const selectedUsersList = useMemo(
    () => users.filter((u) => selectedIds.has(u.id)),
    [users, selectedIds]
  );

  const handleToggleRow = (user: HcmUserAccount) => {
    if (!isUserEligibleForUnlock(user)) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(user.id)) {
        next.delete(user.id);
      } else {
        next.add(user.id);
      }
      return next;
    });
  };

  const handleSelectAllEligible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allEligibleSelected) {
        eligibleFilteredUsers.forEach((u) => next.delete(u.id));
      } else {
        eligibleFilteredUsers.forEach((u) => next.add(u.id));
      }
      return next;
    });
  };

  const handleOpenPreview = (targetList: HcmUserAccount[]) => {
    setBackendNotice(null);
    setPreviewTargetUsers(targetList);
    setPreviewModalOpen(true);
    addActivityLog(
      'HCM',
      'Unlock Preview Opened',
      'Info',
      `Previewing ${targetList.length} selected account(s). No changes executed.`
    );
  };

  const handleAttemptUnlock = () => {
    const res = executeBulkUnlockPlaceholder(previewTargetUsers);
    setBackendNotice(res.message);
    addActivityLog('HCM', 'Bulk Unlock Blocked (Phase 1)', 'Blocked', res.message);
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const result = await parseHcmReportFile(file);
    setShowAllWarnings(false);

    if (result.success && result.users) {
      setUsers(result.users);
      setSelectedIds(new Set());
      const hasWarnings = result.warnings.length > 0;
      setImportBanner({
        type: hasWarnings ? 'warning' : 'success',
        message: result.message,
        stats: result.stats,
        warnings: result.warnings,
      });
      addActivityLog(
        'HCM',
        `Imported ${result.format.toUpperCase()} User Report`,
        hasWarnings ? 'Warning' : 'Success',
        result.message
      );
    } else {
      setImportBanner({
        type: 'error',
        message: result.message,
        stats: result.stats,
        warnings: result.warnings,
      });
      addActivityLog('HCM', 'Report Import Failed', 'Blocked', result.message);
    }
    e.target.value = '';
  };

  const handleResetDemoData = () => {
    setUsers(getDemoHcmUsers());
    setSelectedIds(new Set());
    setImportBanner(null);
    setShowAllWarnings(false);
    addActivityLog(
      'HCM',
      'Reset Demo User Dataset',
      'Info',
      'Restored 12 built-in demo Oracle Fusion HCM security accounts.'
    );
  };

  const handleExport = () => {
    const target = selectedUsersList.length > 0 ? selectedUsersList : filteredUsers;
    exportHcmUsersToCsv(target);
    addActivityLog(
      'HCM',
      'Exported User Accounts CSV',
      'Success',
      `Exported ${target.length} record(s) to UTF-8 CSV with formula-injection protection.`
    );
  };

  const renderStatusBadge = (status: HcmAccountStatus) => {
    switch (status) {
      case 'Active':
        return <StatusTag label="Active" tone="success" icon="check" />;
      case 'Inactive':
        return <StatusTag label="Inactive" tone="danger" icon="blocked" />;
      case 'Suspended':
        return <StatusTag label="Suspended" tone="warning" icon="warn" />;
      case 'Unknown':
      default:
        return <StatusTag label="Unknown (Review)" tone="warning" icon="warn" />;
    }
  };

  const renderLockBadge = (locked: boolean | null) => {
    if (locked === true) {
      return <StatusTag label="Locked" tone="warning" icon="lock" />;
    }
    if (locked === false) {
      return <StatusTag label="Unlocked" tone="neutral" icon="unlock" />;
    }
    return <StatusTag label="Unknown (Review)" tone="warning" icon="warn" />;
  };

  return (
    <div className="space-y-4">
      {/* Mode & Safety Governance Banner */}
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            {hasImportedRows ? (
              <StatusTag
                label="Imported Report Snapshot · Offline Data"
                tone="warning"
                icon="info"
              />
            ) : (
              <StatusTag label="Demo Mode · Sample Records" tone="info" icon="info" />
            )}
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Live Mode requires local Python backend + Oracle Fusion OAuth connection
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5 pt-1">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>
              Strict safety policy: Only confirmed Active + Locked accounts are eligible.
              Unknown, missing, inactive, and suspended records are blocked and require
              manual review.
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.csv"
            onChange={handleFileImport}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import Report (XLSX / CSV)</span>
          </button>

          {hasImportedRows && (
            <button
              type="button"
              onClick={handleResetDemoData}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Demo Data</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              Export Results
              {selectedUsersList.length > 0 ? ` (${selectedUsersList.length})` : ''}
            </span>
          </button>
        </div>
      </div>

      {/* Snapshot Freshness Notice for Imported Files */}
      {hasImportedRows && (
        <div className="rounded-lg px-4 py-2.5 text-xs bg-slate-100 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
          <span>
            <strong>Snapshot Notice:</strong> Imported file records reflect a point-in-time
            export and may become outdated. Before any future unlock execution, the local
            Python backend must re-read live account status from Oracle Fusion and
            re-confirm Active + Locked state.
          </span>
        </div>
      )}

      {/* Import Feedback & Diagnostics Banner */}
      {importBanner && (
        <div
          className={`rounded-lg px-4 py-3 text-xs border space-y-2 ${
            importBanner.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
              : importBanner.type === 'warning'
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
              : 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <span className="font-medium">{importBanner.message}</span>
            <button
              type="button"
              onClick={() => setImportBanner(null)}
              className="text-xs font-medium underline shrink-0"
            >
              Dismiss
            </button>
          </div>

          {importBanner.stats && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums opacity-90">
              <span>Imported: {importBanner.stats.importedCount}</span>
              <span>Skipped: {importBanner.stats.skippedCount}</span>
              <span>Duplicates: {importBanner.stats.duplicateCount}</span>
              <span>Unknown Status: {importBanner.stats.unknownStatusCount}</span>
              <span>Unknown Lock: {importBanner.stats.unknownLockCount}</span>
              <span>Eligible: {importBanner.stats.eligibleCount}</span>
            </div>
          )}

          {importBanner.warnings && importBanner.warnings.length > 0 && (
            <div className="pt-1 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold">
                  Parsing Warnings ({importBanner.warnings.length})
                </span>
                {importBanner.warnings.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setShowAllWarnings((v) => !v)}
                    className="text-[11px] underline"
                  >
                    {showAllWarnings ? 'Show fewer' : 'Show all warnings'}
                  </button>
                )}
              </div>
              <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                {(showAllWarnings
                  ? importBanner.warnings
                  : importBanner.warnings.slice(0, 3)
                ).map((w, idx) => (
                  <li key={`${idx}-${w}`}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Compact Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Records</div>
          <div className="mt-1 text-lg font-semibold font-display tabular-nums text-slate-900 dark:text-slate-100">
            {summary.total}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Active Accounts</div>
          <div className="mt-1 text-lg font-semibold font-display tabular-nums text-emerald-600 dark:text-emerald-400">
            {summary.active}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Confirmed Locked</div>
          <div className="mt-1 text-lg font-semibold font-display tabular-nums text-amber-600 dark:text-amber-400">
            {summary.locked}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Eligible for Unlock</div>
          <div className="mt-1 text-lg font-semibold font-display tabular-nums text-blue-600 dark:text-blue-400">
            {summary.eligible}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Blocked (Inactive/Susp.)</div>
          <div className="mt-1 text-lg font-semibold font-display tabular-nums text-slate-600 dark:text-slate-300">
            {summary.inactiveOrSuspended}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Unknown (Needs Review)</div>
          <div className="mt-1 text-lg font-semibold font-display tabular-nums text-amber-600 dark:text-amber-400">
            {summary.requiresReview}
          </div>
        </div>
      </div>

      {/* Filter & Bulk Action Toolbar */}
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800/90 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Search by username */}
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by username or name..."
                aria-label="Search HCM users by username"
                className="w-full h-8 pl-8 pr-3 text-xs rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/70"
              />
            </div>

            {/* Lock Filter Segmented Buttons */}
            <div className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800">
              {(
                [
                  { id: 'all', label: 'All Users' },
                  { id: 'locked', label: 'Locked Only' },
                  { id: 'unlocked', label: 'Unlocked' },
                  { id: 'unknown', label: 'Unknown Lock' },
                ] as { id: HcmLockFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLockFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    lockFilter === tab.id
                      ? 'bg-white dark:bg-[#162238] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Status Filter Dropdown */}
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | HcmAccountStatus)
              }
              aria-label="Filter by Account Status"
              className="h-8 px-2.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/70"
            >
              <option value="all">Status: All</option>
              <option value="Active">Status: Active</option>
              <option value="Inactive">Status: Inactive</option>
              <option value="Suspended">Status: Suspended</option>
              <option value="Unknown">Status: Unknown</option>
            </select>
          </div>

          {/* Selection & Bulk Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSelectAllEligible}
              disabled={eligibleFilteredUsers.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <CheckSquare className="w-3.5 h-3.5 text-blue-500" />
              <span>
                {allEligibleSelected
                  ? 'Deselect Eligible'
                  : `Select All Eligible (${eligibleFilteredUsers.length})`}
              </span>
            </button>

            <button
              type="button"
              disabled={selectedUsersList.length === 0}
              onClick={() => handleOpenPreview(selectedUsersList)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview Selected ({selectedUsersList.length})</span>
            </button>

            <button
              type="button"
              disabled={selectedUsersList.length === 0}
              onClick={() => handleOpenPreview(selectedUsersList)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-45 disabled:cursor-not-allowed text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>Bulk Unlock ({selectedUsersList.length})</span>
            </button>
          </div>
        </div>

        {/* High-Density Data Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B1221] text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pl-4 pr-2 w-10">
                  <input
                    type="checkbox"
                    checked={allEligibleSelected}
                    onChange={handleSelectAllEligible}
                    disabled={eligibleFilteredUsers.length === 0}
                    aria-label="Select all eligible locked active users"
                    className="rounded border-slate-300 dark:border-slate-700 accent-blue-600 cursor-pointer disabled:cursor-not-allowed"
                  />
                </th>
                <th className="py-2.5 px-3">Username</th>
                <th className="py-2.5 px-3">Display Name</th>
                <th className="py-2.5 px-3">Account Status</th>
                <th className="py-2.5 px-3">Locked</th>
                <th className="py-2.5 px-3">Last Login</th>
                <th className="py-2.5 pl-3 pr-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-10 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    No HCM user accounts match the current search and filter criteria.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user) => {
                  const eligible = isUserEligibleForUnlock(user);
                  const needsReview = isUserRequiringReview(user);
                  const isSelected = selectedIds.has(user.id);
                  const ineligibilityReason = getIneligibilityReason(user);

                  const metaParts: string[] = [];
                  if (user.department) metaParts.push(user.department);
                  if (user.personNumber) metaParts.push(`#${user.personNumber}`);

                  return (
                    <tr
                      key={user.id}
                      className={`h-11 transition-colors ${
                        isSelected
                          ? 'bg-blue-500/8 dark:bg-blue-500/10'
                          : needsReview
                          ? 'bg-amber-500/[0.03] hover:bg-amber-500/[0.06]'
                          : 'hover:bg-slate-50 dark:hover:bg-[#131F38]/70'
                      }`}
                    >
                      <td className="py-2 pl-4 pr-2">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={!eligible}
                          onChange={() => handleToggleRow(user)}
                          title={
                            ineligibilityReason ??
                            'Select active locked account for preview'
                          }
                          aria-label={`Select ${user.username}`}
                          className="rounded border-slate-300 dark:border-slate-700 accent-blue-600 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                        />
                      </td>
                      <td className="py-2 px-3 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {user.username}
                      </td>
                      <td className="py-2 px-3">
                        <div className="font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {user.displayName || (
                            <span className="text-slate-400 dark:text-slate-500 font-normal">
                              Not provided
                            </span>
                          )}
                        </div>
                        {(metaParts.length > 0 || user.importWarnings) && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                            {metaParts.join(' · ')}
                            {user.importWarnings && user.importWarnings.length > 0 && (
                              <span
                                title={user.importWarnings.join(' ')}
                                className="text-amber-600 dark:text-amber-400"
                              >
                                {metaParts.length > 0 ? ' · ' : ''}
                                Requires review
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        {renderStatusBadge(user.accountStatus)}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        {renderLockBadge(user.locked)}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {user.lastLogin ?? (
                          <span className="text-slate-400 dark:text-slate-500">
                            Not provided
                          </span>
                        )}
                      </td>
                      <td className="py-2 pl-3 pr-4 text-right whitespace-nowrap">
                        {eligible ? (
                          <button
                            type="button"
                            onClick={() => handleOpenPreview([user])}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-blue-500/35 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Preview Unlock</span>
                          </button>
                        ) : needsReview ? (
                          <span
                            title={ineligibilityReason ?? undefined}
                            className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400 font-medium"
                          >
                            <HelpCircle className="w-3 h-3" />
                            <span>Requires Review</span>
                          </span>
                        ) : (
                          <span
                            title={ineligibilityReason ?? undefined}
                            className="inline-flex items-center gap-1 text-[11px] text-slate-400 dark:text-slate-500"
                          >
                            <Lock className="w-3 h-3" />
                            <span>
                              {user.accountStatus !== 'Active'
                                ? `Blocked (${user.accountStatus})`
                                : 'No Action'}
                            </span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confirmation Preview Modal */}
      <Modal
        open={previewModalOpen}
        onClose={() => setPreviewModalOpen(false)}
        title="HCM Account Unlock — Confirmation Preview"
        subtitle="Review account eligibility and safety checks before attempting execution."
        footer={
          <>
            <button
              type="button"
              onClick={() => setPreviewModalOpen(false)}
              className="px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleAttemptUnlock}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white transition-colors"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>
                Execute Unlock ({previewTargetUsers.filter(isUserEligibleForUnlock).length})
              </span>
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              Pre-Execution Safety Verification
            </div>
            <p>
              Only confirmed <span className="font-medium">Active + Locked</span> accounts
              are eligible. Inactive, suspended, and Unknown records are excluded
              automatically. When live backend integration is enabled, the local Python
              service will re-query Oracle Fusion before executing any unlock.
            </p>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#0B1221] border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 px-3">Username</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Locked</th>
                  <th className="py-2 px-3">Eligibility</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {previewTargetUsers.map((u) => {
                  const ok = isUserEligibleForUnlock(u);
                  return (
                    <tr key={u.id}>
                      <td className="py-2 px-3 font-mono font-medium">{u.username}</td>
                      <td className="py-2 px-3">{u.accountStatus}</td>
                      <td className="py-2 px-3">
                        {u.locked === true
                          ? 'Locked'
                          : u.locked === false
                          ? 'Unlocked'
                          : 'Unknown'}
                      </td>
                      <td className="py-2 px-3">
                        {ok ? (
                          <StatusTag label="Eligible" tone="success" icon="check" />
                        ) : (
                          <StatusTag label="Ineligible" tone="danger" icon="blocked" />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {backendNotice && (
            <div className="p-3.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold">Backend Integration Not Configured</div>
                <p className="leading-relaxed">{backendNotice}</p>
              </div>
            </div>
          )}

          {!backendNotice && (
            <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>
                Phase 1 Notice: Clicking Execute Unlock will verify backend readiness and
                report that local Python/Oracle Fusion execution is not yet attached.
              </span>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
