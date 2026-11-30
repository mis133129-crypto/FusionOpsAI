//! FusionOps AI — Tauri 2 Desktop Application Core
//!
//! Architecture:
//!   Tauri Frontend (React + TypeScript)
//!     -> Tauri IPC (controlled Rust commands)
//!     -> Local SQLite Persistence (`fusionops.db` in Tauri app data dir)
//!     -> Local Python Sidecar (stdio JSON Lines managed exclusively by Rust)
//!     -> Oracle Fusion OAuth 2.0 PKCE + Windows Credential Manager + Read-Only REST Client
//!
//! Security Boundary:
//! - No arbitrary SQL execution, HTTP proxy, or shell/process-spawning commands are exposed.
//! - Credentials, OAuth tokens, and sensitive HCM records are never stored in SQLite.
//! - OAuth tokens are stored exclusively in Windows Credential Manager via `keyring`.

mod db;
mod oracle_oauth;
mod oracle_rest;
mod python_sidecar;

use db::{
    activity_log_add_inner, activity_logs_list_inner, connection_profile_delete_inner,
    connection_profile_save_inner, connection_profiles_list_inner, get_schema_version_inner,
    init_database_at_path, resolve_database_path, settings_get_all_inner, settings_save_inner,
    ActivityLogRecord, AddActivityLogInput, AppSettingRecord, CommandResponse,
    ConnectionProfileRecord, DbInitResult, DbState, SaveConnectionProfileInput,
};
use oracle_oauth::{
    OracleConnectionTestOutcome, OracleDiscoveryOutcome, OracleOAuthManager,
    OracleOAuthStatusSummary,
};
use oracle_rest::{OracleReadOnlyProbe, OracleRestExecuteOutcome, OracleRestQueryRequest};
use python_sidecar::{PythonBackendStatus, PythonHealthInfo, PythonSidecarManager};
use std::sync::Arc;
use tauri::{AppHandle, Manager, State};

struct SidecarState(Arc<PythonSidecarManager>);
struct OracleOAuthState(Arc<OracleOAuthManager>);

fn ensure_db_initialized(app: &AppHandle, state: &State<'_, DbState>) -> Result<DbInitResult, String> {
    let mut guard = state
        .conn
        .lock()
        .map_err(|_| "Database state lock unavailable.".to_string())?;

    if let Some(conn) = guard.as_ref() {
        let schema_version = get_schema_version_inner(conn).unwrap_or(2);
        return Ok(DbInitResult {
            initialized: true,
            schema_version,
            database_name: "fusionops.db".to_string(),
        });
    }

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Unable to resolve Tauri application data directory.".to_string())?;
    let db_path = resolve_database_path(&app_data_dir)?;
    let (conn, init_res) = init_database_at_path(&db_path)?;
    *guard = Some(conn);

    if let Ok(mut err_guard) = state.init_error.lock() {
        *err_guard = None;
    }

    Ok(init_res)
}

#[tauri::command]
fn db_initialize(app: AppHandle, state: State<'_, DbState>) -> CommandResponse<DbInitResult> {
    match ensure_db_initialized(&app, &state) {
        Ok(res) => CommandResponse::success(res),
        Err(err) => {
            if let Ok(mut err_guard) = state.init_error.lock() {
                *err_guard = Some(err.clone());
            }
            CommandResponse::failure(err)
        }
    }
}

#[tauri::command]
fn settings_get_all(state: State<'_, DbState>) -> CommandResponse<Vec<AppSettingRecord>> {
    let guard = match state.conn.lock() {
        Ok(g) => g,
        Err(_) => return CommandResponse::failure("Database state lock unavailable."),
    };

    let conn = match guard.as_ref() {
        Some(c) => c,
        None => return CommandResponse::failure("Database has not been initialized."),
    };

    match settings_get_all_inner(conn) {
        Ok(records) => CommandResponse::success(records),
        Err(err) => CommandResponse::failure(err),
    }
}

#[tauri::command]
fn settings_save(
    state: State<'_, DbState>,
    setting_key: String,
    setting_value: String,
) -> CommandResponse<AppSettingRecord> {
    let guard = match state.conn.lock() {
        Ok(g) => g,
        Err(_) => return CommandResponse::failure("Database state lock unavailable."),
    };

    let conn = match guard.as_ref() {
        Some(c) => c,
        None => return CommandResponse::failure("Database has not been initialized."),
    };

    match settings_save_inner(conn, &setting_key, &setting_value) {
        Ok(record) => CommandResponse::success(record),
        Err(err) => CommandResponse::failure(err),
    }
}

