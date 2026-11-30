import React from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  FileSpreadsheet,
  Globe,
  LayoutDashboard,
  Link2,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShoppingCart,
  Truck,
  UserCheck,
  Users,
  Workflow,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { detectTauriRuntime } from '../../services/backendBridge';
import { NavRouteId } from '../../types';

interface NavButtonProps {
  id: NavRouteId;
  label: string;
  icon: React.ReactNode;
  collapsed: boolean;
  nested?: boolean;
}

export const Sidebar: React.FC = () => {
  const {
    activeRoute,
    navigate,
    sidebarCollapsed,
    toggleSidebar,
    expandedGroups,
    toggleGroup,
    sqliteReady,
    pythonBackendStatus,
  } = useApp();
  const isTauri = detectTauriRuntime();
  const runtimeLabel = !isTauri
    ? 'Browser'
    : sqliteReady && pythonBackendStatus.state === 'Connected'
    ? 'SQLite + Py'
    : sqliteReady
    ? 'SQLite'
    : 'Desktop';

  const NavButton: React.FC<NavButtonProps> = ({
    id,
    label,
    icon,
    collapsed,
    nested = false,
  }) => {
    const isActive = activeRoute === id;
    return (
      <button
        type="button"
        onClick={() => navigate(id)}
        title={collapsed ? label : undefined}
        className={`w-full flex items-center gap-2.5 rounded-md text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
          collapsed ? 'justify-center px-2 py-2' : nested ? 'pl-8 pr-2.5 py-1.5' : 'px-2.5 py-2'
        } ${
          isActive
            ? 'bg-blue-600/12 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800/70'
        }`}
      >
        <span className="shrink-0">{icon}</span>
        {!collapsed && <span className="truncate whitespace-nowrap">{label}</span>}
      </button>
    );
  };

  return (
    <aside
      className={`shrink-0 h-screen sticky top-0 flex flex-col bg-white dark:bg-[#0B1221] border-r border-slate-200 dark:border-slate-800/90 transition-[width] duration-150 select-none ${
        sidebarCollapsed ? 'w-[68px]' : 'w-[256px]'
      }`}
    >
      {/* Brand & Collapse Bar */}
      <div
        className={`h-14 shrink-0 flex items-center border-b border-slate-200 dark:border-slate-800/90 ${
          sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
        }`}
      >
        {!sidebarCollapsed && (
          <button
            type="button"
            onClick={() => navigate('dashboard')}
            className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md"
          >
            <div className="w-7 h-7 rounded-md bg-blue-600 flex items-center justify-center shrink-0 shadow-xs">
              <svg
                viewBox="0 0 24 24"
                className="w-4 h-4 text-white"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
              >
                <path d="M4 7h11M4 12h16M4 17h8" strokeLinecap="round" />
                <circle cx="18" cy="17" r="2.2" fill="currentColor" stroke="none" />
              </svg>
            </div>
            <span className="font-display font-semibold text-sm tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
              FusionOps AI
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="w-4 h-4" />
          ) : (
            <PanelLeftClose className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* Scrollable Navigation Tree */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1" aria-label="Primary Navigation">
        <NavButton
          id="dashboard"
          label="Dashboard"
          icon={<LayoutDashboard className="w-4 h-4" />}
          collapsed={sidebarCollapsed}
        />

        {/* SCM Expandable Group */}
        <div className="pt-1.5">
          {!sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => toggleGroup('scm')}
              aria-expanded={expandedGroups.scm}
              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-800/50 transition-colors"
            >
              <span className="flex items-center gap-2.5">
                <Package className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                <span>SCM</span>
              </span>
              {expandedGroups.scm ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
          ) : (
            <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
          )}

          {(sidebarCollapsed || expandedGroups.scm) && (
            <div className="mt-0.5 space-y-0.5">
              <NavButton
                id="scm-inventory"
                label="Inventory Management"
                icon={<Package className="w-4 h-4" />}
                collapsed={sidebarCollapsed}
                nested={!sidebarCollapsed}
              />
              <NavButton
                id="scm-purchasing"
                label="Purchasing"
                icon={<ShoppingCart className="w-4 h-4" />}
                collapsed={sidebarCollapsed}
                nested={!sidebarCollapsed}
              />
              <NavButton
                id="scm-orders"
                label="Order Management"
                icon={<Truck className="w-4 h-4" />}
                collapsed={sidebarCollapsed}
                nested={!sidebarCollapsed}
              />
              <NavButton
                id="scm-analytics"
                label="Supply Chain Analytics"
                icon={<BarChart3 className="w-4 h-4" />}
                collapsed={sidebarCollapsed}
                nested={!sidebarCollapsed}
              />
            </div>
          )}
        </div>

        {/* HCM Expandable Group */}
        <div className="pt-1.5">
          {!sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => toggleGroup('hcm')}
              aria-expanded={expandedGroups.hcm}
              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-800/50 transition-colors"
            >
              <span className="flex items-center gap-2.5">
                <Users className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                <span>HCM</span>
              </span>
              {expandedGroups.hcm ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
          ) : (
            <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
          )}

          {(sidebarCollapsed || expandedGroups.hcm) && (
            <div className="mt-0.5 space-y-0.5">
              {!sidebarCollapsed && (
                <div className="pl-8 pr-2.5 pt-1 pb-0.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                  User Management
                </div>
              )}
              <NavButton
                id="hcm-users-active-locked"
                label="Active & Locked Users"
                icon={<UserCheck className="w-4 h-4" />}
                collapsed={sidebarCollapsed}
                nested={!sidebarCollapsed}
              />
              <NavButton
                id="hcm-workforce-analytics"
                label="Workforce Analytics"
                icon={<BarChart3 className="w-4 h-4" />}
                collapsed={sidebarCollapsed}
                nested={!sidebarCollapsed}
              />
            </div>
          )}
        </div>

        <div className="pt-2 border-t border-slate-200 dark:border-slate-800/80 space-y-0.5">
          <NavButton
            id="automation"
            label="Automation"
            icon={<Workflow className="w-4 h-4" />}
            collapsed={sidebarCollapsed}
          />
          <NavButton
            id="ai-assistant"
            label="AI Assistant"
            icon={<Bot className="w-4 h-4" />}
            collapsed={sidebarCollapsed}
          />
          <NavButton
            id="reports"
            label="Reports"
            icon={<FileSpreadsheet className="w-4 h-4" />}
            collapsed={sidebarCollapsed}
          />
          <NavButton
            id="rest-explorer"
            label="REST Explorer"
            icon={<Globe className="w-4 h-4" />}
            collapsed={sidebarCollapsed}
          />
          <NavButton
            id="connections"
            label="Connections"
            icon={<Link2 className="w-4 h-4" />}
            collapsed={sidebarCollapsed}
          />
          <NavButton
            id="activity-logs"
            label="Activity Logs"
            icon={<ClipboardList className="w-4 h-4" />}
            collapsed={sidebarCollapsed}
          />
          <NavButton
            id="settings"
            label="Settings"
            icon={<Settings className="w-4 h-4" />}
            collapsed={sidebarCollapsed}
          />
        </div>
      </nav>

      {/* Bottom Mode Notice */}
      {!sidebarCollapsed && (
        <div className="p-3 border-t border-slate-200 dark:border-slate-800/90">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Activity className="w-3.5 h-3.5 text-amber-500" />
              Demo Data
            </span>
            <span className="font-mono text-slate-400 dark:text-slate-500">
              {runtimeLabel}
            </span>
          </div>
        </div>
      )}
    </aside>
  );
};
