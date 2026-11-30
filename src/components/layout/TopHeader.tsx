import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  ChevronRight,
  Moon,
  Search,
  Sun,
  User,
  WifiOff,
} from 'lucide-react';
import {
  DEMO_HCM_USERS,
  DEMO_INVENTORY_ITEMS,
  DEMO_PURCHASE_ORDERS,
  DEMO_REPORTS,
  ROUTES_META,
} from '../../data/mockData';
import { useApp } from '../../context/AppContext';
import { NavRouteId } from '../../types';

const AVATAR_URL = './src/assets/images/avatar_fusion_admin_1795998171089.jpg';

interface SearchResult {
  id: string;
  label: string;
  category: string;
  route: NavRouteId;
}

export const TopHeader: React.FC = () => {
  const {
    activeRoute,
    navigate,
    theme,
    toggleTheme,
    connections,
    notifications,
    markAllNotificationsRead,
    markNotificationRead,
  } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  const currentMeta = ROUTES_META[activeRoute] || ROUTES_META.dashboard;
  const unreadCount = notifications.filter((n) => !n.read).length;

  const connectedCount = connections.filter(
    (c) => c.status !== 'Disconnected'
  ).length;

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchRef.current && !searchRef.current.contains(target)) {
        setSearchFocused(false);
      }
      if (notifRef.current && !notifRef.current.contains(target)) {
        setShowNotifications(false);
      }
      if (profileRef.current && !profileRef.current.contains(target)) {
        setShowProfileMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const searchResults = useMemo<SearchResult[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];

    const results: SearchResult[] = [];

    Object.values(ROUTES_META).forEach((r) => {
      if (
        r.title.toLowerCase().includes(q) ||
        r.module.toLowerCase().includes(q)
      ) {
        results.push({
          id: `route-${r.id}`,
          label: r.title,
          category: `Screen · ${r.module}`,
          route: r.id,
        });
      }
    });

    DEMO_HCM_USERS.forEach((u) => {
      if (
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q)
      ) {
        results.push({
          id: `hcm-${u.id}`,
          label: `${u.username} (${u.displayName})`,
          category: 'HCM User · Demo Data',
          route: 'hcm-users-active-locked',
        });
      }
    });

    DEMO_PURCHASE_ORDERS.forEach((po) => {
      if (
        po.poNumber.toLowerCase().includes(q) ||
        po.supplierName.toLowerCase().includes(q)
      ) {
        results.push({
          id: `po-${po.id}`,
          label: `${po.poNumber} — ${po.supplierName}`,
          category: 'SCM Purchasing · Demo Data',
          route: 'scm-purchasing',
        });
      }
    });

    DEMO_INVENTORY_ITEMS.forEach((inv) => {
      if (
        inv.itemNumber.toLowerCase().includes(q) ||
        inv.description.toLowerCase().includes(q)
      ) {
        results.push({
          id: `inv-${inv.id}`,
          label: `${inv.itemNumber} — ${inv.description}`,
          category: 'SCM Inventory · Demo Data',
          route: 'scm-inventory',
        });
      }
    });

    DEMO_REPORTS.forEach((rep) => {
      if (
        rep.name.toLowerCase().includes(q) ||
        rep.code.toLowerCase().includes(q)
      ) {
        results.push({
          id: `rep-${rep.id}`,
          label: rep.name,
          category: 'Reports Library',
          route: 'reports',
        });
      }
    });

    return results.slice(0, 8);
  }, [searchQuery]);

  return (
    <header className="h-14 shrink-0 sticky top-0 z-30 bg-white/95 dark:bg-[#0B1221]/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800/90 px-5 flex items-center justify-between gap-4">
      {/* Left: Page Title & Contextual Breadcrumb */}
      <div className="min-w-0 flex items-center gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {currentMeta.breadcrumb.map((crumb, index) => (
              <React.Fragment key={crumb}>
                {index > 0 && <ChevronRight className="w-3 h-3 shrink-0 text-slate-400" />}
                <span className="truncate">{crumb}</span>
              </React.Fragment>
            ))}
          </div>
          <h1 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display truncate">
            {currentMeta.title}
          </h1>
        </div>
      </div>

      {/* Center: Global Search */}
      <div ref={searchRef} className="relative flex-1 max-w-md hidden sm:block">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchFocused(true);
            }}
            placeholder="Search screens, HCM users, POs, items, reports..."
            aria-label="Global workspace search"
            className="w-full h-8 pl-8 pr-3 text-xs rounded-md bg-slate-100 dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/70 focus:border-blue-500 transition-colors"
          />
        </div>

        {searchFocused && searchQuery.trim().length > 0 && (
          <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl overflow-hidden z-50">
            {searchResults.length === 0 ? (
              <div className="px-3.5 py-3 text-xs text-slate-500 dark:text-slate-400">
                No matching screens or demo records for "{searchQuery}".
              </div>
            ) : (
              <div className="py-1 max-h-72 overflow-y-auto">
                {searchResults.map((res) => (
                  <button
                    key={res.id}
                    type="button"
                    onClick={() => {
                      navigate(res.route);
                      setSearchQuery('');
                      setSearchFocused(false);
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800/80 flex items-center justify-between gap-3 transition-colors"
                  >
                    <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {res.label}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                      {res.category}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right: Connection Status, Notifications, Theme Switcher, User Profile */}
      <div className="flex items-center gap-2 shrink-0">
        {/* Oracle Fusion Connection Status */}
        <button
          type="button"
          onClick={() => navigate('connections')}
          title="Manage Oracle Fusion Connections"
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111A2E] hover:border-slate-300 dark:hover:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <WifiOff className="w-3.5 h-3.5 text-rose-500 shrink-0" />
          <span className="hidden lg:inline">Fusion:</span>
          <span className="text-rose-600 dark:text-rose-400 font-semibold">
            {connectedCount === 0 ? 'Disconnected' : `${connectedCount} Mock`}
          </span>
        </button>

        {/* Notifications */}
        <div ref={notifRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setShowNotifications((prev) => !prev);
              setShowProfileMenu(false);
            }}
            aria-label="Notifications"
            className="relative h-8 w-8 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded bg-blue-600 text-white text-[10px] font-mono font-semibold flex items-center justify-center tabular-nums">
                {unreadCount}
              </span>
            )}
          </button>

          {showNotifications && (
            <div className="absolute right-0 mt-1.5 w-80 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl z-50 overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Notifications
                </span>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllNotificationsRead}
                    className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Mark all read
                  </button>
                )}
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
                {notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => markNotificationRead(n.id)}
                    className={`w-full text-left px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${
                      n.read ? 'opacity-70' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {n.title}
                      </span>
                      <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                        {n.timestamp}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                      {n.message}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Theme Switcher */}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
          title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
          className="h-8 w-8 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-slate-700" />
          )}
        </button>

        {/* User Profile Menu */}
        <div ref={profileRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setShowProfileMenu((prev) => !prev);
              setShowNotifications(false);
            }}
            aria-label="User profile menu"
            className="h-8 pl-1 pr-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            {!avatarFailed ? (
              <img
                src={AVATAR_URL}
                alt="Local ERP Operator"
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-6 h-6 rounded object-cover shrink-0"
              />
            ) : (
              <div className="w-6 h-6 rounded bg-blue-600/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <User className="w-3.5 h-3.5" />
              </div>
            )}
            <span className="text-xs font-medium text-slate-700 dark:text-slate-200 hidden md:inline whitespace-nowrap">
              ERP Operator
            </span>
          </button>

          {showProfileMenu && (
            <div className="absolute right-0 mt-1.5 w-60 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl z-50 overflow-hidden">
              <div className="px-3.5 py-3 border-b border-slate-200 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Local Desktop Operator
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Windows Workstation · Demo Mode
                </div>
              </div>
              <div className="py-1">
                <button
                  type="button"
                  onClick={() => {
                    navigate('connections');
                    setShowProfileMenu(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors"
                >
                  Oracle Fusion Connections
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigate('activity-logs');
                    setShowProfileMenu(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors"
                >
                  Local Activity Logs
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigate('settings');
                    setShowProfileMenu(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors"
                >
                  Application Settings
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