#[tauri::command]
fn connection_profiles_list(
    state: State<'_, DbState>,
) -> CommandResponse<Vec<ConnectionProfileRecord>> {
    let guard = match state.conn.lock() {
        Ok(g) => g,
        Err(_) => return CommandResponse::failure("Database state lock unavailable."),
    };

    let conn = match guard.as_ref() {
        Some(c) => c,
        None => return CommandResponse::failure("Database has not been initialized."),
    };

    match connection_profiles_list_inner(conn) {
        Ok(records) => CommandResponse::success(records),
        Err(err) => CommandResponse::failure(err),
    }
}

#[tauri::command]
fn connection_profile_save(
    state: State<'_, DbState>,
    profile: SaveConnectionProfileInput,
) -> CommandResponse<ConnectionProfileRecord> {
    let mut guard = match state.conn.lock() {
        Ok(g) => g,
        Err(_) => return CommandResponse::failure("Database state lock unavailable."),
    };

    let conn = match guard.as_mut() {
        Some(c) => c,
        None => return CommandResponse::failure("Database has not been initialized."),
    };

    match connection_profile_save_inner(conn, &profile) {
        Ok(record) => CommandResponse::success(record),
        Err(err) => CommandResponse::failure(err),
    }
}

#[tauri::command]
fn connection_profile_delete(
    state: State<'_, DbState>,
    oauth: State<'_, OracleOAuthState>,
    id: String,
) -> CommandResponse<bool> {
    let guard = match state.conn.lock() {
        Ok(g) => g,
        Err(_) => return CommandResponse::failure("Database state lock unavailable."),
    };

    let conn = match guard.as_ref() {
        Some(c) => c,
        None => return CommandResponse::failure("Database has not been initialized."),
    };

    match connection_profile_delete_inner(conn, &id) {
        Ok(deleted) => {
            if deleted {
                oauth.0.cleanup_deleted_profile(&id);
            }
            CommandResponse::success(deleted)
        }
        Err(err) => CommandResponse::failure(err),
    }
}

#[tauri::command]
fn activity_logs_list(
    state: State<'_, DbState>,
    limit: Option<i64>,
) -> CommandResponse<Vec<ActivityLogRecord>> {
    let guard = match state.conn.lock() {
        Ok(g) => g,
        Err(_) => return CommandResponse::failure("Database state lock unavailable."),
    };

    let conn = match guard.as_ref() {
        Some(c) => c,
        None => return CommandResponse::failure("Database has not been initialized."),
    };

    match activity_logs_list_inner(conn, limit) {
        Ok(records) => CommandResponse::success(records),
        Err(err) => CommandResponse::failure(err),
    }
}

#[tauri::command]
fn activity_log_add(
    state: State<'_, DbState>,
    entry: AddActivityLogInput,
) -> CommandResponse<ActivityLogRecord> {
    let guard = match state.conn.lock() {
        Ok(g) => g,
        Err(_) => return CommandResponse::failure("Database state lock unavailable."),
    };

    let conn = match guard.as_ref() {
        Some(c) => c,
        None => return CommandResponse::failure("Database has not been initialized."),
    };

    match activity_log_add_inner(conn, &entry) {
        Ok(record) => CommandResponse::success(record),
        Err(err) => CommandResponse::failure(err),
    }
}

#[tauri::command]
async fn python_backend_start(
    state: State<'_, SidecarState>,
) -> Result<CommandResponse<PythonBackendStatus>, String> {
    let manager = Arc::clone(&state.0);
    let result = tauri::async_runtime::spawn_blocking(move || manager.start())
        .await
        .map_err(|_| "Background sidecar start task failed.".to_string())?;
    Ok(match result {
        Ok(status) => CommandResponse::success(status),
        Err(err) => CommandResponse::failure(err),
    })
}

#[tauri::command]
async fn python_backend_stop(
    state: State<'_, SidecarState>,
) -> Result<CommandResponse<PythonBackendStatus>, String> {
    let manager = Arc::clone(&state.0);
    let result = tauri::async_runtime::spawn_blocking(move || manager.stop())
        .await
        .map_err(|_| "Background sidecar stop task failed.".to_string())?;
    Ok(match result {
        Ok(status) => CommandResponse::success(status),
        Err(err) => CommandResponse::failure(err),
    })
}

#[tauri::command]
async fn python_backend_status(
    state: State<'_, SidecarState>,
) -> Result<CommandResponse<PythonBackendStatus>, String> {
    let manager = Arc::clone(&state.0);
    let status = tauri::async_runtime::spawn_blocking(move || manager.status())
        .await
        .map_err(|_| "Background sidecar status task failed.".to_string())?;
    Ok(CommandResponse::success(status))
}

