import React from 'react';
import {
  Activity,
  Monitor,
  Moon,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  Sun,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { getRuntimeStatus } from '../../services/backendBridge';
import { getPythonStatusPresentation } from '../../services/pythonBackendService';
import { StatusTag } from '../../components/ui/StatusTag';

export const SettingsView: React.FC = () => {
  const {
    theme,
    setTheme,
    sidebarCollapsed,
    toggleSidebar,
    sqliteReady,
    persistenceMode,
    userSettings,
    updateUserSetting,
    pythonBackendStatus,
    pythonBackendLoading,
    pythonBackendAction,
    pythonBackendError,
    refreshPythonBackendStatus,
    startPythonBackend,
    stopPythonBackend,
    checkPythonBackendHealth,
  } = useApp();

  const pythonConnected = pythonBackendStatus.state === 'Connected';
  const runtime = getRuntimeStatus({
    sqliteStoreReady: sqliteReady,
    pythonSidecarConnected: pythonConnected,
  });
  const pythonPresentation = getPythonStatusPresentation(pythonBackendStatus.state);
  const canStartPython =
    runtime.tauriShellDetected &&
    !pythonBackendLoading &&
    pythonBackendStatus.state !== 'Connected' &&
    pythonBackendStatus.state !== 'Starting';
  const canStopPython =
    runtime.tauriShellDetected &&
    !pythonBackendLoading &&
    (pythonBackendStatus.state === 'Connected' ||
      pythonBackendStatus.state === 'Starting');
  const canCheckHealth =
    runtime.tauriShellDetected &&
    !pythonBackendLoading &&
    pythonBackendStatus.state === 'Connected';
  const effectivePythonError = pythonBackendError ?? pythonBackendStatus.lastError;

  return (
    <div className="space-y-5 max-w-4xl">
      {/* Appearance & Desktop Shell */}
      <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
            Desktop Appearance & Workspace
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {runtime.tauriShellDetected
              ? 'UI preferences and workspace settings are stored in local SQLite (fusionops.db). Credentials and HCM worker records are never stored.'
              : 'In Browser Preview mode, UI layout preferences are stored in Browser Local Storage. Credentials and audit logs are never persisted there.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <div className="p-4 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
              Color Theme
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`flex-1 inline-flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs font-medium border transition-colors ${
                  theme === 'dark'
                    ? 'bg-blue-600 text-white border-blue-500'
                    : 'bg-white dark:bg-[#111A2E] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>Premium Dark</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`flex-1 inline-flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs font-medium border transition-colors ${
                  theme === 'light'
                    ? 'bg-blue-600 text-white border-blue-500'
                    : 'bg-white dark:bg-[#111A2E] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>Enterprise Light</span>
              </button>
            </div>
          </div>

          <div className="p-4 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                Sidebar Navigation Layout
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Currently {sidebarCollapsed ? 'Collapsed (Icon Rail)' : 'Expanded'}
              </div>
            </div>
            <button
              type="button"
              onClick={toggleSidebar}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap"
            >
              {sidebarCollapsed ? 'Expand' : 'Collapse'}
            </button>
          </div>
        </div>

        <div className="p-4 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
              Default AI Context Domain
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Non-secret workspace default persisted in local application settings
            </div>
          </div>
          <select
            aria-label="Default AI Context Domain"
            value={userSettings.default_ai_context ?? 'General'}
            onChange={(e) => void updateUserSetting('default_ai_context', e.target.value)}
            className="h-9 px-3 rounded-md bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="General">General</option>
            <option value="SCM">SCM Operations</option>
            <option value="HCM">HCM Security</option>
          </select>
        </div>
      </section>

      {/* Local Desktop Architecture Stack */}
      <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Monitor className="w-4 h-4 text-blue-500" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
            Windows Desktop Runtime Stack (Tauri 2 + Python + SQLite)
          </h2>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
          <div className="py-2.5 flex items-center justify-between">
            <div>
              <div className="font-medium text-slate-900 dark:text-slate-100">
                Frontend Application Layer
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                React + TypeScript + Tailwind CSS
              </div>
            </div>
            <StatusTag label="Active" tone="success" icon="check" />
          </div>

          <div className="py-2.5 flex items-center justify-between">
            <div>
              <div className="font-medium text-slate-900 dark:text-slate-100">
                Tauri 2 Native Desktop Bridge
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Windows native desktop shell & typed Rust IPC commands
              </div>
            </div>
            <StatusTag
              label={runtime.tauriShellDetected ? 'Detected' : 'Browser Preview'}
              tone={runtime.tauriShellDetected ? 'success' : 'info'}
              icon={runtime.tauriShellDetected ? 'check' : 'info'}
            />
          </div>

          <div className="py-2.5 flex items-center justify-between">
            <div>
              <div className="font-medium text-slate-900 dark:text-slate-100">
                Local SQLite Persistence Store (fusionops.db)
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Stores UI settings, non-secret connection profiles, and operational audit logs
              </div>
            </div>
            <StatusTag
              label={
                runtime.sqliteStoreReady
                  ? 'Mounted (SQLite)'
                  : persistenceMode === 'error'
                  ? 'Initialization Error'
                  : 'Browser Fallback'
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

          <div className="py-3 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="font-medium text-slate-900 dark:text-slate-100">
                  Local Python Sidecar Backend
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Supervised JSON Lines (stdio) local service — lifecycle, ping &amp; health checks only
                </div>
              </div>
              <StatusTag
                label={pythonPresentation.label}
                tone={pythonPresentation.tone}
                icon={pythonPresentation.icon}
              />
            </div>

            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                <div>
                  <span className="text-slate-400 dark:text-slate-500 block">Protocol</span>
                  <span className="font-mono text-slate-700 dark:text-slate-200">
                    {pythonBackendStatus.runtimeInfo?.protocol ?? 'jsonl-stdio-v1'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 dark:text-slate-500 block">Runtime Mode</span>
                  <span className="font-mono text-slate-700 dark:text-slate-200">
                    {pythonBackendStatus.packagingMode}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 dark:text-slate-500 block">Python Version</span>
                  <span className="font-mono text-slate-700 dark:text-slate-200">
                    {pythonBackendStatus.pythonVersion ?? '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 dark:text-slate-500 block">Process PID</span>
                  <span className="font-mono text-slate-700 dark:text-slate-200">
                    {pythonBackendStatus.pid ?? '—'}
                  </span>
                </div>
              </div>

              {pythonBackendStatus.lastHealth && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  Last Health: {pythonBackendStatus.lastHealth.status} · uptime{' '}
                  {pythonBackendStatus.lastHealth.uptimeSeconds.toFixed(1)}s ·{' '}
                  {pythonBackendStatus.lastHealth.timestamp}
                </div>
              )}

              {effectivePythonError && (
                <div className="px-2.5 py-2 rounded border border-amber-500/25 bg-amber-500/10 text-[11px] text-amber-700 dark:text-amber-300">
                  {effectivePythonError}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={!canStartPython}
                  onClick={() => void startPythonBackend()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-45 disabled:cursor-not-allowed text-white transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>
                    {pythonBackendAction === 'starting' ? 'Starting...' : 'Start Backend'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={!canStopPython}
                  onClick={() => void stopPythonBackend()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 transition-colors"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>
                    {pythonBackendAction === 'stopping' ? 'Stopping...' : 'Stop Backend'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={!canCheckHealth}
                  onClick={() => void checkPythonBackendHealth()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 transition-colors"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>
                    {pythonBackendAction === 'checking' ? 'Checking...' : 'Health Check'}
                  </span>
                </button>
                {runtime.tauriShellDetected && (
                  <button
                    type="button"
                    disabled={pythonBackendLoading}
                    onClick={() => void refreshPythonBackendStatus()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-45 transition-colors"
                    title="Refresh Python sidecar status"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Refresh</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="py-2.5 flex items-center justify-between">
            <div>
              <div className="font-medium text-slate-900 dark:text-slate-100">
                Playwright Browser Engine
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Architectural placeholder only — browser launches and credential automation remain disabled
              </div>
            </div>
            <StatusTag label="Placeholder Only" tone="neutral" icon="info" />
          </div>

          <div className="py-2.5 flex items-center justify-between">
            <div>
              <div className="font-medium text-slate-900 dark:text-slate-100">
                AI Service Provider
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Provider endpoints &amp; secrets are managed strictly inside the local backend,
                never in frontend code.
              </div>
            </div>
            <StatusTag label="Unconfigured" tone="warning" icon="warn" />
          </div>
        </div>
      </section>

      {/* Safety & Governance Rules */}
      <section className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-500" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
            Operational Safety Guardrails
          </h2>
        </div>
        <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-400 list-disc pl-5">
          <li>
            HCM account unlocks always require manual selection and explicit confirmation
            preview.
          </li>
          <li>
            Inactive and suspended worker accounts are permanently excluded from bulk
            unlock eligibility.
          </li>
          <li>
            Oracle Fusion credentials are never stored in browser storage or frontend
            source code; future authentication uses OAuth 2.0 Authorization Code + PKCE.
          </li>
        </ul>
      </section>
    </div>
  );
};
