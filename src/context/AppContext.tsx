import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import {
  INITIAL_ACTIVITY_LOGS,
  INITIAL_NOTIFICATIONS,
  ROUTES_META,
} from '../data/mockData';
import { createActivityLogEntry } from '../services/activityLogService';
import { detectTauriRuntime } from '../services/backendBridge';
import { getInitialConnections } from '../services/connectionService';
import {
  disconnectOracleOAuth as invokeDisconnectOracleOAuth,
  discoverOracleOAuth as invokeDiscoverOracleOAuth,
  getOracleOAuthStatus as invokeGetOracleOAuthStatus,
  OracleConnectionTestOutcome,
  OracleOAuthStatusSummary,
  OracleReadOnlyProbe,
  startOracleOAuth as invokeStartOracleOAuth,
  testOracleConnection as invokeTestOracleConnection,
} from '../services/oracleConnectionService';
import {
  addActivityLogRecord,
  bootstrapWorkspaceFromSqlite,
  ConnectionMutationResult,
  deleteAndReloadConnectionProfile,
  mapActivityRecordToEntry,
  mapProfileRecordToConnection,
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
export type OracleProfileAction =
  | 'discovering'
  | 'authenticating'
  | 'testing'
  | 'disconnecting'
  | null;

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
  oracleStatuses: Record<string, OracleOAuthStatusSummary>;
  oracleActionByProfile: Record<string, OracleProfileAction>;
  refreshOracleOAuthStatus: (profileId: string) => Promise<void>;
  discoverOracleOAuth: (
    profileId: string
  ) => Promise<{ ok: boolean; error?: string }>;
  startOracleOAuth: (
    profileId: string
  ) => Promise<{ ok: boolean; error?: string }>;
  disconnectOracleOAuth: (
    profileId: string
  ) => Promise<{ ok: boolean; error?: string }>;
  testOracleConnection: (
    profileId: string,
    probe?: OracleReadOnlyProbe
  ) => Promise<{
    ok: boolean;
    data?: OracleConnectionTestOutcome;
    error?: string;
  }>;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

/**
 * Persistence & Security Boundaries:
 * - Tauri Desktop Mode: Theme, workspace layout preferences, user settings,
 *   non-secret Oracle Fusion connection profiles, and audit activity logs are
 *   persisted locally in SQLite (`fusionops.db` under Tauri app data directory).
 * - OAuth tokens live strictly in Windows Credential Manager via Rust `keyring`.
 * - Browser Preview Mode: Falls back cleanly to Demo Mode fixtures in memory
 *   and non-sensitive UI preferences in Browser Local Storage.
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

  const [expandedGroups, setExpandedGroups] = useState<
    Record<'scm' | 'hcm', boolean>
  >(() => {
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
  const [pythonBackendStatus, setPythonBackendStatus] =
    useState<PythonBackendStatus>(() =>
      isTauri
        ? {
            ...DEFAULT_UNAVAILABLE_PYTHON_STATUS,
            state: 'Not Started',
            packagingMode: 'development-python',
            lastError: null,
          }
        : DEFAULT_UNAVAILABLE_PYTHON_STATUS
    );
  const [pythonBackendLoading, setPythonBackendLoading] =
    useState<boolean>(false);
  const [pythonBackendAction, setPythonBackendAction] =
    useState<PythonBackendAction>(null);
  const [pythonBackendError, setPythonBackendError] = useState<string | null>(
    null
  );

  const [oracleStatuses, setOracleStatuses] = useState<
    Record<string, OracleOAuthStatusSummary>
  >({});
  const [oracleActionByProfile, setOracleActionByProfile] = useState<
    Record<string, OracleProfileAction>
  >({});

  const hydratedFromSqliteRef = useRef(false);
  const sqliteReadyRef = useRef(false);
  const bootstrapPromiseRef = useRef<Promise<boolean> | null>(null);
  const connectionsRef = useRef<FusionConnection[]>(connections);
  connectionsRef.current = connections;

  const applyOracleStatusSummary = useCallback(
    (summary: OracleOAuthStatusSummary) => {
      setOracleStatuses((prev) => ({
        ...prev,
        [summary.profileId]: summary,
      }));
      setConnections((prev) =>
        prev.map((conn) =>
          conn.id === summary.profileId
            ? {
                ...conn,
                status: summary.status,
                lastTestedAt: summary.lastCheckedAt ?? conn.lastTestedAt,
                lastTestMessage: summary.lastMessage,
                discoveredAuthEndpoint:
                  summary.discoveredAuthEndpoint ??
                  conn.discoveredAuthEndpoint ??
                  '',
                discoveredTokenEndpoint:
                  summary.discoveredTokenEndpoint ??
                  conn.discoveredTokenEndpoint ??
                  '',
                discoveredIssuer:
                  summary.discoveredIssuer ?? conn.discoveredIssuer ?? '',
                discoveredAt: summary.discoveredAt ?? conn.discoveredAt ?? '',
              }
            : conn
        )
      );
    },
    []
  );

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

  const refreshOracleOAuthStatus = useCallback(
    async (profileId: string) => {
      if (!isTauri) return;
      const res = await invokeGetOracleOAuthStatus(profileId);
      if (res.ok && res.data) {
        applyOracleStatusSummary(res.data);
      }
    },
    [isTauri, applyOracleStatusSummary]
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
      const result = await bootstrapWorkspaceFromSqlite(
        getInitialConnections()
      );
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

      const loadedConnections = result.connections ?? [];
      setConnections(loadedConnections);
      setActivityLogs(result.activityLogs ?? []);
      hydratedFromSqliteRef.current = true;

      if (loadedConnections.length > 0) {
        const statusResults = await Promise.all(
          loadedConnections.map((c) => invokeGetOracleOAuthStatus(c.id))
        );
        if (!cancelled) {
          for (const sr of statusResults) {
            if (sr.ok && sr.data) {
              applyOracleStatusSummary(sr.data);
            }
          }
        }
      }

      return true;
    };

    bootstrapPromiseRef.current = runBootstrap();

    return () => {
      cancelled = true;
    };
  }, [isTauri, applyOracleStatusSummary]);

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

  // Listen for asynchronous OAuth PKCE callback completion events emitted by Rust
  useEffect(() => {
    if (!isTauri) return;
    let unlisten: UnlistenFn | null = null;
    let disposed = false;

    void listen<OracleOAuthStatusSummary>(
      'oracle-oauth-status-updated',
      (event) => {
        if (disposed || !event.payload) return;
        const summary = event.payload;
        applyOracleStatusSummary(summary);
        setOracleActionByProfile((prev) => ({
          ...prev,
          [summary.profileId]: null,
        }));

        const targetName =
          connectionsRef.current.find((c) => c.id === summary.profileId)
            ?.environmentName ?? summary.profileId;

        if (summary.status === 'Authenticated') {
          addActivityLog(
            'Oracle OAuth',
            'OAuth PKCE Login Completed',
            'Success',
            `Authenticated "${targetName}" via PKCE and stored session credentials in Windows Credential Manager.`
          );
        } else if (summary.status === 'Access Denied') {
          addActivityLog(
            'Oracle OAuth',
            'OAuth PKCE Login Denied',
            'Warning',
            `Oracle authentication was denied or cancelled for "${targetName}".`
          );
        } else if (summary.status === 'Error') {
          addActivityLog(
            'Oracle OAuth',
            'OAuth PKCE Login Failed',
            'Warning',
            `Authentication error for "${targetName}": ${summary.lastMessage}`
          );
        }
      }
    ).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });

    return () => {
      disposed = true;
      if (unlisten) {
        unlisten();
      }
    };
  }, [isTauri, applyOracleStatusSummary, addActivityLog]);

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
      void persistSettingToSqlite(
        'sidebar_collapsed',
        String(sidebarCollapsed)
      );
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
        await Promise.all(
          result.connections.map((c) => refreshOracleOAuthStatus(c.id))
        );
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
    [isTauri, refreshOracleOAuthStatus]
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
        setOracleStatuses((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setPersistenceError(null);
        return result;
      }

      setConnections((prev) => prev.filter((c) => c.id !== id));
      return { ok: true };
    },
    [isTauri]
  );

  const discoverOracleOAuth = useCallback(
    async (profileId: string): Promise<{ ok: boolean; error?: string }> => {
      const targetName =
        connectionsRef.current.find((c) => c.id === profileId)
          ?.environmentName ?? profileId;

      setOracleActionByProfile((prev) => ({
        ...prev,
        [profileId]: 'discovering',
      }));
      try {
        const res = await invokeDiscoverOracleOAuth(profileId);
        if (!res.ok || !res.data) {
          await refreshOracleOAuthStatus(profileId);
          const errMsg = res.error || 'OAuth metadata discovery failed.';
          if (isTauri && sqliteReadyRef.current) {
            addActivityLog(
              'Oracle OAuth',
              'OAuth Discovery Failed',
              'Warning',
              `Discovery failed for "${targetName}": ${errMsg}`
            );
          }
          return { ok: false, error: errMsg };
        }

        const mapped = mapProfileRecordToConnection(res.data.profile);
        setConnections((prev) =>
          prev.map((c) => (c.id === profileId ? { ...c, ...mapped } : c))
        );
        applyOracleStatusSummary(res.data.status);

        if (isTauri && sqliteReadyRef.current) {
          addActivityLog(
            'Oracle OAuth',
            'OAuth Metadata Discovered',
            'Success',
            `Discovered authorization and token endpoints for "${targetName}" via /.well-known/idcs-configuration.`
          );
        }
        return { ok: true };
      } finally {
        setOracleActionByProfile((prev) => ({ ...prev, [profileId]: null }));
      }
    },
    [isTauri, addActivityLog, applyOracleStatusSummary, refreshOracleOAuthStatus]
  );

  const startOracleOAuth = useCallback(
    async (profileId: string): Promise<{ ok: boolean; error?: string }> => {
      const targetName =
        connectionsRef.current.find((c) => c.id === profileId)
          ?.environmentName ?? profileId;

      setOracleActionByProfile((prev) => ({
        ...prev,
        [profileId]: 'authenticating',
      }));
      const res = await invokeStartOracleOAuth(profileId);
      if (!res.ok || !res.data) {
        setOracleActionByProfile((prev) => ({ ...prev, [profileId]: null }));
        await refreshOracleOAuthStatus(profileId);
        const errMsg = res.error || 'Unable to start Oracle OAuth PKCE flow.';
        if (isTauri && sqliteReadyRef.current) {
          addActivityLog(
            'Oracle OAuth',
            'OAuth PKCE Flow Error',
            'Warning',
            `Could not initiate browser sign-in for "${targetName}": ${errMsg}`
          );
        }
        return { ok: false, error: errMsg };
      }

      applyOracleStatusSummary(res.data);
      if (isTauri && sqliteReadyRef.current) {
        addActivityLog(
          'Oracle OAuth',
          'Started OAuth PKCE Login',
          'Info',
          `Launched system browser for Oracle Identity Domain PKCE sign-in on "${targetName}".`
        );
      }
      return { ok: true };
    },
    [isTauri, addActivityLog, applyOracleStatusSummary, refreshOracleOAuthStatus]
  );

  const disconnectOracleOAuth = useCallback(
    async (profileId: string): Promise<{ ok: boolean; error?: string }> => {
      const targetName =
        connectionsRef.current.find((c) => c.id === profileId)
          ?.environmentName ?? profileId;

      setOracleActionByProfile((prev) => ({
        ...prev,
        [profileId]: 'disconnecting',
      }));
      try {
        const res = await invokeDisconnectOracleOAuth(profileId);
        if (!res.ok || !res.data) {
          const errMsg = res.error || 'Failed to disconnect Oracle session.';
          return { ok: false, error: errMsg };
        }
        applyOracleStatusSummary(res.data);
        if (isTauri && sqliteReadyRef.current) {
          addActivityLog(
            'Oracle OAuth',
            'Disconnected Oracle Session',
            'Info',
            `Cleared stored OAuth credentials from Windows Credential Manager for "${targetName}".`
          );
        }
        return { ok: true };
      } finally {
        setOracleActionByProfile((prev) => ({ ...prev, [profileId]: null }));
      }
    },
    [isTauri, addActivityLog, applyOracleStatusSummary]
  );

  const testOracleConnection = useCallback(
    async (
      profileId: string,
      probe?: OracleReadOnlyProbe
    ): Promise<{
      ok: boolean;
      data?: OracleConnectionTestOutcome;
      error?: string;
    }> => {
      const targetName =
        connectionsRef.current.find((c) => c.id === profileId)
          ?.environmentName ?? profileId;

      setOracleActionByProfile((prev) => ({
        ...prev,
        [profileId]: 'testing',
      }));
      try {
        const res = await invokeTestOracleConnection(profileId, probe);
        if (!res.ok || !res.data) {
          await refreshOracleOAuthStatus(profileId);
          const errMsg = res.error || 'Oracle REST connection test failed.';
          if (isTauri && sqliteReadyRef.current) {
            addActivityLog(
              'Oracle REST',
              'Connection Test Failed',
              'Warning',
              `Read-only connection test failed for "${targetName}": ${errMsg}`
            );
          }
          return { ok: false, error: errMsg };
        }

        applyOracleStatusSummary(res.data.status);
        const connected = res.data.status.status === 'Connected';
        if (isTauri && sqliteReadyRef.current) {
          addActivityLog(
            'Oracle REST',
            connected ? 'Connection Test Passed' : 'Connection Test Completed',
            connected ? 'Success' : 'Warning',
            `${targetName}: GET ${res.data.probeEndpoint} -> HTTP ${res.data.httpStatus ?? 'N/A'} (${res.data.status.status})`
          );
        }
        return { ok: true, data: res.data };
      } finally {
        setOracleActionByProfile((prev) => ({ ...prev, [profileId]: null }));
      }
    },
    [isTauri, addActivityLog, applyOracleStatusSummary, refreshOracleOAuthStatus]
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
      const msg =
        'Local Python backend requires the Tauri Windows desktop runtime.';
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
      const msg =
        'Local Python backend is not active in Browser Preview mode.';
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
      const msg =
        'Local Python backend health check requires the Tauri desktop shell.';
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
        oracleStatuses,
        oracleActionByProfile,
        refreshOracleOAuthStatus,
        discoverOracleOAuth,
        startOracleOAuth,
        disconnectOracleOAuth,
        testOracleConnection,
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
