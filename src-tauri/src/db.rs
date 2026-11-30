use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const DB_FILENAME: &str = "fusionops.db";

const FORBIDDEN_SECRET_PATTERNS: &[&str] = &[
    "password",
    "passwd",
    "secret",
    "client_secret",
    "access_token",
    "refresh_token",
    "id_token",
    "private_key",
    "api_key",
    "apikey",
    "bearer ",
    "-----begin ",
    "authorization:",
];

const ALLOWED_AUTH_TYPES: &[&str] = &[
    "OAuth 2.0 Authorization Code + PKCE",
    "OAuth 2.0 Client Credentials (Future)",
];

const ALLOWED_LOG_STATUSES: &[&str] = &["Success", "Blocked", "Info", "Warning"];

pub struct DbState {
    pub conn: Mutex<Option<Connection>>,
    pub init_error: Mutex<Option<String>>,
}

impl DbState {
    pub fn new() -> Self {
        Self {
            conn: Mutex::new(None),
            init_error: Mutex::new(None),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandResponse<T> {
    pub ok: bool,
    pub data: Option<T>,
    pub error: Option<String>,
}

impl<T> CommandResponse<T> {
    pub fn success(data: T) -> Self {
        Self {
            ok: true,
            data: Some(data),
            error: None,
        }
    }

    pub fn failure(err: impl Into<String>) -> Self {
        Self {
            ok: false,
            data: None,
            error: Some(err.into()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DbInitResult {
    pub initialized: bool,
    pub schema_version: i64,
    pub database_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettingRecord {
    pub id: i64,
    pub setting_key: String,
    pub setting_value: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionProfileRecord {
    pub id: String,
    pub profile_name: String,
    pub environment_name: String,
    pub base_url: String,
    pub auth_type: String,
    pub identity_domain: String,
    pub is_default: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveConnectionProfileInput {
    pub id: String,
    pub profile_name: String,
    pub environment_name: String,
    pub base_url: String,
    pub auth_type: String,
    pub identity_domain: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ActivityLogRecord {
    pub id: i64,
    pub action_type: String,
    pub module_name: String,
    pub description: String,
    pub status: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddActivityLogInput {
    pub action_type: String,
    pub module_name: String,
    pub description: String,
    pub status: String,
}

fn contains_forbidden_secret(value: &str) -> bool {
    let lower = value.to_lowercase();
    FORBIDDEN_SECRET_PATTERNS
        .iter()
        .any(|pattern| lower.contains(pattern))
}

fn validate_setting_input(key: &str, value: &str) -> Result<(String, String), String> {
    let trimmed_key = key.trim();
    if trimmed_key.is_empty() || trimmed_key.len() > 100 {
        return Err("Setting key must be between 1 and 100 characters.".to_string());
    }
    if !trimmed_key
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.' || c == '-')
    {
        return Err("Setting key contains invalid characters.".to_string());
    }
    if contains_forbidden_secret(trimmed_key) {
        return Err(
            "Credentials, secrets, and tokens cannot be stored in app_settings.".to_string(),
        );
    }
    if value.len() > 4096 {
        return Err("Setting value exceeds maximum length of 4096 characters.".to_string());
    }
    if contains_forbidden_secret(value) {
        return Err(
            "Setting value appears to contain a secret or credential and was rejected.".to_string(),
        );
    }
    Ok((trimmed_key.to_string(), value.to_string()))
}

fn validate_connection_profile_input(
    input: &SaveConnectionProfileInput,
) -> Result<SaveConnectionProfileInput, String> {
    let id = input.id.trim();
    if id.is_empty() || id.len() > 80 {
        return Err("Connection profile ID must be between 1 and 80 characters.".to_string());
    }
    if !id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Connection profile ID contains invalid characters.".to_string());
    }

    let profile_name = input.profile_name.trim();
    if profile_name.is_empty() || profile_name.len() > 120 {
        return Err("Profile name must be between 1 and 120 characters.".to_string());
    }

    let env_name = input.environment_name.trim();
    if env_name.is_empty() || env_name.len() > 40 {
        return Err("Environment name must be between 1 and 40 characters.".to_string());
    }

    let base_url = input.base_url.trim().trim_end_matches('/');
    if !base_url.starts_with("https://") || base_url.len() <= 8 || base_url.len() > 512 {
        return Err("Base URL must be a valid HTTPS URL.".to_string());
    }
    if base_url.chars().any(char::is_whitespace) {
        return Err("Base URL must not contain whitespace.".to_string());
    }
    let after_scheme = &base_url["https://".len()..];
    let host_part = after_scheme.split('/').next().unwrap_or("");
    if host_part.is_empty() || !host_part.contains('.') || host_part.contains('@') {
        return Err("Base URL must specify a valid HTTPS host without embedded credentials.".to_string());
    }

    let auth_type = input.auth_type.trim();
    if !ALLOWED_AUTH_TYPES.contains(&auth_type) {
        return Err("Unsupported or insecure authentication type.".to_string());
    }

    let identity_domain = input.identity_domain.trim();
    if identity_domain.len() < 5
        || identity_domain.len() > 255
        || identity_domain.chars().any(char::is_whitespace)
        || !identity_domain.contains('.')
    {
        return Err("Identity domain must be a valid domain identifier.".to_string());
    }

    if contains_forbidden_secret(profile_name)
        || contains_forbidden_secret(base_url)
        || contains_forbidden_secret(identity_domain)
    {
        return Err(
            "Connection profile metadata must not contain passwords, tokens, or secrets."
                .to_string(),
        );
    }

    Ok(SaveConnectionProfileInput {
        id: id.to_string(),
        profile_name: profile_name.to_string(),
        environment_name: env_name.to_string(),
        base_url: base_url.to_string(),
        auth_type: auth_type.to_string(),
        identity_domain: identity_domain.to_string(),
        is_default: input.is_default,
    })
}

fn validate_activity_log_input(input: &AddActivityLogInput) -> Result<AddActivityLogInput, String> {
    let action_type = input.action_type.trim();
    if action_type.is_empty() || action_type.len() > 120 {
        return Err("Action type must be between 1 and 120 characters.".to_string());
    }

    let module_name = input.module_name.trim();
    if module_name.is_empty() || module_name.len() > 60 {
        return Err("Module name must be between 1 and 60 characters.".to_string());
    }

    let status = input.status.trim();
    if !ALLOWED_LOG_STATUSES.contains(&status) {
        return Err("Invalid activity log status.".to_string());
    }

    let description = input.description.trim();
    if description.is_empty() || description.len() > 1000 {
        return Err("Description must be between 1 and 1000 characters.".to_string());
    }

    if contains_forbidden_secret(action_type) || contains_forbidden_secret(description) {
        return Err(
            "Activity logs must not include passwords, tokens, or private keys.".to_string(),
        );
    }

    Ok(AddActivityLogInput {
        action_type: action_type.to_string(),
        module_name: module_name.to_string(),
        description: description.to_string(),
        status: status.to_string(),
    })
}

pub fn resolve_database_path(app_data_dir: &Path) -> Result<PathBuf, String> {
    if !app_data_dir.exists() {
        fs::create_dir_all(app_data_dir)
            .map_err(|_| "Unable to create application data directory.".to_string())?;
    }
    Ok(app_data_dir.join(DB_FILENAME))
}

pub fn init_database_at_path(db_path: &Path) -> Result<(Connection, DbInitResult), String> {
    if let Some(parent) = db_path.parent() {
        if !parent.exists() {
            fs::create_dir_all(parent)
                .map_err(|_| "Unable to create database parent directory.".to_string())?;
        }
    }

    let mut conn = Connection::open(db_path)
        .map_err(|_| "Unable to open local SQLite database.".to_string())?;

    conn.execute_batch(
        "PRAGMA foreign_keys = ON;
         PRAGMA journal_mode = WAL;
         PRAGMA busy_timeout = 5000;",
    )
    .map_err(|_| "Failed to configure SQLite database pragmas.".to_string())?;

    let schema_version = run_migrations(&mut conn)?;

    Ok((
        conn,
        DbInitResult {
            initialized: true,
            schema_version,
            database_name: DB_FILENAME.to_string(),
        },
    ))
}

fn run_migrations(conn: &mut Connection) -> Result<i64, String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );",
    )
    .map_err(|_| "Failed to initialize schema_migrations table.".to_string())?;

    let v1_applied: Option<i64> = conn
        .query_row(
            "SELECT version FROM schema_migrations WHERE version = ?1",
            params![1],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| "Failed to query schema_migrations.".to_string())?;

    if v1_applied.is_none() {
        let tx = conn
            .transaction()
            .map_err(|_| "Failed to start migration transaction.".to_string())?;

        tx.execute_batch(
            "CREATE TABLE IF NOT EXISTS app_settings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                setting_key TEXT NOT NULL UNIQUE,
                setting_value TEXT NOT NULL,
                updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            );

            CREATE TABLE IF NOT EXISTS connection_profiles (
                id TEXT PRIMARY KEY,
                profile_name TEXT NOT NULL,
                environment_name TEXT NOT NULL,
                base_url TEXT NOT NULL,
                auth_type TEXT NOT NULL,
                identity_domain TEXT NOT NULL DEFAULT '',
                is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
                created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
                updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            );

            CREATE TABLE IF NOT EXISTS activity_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                action_type TEXT NOT NULL,
                module_name TEXT NOT NULL,
                description TEXT NOT NULL,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now', 'localtime'))
            );

            CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at
                ON activity_logs (id DESC);",
        )
        .map_err(|_| "Failed to apply v1 database schema.".to_string())?;

        tx.execute(
            "INSERT INTO schema_migrations (version) VALUES (?1)",
            params![1],
        )
        .map_err(|_| "Failed to record schema migration version 1.".to_string())?;

        tx.commit()
            .map_err(|_| "Failed to commit schema migration version 1.".to_string())?;
    }

    let current_version: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
            [],
            |row| row.get(0),
        )
        .map_err(|_| "Failed to determine current schema version.".to_string())?;

    Ok(current_version)
}

pub fn settings_get_all_inner(conn: &Connection) -> Result<Vec<AppSettingRecord>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, setting_key, setting_value, updated_at
             FROM app_settings
             ORDER BY setting_key ASC",
        )
        .map_err(|_| "Failed to prepare settings query.".to_string())?;

    let rows = stmt
        .query_map([], |row| {
            Ok(AppSettingRecord {
                id: row.get(0)?,
                setting_key: row.get(1)?,
                setting_value: row.get(2)?,
                updated_at: row.get(3)?,
            })
        })
        .map_err(|_| "Failed to query app settings.".to_string())?;

    let mut results = Vec::new();
    for row in rows {
        results.push(row.map_err(|_| "Failed to read app setting row.".to_string())?);
    }
    Ok(results)
}

pub fn settings_save_inner(
    conn: &Connection,
    setting_key: &str,
    setting_value: &str,
) -> Result<AppSettingRecord, String> {
    let (clean_key, clean_value) = validate_setting_input(setting_key, setting_value)?;

    conn.execute(
        "INSERT INTO app_settings (setting_key, setting_value, updated_at)
         VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         ON CONFLICT(setting_key) DO UPDATE SET
            setting_value = excluded.setting_value,
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
        params![clean_key, clean_value],
    )
    .map_err(|_| "Failed to save application setting.".to_string())?;

    conn.query_row(
        "SELECT id, setting_key, setting_value, updated_at
         FROM app_settings
         WHERE setting_key = ?1",
        params![clean_key],
        |row| {
            Ok(AppSettingRecord {
                id: row.get(0)?,
                setting_key: row.get(1)?,
                setting_value: row.get(2)?,
                updated_at: row.get(3)?,
            })
        },
    )
    .map_err(|_| "Failed to reload saved application setting.".to_string())
}

pub fn connection_profiles_list_inner(
    conn: &Connection,
) -> Result<Vec<ConnectionProfileRecord>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, profile_name, environment_name, base_url, auth_type, identity_domain,
                    is_default, created_at, updated_at
             FROM connection_profiles
             ORDER BY is_default DESC, updated_at DESC",
        )
        .map_err(|_| "Failed to prepare connection profiles query.".to_string())?;

    let rows = stmt
        .query_map([], |row| {
            let is_default_int: i64 = row.get(6)?;
            Ok(ConnectionProfileRecord {
                id: row.get(0)?,
                profile_name: row.get(1)?,
                environment_name: row.get(2)?,
                base_url: row.get(3)?,
                auth_type: row.get(4)?,
                identity_domain: row.get(5)?,
                is_default: is_default_int != 0,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
            })
        })
        .map_err(|_| "Failed to query connection profiles.".to_string())?;

    let mut results = Vec::new();
    for row in rows {
        results.push(row.map_err(|_| "Failed to read connection profile row.".to_string())?);
    }
    Ok(results)
}

pub fn connection_profile_save_inner(
    conn: &mut Connection,
    input: &SaveConnectionProfileInput,
) -> Result<ConnectionProfileRecord, String> {
    let valid = validate_connection_profile_input(input)?;
    let tx = conn
        .transaction()
        .map_err(|_| "Failed to begin connection profile transaction.".to_string())?;

    if valid.is_default {
        tx.execute("UPDATE connection_profiles SET is_default = 0", [])
            .map_err(|_| "Failed to update default connection flag.".to_string())?;
    }

    let default_int: i64 = if valid.is_default { 1 } else { 0 };
    tx.execute(
        "INSERT INTO connection_profiles (
            id, profile_name, environment_name, base_url, auth_type, identity_domain, is_default,
            created_at, updated_at
         ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7,
            strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
            strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         )
         ON CONFLICT(id) DO UPDATE SET
            profile_name = excluded.profile_name,
            environment_name = excluded.environment_name,
            base_url = excluded.base_url,
            auth_type = excluded.auth_type,
            identity_domain = excluded.identity_domain,
            is_default = excluded.is_default,
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
        params![
            valid.id,
            valid.profile_name,
            valid.environment_name,
            valid.base_url,
            valid.auth_type,
            valid.identity_domain,
            default_int,
        ],
    )
    .map_err(|_| "Failed to save connection profile.".to_string())?;

