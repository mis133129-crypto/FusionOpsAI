use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::env;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

const DEFAULT_REQUEST_TIMEOUT: Duration = Duration::from_secs(5);
const DEFAULT_STOP_GRACE_PERIOD: Duration = Duration::from_millis(1500);
const MAX_STDERR_LINES: usize = 50;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PythonBackendState {
    #[serde(rename = "Not Installed")]
    NotInstalled,
    #[serde(rename = "Not Started")]
    NotStarted,
    #[serde(rename = "Starting")]
    Starting,
    #[serde(rename = "Connected")]
    Connected,
    #[serde(rename = "Stopped")]
    Stopped,
    #[serde(rename = "Error")]
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PythonHealthInfo {
    pub status: String,
    pub pid: u32,
    pub uptime_seconds: f64,
    pub python_version: String,
    pub oracle_integration: String,
    pub playwright_engine: String,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PythonBackendStatus {
    pub state: PythonBackendState,
    pub installed: bool,
    pub running: bool,
    pub pid: Option<u32>,
    pub python_executable: Option<String>,
    pub python_version: Option<String>,
    pub script_path: Option<String>,
    pub packaging_mode: String,
    pub last_error: Option<String>,
    pub last_health: Option<PythonHealthInfo>,
    pub runtime_info: Option<Value>,
}

#[derive(Debug, Clone)]
pub struct SidecarLaunchConfig {
    pub custom_executable: Option<String>,
    pub custom_prefix_args: Vec<String>,
    pub custom_script_path: Option<PathBuf>,
    pub skip_version_probe: bool,
    pub request_timeout: Duration,
}

impl Default for SidecarLaunchConfig {
    fn default() -> Self {
        Self {
            custom_executable: None,
            custom_prefix_args: Vec::new(),
            custom_script_path: None,
            skip_version_probe: false,
            request_timeout: DEFAULT_REQUEST_TIMEOUT,
        }
    }
}

#[derive(Debug, Clone)]
struct ResolvedLaunchTarget {
    executable: String,
    args: Vec<String>,
    python_version: String,
    script_path: Option<PathBuf>,
    packaging_mode: String,
}

struct SidecarRuntime {
    state: PythonBackendState,
    stopping: bool,
    child: Option<Child>,
    stdin: Option<ChildStdin>,
    pid: Option<u32>,
    python_executable: Option<String>,
    python_version: Option<String>,
    script_path: Option<String>,
    packaging_mode: String,
    last_error: Option<String>,
    last_health: Option<PythonHealthInfo>,
    runtime_info: Option<Value>,
    stdout_thread: Option<JoinHandle<()>>,
    stderr_thread: Option<JoinHandle<()>>,
}

impl SidecarRuntime {
    fn new() -> Self {
        Self {
            state: PythonBackendState::NotStarted,
            stopping: false,
            child: None,
            stdin: None,
            pid: None,
            python_executable: None,
            python_version: None,
            script_path: None,
            packaging_mode: "development-python".to_string(),
            last_error: None,
            last_health: None,
            runtime_info: None,
            stdout_thread: None,
            stderr_thread: None,
        }
    }

    fn to_status(&self, installed: bool) -> PythonBackendStatus {
        PythonBackendStatus {
            state: self.state,
            installed,
            running: matches!(
                self.state,
                PythonBackendState::Starting | PythonBackendState::Connected
            ),
            pid: self.pid,
            python_executable: self.python_executable.clone(),
            python_version: self.python_version.clone(),
            script_path: self.script_path.clone(),
            packaging_mode: self.packaging_mode.clone(),
            last_error: self.last_error.clone(),
            last_health: self.last_health.clone(),
            runtime_info: self.runtime_info.clone(),
        }
    }
}

pub struct PythonSidecarManager {
    inner: Arc<Mutex<SidecarRuntime>>,
    pending: Arc<Mutex<HashMap<String, mpsc::Sender<Value>>>>,
    stderr_tail: Arc<Mutex<VecDeque<String>>>,
    resource_dir: Mutex<Option<PathBuf>>,
    launch_config: SidecarLaunchConfig,
    req_counter: AtomicU64,
}

impl PythonSidecarManager {
    pub fn new(resource_dir: Option<PathBuf>) -> Self {
        Self::with_config(resource_dir, SidecarLaunchConfig::default())
    }

    pub fn with_config(resource_dir: Option<PathBuf>, launch_config: SidecarLaunchConfig) -> Self {
        Self {
            inner: Arc::new(Mutex::new(SidecarRuntime::new())),
            pending: Arc::new(Mutex::new(HashMap::new())),
            stderr_tail: Arc::new(Mutex::new(VecDeque::with_capacity(MAX_STDERR_LINES))),
            resource_dir: Mutex::new(resource_dir),
            launch_config,
            req_counter: AtomicU64::new(1),
        }
    }

    pub fn set_resource_dir(&self, dir: Option<PathBuf>) {
        if let Ok(mut guard) = self.resource_dir.lock() {
            *guard = dir;
        }
    }

    pub fn status(&self) -> PythonBackendStatus {
        let resource_dir = self
            .resource_dir
            .lock()
            .ok()
            .and_then(|g| g.clone());

        let mut guard = match self.inner.lock() {
            Ok(g) => g,
            Err(_) => {
                return PythonBackendStatus {
                    state: PythonBackendState::Error,
                    installed: false,
                    running: false,
                    pid: None,
                    python_executable: None,
                    python_version: None,
                    script_path: None,
                    packaging_mode: "unavailable".to_string(),
                    last_error: Some("Python sidecar state lock unavailable.".to_string()),
                    last_health: None,
                    runtime_info: None,
                };
            }
        };

        self.refresh_process_liveness_locked(&mut guard);

        if guard.state == PythonBackendState::Connected || guard.state == PythonBackendState::Starting {
            return guard.to_status(true);
        }

        // Probe controlled installation availability if not currently running
        match resolve_launch_target(resource_dir.as_deref(), &self.launch_config) {
            Ok(target) => {
                guard.python_executable = Some(target.executable);
                guard.python_version = Some(target.python_version);
                guard.script_path = target
                    .script_path
                    .map(|p| p.to_string_lossy().to_string());
                guard.packaging_mode = target.packaging_mode;
                if guard.state == PythonBackendState::NotInstalled {
                    guard.state = PythonBackendState::NotStarted;
                }
                guard.to_status(true)
            }
            Err(err_msg) => {
                if guard.state == PythonBackendState::NotStarted
                    || guard.state == PythonBackendState::Stopped
                    || guard.state == PythonBackendState::NotInstalled
                {
                    guard.state = PythonBackendState::NotInstalled;
                    guard.last_error = Some(err_msg);
                }
                guard.to_status(false)
            }
        }
    }

    pub fn start(&self) -> Result<PythonBackendStatus, String> {
        let resource_dir = self
            .resource_dir
            .lock()
            .ok()
            .and_then(|g| g.clone());

        {
            let mut guard = self
                .inner
                .lock()
                .map_err(|_| "Python sidecar state lock unavailable.".to_string())?;
            self.refresh_process_liveness_locked(&mut guard);

            if matches!(
                guard.state,
                PythonBackendState::Connected | PythonBackendState::Starting
            ) {
                return Err(
                    "Python backend is already running (duplicate startup prevented)."
                        .to_string(),
                );
            }

            guard.state = PythonBackendState::Starting;
            guard.stopping = false;
            guard.last_error = None;
            guard.last_health = None;
            guard.runtime_info = None;
        }

        let target = match resolve_launch_target(resource_dir.as_deref(), &self.launch_config) {
            Ok(t) => t,
            Err(err_msg) => {
                if let Ok(mut guard) = self.inner.lock() {
                    guard.state = PythonBackendState::NotInstalled;
                    guard.last_error = Some(err_msg.clone());
                }
                return Err(err_msg);
            }
        };

        let mut cmd = Command::new(&target.executable);
        cmd.args(&target.args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env("PYTHONUNBUFFERED", "1")
            .env("PYTHONDONTWRITEBYTECODE", "1");

        if let Some(script_path) = &target.script_path {
            if let Some(parent) = script_path.parent() {
                cmd.current_dir(parent);
            }
        }

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(err) => {
                let msg = format!("Failed to launch Python backend process: {}", err);
                if let Ok(mut guard) = self.inner.lock() {
                    guard.state = PythonBackendState::Error;
                    guard.last_error = Some(msg.clone());
                }
                return Err(msg);
            }
        };

        let pid = child.id();
        let stdin = match child.stdin.take() {
            Some(s) => s,
            None => {
                let _ = child.kill();
                let _ = child.wait();
                let msg = "Failed to attach stdin pipe to Python backend.".to_string();
                if let Ok(mut guard) = self.inner.lock() {
                    guard.state = PythonBackendState::Error;
                    guard.last_error = Some(msg.clone());
                }
                return Err(msg);
            }
        };
        let stdout = match child.stdout.take() {
            Some(s) => s,
            None => {
                let _ = child.kill();
                let _ = child.wait();
                let msg = "Failed to attach stdout pipe to Python backend.".to_string();
                if let Ok(mut guard) = self.inner.lock() {
                    guard.state = PythonBackendState::Error;
                    guard.last_error = Some(msg.clone());
                }
                return Err(msg);
            }
        };
        let stderr = match child.stderr.take() {
            Some(s) => s,
            None => {
                let _ = child.kill();
                let _ = child.wait();
                let msg = "Failed to attach stderr pipe to Python backend.".to_string();
                if let Ok(mut guard) = self.inner.lock() {
                    guard.state = PythonBackendState::Error;
                    guard.last_error = Some(msg.clone());
                }
                return Err(msg);
            }
        };

        if let Ok(mut tail) = self.stderr_tail.lock() {
            tail.clear();
        }
        if let Ok(mut pending) = self.pending.lock() {
            pending.clear();
        }

        let stderr_tail_ref = Arc::clone(&self.stderr_tail);
        let stderr_thread = thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines().map_while(Result::ok) {
                if let Ok(mut tail) = stderr_tail_ref.lock() {
                    if tail.len() >= MAX_STDERR_LINES {
                        tail.pop_front();
                    }
                    tail.push_back(line);
                }
            }
        });

        let pending_ref = Arc::clone(&self.pending);
        let inner_ref = Arc::clone(&self.inner);
        let stderr_for_eof = Arc::clone(&self.stderr_tail);
        let stdout_thread = thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines().map_while(Result::ok) {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                    if let Some(id) = val.get("id").and_then(|v| v.as_str()) {
                        let sender = pending_ref
                            .lock()
                            .ok()
                            .and_then(|mut map| map.remove(id));
                        if let Some(tx) = sender {
                            let _ = tx.send(val);
                        }
                    }
                }
            }

            // Stdout closed: unblock any pending callers immediately.
            if let Ok(mut map) = pending_ref.lock() {
                map.clear();
            }

            if let Ok(mut guard) = inner_ref.lock() {
                if !guard.stopping
                    && matches!(
                        guard.state,
                        PythonBackendState::Connected | PythonBackendState::Starting
                    )
                {
                    guard.state = PythonBackendState::Error;
                    guard.pid = None;
                    guard.stdin = None;
                    guard.last_health = None;
                    let tail_note = stderr_for_eof
                        .lock()
                        .ok()
                        .and_then(|t| t.back().cloned())
                        .unwrap_or_default();
                    guard.last_error = Some(if tail_note.is_empty() {
                        "Python backend process terminated unexpectedly.".to_string()
                    } else {
                        format!(
                            "Python backend process terminated unexpectedly: {}",
                            tail_note
                        )
                    });
                }
            }
        });

        {
            let mut guard = self
                .inner
                .lock()
                .map_err(|_| "Python sidecar state lock unavailable.".to_string())?;
            guard.child = Some(child);
            guard.stdin = Some(stdin);
            guard.pid = Some(pid);
            guard.python_executable = Some(target.executable);
            guard.python_version = Some(target.python_version);
            guard.script_path = target
                .script_path
                .map(|p| p.to_string_lossy().to_string());
            guard.packaging_mode = target.packaging_mode;
            guard.stdout_thread = Some(stdout_thread);
            guard.stderr_thread = Some(stderr_thread);
        }

        // Perform initial ping + health + runtime info handshake
        if let Err(err) = self.ping_internal() {
            let _ = self.stop_with_error(format!("Startup handshake failed: {}", err));
            return Err(format!("Python backend startup failed: {}", err));
        }

        let health_info = match self.health_internal() {
            Ok(h) => h,
            Err(err) => {
                let _ = self.stop_with_error(format!("Startup health check failed: {}", err));
                return Err(format!("Python backend health check failed: {}", err));
            }
        };

        let runtime_info = self.send_request("get_runtime_info", json!({})).ok();

        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Python sidecar state lock unavailable.".to_string())?;
        guard.state = PythonBackendState::Connected;
        guard.last_health = Some(health_info);
        guard.runtime_info = runtime_info;
        guard.last_error = None;
        Ok(guard.to_status(true))
    }

    pub fn stop(&self) -> Result<PythonBackendStatus, String> {
        self.stop_internal(DEFAULT_STOP_GRACE_PERIOD, None)
    }

    pub fn ping(&self) -> Result<Value, String> {
        self.ensure_running_for_rpc()?;
        self.ping_internal()
    }

    pub fn health(&self) -> Result<PythonHealthInfo, String> {
        self.ensure_running_for_rpc()?;
        let info = self.health_internal()?;
        if let Ok(mut guard) = self.inner.lock() {
            guard.last_health = Some(info.clone());
            guard.state = PythonBackendState::Connected;
            guard.last_error = None;
        }
        Ok(info)
    }

    fn ensure_running_for_rpc(&self) -> Result<(), String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Python sidecar state lock unavailable.".to_string())?;
        self.refresh_process_liveness_locked(&mut guard);

        if !matches!(
            guard.state,
            PythonBackendState::Connected | PythonBackendState::Starting
        ) {
            return Err(guard
                .last_error
                .clone()
                .unwrap_or_else(|| "Python backend is not running.".to_string()));
        }
        Ok(())
    }

    fn ping_internal(&self) -> Result<Value, String> {
        let result = self.send_request("ping", json!({}))?;
        let pong = result
            .get("pong")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if !pong {
            return Err("Invalid ping response from Python backend.".to_string());
        }
        Ok(result)
    }

    fn health_internal(&self) -> Result<PythonHealthInfo, String> {
        let result = self.send_request("health", json!({}))?;
        serde_json::from_value::<PythonHealthInfo>(result)
            .map_err(|_| "Malformed health payload returned by Python backend.".to_string())
    }

    pub fn send_request(&self, command: &str, params: Value) -> Result<Value, String> {
        let req_num = self.req_counter.fetch_add(1, Ordering::SeqCst);
        let req_id = format!("req-{}", req_num);

        let (tx, rx) = mpsc::channel::<Value>();
        {
            let mut pending = self
                .pending
                .lock()
                .map_err(|_| "Pending request map lock unavailable.".to_string())?;
            pending.insert(req_id.clone(), tx);
        }

        let payload = json!({
            "id": req_id,
            "command": command,
            "params": params,
        });
        let serialized = serde_json::to_string(&payload)
            .map_err(|_| "Failed to serialize backend request.".to_string())?;

        {
            let mut guard = self
                .inner
                .lock()
                .map_err(|_| "Python sidecar state lock unavailable.".to_string())?;
            self.refresh_process_liveness_locked(&mut guard);

            let stdin = match guard.stdin.as_mut() {
                Some(s) => s,
                None => {
                    if let Ok(mut pending) = self.pending.lock() {
                        pending.remove(&req_id);
                    }
                    return Err("Python backend stdin pipe is not connected.".to_string());
                }
            };

            if writeln!(stdin, "{}", serialized).is_err() || stdin.flush().is_err() {
                if let Ok(mut pending) = self.pending.lock() {
                    pending.remove(&req_id);
                }
                guard.state = PythonBackendState::Error;
                guard.last_error =
                    Some("Failed writing request to Python backend stdin.".to_string());
                return Err("Failed writing request to Python backend stdin.".to_string());
            }
        }

        let response = match rx.recv_timeout(self.launch_config.request_timeout) {
            Ok(val) => val,
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if let Ok(mut pending) = self.pending.lock() {
                    pending.remove(&req_id);
                }
                if let Ok(mut guard) = self.inner.lock() {
                    guard.state = PythonBackendState::Error;
                    guard.last_error = Some(format!(
                        "Python backend request '{}' timed out after {}ms.",
                        command,
                        self.launch_config.request_timeout.as_millis()
                    ));
                }
                return Err(format!(
                    "Python backend request '{}' timed out after {}ms.",
                    command,
                    self.launch_config.request_timeout.as_millis()
                ));
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                if let Ok(mut pending) = self.pending.lock() {
                    pending.remove(&req_id);
                }
                let mut err_msg =
                    "Python backend closed stdout before sending a response.".to_string();
                if let Ok(mut guard) = self.inner.lock() {
                    self.refresh_process_liveness_locked(&mut guard);
                    if let Some(existing) = &guard.last_error {
                        err_msg = existing.clone();
                    } else {
                        guard.state = PythonBackendState::Error;
                        guard.last_error = Some(err_msg.clone());
                    }
                }
                return Err(err_msg);
            }
        };

        let ok = response
            .get("ok")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if !ok {
            let msg = response
                .get("error")
                .and_then(|e| e.get("message"))
                .and_then(|m| m.as_str())
                .unwrap_or("Python backend command returned an error.")
                .to_string();
            return Err(msg);
        }

        response
            .get("result")
            .cloned()
            .ok_or_else(|| "Python backend response did not include a result.".to_string())
    }

    fn refresh_process_liveness_locked(&self, guard: &mut SidecarRuntime) {
        let mut exited_status: Option<String> = None;
        if let Some(child) = guard.child.as_mut() {
            match child.try_wait() {
                Ok(Some(status)) => {
                    exited_status = Some(format!(
                        "Python backend exited unexpectedly ({}).",
                        status
                    ));
                }
                Ok(None) => return,
                Err(err) => {
                    exited_status = Some(format!(
                        "Unable to inspect Python backend process status: {}",
                        err
                    ));
                }
            }
        }

        if let Some(msg) = exited_status {
            guard.child = None;
            guard.stdin = None;
            guard.pid = None;
            guard.last_health = None;
            if !guard.stopping
                && matches!(
                    guard.state,
                    PythonBackendState::Connected | PythonBackendState::Starting
                )
            {
                guard.state = PythonBackendState::Error;
                guard.last_error = Some(msg);
            }
            if let Ok(mut pending) = self.pending.lock() {
                pending.clear();
            }
        }
    }

    fn stop_with_error(&self, error_message: String) -> Result<PythonBackendStatus, String> {
        self.stop_internal(DEFAULT_STOP_GRACE_PERIOD, Some(error_message))
    }

    fn stop_internal(
        &self,
        grace_period: Duration,
        override_error: Option<String>,
    ) -> Result<PythonBackendStatus, String> {
        let (mut child_opt, stdout_thread, stderr_thread) = {
            let mut guard = self
                .inner
                .lock()
                .map_err(|_| "Python sidecar state lock unavailable.".to_string())?;
            guard.stopping = true;
            // Dropping stdin sends EOF so python-backend exits its stdin loop cleanly
            let _ = guard.stdin.take();
            let child = guard.child.take();
            let out_t = guard.stdout_thread.take();
            let err_t = guard.stderr_thread.take();
            (child, out_t, err_t)
        };

        if let Ok(mut pending) = self.pending.lock() {
            pending.clear();
        }

        if let Some(ref mut child) = child_opt {
            let deadline = Instant::now() + grace_period;
            let mut exited = false;
            while Instant::now() < deadline {
                match child.try_wait() {
                    Ok(Some(_)) => {
                        exited = true;
                        break;
                    }
                    Ok(None) => thread::sleep(Duration::from_millis(25)),
                    Err(_) => break,
                }
            }
            if !exited {
                let _ = child.kill();
                let _ = child.wait();
            }
        }

        if let Some(handle) = stdout_thread {
            let _ = handle.join();
        }
        if let Some(handle) = stderr_thread {
            let _ = handle.join();
        }

        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Python sidecar state lock unavailable.".to_string())?;
        guard.stopping = false;
        guard.pid = None;
        guard.last_health = None;
        guard.runtime_info = None;
        if let Some(err) = override_error {
            guard.state = PythonBackendState::Error;
            guard.last_error = Some(err);
        } else {
            guard.state = PythonBackendState::Stopped;
            guard.last_error = None;
        }
        Ok(guard.to_status(true))
    }
}

