import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Link2,
  Plus,
  ShieldCheck,
  Trash2,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  ConnectionValidationResult,
  NewConnectionInput,
  runMockConnectionTest,
  validateConnectionInput,
} from '../../services/connectionService';
import { AuthMethod, FusionConnection, ValidationStepState } from '../../types';
import { Modal } from '../../components/ui/Modal';
import { StatusTag } from '../../components/ui/StatusTag';

export const ConnectionsView: React.FC = () => {
  const {
    connections,
    setConnections,
    saveConnection,
    deleteConnection,
    addActivityLog,
  } = useApp();

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formState, setFormState] = useState<NewConnectionInput>({
    environmentName: '',
    environmentType: 'Sandbox',
    fusionBaseUrl: 'https://',
    identityDomain: '',
    authMethod: 'OAuth 2.0 Authorization Code + PKCE',
    notes: '',
  });
  const [formErrors, setFormErrors] = useState<string[]>([]);

  const [testModalConn, setTestModalConn] = useState<FusionConnection | null>(null);
  const [testResult, setTestResult] = useState<ConnectionValidationResult | null>(null);

  const handleAddConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateConnectionInput(formState);
    if (!validation.valid) {
      setFormErrors(validation.errors);
      return;
    }

    const created: FusionConnection = {
      id: `conn-${Date.now()}`,
      environmentName: formState.environmentName.trim(),
      environmentType: formState.environmentType,
      fusionBaseUrl: formState.fusionBaseUrl.trim().replace(/\/+$/, ''),
      identityDomain: formState.identityDomain.trim(),
      authMethod: formState.authMethod,
      status: 'Disconnected',
      lastTestedAt: null,
      lastTestMessage: 'Added locally (Disconnected by default).',
      pkceRedirectUri: 'http://127.0.0.1:48920/oauth/callback',
      notes: formState.notes?.trim() || undefined,
    };

    setIsSaving(true);
    const saveResult = await saveConnection(created, connections.length === 0);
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
      'Added Environment Profile',
      'Info',
      `Created "${created.environmentName}" (${created.authMethod}). Status: Disconnected.`
    );
    setAddModalOpen(false);
    setFormErrors([]);
    setFormState({
      environmentName: '',
      environmentType: 'Sandbox',
      fusionBaseUrl: 'https://',
      identityDomain: '',
      authMethod: 'OAuth 2.0 Authorization Code + PKCE',
      notes: '',
    });
  };

  const handleTestConnection = (conn: FusionConnection) => {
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
                ? 'Profile format valid; OAuth Not Configured, Fusion Disconnected.'
                : 'Profile format check failed.',
            }
          : c
      )
    );

    addActivityLog(
      'Connections',
      `Connection Diagnostics: ${conn.environmentName}`,
      result.profileFormatValid ? 'Info' : 'Warning',
      result.profileFormatValid
        ? 'Profile format validated locally. OAuth PKCE is Not Configured and live connectivity is Not Tested.'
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
        return <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />;
      case 'Failed':
        return <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />;
      case 'Not Configured':
        return <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />;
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
              Zero-Password Frontend Policy · OAuth 2.0 PKCE Architecture (Not Configured)
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            FusionOps AI never requests or stores Oracle Fusion passwords in the UI.
            Phase 2 will launch an external system browser for Oracle IAM/IDCS login via
            PKCE loopback callback handled exclusively by the local Python service.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setFormErrors([]);
            setAddModalOpen(true);
          }}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Connection</span>
        </button>
      </div>

      {/* Environment Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {connections.map((conn) => (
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
              <StatusTag label="Disconnected" tone="danger" icon="disconnected" />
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
                  Planned PKCE Callback
                </span>
                <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate">
                  {conn.pkceRedirectUri}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {conn.lastTestedAt ? (
                  <span>
                    {conn.lastTestedAt} — {conn.lastTestMessage}
                  </span>
                ) : (
                  <span>{conn.lastTestMessage}</span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleRemoveConnection(conn)}
                  aria-label={`Remove ${conn.environmentName}`}
                  className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-500 hover:border-rose-500/40 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleTestConnection(conn)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-blue-500/40 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 transition-colors whitespace-nowrap"
                >
                  <WifiOff className="w-3.5 h-3.5" />
                  <span>Validate Profile (Local Check)</span>
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Add Connection Modal */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Add Oracle Fusion Environment"
        subtitle="Phase 1 profile configuration. Passwords are never requested or stored."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleAddConnection} className="space-y-4 text-xs">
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
                  setFormState((s) => ({ ...s, environmentName: e.target.value }))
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
                    environmentType: e.target.value as NewConnectionInput['environmentType'],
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
              Identity Domain (Oracle IAM / IDCS)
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
                OAuth 2.0 Authorization Code + PKCE (Recommended)
              </option>
              <option value="OAuth 2.0 Client Credentials (Future)">
                OAuth 2.0 Client Credentials (Future Local Keyring)
              </option>
            </select>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setAddModalOpen(false)}
              className="px-3.5 py-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-medium"
            >
              {isSaving ? 'Saving...' : 'Save Profile (Disconnected)'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Honest Layered Connection Diagnostics Modal */}
      <Modal
        open={Boolean(testModalConn)}
        onClose={() => setTestModalConn(null)}
        title={`Connection Validation — ${testModalConn?.environmentName ?? ''}`}
        subtitle="Separates local profile format validation from OAuth readiness and live connectivity."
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
            {/* Three-layer status summary */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  1. Profile Format
                </div>
                {renderStateBadge(testResult.profileFormatValid ? 'Passed' : 'Failed')}
              </div>
              <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  2. OAuth Readiness
                </div>
                {renderStateBadge('Not Configured')}
              </div>
              <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  3. Fusion Connectivity
                </div>
                {renderStateBadge('Not Tested')}
              </div>
            </div>

            <div className="p-3 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200">
              A valid URL and Identity Domain format do <strong>not</strong> verify
              network connectivity or OAuth authentication. This environment remains{' '}
              <strong>Disconnected</strong>.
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