    tx.commit()
        .map_err(|_| "Failed to commit connection profile save.".to_string())?;

    let _ = conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()));

    conn.query_row(
        "SELECT id, profile_name, environment_name, base_url, auth_type, identity_domain,
                is_default, created_at, updated_at
         FROM connection_profiles
         WHERE id = ?1",
        params![valid.id],
        |row| {
            let is_default_int: i64 = row.get(6)?;
            Ok(ConnectionProfileRecord {
                id: row.get(0)?,
                profile_name: row.get(1)?,
                environment_name: row.get(2)?,
                base_url: row.get(3)?,
                auth_type: row.get(4)?,
                identity_domain: row.get(5)?,
                is_default: is_default_int != 0,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
            })
        },
    )
    .map_err(|_| "Failed to reload saved connection profile.".to_string())
}

pub fn connection_profile_delete_inner(conn: &Connection, id: &str) -> Result<bool, String> {
    let trimmed_id = id.trim();
    if trimmed_id.is_empty() || trimmed_id.len() > 80 {
        return Err("Invalid connection profile ID.".to_string());
    }

    let affected = conn
        .execute(
            "DELETE FROM connection_profiles WHERE id = ?1",
            params![trimmed_id],
        )
        .map_err(|_| "Failed to delete connection profile.".to_string())?;

    let _ = conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()));

    Ok(affected > 0)
}

