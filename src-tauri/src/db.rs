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

fn default_redirect_uri() -> String {
    "http://127.0.0.1:48920/oauth/callback".to_string()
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
    pub oauth_client_id: String,
    pub oauth_redirect_uri: String,
    pub oauth_scope: String,
    pub discovered_auth_endpoint: String,
    pub discovered_token_endpoint: String,
    pub discovered_issuer: String,
    pub discovered_at: String,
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
    #[serde(default)]
    pub oauth_client_id: String,
    #[serde(default = "default_redirect_uri")]
    pub oauth_redirect_uri: String,
    #[serde(default)]
    pub oauth_scope: String,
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

fn validate_https_oracle_base_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 512 || trimmed.chars().any(char::is_whitespace) {
        return Err("Base URL must be a valid HTTPS URL without whitespace.".to_string());
    }
    let parsed =
        url::Url::parse(trimmed).map_err(|_| "Base URL must be a valid HTTPS URL.".to_string())?;
    if parsed.scheme() != "https" {
        return Err("Base URL must use HTTPS.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Base URL must not contain embedded credentials.".to_string());
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("Base URL must not contain query parameters or fragments.".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "Base URL must include a valid hostname.".to_string())?;
    if !host.contains('.') || host.eq_ignore_ascii_case("localhost") {
        return Err("Base URL must specify a valid Oracle Cloud hostname.".to_string());
    }
    if let Ok(ip) = host.parse::<std::net::IpAddr>() {
        if ip.is_loopback() || ip.is_unspecified() {
            return Err("Base URL cannot target a loopback IP address.".to_string());
        }
    }
    let path = parsed.path().trim_end_matches('/');
    if !path.is_empty() {
        return Err("Fusion Base URL should be the tenant origin only (e.g., https://tenant.fa.ocs.oraclecloud.com).".to_string());
    }
    let mut normalized = format!("https://{}", host.to_ascii_lowercase());
    if let Some(port) = parsed.port() {
        normalized.push_str(&format!(":{}", port));
    }
    Ok(normalized)
}

fn validate_identity_domain_input(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.len() < 5 || trimmed.len() > 255 || trimmed.chars().any(char::is_whitespace) {
        return Err("Identity domain must be a valid HTTPS URL or hostname.".to_string());
    }
    if trimmed.contains('@') || trimmed.contains('?') || trimmed.contains('#') {
        return Err("Identity domain must not contain credentials, query parameters, or fragments.".to_string());
    }

    if trimmed.contains("://") {
        let parsed = url::Url::parse(trimmed)
            .map_err(|_| "Identity domain URL is malformed.".to_string())?;
        if parsed.scheme() != "https" {
            return Err("Identity domain must use HTTPS.".to_string());
        }
        if !parsed.username().is_empty() || parsed.password().is_some() {
            return Err("Identity domain must not contain embedded credentials.".to_string());
        }
        let path = parsed.path().trim_end_matches('/');
        if !path.is_empty() {
            return Err("Identity domain URL must not include a path.".to_string());
        }
        let host = parsed
            .host_str()
            .ok_or_else(|| "Identity domain URL must include a valid hostname.".to_string())?;
        if !host.contains('.') || host.eq_ignore_ascii_case("localhost") {
            return Err("Identity domain must specify a valid domain hostname.".to_string());
        }
        let mut normalized = format!("https://{}", host.to_ascii_lowercase());
        if let Some(port) = parsed.port() {
            normalized.push_str(&format!(":{}", port));
        }
        Ok(normalized)
    } else {
        if trimmed.contains('/') || !trimmed.contains('.') {
            return Err("Identity domain must be a valid domain identifier.".to_string());
        }
        let candidate_url = format!("https://{}", trimmed);
        let parsed = url::Url::parse(&candidate_url)
            .map_err(|_| "Identity domain hostname is invalid.".to_string())?;
        let host = parsed
            .host_str()
            .ok_or_else(|| "Identity domain hostname is invalid.".to_string())?;
        if !host.contains('.') || host.eq_ignore_ascii_case("localhost") {
            return Err("Identity domain must specify a valid domain hostname.".to_string());
        }
        Ok(trimmed.to_ascii_lowercase())
    }
}

pub fn validate_oauth_redirect_uri_input(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(default_redirect_uri());
    }
    if trimmed.len() > 256 || trimmed.chars().any(char::is_whitespace) {
        return Err("OAuth Redirect URI must be a valid loopback URL without whitespace.".to_string());
    }
    let parsed = url::Url::parse(trimmed)
        .map_err(|_| "OAuth Redirect URI is malformed.".to_string())?;
    if parsed.scheme() != "http" {
        return Err("Desktop loopback Redirect URI must use http://127.0.0.1:<port>/path.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("OAuth Redirect URI must not contain credentials.".to_string());
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("OAuth Redirect URI must not contain query parameters or fragments.".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "OAuth Redirect URI must specify 127.0.0.1 or localhost.".to_string())?;
    if host != "127.0.0.1" && !host.eq_ignore_ascii_case("localhost") {
        return Err("OAuth Redirect URI must bind strictly to 127.0.0.1 or localhost.".to_string());
    }
    let port = parsed
        .port()
        .ok_or_else(|| "OAuth Redirect URI must include an explicit loopback port (e.g., 48920).".to_string())?;
    if port < 1024 {
        return Err("OAuth Redirect URI port must be >= 1024.".to_string());
    }
    if parsed.path().is_empty() || parsed.path() == "/" {
        return Err("OAuth Redirect URI must include a callback path (e.g., /oauth/callback).".to_string());
    }
    Ok(format!("http://{}:{}{}", host.to_ascii_lowercase(), port, parsed.path()))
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

    let base_url = validate_https_oracle_base_url(&input.base_url)?;

    let auth_type = input.auth_type.trim();
    if !ALLOWED_AUTH_TYPES.contains(&auth_type) {
        return Err("Unsupported or insecure authentication type.".to_string());
    }

    let identity_domain = validate_identity_domain_input(&input.identity_domain)?;

    let oauth_client_id = input.oauth_client_id.trim();
    if oauth_client_id.len() > 256 || oauth_client_id.chars().any(char::is_whitespace) {
        return Err("OAuth Client ID must not contain whitespace or exceed 256 characters.".to_string());
    }

    let oauth_redirect_uri = validate_oauth_redirect_uri_input(&input.oauth_redirect_uri)?;

    let oauth_scope = input.oauth_scope.trim();
    if oauth_scope.len() > 512 {
        return Err("OAuth Scope must not exceed 512 characters.".to_string());
    }

    if contains_forbidden_secret(profile_name)
        || contains_forbidden_secret(&base_url)
        || contains_forbidden_secret(&identity_domain)
        || contains_forbidden_secret(oauth_client_id)
        || contains_forbidden_secret(&oauth_redirect_uri)
        || contains_forbidden_secret(oauth_scope)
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
        base_url,
        auth_type: auth_type.to_string(),
        identity_domain,
        oauth_client_id: oauth_client_id.to_string(),
        oauth_redirect_uri,
        oauth_scope: oauth_scope.to_string(),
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

    let v2_applied: Option<i64> = conn
        .query_row(
            "SELECT version FROM schema_migrations WHERE version = ?1",
            params![2],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| "Failed to query schema_migrations for v2.".to_string())?;

    if v2_applied.is_none() {
        let tx = conn
            .transaction()
            .map_err(|_| "Failed to start v2 migration transaction.".to_string())?;

        let columns_to_add = [
            ("oauth_client_id", "TEXT NOT NULL DEFAULT ''"),
            (
                "oauth_redirect_uri",
                "TEXT NOT NULL DEFAULT 'http://127.0.0.1:48920/oauth/callback'",
            ),
            ("oauth_scope", "TEXT NOT NULL DEFAULT ''"),
            ("discovered_auth_endpoint", "TEXT NOT NULL DEFAULT ''"),
            ("discovered_token_endpoint", "TEXT NOT NULL DEFAULT ''"),
            ("discovered_issuer", "TEXT NOT NULL DEFAULT ''"),
            ("discovered_at", "TEXT NOT NULL DEFAULT ''"),
        ];

        for (col_name, col_def) in columns_to_add {
            let has_col: bool = {
                let mut stmt = tx
                    .prepare("PRAGMA table_info(connection_profiles)")
                    .map_err(|_| "Failed to inspect connection_profiles schema.".to_string())?;
                let mut rows = stmt
                    .query([])
                    .map_err(|_| "Failed to read connection_profiles columns.".to_string())?;
                let mut found = false;
                while let Some(row) = rows
                    .next()
                    .map_err(|_| "Failed to iterate table_info rows.".to_string())?
                {
                    let name: String = row
                        .get(1)
                        .map_err(|_| "Failed to read column name.".to_string())?;
                    if name == col_name {
                        found = true;
                        break;
                    }
                }
                found
            };

            if !has_col {
                let alter_sql = format!(
                    "ALTER TABLE connection_profiles ADD COLUMN {} {}",
                    col_name, col_def
                );
                tx.execute_batch(&alter_sql)
                    .map_err(|_| format!("Failed adding column {} in v2 migration.", col_name))?;
            }
        }

        tx.execute(
            "INSERT INTO schema_migrations (version) VALUES (?1)",
            params![2],
        )
        .map_err(|_| "Failed to record schema migration version 2.".to_string())?;

        tx.commit()
            .map_err(|_| "Failed to commit schema migration version 2.".to_string())?;
    }

    let current_version: i64 = get_schema_version_inner(conn)?;

    Ok(current_version)
}

pub fn get_schema_version_inner(conn: &Connection) -> Result<i64, String> {
    conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
        [],
        |row| row.get(0),
    )
    .map_err(|_| "Failed to determine current schema version.".to_string())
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

fn map_connection_profile_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<ConnectionProfileRecord> {
    let is_default_int: i64 = row.get(13)?;
    Ok(ConnectionProfileRecord {
        id: row.get(0)?,
        profile_name: row.get(1)?,
        environment_name: row.get(2)?,
        base_url: row.get(3)?,
        auth_type: row.get(4)?,
        identity_domain: row.get(5)?,
        oauth_client_id: row.get(6)?,
        oauth_redirect_uri: row.get(7)?,
        oauth_scope: row.get(8)?,
        discovered_auth_endpoint: row.get(9)?,
        discovered_token_endpoint: row.get(10)?,
        discovered_issuer: row.get(11)?,
        discovered_at: row.get(12)?,
        is_default: is_default_int != 0,
        created_at: row.get(14)?,
        updated_at: row.get(15)?,
    })
}

pub fn connection_profile_get_inner(
    conn: &Connection,
    id: &str,
) -> Result<Option<ConnectionProfileRecord>, String> {
    let trimmed_id = id.trim();
    if trimmed_id.is_empty() || trimmed_id.len() > 80 {
        return Err("Invalid connection profile ID.".to_string());
    }

    conn.query_row(
        "SELECT id, profile_name, environment_name, base_url, auth_type, identity_domain,
                oauth_client_id, oauth_redirect_uri, oauth_scope,
                discovered_auth_endpoint, discovered_token_endpoint, discovered_issuer, discovered_at,
                is_default, created_at, updated_at
         FROM connection_profiles
         WHERE id = ?1",
        params![trimmed_id],
        map_connection_profile_row,
    )
    .optional()
    .map_err(|_| "Failed to load connection profile.".to_string())
}

pub fn connection_profiles_list_inner(
    conn: &Connection,
) -> Result<Vec<ConnectionProfileRecord>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, profile_name, environment_name, base_url, auth_type, identity_domain,
                    oauth_client_id, oauth_redirect_uri, oauth_scope,
                    discovered_auth_endpoint, discovered_token_endpoint, discovered_issuer, discovered_at,
                    is_default, created_at, updated_at
             FROM connection_profiles
             ORDER BY is_default DESC, updated_at DESC",
        )
        .map_err(|_| "Failed to prepare connection profiles query.".to_string())?;

    let rows = stmt
        .query_map([], map_connection_profile_row)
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
            id, profile_name, environment_name, base_url, auth_type, identity_domain,
            oauth_client_id, oauth_redirect_uri, oauth_scope,
            is_default, created_at, updated_at
         ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10,
            strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
            strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         )
         ON CONFLICT(id) DO UPDATE SET
            profile_name = excluded.profile_name,
            environment_name = excluded.environment_name,
            base_url = excluded.base_url,
            auth_type = excluded.auth_type,
            discovered_auth_endpoint = CASE
                WHEN connection_profiles.identity_domain != excluded.identity_domain THEN ''
                ELSE connection_profiles.discovered_auth_endpoint
            END,
            discovered_token_endpoint = CASE
                WHEN connection_profiles.identity_domain != excluded.identity_domain THEN ''
                ELSE connection_profiles.discovered_token_endpoint
            END,
            discovered_issuer = CASE
                WHEN connection_profiles.identity_domain != excluded.identity_domain THEN ''
                ELSE connection_profiles.discovered_issuer
            END,
            discovered_at = CASE
                WHEN connection_profiles.identity_domain != excluded.identity_domain THEN ''
                ELSE connection_profiles.discovered_at
            END,
            identity_domain = excluded.identity_domain,
            oauth_client_id = excluded.oauth_client_id,
            oauth_redirect_uri = excluded.oauth_redirect_uri,
            oauth_scope = excluded.oauth_scope,
            is_default = excluded.is_default,
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
        params![
            valid.id,
            valid.profile_name,
            valid.environment_name,
            valid.base_url,
            valid.auth_type,
            valid.identity_domain,
            valid.oauth_client_id,
            valid.oauth_redirect_uri,
            valid.oauth_scope,
            default_int,
        ],
    )
    .map_err(|_| "Failed to save connection profile.".to_string())?;

    tx.commit()
        .map_err(|_| "Failed to commit connection profile save.".to_string())?;

    let _ = conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()));

    connection_profile_get_inner(conn, &valid.id)?
        .ok_or_else(|| "Failed to reload saved connection profile.".to_string())
}