#[tauri::command]
async fn python_backend_health(
    state: State<'_, SidecarState>,
) -> Result<CommandResponse<PythonHealthInfo>, String> {
    let manager = Arc::clone(&state.0);
    let result = tauri::async_runtime::spawn_blocking(move || manager.health())
        .await
        .map_err(|_| "Background sidecar health task failed.".to_string())?;
    Ok(match result {
        Ok(health) => CommandResponse::success(health),
        Err(err) => CommandResponse::failure(err),
    })
}

#[tauri::command]
async fn oracle_oauth_discover(
    db: State<'_, DbState>,
    oauth: State<'_, OracleOAuthState>,
    profile_id: String,
) -> Result<CommandResponse<OracleDiscoveryOutcome>, String> {
    let manager = Arc::clone(&oauth.0);
    Ok(match manager.discover_and_persist(&db, &profile_id).await {
        Ok(outcome) => CommandResponse::success(outcome),
        Err(err) => CommandResponse::failure(err),
    })
}

#[tauri::command]
async fn oracle_oauth_start(
    app: AppHandle,
    db: State<'_, DbState>,
    oauth: State<'_, OracleOAuthState>,
    profile_id: String,
) -> Result<CommandResponse<OracleOAuthStatusSummary>, String> {
    let manager = Arc::clone(&oauth.0);
    Ok(match manager.start_pkce_flow(&app, &db, &profile_id).await {
        Ok(summary) => CommandResponse::success(summary),
        Err(err) => CommandResponse::failure(err),
    })
}

#[tauri::command]
fn oracle_oauth_status(
    db: State<'_, DbState>,
    oauth: State<'_, OracleOAuthState>,
    profile_id: String,
) -> CommandResponse<OracleOAuthStatusSummary> {
    match oauth.0.get_status(&db, &profile_id) {
        Ok(summary) => CommandResponse::success(summary),
        Err(err) => CommandResponse::failure(err),
    }
}

#[tauri::command]
fn oracle_oauth_disconnect(
    db: State<'_, DbState>,
    oauth: State<'_, OracleOAuthState>,
    profile_id: String,
) -> CommandResponse<OracleOAuthStatusSummary> {
    match oauth.0.disconnect(&db, &profile_id) {
        Ok(summary) => CommandResponse::success(summary),
        Err(err) => CommandResponse::failure(err),
    }
}

#[tauri::command]
async fn oracle_connection_test(
    db: State<'_, DbState>,
    oauth: State<'_, OracleOAuthState>,
    profile_id: String,
    probe: Option<OracleReadOnlyProbe>,
) -> Result<CommandResponse<OracleConnectionTestOutcome>, String> {
    let manager = Arc::clone(&oauth.0);
    Ok(
        match manager.test_connection(&db, &profile_id, probe).await {
            Ok(outcome) => CommandResponse::success(outcome),
            Err(err) => CommandResponse::failure(err),
        },
    )
}

#[tauri::command]
async fn oracle_rest_execute_get(
    db: State<'_, DbState>,
    oauth: State<'_, OracleOAuthState>,
    profile_id: String,
    request: OracleRestQueryRequest,
) -> Result<CommandResponse<OracleRestExecuteOutcome>, String> {
    let manager = Arc::clone(&oauth.0);
    Ok(
        match manager
            .execute_read_only_rest_get(&db, &profile_id, request)
            .await
        {
            Ok(outcome) => CommandResponse::success(outcome),
            Err(err) => CommandResponse::failure(err),
        },
    )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(DbState::new())
        .manage(SidecarState(Arc::new(PythonSidecarManager::new(None))))
        .manage(OracleOAuthState(Arc::new(OracleOAuthManager::new())))
        .setup(|app| {
            let state = app.state::<DbState>();
            if let Err(err) = ensure_db_initialized(&app.handle(), &state) {
                if let Ok(mut err_guard) = state.init_error.lock() {
                    *err_guard = Some(err);
                }
            }
            let sidecar_state = app.state::<SidecarState>();
            sidecar_state
                .0
                .set_resource_dir(app.path().resource_dir().ok());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db_initialize,
            settings_get_all,
            settings_save,
            connection_profiles_list,
            connection_profile_save,
            connection_profile_delete,
            activity_logs_list,
            activity_log_add,
            python_backend_start,
            python_backend_stop,
            python_backend_status,
            python_backend_health,
            oracle_oauth_discover,
            oracle_oauth_start,
            oracle_oauth_status,
            oracle_oauth_disconnect,
            oracle_connection_test,
            oracle_rest_execute_get,
        ])
        .build(tauri::generate_context!())
        .expect("error while building FusionOps AI desktop application");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            let sidecar_state = app_handle.state::<SidecarState>();
            let _ = sidecar_state.0.stop();
            let oauth_state = app_handle.state::<OracleOAuthState>();
            oauth_state.0.cancel_all_flows();
        }
    });
}
