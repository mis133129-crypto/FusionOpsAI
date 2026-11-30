import React, { useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock,
  Globe,
  Link2,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { detectTauriRuntime } from '../../services/backendBridge';
import {
  ConnectionValidationResult,
  DEFAULT_OAUTH_REDIRECT_URI,
  NewConnectionInput,
  runMockConnectionTest,
  validateConnectionInput,
} from '../../services/connectionService';
import {
  getOracleStatusPresentation,
  OracleReadOnlyProbe,
} from '../../services/oracleConnectionService';
import {
  AuthMethod,
  FusionConnection,
  OracleConnectionLifecycleStatus,
  ValidationStepState,
} from '../../types';
import { Modal } from '../../components/ui/Modal';
import { StatusTag } from '../../components/ui/StatusTag';

function resolveProfileLifecycleStatus(
  conn: FusionConnection,
  summaryStatus?: OracleConnectionLifecycleStatus
): OracleConnectionLifecycleStatus {
  if (summaryStatus) return summaryStatus;
  if (
    conn.status === 'Not Configured' ||
    conn.status === 'Configuration Invalid' ||
    conn.status === 'OAuth Discovery Failed' ||
    conn.status === 'Ready to Authenticate' ||
    conn.status === 'Authenticating' ||
    conn.status === 'Authenticated' ||
    conn.status === 'Connected' ||
    conn.status === 'Authentication Expired' ||
    conn.status === 'Access Denied' ||
    conn.status === 'Disconnected' ||
    conn.status === 'Error'
  ) {
    return conn.status;
  }
  return 'Not Configured';
}

export const ConnectionsView: React.FC = () => {
  const {
    connections,
    setConnections,
    saveConnection,
    deleteConnection,
    addActivityLog,
    oracleStatuses,
    oracleActionByProfile,
    discoverOracleOAuth,
    startOracleOAuth,
    disconnectOracleOAuth,
    testOracleConnection,
  } = useApp();

  const isTauri = detectTauriRuntime();

  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [editingConn, setEditingConn] = useState<FusionConnection | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formState, setFormState] = useState<NewConnectionInput>({
    environmentName: '',
    environmentType: 'Sandbox',
    fusionBaseUrl: 'https://',
    identityDomain: '',
    authMethod: 'OAuth 2.0 Authorization Code + PKCE',
    oauthClientId: '',
    pkceRedirectUri: DEFAULT_OAUTH_REDIRECT_URI,
    oauthScope: '',
    notes: '',
  });
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [profileFeedback, setProfileFeedback] = useState<
    Record<string, { tone: 'success' | 'error' | 'info'; message: string }>
  >({});
  const [probeChoiceByProfile, setProbeChoiceByProfile] = useState<
    Record<string, OracleReadOnlyProbe>
  >({});

  const [testModalConn, setTestModalConn] = useState<FusionConnection | null>(
    null
  );
  const [testResult, setTestResult] =
    useState<ConnectionValidationResult | null>(null);

  const openAddModal = () => {
    setEditingConn(null);
    setFormErrors([]);
    setFormState({
      environmentName: '',
      environmentType: 'Sandbox',
      fusionBaseUrl: 'https://',
      identityDomain: '',
      authMethod: 'OAuth 2.0 Authorization Code + PKCE',
      oauthClientId: '',
      pkceRedirectUri: DEFAULT_OAUTH_REDIRECT_URI,
      oauthScope: '',
      notes: '',
    });
    setProfileModalOpen(true);
  };

  const openEditModal = (conn: FusionConnection) => {
    setEditingConn(conn);
    setFormErrors([]);
    setFormState({
      environmentName: conn.environmentName,
      environmentType: conn.environmentType,
      fusionBaseUrl: conn.fusionBaseUrl,
      identityDomain: conn.identityDomain,
      authMethod: conn.authMethod,
      oauthClientId: conn.oauthClientId ?? '',
      pkceRedirectUri: conn.pkceRedirectUri || DEFAULT_OAUTH_REDIRECT_URI,
      oauthScope: conn.oauthScope ?? '',
      notes: conn.notes ?? '',
    });
    setProfileModalOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateConnectionInput(formState);
    if (!validation.valid) {
      setFormErrors(validation.errors);
      return;
    }

    const isEditing = Boolean(editingConn);
    const existingIndex = editingConn
      ? connections.findIndex((c) => c.id === editingConn.id)
      : -1;
    const shouldBeDefault = isEditing
      ? existingIndex === 0
      : connections.length === 0;

    const updatedConn: FusionConnection = {
      id: editingConn?.id ?? `conn-${Date.now()}`,
      environmentName: formState.environmentName.trim(),
      environmentType: formState.environmentType,
      fusionBaseUrl: formState.fusionBaseUrl.trim().replace(/\/+$/, ''),
      identityDomain: formState.identityDomain.trim().replace(/\/+$/, ''),
      authMethod: formState.authMethod,
      status: editingConn?.status ?? 'Not Configured',
      lastTestedAt: editingConn?.lastTestedAt ?? null,
      lastTestMessage: isEditing
        ? 'Updated locally.'
        : 'Saved locally (Not authenticated).',
      pkceRedirectUri:
        formState.pkceRedirectUri?.trim() || DEFAULT_OAUTH_REDIRECT_URI,
      oauthClientId: formState.oauthClientId?.trim() ?? '',
      oauthScope: formState.oauthScope?.trim() ?? '',
      discoveredAuthEndpoint:
        editingConn?.identityDomain === formState.identityDomain.trim()
          ? editingConn.discoveredAuthEndpoint
          : '',
      discoveredTokenEndpoint:
        editingConn?.identityDomain === formState.identityDomain.trim()
          ? editingConn.discoveredTokenEndpoint
          : '',
      discoveredIssuer:
        editingConn?.identityDomain === formState.identityDomain.trim()
          ? editingConn.discoveredIssuer
          : '',
      discoveredAt:
        editingConn?.identityDomain === formState.identityDomain.trim()
          ? editingConn.discoveredAt
          : '',
      notes: formState.notes?.trim() || undefined,
    };

    setIsSaving(true);
    const saveResult = await saveConnection(updatedConn, shouldBeDefault);
    setIsSaving(false);

    if (!saveResult.ok) {
      setFormErrors([
        saveResult.error ||
          'Unable to save connection profile to local SQLite database.',
      ]);
      return;
    }

    addActivityLog(
      'Connections',
      isEditing ? 'Updated Environment Profile' : 'Added Environment Profile',
      'Info',
      `${isEditing ? 'Updated' : 'Created'} "${updatedConn.environmentName}" (${updatedConn.authMethod}).`
    );
    setProfileModalOpen(false);
    setEditingConn(null);
    setFormErrors([]);
  };

  const handleDiscoverOAuth = async (conn: FusionConnection) => {
    setProfileFeedback((prev) => ({
      ...prev,
      [conn.id]: {
        tone: 'info',
        message: 'Querying /.well-known/idcs-configuration...',
      },
    }));
    const res = await discoverOracleOAuth(conn.id);
    if (!res.ok) {
      setProfileFeedback((prev) => ({
        ...prev,
        [conn.id]: {
          tone: 'error',
          message: res.error || 'OAuth metadata discovery failed.',
        },
      }));
      return;
    }
    setProfileFeedback((prev) => ({
      ...prev,
      [conn.id]: {
        tone: 'success',
        message:
          'Discovered OAuth authorization and token endpoints from Oracle Identity Domain.',
      },
    }));
  };

  const handleStartOAuth = async (conn: FusionConnection) => {
    setProfileFeedback((prev) => ({
      ...prev,
      [conn.id]: {
        tone: 'info',
        message:
          'Launching system browser for Oracle Identity Domain PKCE sign-in...',
      },
    }));
    const res = await startOracleOAuth(conn.id);
    if (!res.ok) {
      setProfileFeedback((prev) => ({
        ...prev,
        [conn.id]: {
          tone: 'error',
          message: res.error || 'Unable to launch Oracle OAuth sign-in.',
        },
      }));
      return;
    }
    setProfileFeedback((prev) => ({
      ...prev,
      [conn.id]: {
        tone: 'info',
        message:
          'Waiting for Oracle sign-in callback on loopback listener (127.0.0.1)...',
      },
    }));
  };

  const handleOracleRestTest = async (conn: FusionConnection) => {
    const selectedProbe: OracleReadOnlyProbe =
      probeChoiceByProfile[conn.id] ??
      (conn.oauthScope?.toLowerCase().includes('hcmrestapi') &&
      !conn.oauthScope?.toLowerCase().includes('fscmrestapi')
        ? 'hcmDescribe'
        : 'fscmDescribe');

    setProfileFeedback((prev) => ({
      ...prev,
      [conn.id]: {
        tone: 'info',
        message: 'Running read-only Oracle Fusion REST metadata probe...',
      },
    }));

    const res = await testOracleConnection(conn.id, selectedProbe);
    if (!res.ok || !res.data) {
      setProfileFeedback((prev) => ({
        ...prev,
        [conn.id]: {
          tone: 'error',
          message: res.error || 'Oracle Fusion connection test failed.',
        },
      }));
      return;
    }

    const connected = res.data.status.status === 'Connected';
    setProfileFeedback((prev) => ({
      ...prev,
      [conn.id]: {
        tone: connected ? 'success' : 'error',
        message: res.data!.status.lastMessage,
      },
    }));
  };

  const handleDisconnectOAuth = async (conn: FusionConnection) => {
    const res = await disconnectOracleOAuth(conn.id);
    if (!res.ok) {
      setProfileFeedback((prev) => ({
        ...prev,
        [conn.id]: {
          tone: 'error',
          message: res.error || 'Failed to disconnect Oracle session.',
        },
      }));
      return;
    }
    setProfileFeedback((prev) => ({
      ...prev,
      [conn.id]: {
        tone: 'info',
        message:
          'Disconnected and removed stored OAuth credentials from Windows Credential Manager.',
      },
    }));
  };

  const handleLocalFormatCheck = (conn: FusionConnection) => {
    const result = runMockConnectionTest(conn);
    setTestModalConn(conn);
    setTestResult(result);

    const nowStr = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    setConnections((prev) =>
      prev.map((c) =>
        c.id === conn.id
          ? {
              ...c,
              lastTestedAt: `Format checked at ${nowStr}`,
              lastTestMessage: result.profileFormatValid
                ? 'Local profile syntax is valid.'
                : 'Profile format check failed.',
            }
          : c
      )
    );

    addActivityLog(
      'Connections',
      `Format Diagnostics: ${conn.environmentName}`,
      result.profileFormatValid ? 'Info' : 'Warning',
      result.profileFormatValid
        ? 'Local URL/Domain format validated without initiating network calls.'
        : 'Profile format validation failed URL/Domain checks.'
    );
  };

  const handleRemoveConnection = async (conn: FusionConnection) => {
    const delResult = await deleteConnection(conn.id);
    if (!delResult.ok) {
      return;
    }
    addActivityLog(
      'Connections',
      'Removed Environment Profile',
      'Info',
      `Removed "${conn.environmentName}" from saved connection profiles.`
    );
  };

  const renderStateBadge = (state: ValidationStepState) => {
    switch (state) {
      case 'Passed':
        return <StatusTag label="Passed" tone="success" icon="check" />;
      case 'Failed':
        return <StatusTag label="Failed" tone="danger" icon="error" />;
      case 'Not Configured':
        return <StatusTag label="Not Configured" tone="warning" icon="warn" />;
      case 'Not Tested':
      default:
        return <StatusTag label="Not Tested" tone="neutral" icon="info" />;
    }
  };

  const renderStateIcon = (state: ValidationStepState) => {
    switch (state) {
      case 'Passed':
        return (
          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
        );
      case 'Failed':
        return <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />;
      case 'Not Configured':
        return (
          <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
        );
      case 'Not Tested':
      default:
        return <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />;
    }
  };

  return (
    <div className="space-y-5">
      {/* Security & PKCE Architecture Banner */}
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Oracle Fusion OAuth 2.0 Authorization Code + PKCE (S256) · Zero-Token UI Policy
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Configure an OCI Identity Domain <strong>Mobile Application</strong>{' '}
            (public client, no client secret). Authentication opens your system
            browser, captures the exact loopback callback in Rust, stores tokens
            exclusively in Windows Credential Manager, and verifies connectivity
            using read-only GET probes.
          </p>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Connection</span>
        </button>
      </div>

      {!isTauri && (
        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200">
          Browser Preview Mode: Profile editing and local format diagnostics are
          available here, while live OAuth PKCE browser sign-in, Windows
          Credential Manager token storage, and Oracle REST probes require the
          Tauri desktop runtime on Windows.
        </div>
      )}

      {/* Environment Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {connections.map((conn) => {
          const summary = oracleStatuses[conn.id];
          const lifecycleStatus = resolveProfileLifecycleStatus(
            conn,
            summary?.status
          );
          const statusPresentation =
            getOracleStatusPresentation(lifecycleStatus);
          const activeAction = oracleActionByProfile[conn.id] ?? null;
          const feedback = profileFeedback[conn.id];

          const authEndpoint =
            summary?.discoveredAuthEndpoint ||
            conn.discoveredAuthEndpoint ||
            '';
          const tokenEndpoint =
            summary?.discoveredTokenEndpoint ||
            conn.discoveredTokenEndpoint ||
            '';
          const hasDiscovery = Boolean(authEndpoint && tokenEndpoint);
          const hasClientAndScope =
            Boolean(conn.oauthClientId?.trim()) &&
            Boolean(conn.oauthScope?.trim());
          const canConnect =
            isTauri &&
            hasDiscovery &&
            hasClientAndScope &&
            conn.authMethod === 'OAuth 2.0 Authorization Code + PKCE' &&
            activeAction === null;
          const hasActiveSessionOrToken = Boolean(
            summary?.hasToken ||
              lifecycleStatus === 'Authenticating' ||
              lifecycleStatus === 'Authenticated' ||
              lifecycleStatus === 'Connected' ||
              lifecycleStatus === 'Authentication Expired' ||
              lifecycleStatus === 'Access Denied'
          );

          const defaultProbe: OracleReadOnlyProbe =
            probeChoiceByProfile[conn.id] ??
            (conn.oauthScope?.toLowerCase().includes('hcmrestapi') &&
            !conn.oauthScope?.toLowerCase().includes('fscmrestapi')
              ? 'hcmDescribe'
              : 'fscmDescribe');

          return (
            <div
              key={conn.id}
              className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <Link2 className="w-4 h-4 text-blue-500 shrink-0" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display truncate">
                      {conn.environmentName}
                    </h3>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {conn.environmentType} · {conn.authMethod}
                  </div>
                </div>
                <StatusTag
                  label={statusPresentation.label}
                  tone={statusPresentation.tone}
                  icon={statusPresentation.icon}
                />
              </div>

              <div className="grid grid-cols-1 gap-2 p-3 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">
                    Fusion Base URL
                  </span>
                  <span className="font-mono text-[11px] text-slate-800 dark:text-slate-200 truncate">
                    {conn.fusionBaseUrl}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">
                    Identity Domain
                  </span>
                  <span className="font-mono text-[11px] text-slate-800 dark:text-slate-200 truncate">
                    {conn.identityDomain}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">
                    OAuth Client ID
                  </span>
                  <span className="font-mono text-[11px] text-slate-800 dark:text-slate-200 truncate">
                    {conn.oauthClientId?.trim() || 'Not configured'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">
                    PKCE Redirect URI
                  </span>
                  <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate">
                    {conn.pkceRedirectUri || DEFAULT_OAUTH_REDIRECT_URI}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">
                    OAuth Scope
                  </span>
                  <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate">
                    {conn.oauthScope?.trim() || 'Not configured'}
                  </span>
                </div>
                {hasDiscovery && (
                  <div className="pt-1.5 mt-1 border-t border-slate-200 dark:border-slate-800 space-y-1">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-slate-500 dark:text-slate-400 shrink-0">
                        Auth Endpoint
                      </span>
                      <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400 truncate">
                        {authEndpoint}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-slate-500 dark:text-slate-400 shrink-0">
                        Token Endpoint
                      </span>
                      <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400 truncate">
                        {tokenEndpoint}
                      </span>
                    </div>
                  </div>
                )}
                {summary?.hasToken && (
                  <div className="pt-1.5 mt-1 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                    <span className="text-slate-500 dark:text-slate-400 shrink-0">
                      Credential Store
                    </span>
                    <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium truncate">
                      Windows Credential Manager
                      {summary.tokenExpiresAt
                        ? ` · Expires ${summary.tokenExpiresAt}`
                        : ''}
                    </span>
                  </div>
                )}
                {summary?.lastProbeEndpoint && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-500 dark:text-slate-400 shrink-0">
                      Last REST Probe
                    </span>
                    <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate">
                      GET {summary.lastProbeEndpoint} (HTTP{' '}
                      {summary.lastHttpStatus ?? '—'})
                    </span>
                  </div>
                )}
              </div>

              {(feedback || summary?.errorDetail) && (
                <div
                  className={`p-2.5 rounded-md border text-[11px] leading-relaxed ${
                    feedback?.tone === 'success'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : feedback?.tone === 'error' || summary?.errorDetail
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                      : 'bg-blue-500/10 border-blue-500/30 text-blue-700 dark:text-blue-300'
                  }`}
                >
                  {feedback?.message ?? summary?.errorDetail}
                </div>
              )}

              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {summary?.lastMessage ?? conn.lastTestMessage}
              </div>

              {/* Action Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!isTauri || activeAction !== null}
                    onClick={() => void handleDiscoverOAuth(conn)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                    title="Fetch /.well-known/idcs-configuration from Identity Domain"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>
                      {activeAction === 'discovering'
                        ? 'Discovering...'
                        : 'Discover OAuth'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={!canConnect}
                    onClick={() => void handleStartOAuth(conn)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-45 disabled:cursor-not-allowed text-white transition-colors"
                    title="Open system browser for Oracle Identity Domain PKCE sign-in"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>
                      {activeAction === 'authenticating' ||
                      lifecycleStatus === 'Authenticating'
                        ? 'Awaiting Browser...'
                        : 'Connect to Oracle'}
                    </span>
                  </button>

                  <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden">
                    <select
                      aria-label={`Read-only probe for ${conn.environmentName}`}
                      value={defaultProbe}
                      disabled={!isTauri || activeAction !== null}
                      onChange={(e) =>
                        setProbeChoiceByProfile((prev) => ({
                          ...prev,
                          [conn.id]: e.target.value as OracleReadOnlyProbe,
                        }))
                      }
                      className="h-7 px-2 text-[11px] bg-slate-50 dark:bg-[#0B1221] text-slate-700 dark:text-slate-300 border-r border-slate-200 dark:border-slate-700"
                    >
                      <option value="fscmDescribe">FSCM Probe</option>
                      <option value="hcmDescribe">HCM Probe</option>
                    </select>
                    <button
                      type="button"
                      disabled={
                        !isTauri ||
                        !summary?.hasToken ||
                        activeAction !== null
                      }
                      onClick={() => void handleOracleRestTest(conn)}
                      className="inline-flex items-center gap-1.5 px-2.5 h-7 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                      title="Execute read-only GET /describe probe with stored Bearer token"
                    >
                      <Activity className="w-3.5 h-3.5" />
                      <span>
                        {activeAction === 'testing'
                          ? 'Testing...'
                          : 'Connection Test'}
                      </span>
                    </button>
                  </div>

                  {hasActiveSessionOrToken && (
                    <button
                      type="button"
                      disabled={!isTauri || activeAction !== null}
                      onClick={() => void handleDisconnectOAuth(conn)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 disabled:opacity-45 transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Disconnect</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleLocalFormatCheck(conn)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    title="Run local URL & configuration format validation"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Format Check</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(conn)}
                    aria-label={`Edit ${conn.environmentName}`}
                    className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-blue-500 hover:border-blue-500/40 transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveConnection(conn)}
                    aria-label={`Remove ${conn.environmentName}`}
                    className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-500 hover:border-rose-500/40 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add / Edit Connection Modal */}
      <Modal
        open={profileModalOpen}
        onClose={() => {
          setProfileModalOpen(false);
          setEditingConn(null);
        }}
        title={
          editingConn
            ? `Edit Environment — ${editingConn.environmentName}`
            : 'Add Oracle Fusion Environment'
        }
        subtitle="Non-secret OAuth 2.0 PKCE profile configuration. Passwords and client secrets are never stored."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveProfile} className="space-y-3.5 text-xs">
          {formErrors.length > 0 && (
            <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 space-y-1">
              {formErrors.map((err) => (
                <div key={err}>{err}</div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1">
              <label className="font-medium text-slate-700 dark:text-slate-300 block">
                Environment Name
              </label>
              <input
                type="text"
                required
                value={formState.environmentName}
                onChange={(e) =>
                  setFormState((s) => ({
                    ...s,
                    environmentName: e.target.value,
                  }))
                }
                placeholder="e.g. Fusion UAT3"
                className="w-full h-9 px-3 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-slate-700 dark:text-slate-300 block">
                Tier
              </label>
              <select
                value={formState.environmentType}
                onChange={(e) =>
                  setFormState((s) => ({
                    ...s,
                    environmentType: e.target
                      .value as NewConnectionInput['environmentType'],
                  }))
                }
                className="w-full h-9 px-2.5 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              >
                <option value="Sandbox">Sandbox</option>
                <option value="DEV">DEV</option>
                <option value="TEST">TEST</option>
                <option value="PROD">PROD</option>
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-medium text-slate-700 dark:text-slate-300 block">
              Fusion Base URL
            </label>
            <input
              type="url"
              required
              value={formState.fusionBaseUrl}
              onChange={(e) =>
                setFormState((s) => ({ ...s, fusionBaseUrl: e.target.value }))
              }
              placeholder="https://tenant-dev1.fa.ocs.oraclecloud.com"
              className="w-full h-9 px-3 font-mono rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="space-y-1">
            <label className="font-medium text-slate-700 dark:text-slate-300 block">
              OCI Identity Domain URL / Host
            </label>
            <input
              type="text"
              required
              value={formState.identityDomain}
              onChange={(e) =>
                setFormState((s) => ({ ...s, identityDomain: e.target.value }))
              }
              placeholder="idcs-xxxxxxxxxxxxxxxx.identity.oraclecloud.com"
              className="w-full h-9 px-3 font-mono rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="space-y-1">
            <label className="font-medium text-slate-700 dark:text-slate-300 block">
              Authentication Method
            </label>
            <select
              value={formState.authMethod}
              onChange={(e) =>
                setFormState((s) => ({
                  ...s,
                  authMethod: e.target.value as AuthMethod,
                }))
              }
              className="w-full h-9 px-2.5 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              <option value="OAuth 2.0 Authorization Code + PKCE">
                OAuth 2.0 Authorization Code + PKCE (Mobile Application)
              </option>
              <option value="OAuth 2.0 Client Credentials (Future)">
                OAuth 2.0 Client Credentials (Unsupported for Fusion REST)
              </option>
            </select>
            {formState.authMethod !== 'OAuth 2.0 Authorization Code + PKCE' && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400">
                Oracle Fusion Applications REST APIs require Authorization Code
                + PKCE for interactive desktop access; Client Credentials is
                disabled.
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label className="font-medium text-slate-700 dark:text-slate-300 block">
              OAuth Client ID (Public Mobile Application)
            </label>
            <input
              type="text"
              value={formState.oauthClientId ?? ''}
              onChange={(e) =>
                setFormState((s) => ({ ...s, oauthClientId: e.target.value }))
              }
              placeholder="e.g. 9f2a1c4b8e7d4f60a1b2c3d4e5f60718"
              className="w-full h-9 px-3 font-mono rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="space-y-1">
            <label className="font-medium text-slate-700 dark:text-slate-300 block">
              OAuth Redirect URI (Exact Loopback Listener)
            </label>
            <input
              type="url"
              value={formState.pkceRedirectUri ?? DEFAULT_OAUTH_REDIRECT_URI}
              onChange={(e) =>
                setFormState((s) => ({ ...s, pkceRedirectUri: e.target.value }))
              }
              placeholder={DEFAULT_OAUTH_REDIRECT_URI}
              className="w-full h-9 px-3 font-mono rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Must match the Redirect URL registered in your OCI Identity Domain
              Mobile Application (default: {DEFAULT_OAUTH_REDIRECT_URI}).
            </p>
          </div>

          <div className="space-y-1">
            <label className="font-medium text-slate-700 dark:text-slate-300 block">
              OAuth Scope (Fusion Applications REST Resource)
            </label>
            <input
              type="text"
              value={formState.oauthScope ?? ''}
              onChange={(e) =>
                setFormState((s) => ({ ...s, oauthScope: e.target.value }))
              }
              placeholder="e.g. urn:opc:resource:fa:instance:rest offline_access"
              className="w-full h-9 px-3 font-mono rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setProfileModalOpen(false);
                setEditingConn(null);
              }}
              className="px-3.5 py-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-medium"
            >
              {isSaving
                ? 'Saving...'
                : editingConn
                ? 'Save Changes'
                : 'Save Profile'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Local Profile Format Diagnostics Modal */}
      <Modal
        open={Boolean(testModalConn)}
        onClose={() => setTestModalConn(null)}
        title={`Format Diagnostics — ${testModalConn?.environmentName ?? ''}`}
        subtitle="Separates local profile syntax validation from OAuth discovery and live REST connectivity."
        maxWidthClass="max-w-xl"
        footer={
          <button
            type="button"
            onClick={() => setTestModalConn(null)}
            className="px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white"
          >
            Close
          </button>
        }
      >
        {testResult && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  1. Profile Format
                </div>
                {renderStateBadge(
                  testResult.profileFormatValid ? 'Passed' : 'Failed'
                )}
              </div>
              <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  2. OAuth Readiness
                </div>
                {renderStateBadge(
                  testResult.oauthConfigured ? 'Passed' : 'Not Configured'
                )}
              </div>
              <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  3. Fusion Connectivity
                </div>
                {renderStateBadge('Not Tested')}
              </div>
            </div>

            <div className="space-y-2">
              {testResult.checks.map((chk) => (
                <div
                  key={`${chk.category}-${chk.label}`}
                  className="p-3 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {renderStateIcon(chk.state)}
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {chk.category}
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {chk.label}
                      </div>
                      <div className="text-slate-600 dark:text-slate-400">
                        {chk.detail}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0">{renderStateBadge(chk.state)}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
