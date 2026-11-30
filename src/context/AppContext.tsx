import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  INITIAL_ACTIVITY_LOGS,
  INITIAL_NOTIFICATIONS,
  ROUTES_META,
} from '../data/mockData';
import { createActivityLogEntry } from '../services/activityLogService';
import { detectTauriRuntime } from '../services/backendBridge';
import { getInitialConnections } from '../services/connectionService';
import {
  addActivityLogRecord,
  bootstrapWorkspaceFromSqlite,
  ConnectionMutationResult,
  deleteAndReloadConnectionProfile,
  mapActivityRecordToEntry,
  saveAndReloadConnectionProfile,
  saveSetting,
} from '../services/persistenceService';
import {
  checkPythonBackendHealth as invokeCheckPythonBackendHealth,
  DEFAULT_UNAVAILABLE_PYTHON_STATUS,
  getPythonBackendStatus as invokeGetPythonBackendStatus,
  PythonBackendStatus,
  startPythonBackend as invokeStartPythonBackend,
  stopPythonBackend as invokeStopPythonBackend,
} from '../services/pythonBackendService';
import {
  ActivityLogEntry,
  ActivityResult,
  AppNotification,
  FusionConnection,
  NavRouteId,
  ThemeMode,
} from '../types';

export type AppPersistenceMode = 'sqlite' | 'browser-fallback' | 'error';
export type PythonBackendAction = 'starting' | 'stopping' | 'checking' | null;

interface AppContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  setTheme: (mode: ThemeMode) => void;
  activeRoute: NavRouteId;
  navigate: (route: NavRouteId) => void;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  expandedGroups: Record<'scm' | 'hcm', boolean>;
  toggleGroup: (group: 'scm' | 'hcm') => void;
  connections: FusionConnection[];
  setConnections: React.Dispatch<React.SetStateAction<FusionConnection[]>>;
  saveConnection: (
    conn: FusionConnection,
    isDefault?: boolean
  ) => Promise<ConnectionMutationResult>;
  deleteConnection: (id: string) => Promise<ConnectionMutationResult>;
  activityLogs: ActivityLogEntry[];
  addActivityLog: (
    module: string,
    action: string,
    result: ActivityResult,
    details: string
  ) => void;
  notifications: AppNotification[];
  markAllNotificationsRead: () => void;
  markNotificationRead: (id: string) => void;
  sqliteReady: boolean;
  persistenceMode: AppPersistenceMode;
  persistenceError: string | null;
  clearPersistenceError: () => void;
  userSettings: Record<string, string>;
  updateUserSetting: (key: string, value: string) => Promise<boolean>;
  pythonBackendStatus: PythonBackendStatus;
  pythonBackendLoading: boolean;
  pythonBackendAction: PythonBackendAction;
  pythonBackendError: string | null;
  refreshPythonBackendStatus: () => Promise<void>;
  startPythonBackend: () => Promise<{ ok: boolean; error?: string }>;
  stopPythonBackend: () => Promise<{ ok: boolean; error?: string }>;
  checkPythonBackendHealth: () => Promise<{ ok: boolean; error?: string }>;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

/**
 * Phase 3 Persistence Boundaries:
 * - Tauri Desktop Mode: Theme, workspace layout preferences, user settings,
 *   non-secret Oracle Fusion connection profiles, and audit activity logs are
 *   persisted locally in SQLite (`fusionops.db` under Tauri app data directory).
 * - Browser Preview Mode: Falls back cleanly to Demo Mode fixtures in memory
 *   and non-sensitive UI preferences in Browser Local Storage.
 * - Security Rule: Passwords, client secrets, OAuth tokens, private keys, and
 *   imported HCM employee records are NEVER stored in SQLite or Local Storage.
 */
const THEME_STORAGE_KEY = 'fusionops_theme';
const SIDEBAR_STORAGE_KEY = 'fusionops_sidebar_collapsed';
const GROUPS_STORAGE_KEY = 'fusionops_expanded_groups';

