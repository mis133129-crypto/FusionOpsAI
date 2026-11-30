import React from 'react';
import {
  ArrowRight,
  Bot,
  FileSpreadsheet,
  Link2,
  ShieldCheck,
  UserCheck,
  WifiOff,
  Workflow,
} from 'lucide-react';
import {
  DASHBOARD_CHARTS,
  DEMO_AUTOMATION_WORKFLOWS,
  DEMO_HCM_USERS,
  DEMO_INVENTORY_ITEMS,
  DEMO_PURCHASE_ORDERS,
  DEMO_REPORTS,
} from '../../data/mockData';
import { useApp } from '../../context/AppContext';
import { getRuntimeStatus } from '../../services/backendBridge';
import { isUserEligibleForUnlock } from '../../services/hcmService';
import { getOracleStatusPresentation } from '../../services/oracleConnectionService';
import { getPythonStatusPresentation } from '../../services/pythonBackendService';
import {
  HcmAccountDistributionChart,
  ScmVolumeChart,
} from '../../components/ui/EnterpriseCharts';
import { MetricCard } from '../../components/ui/MetricCard';
import { StatusTag } from '../../components/ui/StatusTag';
import type { OracleConnectionLifecycleStatus } from '../../types';

export const DashboardView: React.FC = () => {
  const {
    navigate,
    connections,
    activityLogs,
    sqliteReady,
    persistenceMode,
    pythonBackendStatus,
    oracleStatuses,
  } = useApp();
  const anyOracleConnected = Object.values(oracleStatuses).some(
    (s) => s.status === 'Connected'
  );
  const anyOracleAuthenticated = Object.values(oracleStatuses).some(
    (s) => s.status === 'Authenticated'
  );
  const runtime = getRuntimeStatus({
    sqliteStoreReady: sqliteReady,
    pythonSidecarConnected: pythonBackendStatus.state === 'Connected',
    oracleFusionConnected: anyOracleConnected,
  });
  const pythonPresentation = getPythonStatusPresentation(pythonBackendStatus.state);

  const lockedHcmCount = DEMO_HCM_USERS.filter((u) => u.locked === true).length;
  const eligibleUnlockCount = DEMO_HCM_USERS.filter(isUserEligibleForUnlock).length;
  const activeWorkersCount = DEMO_HCM_USERS.filter(
    (u) => u.accountStatus === 'Active'
  ).length;
  const openPoCount = DEMO_PURCHASE_ORDERS.filter(
    (p) => p.status === 'Open' || p.status === 'Pending Approval'
  ).length;
  const totalInvQty = DEMO_INVENTORY_ITEMS.reduce(
    (sum, item) => sum + item.onHandQty,
    0
  );

  const primaryConnection = connections[0];
  const primaryOracleStatus: OracleConnectionLifecycleStatus =
    (primaryConnection
      ? oracleStatuses[primaryConnection.id]?.status
      : undefined) ?? 'Disconnected';
  const primaryOraclePresentation =
    getOracleStatusPresentation(primaryOracleStatus);
  const aggregateOraclePresentation = getOracleStatusPresentation(
    anyOracleConnected
      ? 'Connected'
      : anyOracleAuthenticated
      ? 'Authenticated'
      : primaryOracleStatus
  );

  return (
    <div className="space-y-6">
      {/* Welcome & Connection Status Header */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-stretch">
        <div className="xl:col-span-2 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 flex flex-col justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>FusionOps AI</span>
              <span aria-hidden="true">·</span>
              <span>Windows Desktop Foundation</span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-amber-600 dark:text-amber-400">
                Demo Data Mode
              </span>
            </div>
            <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 font-display text-balance">
              Your Intelligent Oracle Fusion Operations Platform
            </h2>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400 max-w-2xl">
              Unified desktop workspace for Oracle Fusion SCM operations, HCM security
              account administration, local Playwright automation playbooks, and audit
              reporting. All figures shown below are realistic sample data until a local
              Python backend and Oracle Fusion OAuth connection are configured.
            </p>
          </div>

          {/* Quick Actions */}
          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate('hcm-users-active-locked')}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Review Locked HCM Users</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('connections')}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Configure Connection</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('ai-assistant')}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Bot className="w-3.5 h-3.5" />
              <span>AI Assistant</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('reports')}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Reports Library</span>
            </button>
          </div>
        </div>

        {/* Oracle Fusion Connection Status Panel */}
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 font-display">
                Oracle Fusion Connection
              </span>
              <StatusTag
                label={primaryOraclePresentation.label}
                tone={primaryOraclePresentation.tone}
                icon={primaryOraclePresentation.icon}
              />
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span>Default Target</span>
                <span className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[180px]">
                  {primaryConnection?.environmentName ?? 'None configured'}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span>Auth Architecture</span>
                <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                  OAuth 2.0 PKCE
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span>Credentials in UI</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  Never Stored
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              {primaryOracleStatus === 'Connected' ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                  Read-only REST verified
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-rose-500" />
                  {primaryOracleStatus === 'Authenticated'
                    ? 'Token stored · run Connection Test'
                    : 'Live API calls idle'}
                </>
              )}
            </span>
            <button
              type="button"
              onClick={() => navigate('connections')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              <span>Manage</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Key Operational Metrics (6-column grid on wide desktop, 3-column on laptop) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <MetricCard
          label="Inventory Transactions"
          value="2,214"
          sublabel={`${totalInvQty.toLocaleString()} units on-hand sample`}
          accentTone="blue"
          onClick={() => navigate('scm-inventory')}
        />
        <MetricCard
          label="Open Purchase Orders"
          value={openPoCount}
          sublabel={`${DEMO_PURCHASE_ORDERS.length} total demo POs`}
          onClick={() => navigate('scm-purchasing')}
        />
        <MetricCard
          label="Active Workers"
          value={activeWorkersCount}
          sublabel="Sample HCM user directory"
          accentTone="emerald"
          onClick={() => navigate('hcm-workforce-analytics')}
        />
        <MetricCard
          label="Locked User Accounts"
          value={lockedHcmCount}
          sublabel={`${eligibleUnlockCount} active & eligible`}
          accentTone="amber"
          onClick={() => navigate('hcm-users-active-locked')}
        />
        <MetricCard
          label="Automation Jobs"
          value={DEMO_AUTOMATION_WORKFLOWS.length}
          sublabel="Templates ready (unconfigured)"
          onClick={() => navigate('automation')}
        />
        <MetricCard
          label="Reports Generated"
          value={DEMO_REPORTS.filter((r) => r.lastGenerated !== null).length}
          sublabel={`${DEMO_REPORTS.length} catalog definitions`}
          onClick={() => navigate('reports')}
        />
      </div>

      {/* SCM Overview & HCM Overview Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
                SCM Operational Volume
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Inventory movements vs. Purchase Order creations · Demo Data
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('scm-analytics')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              View SCM Analytics
            </button>
          </div>
          <ScmVolumeChart data={DASHBOARD_CHARTS.scmWeeklyVolume} />
        </div>

        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
                  HCM Account Hygiene
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Security account status · Demo Data
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('hcm-users-active-locked')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                Inspect
              </button>
            </div>
            <HcmAccountDistributionChart items={DASHBOARD_CHARTS.hcmAccountBreakdown} />
          </div>

          <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800/80 flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
            <span>
              Inactive and suspended accounts are strictly blocked from unlock actions.
            </span>
          </div>
        </div>
      </div>

      {/* Bottom Row: Recent Activities, Automation Activity, System Health */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Recent Activities */}
        <div className="lg:col-span-1 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
              Recent Activities
            </h3>
            <button
              type="button"
              onClick={() => navigate('activity-logs')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              All Logs
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {activityLogs.slice(0, 4).map((log) => (
              <div key={log.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                    {log.action}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                    {log.timestamp.slice(11, 16)}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {log.module} · {log.details}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Automation Activity */}
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
              Automation Activity
            </h3>
            <button
              type="button"
              onClick={() => navigate('automation')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Workbench
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {DEMO_AUTOMATION_WORKFLOWS.slice(0, 3).map((wf) => (
              <div key={wf.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate flex items-center gap-1.5">
                    <Workflow className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                    <span className="truncate">{wf.name}</span>
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>{wf.engine}</span>
                  <span className="text-amber-600 dark:text-amber-400 font-medium">
                    Backend Required
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Local System Health / Desktop Runtime Readiness */}
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
              System Health & Runtime
            </h3>
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              Local Stack
            </span>
          </div>
          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/70">
              <span className="text-slate-600 dark:text-slate-300">Frontend Shell (React + TS)</span>
              <StatusTag label="Ready" tone="success" icon="check" />
            </div>
            <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/70">
              <span className="text-slate-600 dark:text-slate-300">Local Python Service</span>
              <StatusTag
                label={pythonPresentation.label}
                tone={pythonPresentation.tone}
                icon={pythonPresentation.icon}
              />
            </div>
            <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/70">
              <span className="text-slate-600 dark:text-slate-300">Local SQLite Store</span>
              <StatusTag
                label={
                  runtime.sqliteStoreReady
                    ? 'Mounted'
                    : persistenceMode === 'error'
                    ? 'DB Error'
                    : 'Browser Preview'
                }
                tone={
                  runtime.sqliteStoreReady
                    ? 'success'
                    : persistenceMode === 'error'
                    ? 'danger'
                    : 'neutral'
                }
                icon={
                  runtime.sqliteStoreReady
                    ? 'check'
                    : persistenceMode === 'error'
                    ? 'error'
                    : 'info'
                }
              />
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-slate-600 dark:text-slate-300">
                Oracle Fusion Cloud API
              </span>
              <StatusTag
                label={aggregateOraclePresentation.label}
                tone={aggregateOraclePresentation.tone}
                icon={aggregateOraclePresentation.icon}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
