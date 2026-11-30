import React from 'react';
import { Monitor, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { getRuntimeStatus } from '../../services/backendBridge';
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
  } = useApp();
  const runtime = getRuntimeStatus({ sqliteStoreReady: sqliteReady });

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

          <div className="py-2.5 flex items-center justify-between">
            <div>
              <div className="font-medium text-slate-900 dark:text-slate-100">
                Local Python Sidecar & Playwright Engine
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Future execution of Oracle REST calls and authorized browser automation
              </div>
            </div>
            <StatusTag label="Not Attached" tone="warning" icon="warn" />
          </div>

          <div className="py-2.5 flex items-center justify-between">
            <div>
              <div className="font-medium text-slate-900 dark:text-slate-100">
                AI Service Provider
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Provider endpoints & secrets are managed strictly inside the local backend,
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
