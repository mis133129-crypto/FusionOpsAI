//! FusionOps AI — Tauri 2 Desktop Application Core
//!
//! Architecture:
//!   Tauri Frontend (React + TypeScript)
//!     -> Tauri IPC (typed Rust commands)
//!     -> Local SQLite Persistence (`fusionops.db` in Tauri app data dir)
//!     -> [Future Phase 4+] Local Python Sidecar (controlled, packaged executable)
//!     -> [Future Phase 4+] Oracle Fusion REST APIs / Playwright Automation
//!
//! Security Boundary:
//! - No arbitrary SQL execution or shell/process-spawning commands are exposed.
//! - Credentials, OAuth tokens, and sensitive HCM records are never stored in SQLite.

mod db;

use db::{
    activity_log_add_inner, activity_logs_list_inner, connection_profile_delete_inner,
    connection_profile_save_inner, connection_profiles_list_inner, init_database_at_path,
    resolve_database_path, settings_get_all_inner, settings_save_inner, ActivityLogRecord,
    AddActivityLogInput, AppSettingRecord, CommandResponse, ConnectionProfileRecord, DbInitResult,
    DbState, SaveConnectionProfileInput,
};
use tauri::{AppHandle, Manager, State};

fn ensure_db_initialized(app: &AppHandle, state: &State<'_, DbState>) -> Result<DbInitResult, String> {
    let mut guard = state
        .conn
        .lock()
        .map_err(|_| "Database state lock unavailable.".to_string())?;

    if guard.is_some() {
        return Ok(DbInitResult {
            initialized: true,
            schema_version: 1,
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
        Ok(deleted) => CommandResponse::success(deleted),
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(DbState::new())
        .setup(|app| {
            let state = app.state::<DbState>();
            if let Err(err) = ensure_db_initialized(&app.handle(), &state) {
                if let Ok(mut err_guard) = state.init_error.lock() {
                    *err_guard = Some(err);
                }
            }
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running FusionOps AI desktop application");
}
