import assert from 'node:assert/strict';
import test from 'node:test';
import { getRuntimeStatus } from '../backendBridge';
import { CommandResponse, TauriInvoker } from '../persistenceService';
import {
  checkPythonBackendHealth,
  DEFAULT_UNAVAILABLE_PYTHON_STATUS,
  getPythonBackendStatus,
  getPythonStatusPresentation,
  PythonBackendState,
  PythonBackendStatus,
  PythonHealthInfo,
  startPythonBackend,
  stopPythonBackend,
} from '../pythonBackendService';

test('Phase 4: getPythonStatusPresentation maps all 6 states accurately', () => {
  const cases: Array<{
    state: PythonBackendState;
    tone: string;
    icon: string;
  }> = [
    { state: 'Not Installed', tone: 'warning', icon: 'warn' },
    { state: 'Not Started', tone: 'neutral', icon: 'info' },
    { state: 'Starting', tone: 'info', icon: 'info' },
    { state: 'Connected', tone: 'success', icon: 'check' },
    { state: 'Stopped', tone: 'neutral', icon: 'disconnected' },
    { state: 'Error', tone: 'danger', icon: 'error' },
  ];

  for (const item of cases) {
    const presentation = getPythonStatusPresentation(item.state);
    assert.equal(presentation.label, item.state);
    assert.equal(presentation.tone, item.tone);
    assert.equal(presentation.icon, item.icon);
  }
});

test('Phase 4: Browser preview fallback never invokes Tauri IPC or claims Connected', async () => {
  let invoked = false;
  const mockInvoke: TauriInvoker = async () => {
    invoked = true;
    throw new Error('Should not invoke IPC outside Tauri');
  };

  const transport = { isTauri: false, invokeFn: mockInvoke };

  const statusRes = await getPythonBackendStatus(transport);
  assert.equal(statusRes.ok, true);
  assert.equal(statusRes.data?.state, 'Not Installed');
  assert.equal(statusRes.data?.running, false);
  assert.deepEqual(statusRes.data, DEFAULT_UNAVAILABLE_PYTHON_STATUS);

  const startRes = await startPythonBackend(transport);
  assert.equal(startRes.ok, false);
  assert.ok(startRes.error?.includes('Browser Preview'));

  const stopRes = await stopPythonBackend(transport);
  assert.equal(stopRes.ok, false);

  const healthRes = await checkPythonBackendHealth(transport);
  assert.equal(healthRes.ok, false);

  assert.equal(invoked, false);
});

test('Phase 4: Tauri IPC lifecycle commands manage status, start, health, and stop', async () => {
  const calls: string[] = [];
  let runningState: PythonBackendState = 'Not Started';

  const mockInvoke: TauriInvoker = async <T,>(cmd: string): Promise<T> => {
    calls.push(cmd);

    switch (cmd) {
      case 'python_backend_status': {
        const status: PythonBackendStatus = {
          state: runningState,
          installed: true,
          running: runningState === 'Connected',
          pid: runningState === 'Connected' ? 4120 : null,
          pythonExecutable: 'python',
          pythonVersion: '3.11.8',
          scriptPath: 'python-backend/main.py',
          packagingMode: 'development-python',
          lastError: null,
          lastHealth: null,
          runtimeInfo: {
            protocol: 'jsonl-stdio-v1',
            oracleIntegrationConfigured: false,
            playwrightPlaceholder: { implemented: false, browserLaunched: false },
          },
        };
        return { ok: true, data: status, error: null } satisfies CommandResponse<PythonBackendStatus> as T;
      }

      case 'python_backend_start': {
        runningState = 'Connected';
        const status: PythonBackendStatus = {
          state: 'Connected',
          installed: true,
          running: true,
          pid: 4120,
          pythonExecutable: 'python',
          pythonVersion: '3.11.8',
          scriptPath: 'python-backend/main.py',
          packagingMode: 'development-python',
          lastError: null,
          lastHealth: {
            status: 'healthy',
            pid: 4120,
            uptimeSeconds: 0.05,
            pythonVersion: '3.11.8',
            oracleIntegration: 'not_configured',
            playwrightEngine: 'placeholder_only',
            timestamp: '2026-11-30T10:00:00Z',
          },
          runtimeInfo: {
            protocol: 'jsonl-stdio-v1',
            oracleIntegrationConfigured: false,
          },
        };
        return { ok: true, data: status, error: null } satisfies CommandResponse<PythonBackendStatus> as T;
      }

      case 'python_backend_health': {
        const health: PythonHealthInfo = {
          status: 'healthy',
          pid: 4120,
          uptimeSeconds: 12.4,
          pythonVersion: '3.11.8',
          oracleIntegration: 'not_configured',
          playwrightEngine: 'placeholder_only',
          timestamp: '2026-11-30T10:00:12Z',
        };
        return { ok: true, data: health, error: null } satisfies CommandResponse<PythonHealthInfo> as T;
      }

      case 'python_backend_stop': {
        runningState = 'Stopped';
        const status: PythonBackendStatus = {
          state: 'Stopped',
          installed: true,
          running: false,
          pid: null,
          pythonExecutable: 'python',
          pythonVersion: '3.11.8',
          scriptPath: 'python-backend/main.py',
          packagingMode: 'development-python',
          lastError: null,
          lastHealth: null,
          runtimeInfo: null,
        };
        return { ok: true, data: status, error: null } satisfies CommandResponse<PythonBackendStatus> as T;
      }

      default:
        throw new Error(`Unexpected command ${cmd}`);
    }
  };

  const transport = { isTauri: true, invokeFn: mockInvoke };

  const initial = await getPythonBackendStatus(transport);
  assert.equal(initial.ok, true);
  assert.equal(initial.data?.state, 'Not Started');

  const started = await startPythonBackend(transport);
  assert.equal(started.ok, true);
  assert.equal(started.data?.state, 'Connected');
  assert.equal(started.data?.pid, 4120);

  const health = await checkPythonBackendHealth(transport);
  assert.equal(health.ok, true);
  assert.equal(health.data?.status, 'healthy');
  assert.equal(health.data?.oracleIntegration, 'not_configured');
  assert.equal(health.data?.playwrightEngine, 'placeholder_only');

  const stopped = await stopPythonBackend(transport);
  assert.equal(stopped.ok, true);
  assert.equal(stopped.data?.state, 'Stopped');
  assert.equal(stopped.data?.running, false);

  assert.deepEqual(calls, [
    'python_backend_status',
    'python_backend_start',
    'python_backend_health',
    'python_backend_stop',
  ]);
});