pub fn activity_logs_list_inner(
    conn: &Connection,
    limit: Option<i64>,
) -> Result<Vec<ActivityLogRecord>, String> {
    let clamped_limit = limit.unwrap_or(200).clamp(1, 500);
    let mut stmt = conn
        .prepare(
            "SELECT id, action_type, module_name, description, status, created_at
             FROM activity_logs
             ORDER BY id DESC
             LIMIT ?1",
        )
        .map_err(|_| "Failed to prepare activity logs query.".to_string())?;

    let rows = stmt
        .query_map(params![clamped_limit], |row| {
            Ok(ActivityLogRecord {
                id: row.get(0)?,
                action_type: row.get(1)?,
                module_name: row.get(2)?,
                description: row.get(3)?,
                status: row.get(4)?,
                created_at: row.get(5)?,
            })
        })
        .map_err(|_| "Failed to query activity logs.".to_string())?;

    let mut results = Vec::new();
    for row in rows {
        results.push(row.map_err(|_| "Failed to read activity log row.".to_string())?);
    }
    Ok(results)
}

pub fn activity_log_add_inner(
    conn: &Connection,
    input: &AddActivityLogInput,
) -> Result<ActivityLogRecord, String> {
    let valid = validate_activity_log_input(input)?;

    conn.execute(
        "INSERT INTO activity_logs (action_type, module_name, description, status)
         VALUES (?1, ?2, ?3, ?4)",
        params![
            valid.action_type,
            valid.module_name,
            valid.description,
            valid.status,
        ],
    )
    .map_err(|_| "Failed to insert activity log record.".to_string())?;

    let row_id = conn.last_insert_rowid();

    conn.query_row(
        "SELECT id, action_type, module_name, description, status, created_at
         FROM activity_logs
         WHERE id = ?1",
        params![row_id],
        |row| {
            Ok(ActivityLogRecord {
                id: row.get(0)?,
                action_type: row.get(1)?,
                module_name: row.get(2)?,
                description: row.get(3)?,
                status: row.get(4)?,
                created_at: row.get(5)?,
            })
        },
    )
    .map_err(|_| "Failed to reload inserted activity log.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_db_path(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir()
            .join(format!("fusionops_test_{}_{}", label, nanos))
            .join(DB_FILENAME)
    }

    fn cleanup(path: &Path) {
        if let Some(dir) = path.parent() {
            let _ = fs::remove_dir_all(dir);
        }
    }

    #[test]
    fn test_first_and_subsequent_launch_initialization() {
        let db_path = temp_db_path("init");
        assert!(!db_path.exists());

        // First launch creates database and applies migration v1
        let (conn1, res1) = init_database_at_path(&db_path).expect("first init failed");
        assert!(db_path.exists());
        assert!(res1.initialized);
        assert_eq!(res1.schema_version, 1);
        drop(conn1);

        // Subsequent launch is idempotent
        let (conn2, res2) = init_database_at_path(&db_path).expect("second init failed");
        assert!(res2.initialized);
        assert_eq!(res2.schema_version, 1);
        drop(conn2);

        cleanup(&db_path);
    }

    #[test]
    fn test_settings_save_and_reload_and_secret_rejection() {
        let db_path = temp_db_path("settings");
        let (conn, _) = init_database_at_path(&db_path).unwrap();

        let saved = settings_save_inner(&conn, "theme", "dark").unwrap();
        assert_eq!(saved.setting_key, "theme");
        assert_eq!(saved.setting_value, "dark");

        // Upsert updates existing key
        let updated = settings_save_inner(&conn, "theme", "light").unwrap();
        assert_eq!(updated.setting_value, "light");

        let all = settings_get_all_inner(&conn).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].setting_value, "light");

        // Secret rejection
        assert!(settings_save_inner(&conn, "oracle_password", "hunter2").is_err());
        assert!(settings_save_inner(&conn, "oauth_access_token", "tok123").is_err());
        assert!(settings_save_inner(&conn, "notes", "client_secret=abc").is_err());
        assert!(settings_save_inner(&conn, "", "val").is_err());

        drop(conn);
        cleanup(&db_path);
    }

    #[test]
    fn test_connection_profiles_crud_and_validation() {
        let db_path = temp_db_path("connections");
        let (mut conn, _) = init_database_at_path(&db_path).unwrap();

        let profile = SaveConnectionProfileInput {
            id: "conn-dev2".to_string(),
            profile_name: "Fusion DEV2".to_string(),
            environment_name: "DEV".to_string(),
            base_url: "https://example-dev2.fa.ocs.oraclecloud.com/".to_string(),
            auth_type: "OAuth 2.0 Authorization Code + PKCE".to_string(),
            identity_domain: "idcs-demo.identity.oraclecloud.com".to_string(),
            is_default: true,
        };

        let saved = connection_profile_save_inner(&mut conn, &profile).unwrap();
        assert_eq!(saved.base_url, "https://example-dev2.fa.ocs.oraclecloud.com");
        assert!(saved.is_default);

        let list = connection_profiles_list_inner(&conn).unwrap();
        assert_eq!(list.len(), 1);

        // Invalid inputs rejected
        let bad_url = SaveConnectionProfileInput {
            base_url: "http://insecure.example.com".to_string(),
            ..profile.clone()
        };
        assert!(connection_profile_save_inner(&mut conn, &bad_url).is_err());

        let embedded_creds = SaveConnectionProfileInput {
            base_url: "https://user:pass@example.com".to_string(),
            ..profile.clone()
        };
        assert!(connection_profile_save_inner(&mut conn, &embedded_creds).is_err());

        // Delete
        let deleted = connection_profile_delete_inner(&conn, "conn-dev2").unwrap();
        assert!(deleted);
        assert_eq!(connection_profiles_list_inner(&conn).unwrap().len(), 0);

        drop(conn);
        cleanup(&db_path);
    }

    #[test]
    fn test_activity_logs_insert_list_and_secret_block() {
        let db_path = temp_db_path("logs");
        let (conn, _) = init_database_at_path(&db_path).unwrap();

        let inserted = activity_log_add_inner(
            &conn,
            &AddActivityLogInput {
                action_type: "Application Initialized".to_string(),
                module_name: "System".to_string(),
                description: "SQLite database initialized in local app data directory.".to_string(),
                status: "Info".to_string(),
            },
        )
        .unwrap();
        assert_eq!(inserted.module_name, "System");

        let logs = activity_logs_list_inner(&conn, Some(50)).unwrap();
        assert_eq!(logs.len(), 1);

        // Invalid status & secret leak rejected
        assert!(activity_log_add_inner(
            &conn,
            &AddActivityLogInput {
                action_type: "Bad".to_string(),
                module_name: "Auth".to_string(),
                description: "access_token=secret123".to_string(),
                status: "Info".to_string(),
            }
        )
        .is_err());

        assert!(activity_log_add_inner(
            &conn,
            &AddActivityLogInput {
                action_type: "Bad Status".to_string(),
                module_name: "System".to_string(),
                description: "Valid description".to_string(),
                status: "UnknownStatus".to_string(),
            }
        )
        .is_err());

        drop(conn);
        cleanup(&db_path);
    }

    #[test]
    fn test_connection_profile_persists_across_restarts_and_deletes() {
        let app_data_dir = std::env::temp_dir().join(format!(
            "fusionops_restart_test_{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let db_path = resolve_database_path(&app_data_dir).unwrap();

        // Session 1: initialize DB and save two connection profiles
        {
            let (mut conn1, _) = init_database_at_path(&db_path).unwrap();
            connection_profile_save_inner(
                &mut conn1,
                &SaveConnectionProfileInput {
                    id: "conn-1".to_string(),
                    profile_name: "Fusion DEV2".to_string(),
                    environment_name: "DEV".to_string(),
                    base_url: "https://dev2.fa.ocs.oraclecloud.com".to_string(),
                    auth_type: "OAuth 2.0 Authorization Code + PKCE".to_string(),
                    identity_domain: "idcs-dev2.identity.oraclecloud.com".to_string(),
                    is_default: true,
                },
            )
            .unwrap();
            connection_profile_save_inner(
                &mut conn1,
                &SaveConnectionProfileInput {
                    id: "conn-2".to_string(),
                    profile_name: "Fusion UAT3".to_string(),
                    environment_name: "TEST".to_string(),
                    base_url: "https://uat3.fa.ocs.oraclecloud.com".to_string(),
                    auth_type: "OAuth 2.0 Authorization Code + PKCE".to_string(),
                    identity_domain: "idcs-uat3.identity.oraclecloud.com".to_string(),
                    is_default: false,
                },
            )
            .unwrap();
        }

        // Session 2 (simulated restart): reopen same DB path, confirm both exist, add third
        {
            let (mut conn2, _) = init_database_at_path(&db_path).unwrap();
            let loaded = connection_profiles_list_inner(&conn2).unwrap();
            assert_eq!(loaded.len(), 2);
            assert!(loaded.iter().any(|p| p.id == "conn-1" && p.profile_name == "Fusion DEV2"));
            assert!(loaded.iter().any(|p| p.id == "conn-2" && p.profile_name == "Fusion UAT3"));

            connection_profile_save_inner(
                &mut conn2,
                &SaveConnectionProfileInput {
                    id: "conn-3".to_string(),
                    profile_name: "Fusion PROD".to_string(),
                    environment_name: "PROD".to_string(),
                    base_url: "https://prod.fa.ocs.oraclecloud.com".to_string(),
                    auth_type: "OAuth 2.0 Authorization Code + PKCE".to_string(),
                    identity_domain: "idcs-prod.identity.oraclecloud.com".to_string(),
                    is_default: false,
                },
            )
            .unwrap();
        }

        // Session 3 (simulated restart): confirm all 3 exist, then delete one
        {
            let (conn3, _) = init_database_at_path(&db_path).unwrap();
            let loaded = connection_profiles_list_inner(&conn3).unwrap();
            assert_eq!(loaded.len(), 3);
            assert!(connection_profile_delete_inner(&conn3, "conn-2").unwrap());
        }

        // Session 4 (simulated restart): confirm deleted stays deleted and remaining 2 persist
        {
            let (conn4, _) = init_database_at_path(&db_path).unwrap();
            let loaded = connection_profiles_list_inner(&conn4).unwrap();
            assert_eq!(loaded.len(), 2);
            assert!(!loaded.iter().any(|p| p.id == "conn-2"));
            assert!(loaded.iter().any(|p| p.id == "conn-1"));
            assert!(loaded.iter().any(|p| p.id == "conn-3"));
        }

        let _ = fs::remove_dir_all(&app_data_dir);
    }
}