pub fn connection_profile_save_discovery_inner(
    conn: &Connection,
    id: &str,
    auth_endpoint: &str,
    token_endpoint: &str,
    issuer: &str,
    discovered_at: &str,
) -> Result<ConnectionProfileRecord, String> {
    let trimmed_id = id.trim();
    if trimmed_id.is_empty() || trimmed_id.len() > 80 {
        return Err("Invalid connection profile ID.".to_string());
    }
    if !auth_endpoint.starts_with("https://") || !token_endpoint.starts_with("https://") {
        return Err("Discovered OAuth endpoints must use HTTPS.".to_string());
    }
    if contains_forbidden_secret(auth_endpoint)
        || contains_forbidden_secret(token_endpoint)
        || contains_forbidden_secret(issuer)
    {
        return Err("Discovered metadata contains unexpected credential-like text.".to_string());
    }

    let affected = conn
        .execute(
            "UPDATE connection_profiles
             SET discovered_auth_endpoint = ?2,
                 discovered_token_endpoint = ?3,
                 discovered_issuer = ?4,
                 discovered_at = ?5,
                 updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ?1",
            params![
                trimmed_id,
                auth_endpoint,
                token_endpoint,
                issuer,
                discovered_at,
            ],
        )
        .map_err(|_| "Failed to persist OAuth discovery metadata.".to_string())?;

    if affected == 0 {
        return Err("Connection profile was not found.".to_string());
    }

    let _ = conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()));

    connection_profile_get_inner(conn, trimmed_id)?
        .ok_or_else(|| "Failed to reload connection profile after discovery.".to_string())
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

        // First launch creates database and applies migrations v1 & v2
        let (conn1, res1) = init_database_at_path(&db_path).expect("first init failed");
        assert!(db_path.exists());
        assert!(res1.initialized);
        assert_eq!(res1.schema_version, 2);
        drop(conn1);

        // Subsequent launch is idempotent
        let (conn2, res2) = init_database_at_path(&db_path).expect("second init failed");
        assert!(res2.initialized);
        assert_eq!(res2.schema_version, 2);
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
            oauth_client_id: "fusionops_mobile_client".to_string(),
            oauth_redirect_uri: "http://127.0.0.1:48920/oauth/callback".to_string(),
            oauth_scope: "urn:opc:resource:fa:instance:rest".to_string(),
            is_default: true,
        };

        let saved = connection_profile_save_inner(&mut conn, &profile).unwrap();
        assert_eq!(saved.base_url, "https://example-dev2.fa.ocs.oraclecloud.com");
        assert_eq!(saved.oauth_client_id, "fusionops_mobile_client");
        assert_eq!(
            saved.oauth_redirect_uri,
            "http://127.0.0.1:48920/oauth/callback"
        );
        assert_eq!(saved.oauth_scope, "urn:opc:resource:fa:instance:rest");
        assert!(saved.is_default);

        // Discovery metadata persists safely without secrets
        let discovered = connection_profile_save_discovery_inner(
            &conn,
            "conn-dev2",
            "https://idcs-demo.identity.oraclecloud.com/oauth2/v1/authorize",
            "https://idcs-demo.identity.oraclecloud.com/oauth2/v1/token",
            "https://identity.oraclecloud.com/",
            "2026-11-30T12:00:00Z",
        )
        .unwrap();
        assert_eq!(
            discovered.discovered_auth_endpoint,
            "https://idcs-demo.identity.oraclecloud.com/oauth2/v1/authorize"
        );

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

        let http_domain = SaveConnectionProfileInput {
            identity_domain: "http://idcs-demo.identity.oraclecloud.com".to_string(),
            ..profile.clone()
        };
        assert!(connection_profile_save_inner(&mut conn, &http_domain).is_err());

        let non_loopback_redirect = SaveConnectionProfileInput {
            oauth_redirect_uri: "http://evil.example.com:48920/oauth/callback".to_string(),
            ..profile.clone()
        };
        assert!(connection_profile_save_inner(&mut conn, &non_loopback_redirect).is_err());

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
                    oauth_client_id: "client-1".to_string(),
                    oauth_redirect_uri: "http://127.0.0.1:48920/oauth/callback".to_string(),
                    oauth_scope: "scope-1".to_string(),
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
                    oauth_client_id: "client-2".to_string(),
                    oauth_redirect_uri: "http://127.0.0.1:48920/oauth/callback".to_string(),
                    oauth_scope: "scope-2".to_string(),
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
            assert!(loaded.iter().any(|p| p.id == "conn-1" && p.oauth_client_id == "client-1"));
            assert!(loaded.iter().any(|p| p.id == "conn-2" && p.oauth_client_id == "client-2"));

            connection_profile_save_inner(
                &mut conn2,
                &SaveConnectionProfileInput {
                    id: "conn-3".to_string(),
                    profile_name: "Fusion PROD".to_string(),
                    environment_name: "PROD".to_string(),
                    base_url: "https://prod.fa.ocs.oraclecloud.com".to_string(),
                    auth_type: "OAuth 2.0 Authorization Code + PKCE".to_string(),
                    identity_domain: "idcs-prod.identity.oraclecloud.com".to_string(),
                    oauth_client_id: "client-3".to_string(),
                    oauth_redirect_uri: "http://127.0.0.1:48920/oauth/callback".to_string(),
                    oauth_scope: "scope-3".to_string(),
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