impl Drop for PythonSidecarManager {
    fn drop(&mut self) {
        let _ = self.stop_internal(Duration::from_millis(600), None);
    }
}

fn find_python_backend_script(custom: Option<&Path>) -> Option<PathBuf> {
    if let Some(path) = custom {
        return if path.is_file() {
            Some(path.to_path_buf())
        } else {
            None
        };
    }

    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(cwd) = env::current_dir() {
        candidates.push(cwd.join("python-backend").join("main.py"));
        if let Some(parent) = cwd.parent() {
            candidates.push(parent.join("python-backend").join("main.py"));
        }
    }

    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    if let Some(repo_root) = manifest_dir.parent() {
        candidates.push(repo_root.join("python-backend").join("main.py"));
    }

    if let Ok(exe) = env::current_exe() {
        let mut dir_opt = exe.parent();
        for _ in 0..5 {
            if let Some(dir) = dir_opt {
                candidates.push(dir.join("python-backend").join("main.py"));
                dir_opt = dir.parent();
            } else {
                break;
            }
        }
    }

    candidates.into_iter().find(|p| p.is_file())
}

fn find_bundled_sidecar_executable(resource_dir: Option<&Path>) -> Option<PathBuf> {
    let dir = resource_dir?;
    #[cfg(target_os = "windows")]
    let candidate = dir.join("sidecar").join("fusionops-backend.exe");
    #[cfg(not(target_os = "windows"))]
    let candidate = dir.join("sidecar").join("fusionops-backend");

    if candidate.is_file() {
        Some(candidate)
    } else {
        None
    }
}

