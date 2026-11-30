import { invoke } from '@tauri-apps/api/core';
import { SemanticTone } from '../components/ui/StatusTag';
import { detectTauriRuntime } from './backendBridge';
import { CommandResponse, PersistenceTransport, TauriInvoker } from './persistenceService';

export type PythonBackendState =
  | 'Not Installed'
  | 'Not Started'
  | 'Starting'
  | 'Connected'
  | 'Stopped'
  | 'Error';

export interface PythonHealthInfo {
  status: string;
  pid: number;
  uptimeSeconds: number;
  pythonVersion: string;
  oracleIntegration: string;
  playwrightEngine: string;
  timestamp: string;
}

export interface PythonRuntimeInfo {
  backendName?: string;
  protocol?: string;
  pythonVersion?: string;
  platform?: string;
  architecture?: string;
  pid?: number;
  supportedCommands?: string[];
  oracleIntegrationConfigured?: boolean;
  playwrightPlaceholder?: {
    implemented?: boolean;
    browserLaunched?: boolean;
    status?: string;
    requiresExplicitUserConfirmation?: boolean;
    allowedInPhase4?: boolean;
  };
}

export interface PythonBackendStatus {
  state: PythonBackendState;
  installed: boolean;
  running: boolean;
  pid: number | null;
  pythonExecutable: string | null;
  pythonVersion: string | null;
  scriptPath: string | null;
  packagingMode: string;
  lastError: string | null;
  lastHealth: PythonHealthInfo | null;
  runtimeInfo: PythonRuntimeInfo | null;
}

export interface PythonBackendOperationResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface PythonStatusPresentation {
  label: PythonBackendState;
  tone: SemanticTone;
  icon: 'check' | 'warn' | 'error' | 'info' | 'disconnected';
}

export const DEFAULT_UNAVAILABLE_PYTHON_STATUS: PythonBackendStatus = {
  state: 'Not Installed',
  installed: false,
  running: false,
  pid: null,
  pythonExecutable: null,
  pythonVersion: null,
  scriptPath: null,
  packagingMode: 'unavailable',
  lastError: 'Local Python sidecar requires the Tauri Windows desktop runtime.',
  lastHealth: null,
  runtimeInfo: null,
};

function getTransport(transport?: PersistenceTransport): {
  isTauri: boolean;
  invokeFn: TauriInvoker;
} {
  return {
    isTauri: transport?.isTauri ?? detectTauriRuntime(),
    invokeFn: transport?.invokeFn ?? invoke,
  };
}

function normalizeError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  if (typeof err === 'string' && err.trim()) {
    return err.trim();
  }
  return fallback;
}

async function invokeSidecarCommand<T>(
  invokeFn: TauriInvoker,
  command: string
): Promise<PythonBackendOperationResult<T>> {
  try {
    const response = await invokeFn<CommandResponse<T>>(command);
    if (!response || typeof response !== 'object') {
      return {
        ok: false,
        error: `Unexpected empty response from desktop command "${command}".`,
      };
    }
    if (!response.ok || response.data === null || response.data === undefined) {
      return {
        ok: false,
        error: response.error || `Desktop command "${command}" failed.`,
      };
    }
    return {
      ok: true,
      data: response.data,
    };
  } catch (err) {
    return {
      ok: false,
      error: normalizeError(err, `Failed to execute "${command}".`),
    };
  }
}

export function getPythonStatusPresentation(
  state: PythonBackendState
): PythonStatusPresentation {
  switch (state) {
    case 'Connected':
      return { label: 'Connected', tone: 'success', icon: 'check' };
    case 'Starting':
      return { label: 'Starting', tone: 'info', icon: 'info' };
    case 'Not Started':
      return { label: 'Not Started', tone: 'neutral', icon: 'info' };
    case 'Stopped':
      return { label: 'Stopped', tone: 'neutral', icon: 'disconnected' };
    case 'Not Installed':
      return { label: 'Not Installed', tone: 'warning', icon: 'warn' };
    case 'Error':
    default:
      return { label: 'Error', tone: 'danger', icon: 'error' };
  }
}

export async function getPythonBackendStatus(
  transport?: PersistenceTransport
): Promise<PythonBackendOperationResult<PythonBackendStatus>> {
  const { isTauri, invokeFn } = getTransport(transport);
  if (!isTauri) {
    return {
      ok: true,
      data: { ...DEFAULT_UNAVAILABLE_PYTHON_STATUS },
    };
  }
  return invokeSidecarCommand<PythonBackendStatus>(
    invokeFn,
    'python_backend_status'
  );
}

export async function startPythonBackend(
  transport?: PersistenceTransport
): Promise<PythonBackendOperationResult<PythonBackendStatus>> {
  const { isTauri, invokeFn } = getTransport(transport);
  if (!isTauri) {
    return {
      ok: false,
      error: 'Local Python backend cannot be started in Browser Preview mode.',
    };
  }
  return invokeSidecarCommand<PythonBackendStatus>(
    invokeFn,
    'python_backend_start'
  );
}

export async function stopPythonBackend(
  transport?: PersistenceTransport
): Promise<PythonBackendOperationResult<PythonBackendStatus>> {
  const { isTauri, invokeFn } = getTransport(transport);
  if (!isTauri) {
    return {
      ok: false,
      error: 'Local Python backend is not active in Browser Preview mode.',
    };
  }
  return invokeSidecarCommand<PythonBackendStatus>(
    invokeFn,
    'python_backend_stop'
  );
}

export async function checkPythonBackendHealth(
  transport?: PersistenceTransport
): Promise<PythonBackendOperationResult<PythonHealthInfo>> {
  const { isTauri, invokeFn } = getTransport(transport);
  if (!isTauri) {
    return {
      ok: false,
      error: 'Local Python backend health check requires the Tauri desktop shell.',
    };
  }
  return invokeSidecarCommand<PythonHealthInfo>(
    invokeFn,
    'python_backend_health'
  );
}