test('Phase 4: Failed startup and IPC rejection report honest error states', async () => {
  const failingInvoke: TauriInvoker = async <T,>(cmd: string): Promise<T> => {
    if (cmd === 'python_backend_start') {
      return {
        ok: false,
        data: null,
        error: 'Python 3.11+ interpreter not detected.',
      } satisfies CommandResponse<PythonBackendStatus> as T;
    }
    if (cmd === 'python_backend_health') {
      throw new Error('Python backend request timed out');
    }
    return {
      ok: true,
      data: {
        ...DEFAULT_UNAVAILABLE_PYTHON_STATUS,
        state: 'Error',
        lastError: 'Python process exited unexpectedly.',
      },
      error: null,
    } satisfies CommandResponse<PythonBackendStatus> as T;
  };

  const transport = { isTauri: true, invokeFn: failingInvoke };

  const startRes = await startPythonBackend(transport);
  assert.equal(startRes.ok, false);
  assert.equal(startRes.error, 'Python 3.11+ interpreter not detected.');

  const healthRes = await checkPythonBackendHealth(transport);
  assert.equal(healthRes.ok, false);
  assert.equal(healthRes.error, 'Python backend request timed out');
});

test('Phase 4: SQLite readiness and Python sidecar readiness are strictly independent in Tauri', () => {
  const originalWindow = (globalThis as Record<string, unknown>).window;
  try {
    (globalThis as Record<string, unknown>).window = {
      __TAURI_INTERNALS__: {
        invoke: async () => null,
      },
    };

    const sqliteOnly = getRuntimeStatus({
      sqliteStoreReady: true,
      pythonSidecarConnected: false,
    });
    assert.equal(sqliteOnly.tauriShellDetected, true);
    assert.equal(sqliteOnly.sqliteStoreReady, true);
    assert.equal(sqliteOnly.pythonSidecarConnected, false);
    assert.equal(sqliteOnly.playwrightEngineReady, false);
    assert.equal(sqliteOnly.oracleFusionConnected, false);

    const pythonOnly = getRuntimeStatus({
      sqliteStoreReady: false,
      pythonSidecarConnected: true,
    });
    assert.equal(pythonOnly.tauriShellDetected, true);
    assert.equal(pythonOnly.sqliteStoreReady, false);
    assert.equal(pythonOnly.pythonSidecarConnected, true);
    assert.equal(pythonOnly.playwrightEngineReady, false);
    assert.equal(pythonOnly.oracleFusionConnected, false);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = originalWindow;
    }
  }
});