fn probe_python_version(exe: &str, prefix_args: &[String]) -> Option<String> {
    let mut cmd = Command::new(exe);
    cmd.args(prefix_args).arg("--version");

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = cmd.output().ok()?;
    if !output.status.success() {
        return None;
    }

    let stdout_str = String::from_utf8_lossy(&output.stdout);
    let stderr_str = String::from_utf8_lossy(&output.stderr);
    let combined = if stdout_str.trim().is_empty() {
        stderr_str.trim()
    } else {
        stdout_str.trim()
    };

    let version_token = combined.strip_prefix("Python ")?.trim();
    let mut parts = version_token.split('.');
    let major: u32 = parts.next()?.parse().ok()?;
    let minor: u32 = parts.next()?.parse().ok()?;
    if major > 3 || (major == 3 && minor >= 11) {
        Some(version_token.to_string())
    } else {
        None
    }
}

fn resolve_launch_target(
    resource_dir: Option<&Path>,
    config: &SidecarLaunchConfig,
) -> Result<ResolvedLaunchTarget, String> {
    if let Some(custom_exe) = &config.custom_executable {
        let script = find_python_backend_script(config.custom_script_path.as_deref())
            .ok_or_else(|| "Python backend entry point (main.py) was not found.".to_string())?;

        let version = if config.skip_version_probe {
            "custom-test".to_string()
        } else {
            probe_python_version(custom_exe, &config.custom_prefix_args).ok_or_else(|| {
                format!(
                    "Python 3.11+ interpreter not available at '{}'.",
                    custom_exe
                )
            })?
        };

        let mut args = config.custom_prefix_args.clone();
        args.push(script.to_string_lossy().to_string());

        return Ok(ResolvedLaunchTarget {
            executable: custom_exe.clone(),
            args,
            python_version: version,
            script_path: Some(script),
            packaging_mode: "development-python".to_string(),
        });
    }

    // Production packaging hook: if a bundled external sidecar executable is placed under
    // `<resource_dir>/sidecar/fusionops-backend(.exe)` in a future release, prefer it.
    if let Some(bundled_exe) = find_bundled_sidecar_executable(resource_dir) {
        return Ok(ResolvedLaunchTarget {
            executable: bundled_exe.to_string_lossy().to_string(),
            args: Vec::new(),
            python_version: "bundled-sidecar".to_string(),
            script_path: None,
            packaging_mode: "external-sidecar-hook".to_string(),
        });
    }

    let script = find_python_backend_script(config.custom_script_path.as_deref()).ok_or_else(
        || "Python backend directory (python-backend/main.py) was not found.".to_string(),
    )?;

    let mut candidates: Vec<(String, Vec<String>)> = Vec::new();

    if let Some(backend_dir) = script.parent() {
        #[cfg(target_os = "windows")]
        let local_venv = backend_dir.join(".venv").join("Scripts").join("python.exe");
        #[cfg(not(target_os = "windows"))]
        let local_venv = backend_dir.join(".venv").join("bin").join("python");

        if local_venv.is_file() {
            candidates.push((local_venv.to_string_lossy().to_string(), Vec::new()));
        }
    }

    if let Ok(venv_dir) = env::var("VIRTUAL_ENV") {
        let venv_path = PathBuf::from(venv_dir);
        #[cfg(target_os = "windows")]
        let venv_python = venv_path.join("Scripts").join("python.exe");
        #[cfg(not(target_os = "windows"))]
        let venv_python = venv_path.join("bin").join("python");
        if venv_python.is_file() {
            candidates.push((venv_python.to_string_lossy().to_string(), Vec::new()));
        }
    }

    #[cfg(target_os = "windows")]
    {
        candidates.push(("py".to_string(), vec!["-3".to_string()]));
        candidates.push(("python".to_string(), Vec::new()));
        candidates.push(("python3".to_string(), Vec::new()));
    }

    #[cfg(not(target_os = "windows"))]
    {
        candidates.push(("python3".to_string(), Vec::new()));
        candidates.push(("python".to_string(), Vec::new()));
    }

    for (exe, prefix) in candidates {
        if let Some(version) = probe_python_version(&exe, &prefix) {
            let mut args = prefix;
            args.push(script.to_string_lossy().to_string());
            return Ok(ResolvedLaunchTarget {
                executable: exe,
                args,
                python_version: version,
                script_path: Some(script),
                packaging_mode: "development-python".to_string(),
            });
        }
    }

    Err(
        "Python 3.11+ interpreter not detected. Install Python 3.11+ or configure python-backend/.venv."
            .to_string(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn repo_main_py() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("python-backend")
            .join("main.py")
    }

    fn temp_script(name: &str, body: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = env::temp_dir().join(format!("fusionops_py_test_{}_{}", name, nanos));
        fs::create_dir_all(&dir).unwrap();
        let file_path = dir.join("script.py");
        fs::write(&file_path, body).unwrap();
        file_path
    }

    fn cleanup_script(script_path: &Path) {
        if let Some(dir) = script_path.parent() {
            let _ = fs::remove_dir_all(dir);
        }
    }

    #[test]
    fn test_backend_status_before_startup() {
        let manager = PythonSidecarManager::new(None);
        let status = manager.status();
        assert!(!status.running);
        assert!(matches!(
            status.state,
            PythonBackendState::NotStarted | PythonBackendState::NotInstalled
        ));
    }

    #[test]
    fn test_startup_ping_health_duplicate_prevention_and_shutdown() {
        let manager = PythonSidecarManager::new(None);
        // Only run live process assertions if Python 3.11+ is installed on this host
        if !manager.status().installed {
            return;
        }

        let started = manager.start().expect("expected python backend to start");
        assert_eq!(started.state, PythonBackendState::Connected);
        assert!(started.running);
        assert!(started.pid.is_some());

        // Duplicate startup prevention
        let dup = manager.start();
        assert!(dup.is_err());

        // Ping and health round trips
        let pong = manager.ping().expect("ping failed");
        assert_eq!(pong.get("pong").and_then(|v| v.as_bool()), Some(true));

        let health = manager.health().expect("health failed");
        assert_eq!(health.status, "healthy");
        assert_eq!(health.oracle_integration, "not_configured");

        // Graceful shutdown
        let stopped = manager.stop().expect("stop failed");
        assert_eq!(stopped.state, PythonBackendState::Stopped);
        assert!(!stopped.running);

        // Restart works after stop
        let restarted = manager.start().expect("restart failed");
        assert_eq!(restarted.state, PythonBackendState::Connected);
        let _ = manager.stop();
    }

    #[test]
    fn test_startup_failure_when_interpreter_missing() {
        let manager = PythonSidecarManager::with_config(
            None,
            SidecarLaunchConfig {
                custom_executable: Some("nonexistent_fusionops_python_xyz".to_string()),
                custom_prefix_args: Vec::new(),
                custom_script_path: Some(repo_main_py()),
                skip_version_probe: false,
                request_timeout: Duration::from_secs(2),
            },
        );

        let status = manager.status();
        assert_eq!(status.state, PythonBackendState::NotInstalled);
        assert!(!status.installed);

        let res = manager.start();
        assert!(res.is_err());
        assert_eq!(manager.status().state, PythonBackendState::NotInstalled);
    }

    #[test]
    fn test_unexpected_process_termination_detected() {
        let probe_mgr = PythonSidecarManager::new(None);
        let probe_status = probe_mgr.status();
        if !probe_status.installed {
            return;
        }

        // Script responds to first ping/health, then exits unexpectedly
        let script = temp_script(
            "exit_early",
            r#"
import json, sys, time
for i, line in enumerate(sys.stdin):
    req = json.loads(line)
    cmd = req.get("command")
    if cmd == "ping":
        print(json.dumps({"id": req["id"], "ok": True, "result": {"pong": True, "timestamp": "now"}, "error": None}), flush=True)
    elif cmd == "health":
        print(json.dumps({"id": req["id"], "ok": True, "result": {"status": "healthy", "pid": 1, "uptimeSeconds": 0.1, "pythonVersion": "3.11", "oracleIntegration": "not_configured", "playwrightEngine": "placeholder_only", "timestamp": "now"}, "error": None}), flush=True)
    elif cmd == "get_runtime_info":
        print(json.dumps({"id": req["id"], "ok": True, "result": {"protocol": "jsonl-stdio-v1"}, "error": None}), flush=True)
        sys.exit(1)
"#,
        );

        let manager = PythonSidecarManager::with_config(
            None,
            SidecarLaunchConfig {
                custom_executable: probe_status.python_executable,
                custom_prefix_args: Vec::new(),
                custom_script_path: Some(script.clone()),
                skip_version_probe: true,
                request_timeout: Duration::from_secs(2),
            },
        );

        let _ = manager.start();
        thread::sleep(Duration::from_millis(150));

        let status = manager.status();
        assert_eq!(status.state, PythonBackendState::Error);
        assert!(!status.running);
        assert!(status.last_error.is_some());

        cleanup_script(&script);
    }

    #[test]
    fn test_request_timeout_handling() {
        let probe_mgr = PythonSidecarManager::new(None);
        let probe_status = probe_mgr.status();
        if !probe_status.installed {
            return;
        }

        // Script completes handshake, then sleeps silently on subsequent request to trigger timeout
        let script = temp_script(
            "timeout",
            r#"
import json, sys, time
for line in sys.stdin:
    req = json.loads(line)
    cmd = req.get("command")
    if cmd == "ping":
        print(json.dumps({"id": req["id"], "ok": True, "result": {"pong": True, "timestamp": "now"}, "error": None}), flush=True)
    elif cmd == "get_runtime_info":
        print(json.dumps({"id": req["id"], "ok": True, "result": {"protocol": "jsonl-stdio-v1"}, "error": None}), flush=True)
    elif cmd == "health":
        if req.get("id") == "req-2":
            print(json.dumps({"id": req["id"], "ok": True, "result": {"status": "healthy", "pid": 1, "uptimeSeconds": 0.1, "pythonVersion": "3.11", "oracleIntegration": "not_configured", "playwrightEngine": "placeholder_only", "timestamp": "now"}, "error": None}), flush=True)
        else:
            time.sleep(3)
"#,
        );

        let manager = PythonSidecarManager::with_config(
            None,
            SidecarLaunchConfig {
                custom_executable: probe_status.python_executable,
                custom_prefix_args: Vec::new(),
                custom_script_path: Some(script.clone()),
                skip_version_probe: true,
                request_timeout: Duration::from_millis(250),
            },
        );

        let started = manager.start().expect("expected startup handshake to succeed");
        assert_eq!(started.state, PythonBackendState::Connected);

        let health_err = manager.health();
        assert!(health_err.is_err());
        assert!(health_err.unwrap_err().contains("timed out"));
        assert_eq!(manager.status().state, PythonBackendState::Error);

        let _ = manager.stop();
        cleanup_script(&script);
    }
}