export function AppProvider({ children }: { children: React.ReactNode }) {
  const isTauri = detectTauriRuntime();

  const [theme, setThemeState] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const [expandedGroups, setExpandedGroups] = useState<Record<'scm' | 'hcm', boolean>>(() => {
    try {
      const saved = localStorage.getItem(GROUPS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          scm: Boolean(parsed.scm),
          hcm: Boolean(parsed.hcm),
        };
      }
    } catch {
      // ignore storage errors
    }
    return { scm: true, hcm: true };
  });

  const [activeRoute, setActiveRoute] = useState<NavRouteId>('dashboard');
  const [connections, setConnections] = useState<FusionConnection[]>(() =>
    isTauri ? [] : getInitialConnections()
  );
  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>(() =>
    isTauri ? [] : INITIAL_ACTIVITY_LOGS
  );
  const [notifications, setNotifications] = useState<AppNotification[]>(
    INITIAL_NOTIFICATIONS
  );

  const [sqliteReady, setSqliteReady] = useState<boolean>(false);
  const [persistenceMode, setPersistenceMode] = useState<AppPersistenceMode>(
    isTauri ? 'sqlite' : 'browser-fallback'
  );
  const [persistenceError, setPersistenceError] = useState<string | null>(null);
  const [userSettings, setUserSettings] = useState<Record<string, string>>({
    default_ai_context: 'General',
    activity_log_limit: '200',
  });
  const [pythonBackendStatus, setPythonBackendStatus] = useState<PythonBackendStatus>(
    () =>
      isTauri
        ? {
            ...DEFAULT_UNAVAILABLE_PYTHON_STATUS,
            state: 'Not Started',
            packagingMode: 'development-python',
            lastError: null,
          }
        : DEFAULT_UNAVAILABLE_PYTHON_STATUS
  );
  const [pythonBackendLoading, setPythonBackendLoading] = useState<boolean>(false);
  const [pythonBackendAction, setPythonBackendAction] =
    useState<PythonBackendAction>(null);
  const [pythonBackendError, setPythonBackendError] = useState<string | null>(null);

  const hydratedFromSqliteRef = useRef(false);
  const sqliteReadyRef = useRef(false);
  const bootstrapPromiseRef = useRef<Promise<boolean> | null>(null);

  const persistSettingToSqlite = useCallback(
    async (key: string, value: string): Promise<boolean> => {
      if (!isTauri) {
        return true;
      }
      if (bootstrapPromiseRef.current) {
        await bootstrapPromiseRef.current;
      }
      if (!sqliteReadyRef.current) {
        return false;
      }
      const res = await saveSetting(key, value);
      if (!res.ok) {
        setPersistenceError(
          res.error || `Failed to save setting "${key}" to local SQLite.`
        );
        return false;
      }
      return true;
    },
    [isTauri]
  );

  useEffect(() => {
    if (!isTauri) {
      setPersistenceMode('browser-fallback');
      sqliteReadyRef.current = false;
      setSqliteReady(false);
      return;
    }

    let cancelled = false;

    const runBootstrap = async (): Promise<boolean> => {
      const result = await bootstrapWorkspaceFromSqlite(getInitialConnections());
      if (cancelled) return false;

      if (!result.ok) {
        sqliteReadyRef.current = false;
        setSqliteReady(false);
        setPersistenceMode('error');
        setPersistenceError(
          result.error || 'Failed to initialize or load local SQLite database.'
        );
        return false;
      }

      sqliteReadyRef.current = true;
      setSqliteReady(true);
      setPersistenceMode('sqlite');
      setPersistenceError(result.warning ?? null);

      const settingsMap = result.settingsMap ?? {};
      if (settingsMap.theme === 'light' || settingsMap.theme === 'dark') {
        setThemeState(settingsMap.theme);
      }
      if (
        settingsMap.sidebar_collapsed === 'true' ||
        settingsMap.sidebar_collapsed === 'false'
      ) {
        setSidebarCollapsed(settingsMap.sidebar_collapsed === 'true');
      }
      if (settingsMap.expanded_groups) {
        try {
          const parsed = JSON.parse(settingsMap.expanded_groups);
          setExpandedGroups({
            scm: Boolean(parsed.scm),
            hcm: Boolean(parsed.hcm),
          });
        } catch {
          // ignore malformed JSON
        }
      }

      setUserSettings((prev) => ({
        ...prev,
        ...settingsMap,
      }));

      setConnections(result.connections ?? []);
      setActivityLogs(result.activityLogs ?? []);
      hydratedFromSqliteRef.current = true;
      return true;
    };

    bootstrapPromiseRef.current = runBootstrap();

    return () => {
      cancelled = true;
    };
  }, [isTauri]);

  const refreshPythonBackendStatus = useCallback(async () => {
    if (!isTauri) {
      setPythonBackendStatus({ ...DEFAULT_UNAVAILABLE_PYTHON_STATUS });
      setPythonBackendError(DEFAULT_UNAVAILABLE_PYTHON_STATUS.lastError);
      return;
    }

    const res = await invokeGetPythonBackendStatus();
    if (res.ok && res.data) {
      setPythonBackendStatus(res.data);
      setPythonBackendError(res.data.lastError);
    } else if (res.error) {
      setPythonBackendError(res.error);
    }
  }, [isTauri]);

  useEffect(() => {
    let cancelled = false;

    const probePython = async () => {
      if (!isTauri) {
        setPythonBackendStatus({ ...DEFAULT_UNAVAILABLE_PYTHON_STATUS });
        setPythonBackendError(DEFAULT_UNAVAILABLE_PYTHON_STATUS.lastError);
        return;
      }
      const res = await invokeGetPythonBackendStatus();
      if (cancelled) return;
      if (res.ok && res.data) {
        setPythonBackendStatus(res.data);
        setPythonBackendError(res.data.lastError);
      } else if (res.error) {
        setPythonBackendStatus((prev) => ({
          ...prev,
          state: 'Error',
          running: false,
          lastError: res.error ?? 'Failed to query Python sidecar status.',
        }));
        setPythonBackendError(res.error);
      }
    };

    void probePython();

    return () => {
      cancelled = true;
    };
  }, [isTauri]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    if (!isTauri) {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, theme);
      } catch {
        // ignore
      }
    } else if (hydratedFromSqliteRef.current && sqliteReady) {
      void persistSettingToSqlite('theme', theme);
    }
  }, [theme, isTauri, sqliteReady, persistSettingToSqlite]);

  useEffect(() => {
    if (!isTauri) {
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarCollapsed));
      } catch {
        // ignore
      }
    } else if (hydratedFromSqliteRef.current && sqliteReady) {
      void persistSettingToSqlite('sidebar_collapsed', String(sidebarCollapsed));
    }
  }, [sidebarCollapsed, isTauri, sqliteReady, persistSettingToSqlite]);

  useEffect(() => {
    const serialized = JSON.stringify(expandedGroups);
    if (!isTauri) {
      try {
        localStorage.setItem(GROUPS_STORAGE_KEY, serialized);
      } catch {
        // ignore
      }
    } else if (hydratedFromSqliteRef.current && sqliteReady) {
      void persistSettingToSqlite('expanded_groups', serialized);
    }
  }, [expandedGroups, isTauri, sqliteReady, persistSettingToSqlite]);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => !prev);
  }, []);

  const toggleGroup = useCallback((group: 'scm' | 'hcm') => {
    setExpandedGroups((prev) => ({
      ...prev,
      [group]: !prev[group],
    }));
  }, []);

  const navigate = useCallback((route: NavRouteId) => {
    setActiveRoute(route);
    if (route.startsWith('scm-')) {
      setExpandedGroups((prev) => (prev.scm ? prev : { ...prev, scm: true }));
    }
    if (route.startsWith('hcm-')) {
      setExpandedGroups((prev) => (prev.hcm ? prev : { ...prev, hcm: true }));
    }
    const meta = ROUTES_META[route];
    if (meta) {
      document.title = `${meta.title} — FusionOps AI`;
    }
  }, []);

  const addActivityLog = useCallback(
    (module: string, action: string, result: ActivityResult, details: string) => {
      if (isTauri) {
        const persistLog = async () => {
          if (bootstrapPromiseRef.current) {
            await bootstrapPromiseRef.current;
          }
          if (!sqliteReadyRef.current) {
            setPersistenceError(
              'Local SQLite database is unavailable; activity log could not be persisted.'
            );
            return;
          }
          const res = await addActivityLogRecord({
            moduleName: module,
            actionType: action,
            status: result,
            description: details,
          });
          if (!res.ok || !res.data) {
            setPersistenceError(
              res.error || 'Failed to persist activity log to local SQLite.'
            );
            return;
          }
          const persistedEntry = mapActivityRecordToEntry(res.data);
          setActivityLogs((prev) => [persistedEntry, ...prev]);
        };
        void persistLog();
        return;
      }

      const entry = createActivityLogEntry(module, action, result, details);
      setActivityLogs((prev) => [entry, ...prev]);
    },
    [isTauri]
  );

  const saveConnection = useCallback(
    async (
      conn: FusionConnection,
      isDefault = false
    ): Promise<ConnectionMutationResult> => {
      if (isTauri) {
        if (bootstrapPromiseRef.current) {
          await bootstrapPromiseRef.current;
        }
        if (!sqliteReadyRef.current) {
          const message =
            'Local SQLite database is unavailable; connection profile was not saved.';
          setPersistenceError(message);
          return { ok: false, error: message };
        }

        const result = await saveAndReloadConnectionProfile(conn, isDefault);
        if (!result.ok || !result.connections) {
          const message =
            result.error ||
            'Failed to save connection profile to local SQLite.';
          setPersistenceError(message);
          return { ok: false, error: message };
        }

        setConnections(result.connections);
        setPersistenceError(null);
        return result;
      }

      setConnections((prev) => {
        const exists = prev.some((c) => c.id === conn.id);
        if (exists) {
          return prev.map((c) => (c.id === conn.id ? conn : c));
        }
        return [conn, ...prev];
      });
      return { ok: true };
    },
    [isTauri]
  );

  const deleteConnection = useCallback(
    async (id: string): Promise<ConnectionMutationResult> => {
      if (isTauri) {
        if (bootstrapPromiseRef.current) {
          await bootstrapPromiseRef.current;
        }
        if (!sqliteReadyRef.current) {
          const message =
            'Local SQLite database is unavailable; connection profile was not deleted.';
          setPersistenceError(message);
          return { ok: false, error: message };
        }

        const result = await deleteAndReloadConnectionProfile(id);
        if (!result.ok || !result.connections) {
          const message =
            result.error ||
            'Failed to delete connection profile from local SQLite.';
          setPersistenceError(message);
          return { ok: false, error: message };
        }

        setConnections(result.connections);
        setPersistenceError(null);
        return result;
      }

      setConnections((prev) => prev.filter((c) => c.id !== id));
      return { ok: true };
    },
    [isTauri]
  );

  const updateUserSetting = useCallback(
    async (key: string, value: string): Promise<boolean> => {
      if (isTauri) {
        if (bootstrapPromiseRef.current) {
          await bootstrapPromiseRef.current;
        }
        if (!sqliteReadyRef.current) {
          setPersistenceError(
            'Local SQLite database is unavailable; setting could not be saved.'
          );
          return false;
        }

        const res = await saveSetting(key, value);
        if (!res.ok || !res.data) {
          setPersistenceError(
            res.error || `Failed to save setting "${key}" to local SQLite.`
          );
          return false;
        }
      }

      setUserSettings((prev) => ({
        ...prev,
        [key]: value,
      }));
      return true;
    },
    [isTauri]
  );

  const clearPersistenceError = useCallback(() => {
    setPersistenceError(null);
  }, []);

  const startPythonBackend = useCallback(async (): Promise<{
    ok: boolean;
    error?: string;
  }> => {
    if (!isTauri) {
      const msg = 'Local Python backend requires the Tauri Windows desktop runtime.';
      setPythonBackendError(msg);
      return { ok: false, error: msg };
    }

    setPythonBackendLoading(true);
    setPythonBackendAction('starting');
    setPythonBackendError(null);
    setPythonBackendStatus((prev) => ({
      ...prev,
      state: 'Starting',
      lastError: null,
    }));

    const res = await invokeStartPythonBackend();
    setPythonBackendLoading(false);
    setPythonBackendAction(null);

    if (res.ok && res.data) {
      setPythonBackendStatus(res.data);
      setPythonBackendError(res.data.lastError);
      if (sqliteReadyRef.current) {
        addActivityLog(
          'Python Sidecar',
          'Started Local Python Backend',
          'Success',
          `Connected PID ${res.data.pid ?? 'unknown'} (${res.data.pythonVersion ?? 'Python'})`
        );
      }
      return { ok: true };
    }

    const errorMessage = res.error || 'Failed to start local Python backend.';
    await refreshPythonBackendStatus();
    setPythonBackendError(errorMessage);
    if (sqliteReadyRef.current) {
      addActivityLog(
        'Python Sidecar',
        'Failed to Start Local Python Backend',
        'Warning',
        errorMessage
      );
    }
    return { ok: false, error: errorMessage };
  }, [isTauri, addActivityLog, refreshPythonBackendStatus]);

  const stopPythonBackend = useCallback(async (): Promise<{
    ok: boolean;
    error?: string;
  }> => {
    if (!isTauri) {
      const msg = 'Local Python backend is not active in Browser Preview mode.';
      setPythonBackendError(msg);
      return { ok: false, error: msg };
    }

    setPythonBackendLoading(true);
    setPythonBackendAction('stopping');
    setPythonBackendError(null);

    const res = await invokeStopPythonBackend();
    setPythonBackendLoading(false);
    setPythonBackendAction(null);

    if (res.ok && res.data) {
      setPythonBackendStatus(res.data);
      setPythonBackendError(res.data.lastError);
      if (sqliteReadyRef.current) {
        addActivityLog(
          'Python Sidecar',
          'Stopped Local Python Backend',
          'Info',
          'Local Python sidecar process stopped gracefully.'
        );
      }
      return { ok: true };
    }

    const errorMessage = res.error || 'Failed to stop local Python backend.';
    await refreshPythonBackendStatus();
    setPythonBackendError(errorMessage);
    return { ok: false, error: errorMessage };
  }, [isTauri, addActivityLog, refreshPythonBackendStatus]);

  const checkPythonBackendHealth = useCallback(async (): Promise<{
    ok: boolean;
    error?: string;
  }> => {
    if (!isTauri) {
      const msg = 'Local Python backend health check requires the Tauri desktop shell.';
      setPythonBackendError(msg);
      return { ok: false, error: msg };
    }

    setPythonBackendLoading(true);
    setPythonBackendAction('checking');
    setPythonBackendError(null);

    const res = await invokeCheckPythonBackendHealth();
    setPythonBackendLoading(false);
    setPythonBackendAction(null);

    if (res.ok && res.data) {
      const healthData = res.data;
      setPythonBackendStatus((prev) => ({
        ...prev,
        state: 'Connected',
        running: true,
        pid: healthData.pid,
        pythonVersion: healthData.pythonVersion,
        lastHealth: healthData,
        lastError: null,
      }));
      setPythonBackendError(null);
      if (sqliteReadyRef.current) {
        addActivityLog(
          'Python Sidecar',
          'Python Backend Health Check',
          'Success',
          `PID ${healthData.pid} healthy (uptime ${healthData.uptimeSeconds.toFixed(1)}s)`
        );
      }
      return { ok: true };
    }

    const errorMessage = res.error || 'Python backend health check failed.';
    await refreshPythonBackendStatus();
    setPythonBackendError(errorMessage);
    if (sqliteReadyRef.current) {
      addActivityLog(
        'Python Sidecar',
        'Python Backend Health Check Failed',
        'Warning',
        errorMessage
      );
    }
    return { ok: false, error: errorMessage };
  }, [isTauri, addActivityLog, refreshPythonBackendStatus]);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const markNotificationRead = useCallback((id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
  }, []);

  return (
    <AppContext.Provider
      value={{
        theme,
        toggleTheme,
        setTheme,
        activeRoute,
        navigate,
        sidebarCollapsed,
        toggleSidebar,
        expandedGroups,
        toggleGroup,
        connections,
        setConnections,
        saveConnection,
        deleteConnection,
        activityLogs,
        addActivityLog,
        notifications,
        markAllNotificationsRead,
        markNotificationRead,
        sqliteReady,
        persistenceMode,
        persistenceError,
        clearPersistenceError,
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
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
