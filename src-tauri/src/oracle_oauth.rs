//! Oracle Fusion Cloud OAuth 2.0 Authorization Code + PKCE (S256) Foundation.
//!
//! Reference: Oracle Fusion Cloud Applications 26D OAuth Configuration
//! - Client type: Mobile Application (public client, no client_secret)
//! - Grant type: Authorization Code + PKCE (S256)
//! - Discovery: https://<identity-domain>/.well-known/idcs-configuration
//! - Token storage: Windows Credential Manager via `keyring` (never SQLite or React)

use crate::db::{
    connection_profile_get_inner, connection_profile_save_discovery_inner,
    validate_oauth_redirect_uri_input, ConnectionProfileRecord, DbState,
};
use crate::oracle_rest::{
    build_secure_http_client, execute_allowlisted_fusion_get, execute_read_only_fusion_probe,
    OracleReadOnlyProbe, OracleRestExecuteOutcome, OracleRestQueryRequest,
    DEFAULT_REST_TIMEOUT_SECS,
};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use tauri_plugin_opener::OpenerExt;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use url::Url;
use zeroize::{Zeroize, ZeroizeOnDrop, Zeroizing};

pub const PKCE_FLOW_TTL_SECS: u64 = 300;
const OAUTH_HTTP_TIMEOUT_SECS: u64 = 15;
const MAX_CALLBACK_HTTP_BYTES: usize = 8192;
const KEYRING_SERVICE_NAME: &str = "FusionOpsAI.OracleOAuth";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum OracleConnectionStatus {
    #[serde(rename = "Not Configured")]
    NotConfigured,
    #[serde(rename = "Configuration Invalid")]
    ConfigurationInvalid,
    #[serde(rename = "OAuth Discovery Failed")]
    OAuthDiscoveryFailed,
    #[serde(rename = "Ready to Authenticate")]
    ReadyToAuthenticate,
    #[serde(rename = "Authenticating")]
    Authenticating,
    #[serde(rename = "Authenticated")]
    Authenticated,
    #[serde(rename = "Connected")]
    Connected,
    #[serde(rename = "Authentication Expired")]
    AuthenticationExpired,
    #[serde(rename = "Access Denied")]
    AccessDenied,
    #[serde(rename = "Disconnected")]
    Disconnected,
    #[serde(rename = "Error")]
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OracleOAuthStatusSummary {
    pub profile_id: String,
    pub status: OracleConnectionStatus,
    pub has_token: bool,
    pub has_refresh_token: bool,
    pub token_expires_at: Option<String>,
    pub discovered_auth_endpoint: Option<String>,
    pub discovered_token_endpoint: Option<String>,
    pub discovered_issuer: Option<String>,
    pub discovered_at: Option<String>,
    pub last_checked_at: Option<String>,
    pub last_probe_endpoint: Option<String>,
    pub last_http_status: Option<u16>,
    pub last_message: String,
    pub error_detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OracleDiscoveryOutcome {
    pub profile: ConnectionProfileRecord,
    pub status: OracleOAuthStatusSummary,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OracleConnectionTestOutcome {
    pub status: OracleOAuthStatusSummary,
    pub probe_endpoint: String,
    pub http_status: Option<u16>,
    pub response_bytes: Option<usize>,
}

#[derive(Clone, Serialize, Deserialize, Zeroize, ZeroizeOnDrop)]
pub struct StoredOracleToken {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub token_type: String,
    pub scope: String,
    pub expires_at_epoch: u64,
    pub issued_at_epoch: u64,
}

impl std::fmt::Debug for StoredOracleToken {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("StoredOracleToken")
            .field("token_type", &self.token_type)
            .field("has_refresh_token", &self.refresh_token.is_some())
            .field("expires_at_epoch", &self.expires_at_epoch)
            .finish()
    }
}

pub trait CredentialStore: Send + Sync {
    fn save_token(&self, profile_id: &str, token: &StoredOracleToken) -> Result<(), String>;
    fn load_token(&self, profile_id: &str) -> Result<Option<StoredOracleToken>, String>;
    fn delete_token(&self, profile_id: &str) -> Result<(), String>;
}

#[cfg(target_os = "windows")]
pub struct PlatformCredentialStore;

#[cfg(target_os = "windows")]
impl CredentialStore for PlatformCredentialStore {
    fn save_token(&self, profile_id: &str, token: &StoredOracleToken) -> Result<(), String> {
        let account = format!("profile:{}", profile_id);
        let entry = keyring::Entry::new(KEYRING_SERVICE_NAME, &account).map_err(|_| {
            "Windows Credential Manager could not be opened for storing OAuth tokens.".to_string()
        })?;
        let serialized = Zeroizing::new(
            serde_json::to_string(token)
                .map_err(|_| "Failed to serialize OAuth token for credential store.".to_string())?,
        );
        entry.set_password(serialized.as_str()).map_err(|_| {
            "Failed to store OAuth tokens in Windows Credential Manager.".to_string()
        })
    }

    fn load_token(&self, profile_id: &str) -> Result<Option<StoredOracleToken>, String> {
        let account = format!("profile:{}", profile_id);
        let entry = keyring::Entry::new(KEYRING_SERVICE_NAME, &account).map_err(|_| {
            "Windows Credential Manager could not be opened for reading OAuth tokens.".to_string()
        })?;
        match entry.get_password() {
            Ok(raw) => {
                let raw_zero = Zeroizing::new(raw);
                let parsed: StoredOracleToken = serde_json::from_str(raw_zero.as_str())
                    .map_err(|_| "Stored OAuth token metadata is invalid; please re-authenticate.".to_string())?;
                Ok(Some(parsed))
            }
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err("Unable to read OAuth token from Windows Credential Manager.".to_string()),
        }
    }

    fn delete_token(&self, profile_id: &str) -> Result<(), String> {
        let account = format!("profile:{}", profile_id);
        let entry = keyring::Entry::new(KEYRING_SERVICE_NAME, &account).map_err(|_| {
            "Windows Credential Manager could not be opened for deleting OAuth tokens.".to_string()
        })?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err("Failed to remove OAuth token from Windows Credential Manager.".to_string()),
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub struct PlatformCredentialStore;

#[cfg(not(target_os = "windows"))]
impl CredentialStore for PlatformCredentialStore {
    fn save_token(&self, _profile_id: &str, _token: &StoredOracleToken) -> Result<(), String> {
        Err("OS-protected credential storage (Windows Credential Manager) is unavailable on this platform.".to_string())
    }

    fn load_token(&self, _profile_id: &str) -> Result<Option<StoredOracleToken>, String> {
        Ok(None)
    }

    fn delete_token(&self, _profile_id: &str) -> Result<(), String> {
        Ok(())
    }
}

#[derive(Debug, Deserialize)]
struct IdcsDiscoveryDocument {
    authorization_endpoint: Option<String>,
    token_endpoint: Option<String>,
    issuer: Option<String>,
    #[serde(rename = "openid-configuration")]
    openid_configuration: Option<IdcsNestedOpenIdConfig>,
}

#[derive(Debug, Deserialize)]
struct IdcsNestedOpenIdConfig {
    authorization_endpoint: Option<String>,
    token_endpoint: Option<String>,
    issuer: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct OAuthTokenResponse {
    pub access_token: Option<String>,
    pub refresh_token: Option<String>,
    pub token_type: Option<String>,
    pub expires_in: Option<u64>,
    pub scope: Option<String>,
}

#[derive(Clone)]
struct PendingPkceFlow {
    flow_id: String,
    state: String,
    code_verifier: Zeroizing<String>,
    redirect_uri: String,
    expected_path: String,
    token_endpoint: String,
    client_id: String,
    requested_scope: String,
    expires_at_epoch: u64,
    consumed: bool,
    cancel_tx: Arc<Mutex<Option<oneshot::Sender<()>>>>,
}

#[derive(Default, Clone)]
struct RuntimeProfileSessionState {
    override_status: Option<OracleConnectionStatus>,
    last_checked_at: Option<String>,
    last_probe_endpoint: Option<String>,
    last_http_status: Option<u16>,
    last_message: Option<String>,
    error_detail: Option<String>,
}

pub struct OracleOAuthManager {
    credential_store: Arc<dyn CredentialStore>,
    pending_flows: Arc<Mutex<HashMap<String, PendingPkceFlow>>>,
    session_states: Arc<Mutex<HashMap<String, RuntimeProfileSessionState>>>,
}

impl OracleOAuthManager {
    pub fn new() -> Self {
        Self::with_credential_store(Arc::new(PlatformCredentialStore))
    }

    pub fn with_credential_store(credential_store: Arc<dyn CredentialStore>) -> Self {
        Self {
            credential_store,
            pending_flows: Arc::new(Mutex::new(HashMap::new())),
            session_states: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn cancel_all_flows(&self) {
        if let Ok(mut flows) = self.pending_flows.lock() {
            for (_, flow) in flows.drain() {
                if let Ok(mut tx_guard) = flow.cancel_tx.lock() {
                    if let Some(tx) = tx_guard.take() {
                        let _ = tx.send(());
                    }
                }
            }
        }
    }

    fn cancel_flow_for_profile(&self, profile_id: &str) {
        if let Ok(mut flows) = self.pending_flows.lock() {
            if let Some(flow) = flows.remove(profile_id) {
                if let Ok(mut tx_guard) = flow.cancel_tx.lock() {
                    if let Some(tx) = tx_guard.take() {
                        let _ = tx.send(());
                    }
                }
            }
        }
    }

    pub fn cleanup_deleted_profile(&self, profile_id: &str) {
        self.cancel_flow_for_profile(profile_id);
        let _ = self.credential_store.delete_token(profile_id);
        if let Ok(mut guard) = self.session_states.lock() {
            guard.remove(profile_id);
        }
    }

    fn update_session_state(
        &self,
        profile_id: &str,
        status: Option<OracleConnectionStatus>,
        message: Option<String>,
        error_detail: Option<String>,
        probe_endpoint: Option<String>,
        http_status: Option<u16>,
        checked_at: Option<String>,
    ) {
        if let Ok(mut guard) = self.session_states.lock() {
            let entry = guard.entry(profile_id.to_string()).or_default();
            entry.override_status = status;
            if let Some(m) = message {
                entry.last_message = Some(m);
            }
            entry.error_detail = error_detail;
            if probe_endpoint.is_some() {
                entry.last_probe_endpoint = probe_endpoint;
            }
            if http_status.is_some() {
                entry.last_http_status = http_status;
            }
            if checked_at.is_some() {
                entry.last_checked_at = checked_at;
            }
        }
    }

    pub fn compute_profile_status(
        &self,
        profile: &ConnectionProfileRecord,
    ) -> OracleOAuthStatusSummary {
        let now = unix_now_secs();
        let config_validation = validate_profile_for_oauth(profile);

        let token_load = self.credential_store.load_token(&profile.id);
        let stored_token = match &token_load {
            Ok(opt) => opt.as_ref(),
            Err(_) => None,
        };

        let pending_active = self
            .pending_flows
            .lock()
            .ok()
            .and_then(|flows| flows.get(&profile.id).map(|f| f.expires_at_epoch > now && !f.consumed))
            .unwrap_or(false);

        let session_state = self
            .session_states
            .lock()
            .ok()
            .and_then(|map| map.get(&profile.id).cloned())
            .unwrap_or_default();

        let has_discovery = !profile.discovered_auth_endpoint.trim().is_empty()
            && !profile.discovered_token_endpoint.trim().is_empty();

        let (status, default_msg) = if let Err(cfg_err) = &config_validation {
            let has_any_oauth_fields = !profile.oauth_client_id.trim().is_empty()
                || !profile.oauth_scope.trim().is_empty();
            if !has_any_oauth_fields && cfg_err.is_missing_required {
                (
                    OracleConnectionStatus::NotConfigured,
                    "OAuth Client ID and Scope are not configured yet.".to_string(),
                )
            } else {
                (
                    OracleConnectionStatus::ConfigurationInvalid,
                    cfg_err.message.clone(),
                )
            }
        } else if pending_active {
            (
                OracleConnectionStatus::Authenticating,
                "Waiting for Oracle Identity Domain login callback in your browser.".to_string(),
            )
        } else if let Err(store_err) = &token_load {
            (OracleConnectionStatus::Error, store_err.clone())
        } else if let Some(tok) = stored_token {
            if tok.expires_at_epoch <= now {
                (
                    OracleConnectionStatus::AuthenticationExpired,
                    "Stored Oracle OAuth access token has expired. Re-authenticate or run Connection Test to refresh if supported.".to_string(),
                )
            } else {
                match session_state.override_status {
                    Some(OracleConnectionStatus::Connected) => (
                        OracleConnectionStatus::Connected,
                        session_state
                            .last_message
                            .clone()
                            .unwrap_or_else(|| "Connected and verified against Oracle Fusion REST API.".to_string()),
                    ),
                    Some(OracleConnectionStatus::AccessDenied) => (
                        OracleConnectionStatus::AccessDenied,
                        session_state
                            .last_message
                            .clone()
                            .unwrap_or_else(|| "Authenticated, but Oracle Fusion denied access to the test endpoint.".to_string()),
                    ),
                    Some(OracleConnectionStatus::Error) => (
                        OracleConnectionStatus::Error,
                        session_state
                            .last_message
                            .clone()
                            .unwrap_or_else(|| "Connection verification encountered an error.".to_string()),
                    ),
                    Some(OracleConnectionStatus::AuthenticationExpired) => (
                        OracleConnectionStatus::AuthenticationExpired,
                        session_state
                            .last_message
                            .clone()
                            .unwrap_or_else(|| "Oracle Fusion rejected the current token as expired.".to_string()),
                    ),
                    _ => (
                        OracleConnectionStatus::Authenticated,
                        "OAuth access token stored securely in Windows Credential Manager. Run Connection Test to verify Oracle Fusion REST connectivity.".to_string(),
                    ),
                }
            }
        } else if let Some(override_status) = session_state.override_status {
            match override_status {
                OracleConnectionStatus::OAuthDiscoveryFailed
                | OracleConnectionStatus::AccessDenied
                | OracleConnectionStatus::Disconnected
                | OracleConnectionStatus::Error => (
                    override_status,
                    session_state
                        .last_message
                        .clone()
                        .unwrap_or_else(|| "Oracle OAuth status updated.".to_string()),
                ),
                _ => {
                    if has_discovery {
                        (
                            OracleConnectionStatus::ReadyToAuthenticate,
                            "OAuth endpoints discovered. Ready to launch Oracle browser sign-in.".to_string(),
                        )
                    } else {
                        (
                            OracleConnectionStatus::NotConfigured,
                            "Run OAuth Discovery before connecting to Oracle.".to_string(),
                        )
                    }
                }
            }
        } else if has_discovery {
            (
                OracleConnectionStatus::ReadyToAuthenticate,
                "OAuth endpoints discovered. Ready to launch Oracle browser sign-in.".to_string(),
            )
        } else {
            (
                OracleConnectionStatus::NotConfigured,
                "Configuration saved. Run OAuth Discovery to retrieve identity domain endpoints.".to_string(),
            )
        };

        OracleOAuthStatusSummary {
            profile_id: profile.id.clone(),
            status,
            has_token: stored_token.is_some(),
            has_refresh_token: stored_token.and_then(|t| t.refresh_token.as_ref()).is_some(),
            token_expires_at: stored_token.map(|t| epoch_to_iso_utc(t.expires_at_epoch)),
            discovered_auth_endpoint: non_empty_opt(&profile.discovered_auth_endpoint),
            discovered_token_endpoint: non_empty_opt(&profile.discovered_token_endpoint),
            discovered_issuer: non_empty_opt(&profile.discovered_issuer),
            discovered_at: non_empty_opt(&profile.discovered_at),
            last_checked_at: session_state.last_checked_at,
            last_probe_endpoint: session_state.last_probe_endpoint,
            last_http_status: session_state.last_http_status,
            last_message: default_msg,
            error_detail: session_state.error_detail,
        }
    }

    pub async fn discover_and_persist(
        &self,
        db_state: &DbState,
        profile_id: &str,
    ) -> Result<OracleDiscoveryOutcome, String> {
        let profile = load_profile_from_db(db_state, profile_id)?;
        let discovery_url = build_idcs_discovery_url(&profile.identity_domain)?;
        let expected_host = extract_identity_domain_host(&profile.identity_domain)?;

        let client = build_secure_http_client(Duration::from_secs(OAUTH_HTTP_TIMEOUT_SECS))?;
        let discovered = match fetch_and_validate_discovery(
            &client,
            &discovery_url,
            &expected_host,
            false,
        )
        .await
        {
            Ok(d) => d,
            Err(err) => {
                self.update_session_state(
                    &profile.id,
                    Some(OracleConnectionStatus::OAuthDiscoveryFailed),
                    Some(err.clone()),
                    Some(err.clone()),
                    None,
                    None,
                    None,
                );
                return Err(err);
            }
        };

        let discovered_at = epoch_to_iso_utc(unix_now_secs());
        let updated_profile = {
            let guard = db_state
                .conn
                .lock()
                .map_err(|_| "Database state lock unavailable.".to_string())?;
            let conn = guard
                .as_ref()
                .ok_or_else(|| "Database has not been initialized.".to_string())?;
            connection_profile_save_discovery_inner(
                conn,
                &profile.id,
                &discovered.authorization_endpoint,
                &discovered.token_endpoint,
                &discovered.issuer,
                &discovered_at,
            )?
        };

        self.update_session_state(
            &profile.id,
            None,
            Some("OAuth metadata discovered from /.well-known/idcs-configuration.".to_string()),
            None,
            None,
            None,
            None,
        );

        let status = self.compute_profile_status(&updated_profile);
        Ok(OracleDiscoveryOutcome {
            profile: updated_profile,
            status,
        })
    }

    pub async fn start_pkce_flow(
        &self,
        app: &AppHandle,
        db_state: &DbState,
        profile_id: &str,
    ) -> Result<OracleOAuthStatusSummary, String> {
        let profile = load_profile_from_db(db_state, profile_id)?;
        if let Err(cfg_err) = validate_profile_for_oauth(&profile) {
            self.update_session_state(
                &profile.id,
                Some(OracleConnectionStatus::ConfigurationInvalid),
                Some(cfg_err.message.clone()),
                Some(cfg_err.message.clone()),
                None,
                None,
                None,
            );
            return Err(cfg_err.message);
        }

        if profile.discovered_auth_endpoint.trim().is_empty()
            || profile.discovered_token_endpoint.trim().is_empty()
        {
            let msg = "OAuth endpoints have not been discovered yet. Run Discover OAuth Configuration first.".to_string();
            return Err(msg);
        }

        let expected_host = extract_identity_domain_host(&profile.identity_domain)?;
        validate_oauth_endpoint_url(
            &profile.discovered_auth_endpoint,
            &expected_host,
            "authorization_endpoint",
            false,
        )?;
        validate_oauth_endpoint_url(
            &profile.discovered_token_endpoint,
            &expected_host,
            "token_endpoint",
            false,
        )?;

        // Verify credential store works on this OS before opening browser
        let _ = self.credential_store.load_token(&profile.id)?;
        #[cfg(not(target_os = "windows"))]
        {
            let err = "OS-protected credential storage (Windows Credential Manager) is unavailable on this platform; authentication cannot be completed safely.".to_string();
            self.update_session_state(
                &profile.id,
                Some(OracleConnectionStatus::Error),
                Some(err.clone()),
                Some(err.clone()),
                None,
                None,
                None,
            );
            return Err(err);
        }

        let (bind_addr, expected_path) =
            parse_loopback_redirect_uri(&profile.oauth_redirect_uri)?;

        // Cancel any previous pending flow for this profile so port & state stay single-use
        self.cancel_flow_for_profile(&profile.id);

        let listener = TcpListener::bind(bind_addr).await.map_err(|_| {
            format!(
                "Unable to bind the exact configured OAuth callback listener on {}. Ensure no other application is using port {} and that it matches your Oracle Identity Domain Redirect URI.",
                bind_addr,
                bind_addr.port()
            )
        })?;

        let code_verifier = generate_code_verifier();
        let code_challenge = generate_code_challenge_s256(code_verifier.as_str());
        let state = generate_oauth_state();
        let flow_id = generate_oauth_state();
        let expires_at_epoch = unix_now_secs() + PKCE_FLOW_TTL_SECS;

        let auth_url = build_authorize_url(
            &profile.discovered_auth_endpoint,
            &profile.oauth_client_id,
            &profile.oauth_redirect_uri,
            &profile.oauth_scope,
            &state,
            &code_challenge,
        )?;

        let (cancel_tx, cancel_rx) = oneshot::channel::<()>();
        let pending = PendingPkceFlow {
            flow_id: flow_id.clone(),
            state,
            code_verifier,
            redirect_uri: profile.oauth_redirect_uri.clone(),
            expected_path,
            token_endpoint: profile.discovered_token_endpoint.clone(),
            client_id: profile.oauth_client_id.clone(),
            requested_scope: profile.oauth_scope.clone(),
            expires_at_epoch,
            consumed: false,
            cancel_tx: Arc::new(Mutex::new(Some(cancel_tx))),
        };

        {
            let mut flows = self
                .pending_flows
                .lock()
                .map_err(|_| "OAuth flow registry lock unavailable.".to_string())?;
            flows.insert(profile.id.clone(), pending);
        }

        if let Err(err) = app.opener().open_url(auth_url.as_str(), None::<&str>) {
            self.cancel_flow_for_profile(&profile.id);
            let msg = format!("Unable to open the system browser for Oracle authentication: {}", err);
            self.update_session_state(
                &profile.id,
                Some(OracleConnectionStatus::Error),
                Some(msg.clone()),
                Some(msg.clone()),
                None,
                None,
                None,
            );
            return Err(msg);
        }

        self.update_session_state(
            &profile.id,
            Some(OracleConnectionStatus::Authenticating),
            Some("Opened system browser for Oracle Identity Domain login. Waiting for callback...".to_string()),
            None,
            None,
            None,
            None,
        );

        let app_clone = app.clone();
        let profile_clone = profile.clone();
        let pending_flows_ref = Arc::clone(&self.pending_flows);
        let session_states_ref = Arc::clone(&self.session_states);
        let cred_store_ref = Arc::clone(&self.credential_store);

        tauri::async_runtime::spawn(async move {
            run_loopback_callback_task(
                app_clone,
                profile_clone,
                flow_id,
                listener,
                cancel_rx,
                pending_flows_ref,
                session_states_ref,
                cred_store_ref,
            )
            .await;
        });

        Ok(self.compute_profile_status(&profile))
    }

    pub fn get_status(
        &self,
        db_state: &DbState,
        profile_id: &str,
    ) -> Result<OracleOAuthStatusSummary, String> {
        let profile = load_profile_from_db(db_state, profile_id)?;
        Ok(self.compute_profile_status(&profile))
    }

    pub fn disconnect(
        &self,
        db_state: &DbState,
        profile_id: &str,
    ) -> Result<OracleOAuthStatusSummary, String> {
        let profile = load_profile_from_db(db_state, profile_id)?;
        self.cancel_flow_for_profile(&profile.id);
        self.credential_store.delete_token(&profile.id)?;
        self.update_session_state(
            &profile.id,
            Some(OracleConnectionStatus::Disconnected),
            Some("Disconnected from Oracle Fusion and cleared stored OAuth credentials.".to_string()),
            None,
            None,
            None,
            None,
        );
        Ok(self.compute_profile_status(&profile))
    }

    pub async fn test_connection(
        &self,
        db_state: &DbState,
        profile_id: &str,
        requested_probe: Option<OracleReadOnlyProbe>,
    ) -> Result<OracleConnectionTestOutcome, String> {
        let profile = load_profile_from_db(db_state, profile_id)?;
        if let Err(cfg_err) = validate_profile_for_oauth(&profile) {
            return Err(cfg_err.message);
        }

        let mut token = self
            .credential_store
            .load_token(&profile.id)?
            .ok_or_else(|| {
                "No stored OAuth access token was found for this profile. Authenticate with Oracle first.".to_string()
            })?;

        let now = unix_now_secs();
        if token.expires_at_epoch <= now {
            if let Some(refresh_tok) = token.refresh_token.clone() {
                if !profile.discovered_token_endpoint.trim().is_empty() {
                    let expected_host = extract_identity_domain_host(&profile.identity_domain)?;
                    validate_oauth_endpoint_url(
                        &profile.discovered_token_endpoint,
                        &expected_host,
                        "token_endpoint",
                        false,
                    )?;
                    let client =
                        build_secure_http_client(Duration::from_secs(OAUTH_HTTP_TIMEOUT_SECS))?;
                    match refresh_oauth_token(
                        &client,
                        &profile.discovered_token_endpoint,
                        &profile.oauth_client_id,
                        &refresh_tok,
                        &profile.oauth_scope,
                    )
                    .await
                    {
                        Ok(refreshed) => {
                            self.credential_store.save_token(&profile.id, &refreshed)?;
                            token = refreshed;
                        }
                        Err(err) => {
                            self.update_session_state(
                                &profile.id,
                                Some(OracleConnectionStatus::AuthenticationExpired),
                                Some(err.clone()),
                                Some(err.clone()),
                                None,
                                None,
                                Some(epoch_to_iso_utc(unix_now_secs())),
                            );
                            return Err(err);
                        }
                    }
                } else {
                    let msg = "OAuth access token has expired and cannot be refreshed without discovered token endpoint.".to_string();
                    self.update_session_state(
                        &profile.id,
                        Some(OracleConnectionStatus::AuthenticationExpired),
                        Some(msg.clone()),
                        Some(msg.clone()),
                        None,
                        None,
                        Some(epoch_to_iso_utc(unix_now_secs())),
                    );
                    return Err(msg);
                }
            } else {
                let msg = "OAuth access token has expired (no refresh token was issued). Re-authenticate with Oracle.".to_string();
                self.update_session_state(
                    &profile.id,
                    Some(OracleConnectionStatus::AuthenticationExpired),
                    Some(msg.clone()),
                    Some(msg.clone()),
                    None,
                    None,
                    Some(epoch_to_iso_utc(unix_now_secs())),
                );
                return Err(msg);
            }
        }

        let probe = OracleReadOnlyProbe::from_scope_or_override(
            &profile.oauth_scope,
            requested_probe,
        );
        let checked_at = epoch_to_iso_utc(unix_now_secs());

        let outcome = match execute_read_only_fusion_probe(
            &profile.base_url,
            probe,
            &token.access_token,
            Duration::from_secs(DEFAULT_REST_TIMEOUT_SECS),
        )
        .await
        {
            Ok(o) => o,
            Err(err) => {
                self.update_session_state(
                    &profile.id,
                    Some(OracleConnectionStatus::Error),
                    Some(err.clone()),
                    Some(err.clone()),
                    Some(probe.relative_path().to_string()),
                    None,
                    Some(checked_at),
                );
                return Err(err);
            }
        };

        let mapped_status = match outcome.outcome_status.as_str() {
            "Connected" => OracleConnectionStatus::Connected,
            "Authentication Expired" => OracleConnectionStatus::AuthenticationExpired,
            "Access Denied" => OracleConnectionStatus::AccessDenied,
            _ => OracleConnectionStatus::Error,
        };

        let err_detail = if outcome.connected {
            None
        } else {
            Some(outcome.message.clone())
        };

        self.update_session_state(
            &profile.id,
            Some(mapped_status),
            Some(outcome.message.clone()),
            err_detail,
            Some(outcome.probe_path.clone()),
            Some(outcome.http_status),
            Some(checked_at),
        );

        let status_summary = self.compute_profile_status(&profile);
        Ok(OracleConnectionTestOutcome {
            status: status_summary,
            probe_endpoint: outcome.probe_path,
            http_status: Some(outcome.http_status),
            response_bytes: Some(outcome.response_bytes),
        })
    }

    pub async fn execute_read_only_rest_get(
        &self,
        db_state: &DbState,
        profile_id: &str,
        request: OracleRestQueryRequest,
    ) -> Result<OracleRestExecuteOutcome, String> {
        let profile = load_profile_from_db(db_state, profile_id)?;
        if let Err(cfg_err) = validate_profile_for_oauth(&profile) {
            return Err(cfg_err.message);
        }

        let mut token = self
            .credential_store
            .load_token(&profile.id)?
            .ok_or_else(|| {
                "No stored OAuth access token was found for this profile. Authenticate with Oracle first.".to_string()
            })?;

        let now = unix_now_secs();
        if token.expires_at_epoch <= now {
            if let Some(refresh_tok) = token.refresh_token.clone() {
                if !profile.discovered_token_endpoint.trim().is_empty() {
                    let expected_host = extract_identity_domain_host(&profile.identity_domain)?;
                    validate_oauth_endpoint_url(
                        &profile.discovered_token_endpoint,
                        &expected_host,
                        "token_endpoint",
                        false,
                    )?;
                    let client =
                        build_secure_http_client(Duration::from_secs(OAUTH_HTTP_TIMEOUT_SECS))?;
                    match refresh_oauth_token(
                        &client,
                        &profile.discovered_token_endpoint,
                        &profile.oauth_client_id,
                        &refresh_tok,
                        &profile.oauth_scope,
                    )
                    .await
                    {
                        Ok(refreshed) => {
                            self.credential_store.save_token(&profile.id, &refreshed)?;
                            token = refreshed;
                        }
                        Err(err) => {
                            self.update_session_state(
                                &profile.id,
                                Some(OracleConnectionStatus::AuthenticationExpired),
                                Some(err.clone()),
                                Some(err.clone()),
                                None,
                                None,
                                Some(epoch_to_iso_utc(unix_now_secs())),
                            );
                            return Err(err);
                        }
                    }
                } else {
                    let msg = "OAuth access token has expired and cannot be refreshed without discovered token endpoint.".to_string();
                    self.update_session_state(
                        &profile.id,
                        Some(OracleConnectionStatus::AuthenticationExpired),
                        Some(msg.clone()),
                        Some(msg.clone()),
                        None,
                        None,
                        Some(epoch_to_iso_utc(unix_now_secs())),
                    );
                    return Err(msg);
                }
            } else {
                let msg = "OAuth access token has expired (no refresh token was issued). Re-authenticate with Oracle.".to_string();
                self.update_session_state(
                    &profile.id,
                    Some(OracleConnectionStatus::AuthenticationExpired),
                    Some(msg.clone()),
                    Some(msg.clone()),
                    None,
                    None,
                    Some(epoch_to_iso_utc(unix_now_secs())),
                );
                return Err(msg);
            }
        }

        let checked_at = epoch_to_iso_utc(unix_now_secs());
        let outcome = execute_allowlisted_fusion_get(
            &profile.base_url,
            &request,
            &token.access_token,
            Duration::from_secs(DEFAULT_REST_TIMEOUT_SECS),
        )
        .await
        .map_err(|err| {
            self.update_session_state(
                &profile.id,
                Some(OracleConnectionStatus::Error),
                Some(err.clone()),
                Some(err.clone()),
                Some(request.resource_path.clone()),
                None,
                Some(checked_at.clone()),
            );
            err
        })?;

        if outcome.http_status == 401 {
            self.update_session_state(
                &profile.id,
                Some(OracleConnectionStatus::AuthenticationExpired),
                Some(outcome.message.clone()),
                Some(outcome.message.clone()),
                Some(outcome.request_path_with_query.clone()),
                Some(outcome.http_status),
                Some(checked_at),
            );
        } else if outcome.http_status == 403 {
            self.update_session_state(
                &profile.id,
                Some(OracleConnectionStatus::AccessDenied),
                Some(outcome.message.clone()),
                Some(outcome.message.clone()),
                Some(outcome.request_path_with_query.clone()),
                Some(outcome.http_status),
                Some(checked_at),
            );
        } else if outcome.connected {
            self.update_session_state(
                &profile.id,
                Some(OracleConnectionStatus::Connected),
                Some(outcome.message.clone()),
                None,
                Some(outcome.request_path_with_query.clone()),
                Some(outcome.http_status),
                Some(checked_at),
            );
        }

        Ok(outcome)
    }
}

async fn run_loopback_callback_task(
    app: AppHandle,
    profile: ConnectionProfileRecord,
    flow_id: String,
    listener: TcpListener,
    mut cancel_rx: oneshot::Receiver<()>,
    pending_flows: Arc<Mutex<HashMap<String, PendingPkceFlow>>>,
    session_states: Arc<Mutex<HashMap<String, RuntimeProfileSessionState>>>,
    credential_store: Arc<dyn CredentialStore>,
) {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(PKCE_FLOW_TTL_SECS);
    let mgr_view = OracleOAuthManager {
        credential_store: Arc::clone(&credential_store),
        pending_flows: Arc::clone(&pending_flows),
        session_states: Arc::clone(&session_states),
    };

    loop {
        tokio::select! {
            _ = &mut cancel_rx => {
                return;
            }
            _ = tokio::time::sleep_until(deadline) => {
                if let Ok(mut map) = pending_flows.lock() {
                    if map.get(&profile.id).map(|f| f.flow_id == flow_id).unwrap_or(false) {
                        map.remove(&profile.id);
                    }
                }
                mgr_view.update_session_state(
                    &profile.id,
                    Some(OracleConnectionStatus::Error),
                    Some("Oracle authentication timed out after 5 minutes without receiving a callback.".to_string()),
                    Some("PKCE flow expired before callback arrived.".to_string()),
                    None,
                    None,
                    None,
                );
                let summary = mgr_view.compute_profile_status(&profile);
                let _ = app.emit("oracle-oauth-status-updated", &summary);
                return;
            }
            accept_res = listener.accept() => {
                let (mut socket, _) = match accept_res {
                    Ok(pair) => pair,
                    Err(_) => {
                        mgr_view.update_session_state(
                            &profile.id,
                            Some(OracleConnectionStatus::Error),
                            Some("OAuth callback listener failed while awaiting browser redirect.".to_string()),
                            Some("Loopback listener accept failed.".to_string()),
                            None,
                            None,
                            None,
                        );
                        let summary = mgr_view.compute_profile_status(&profile);
                        let _ = app.emit("oracle-oauth-status-updated", &summary);
                        return;
                    }
                };

                let mut buf = vec![0u8; MAX_CALLBACK_HTTP_BYTES];
                let read_n = match tokio::time::timeout(Duration::from_secs(5), socket.read(&mut buf)).await {
                    Ok(Ok(n)) if n > 0 => n,
                    _ => {
                        let _ = send_html_response(&mut socket, 400, "Invalid Request", "Empty or timed-out callback request.").await;
                        continue;
                    }
                };

                let request_str = String::from_utf8_lossy(&buf[..read_n]);
                let request_line = request_str.lines().next().unwrap_or("");
                let Some((method, target)) = parse_http_request_line(request_line) else {
                    let _ = send_html_response(&mut socket, 400, "Bad Request", "Malformed OAuth callback request.").await;
                    continue;
                };

                if method != "GET" {
                    let _ = send_html_response(&mut socket, 405, "Method Not Allowed", "Only GET callbacks are supported.").await;
                    continue;
                }

                // Ignore secondary browser requests like /favicon.ico without terminating the flow
                let target_path = target.split('?').next().unwrap_or("");
                let expected_path = pending_flows
                    .lock()
                    .ok()
                    .and_then(|m| m.get(&profile.id).map(|f| f.expected_path.clone()))
                    .unwrap_or_default();

                if target_path != expected_path {
                    let _ = send_html_response(&mut socket, 404, "Not Found", "Unrecognized path on OAuth callback listener.").await;
                    continue;
                }

                enum CallbackLockResult {
                    Poisoned,
                    Outcome(Result<ValidatedCallbackExchange, (OracleConnectionStatus, String)>),
                }

                let lock_result = {
                    match pending_flows.lock() {
                        Ok(mut flows_guard) => {
                            let outcome = match flows_guard.get_mut(&profile.id) {
                                Some(flow) if flow.flow_id == flow_id => {
                                    validate_and_consume_callback(flow, &target, unix_now_secs())
                                }
                                _ => Err((
                                    OracleConnectionStatus::Error,
                                    "OAuth callback was superseded or no longer active.".to_string(),
                                )),
                            };
                            CallbackLockResult::Outcome(outcome)
                        }
                        Err(poison_err) => {
                            drop(poison_err);
                            CallbackLockResult::Poisoned
                        }
                    }
                };

                let callback_outcome = match lock_result {
                    CallbackLockResult::Poisoned => {
                        let _ = send_html_response(
                            &mut socket,
                            500,
                            "Internal Error",
                            "Callback state unavailable.",
                        )
                        .await;
                        return;
                    }
                    CallbackLockResult::Outcome(outcome) => outcome,
                };

                match callback_outcome {
                    Ok(exchange_params) => {
                        let client = match build_secure_http_client(Duration::from_secs(OAUTH_HTTP_TIMEOUT_SECS)) {
                            Ok(c) => c,
                            Err(err) => {
                                let _ = send_html_response(&mut socket, 500, "Client Error", "Unable to initialize HTTPS client for token exchange.").await;
                                mgr_view.update_session_state(
                                    &profile.id,
                                    Some(OracleConnectionStatus::Error),
                                    Some(err.clone()),
                                    Some(err),
                                    None,
                                    None,
                                    None,
                                );
                                let summary = mgr_view.compute_profile_status(&profile);
                                let _ = app.emit("oracle-oauth-status-updated", &summary);
                                return;
                            }
                        };

                        match exchange_authorization_code(
                            &client,
                            &exchange_params.token_endpoint,
                            &exchange_params.client_id,
                            &exchange_params.redirect_uri,
                            &exchange_params.code,
                            exchange_params.code_verifier.as_str(),
                            &exchange_params.requested_scope,
                        )
                        .await
                        {
                            Ok(token) => {
                                match credential_store.save_token(&profile.id, &token) {
                                    Ok(()) => {
                                        let _ = send_html_response(
                                            &mut socket,
                                            200,
                                            "Authentication Complete",
                                            "Oracle authentication succeeded. You may close this browser tab and return to FusionOps AI to run a Connection Test.",
                                        ).await;
                                        mgr_view.update_session_state(
                                            &profile.id,
                                            Some(OracleConnectionStatus::Authenticated),
                                            Some("Authenticated with Oracle Identity Domain. Run Connection Test to verify Fusion REST access.".to_string()),
                                            None,
                                            None,
                                            None,
                                            None,
                                        );
                                    }
                                    Err(store_err) => {
                                        let _ = send_html_response(
                                            &mut socket,
                                            500,
                                            "Credential Storage Error",
                                            "Authentication succeeded, but Windows Credential Manager could not save the token securely.",
                                        ).await;
                                        mgr_view.update_session_state(
                                            &profile.id,
                                            Some(OracleConnectionStatus::Error),
                                            Some(store_err.clone()),
                                            Some(store_err),
                                            None,
                                            None,
                                            None,
                                        );
                                    }
                                }
                            }
                            Err(ex_err) => {
                                let _ = send_html_response(
                                    &mut socket,
                                    400,
                                    "Token Exchange Failed",
                                    "Oracle token exchange failed. Return to FusionOps AI for details.",
                                ).await;
                                mgr_view.update_session_state(
                                    &profile.id,
                                    Some(OracleConnectionStatus::Error),
                                    Some(ex_err.clone()),
                                    Some(ex_err),
                                    None,
                                    None,
                                    None,
                                );
                            }
                        }

                        if let Ok(mut flows) = pending_flows.lock() {
                            flows.remove(&profile.id);
                        }
                        let summary = mgr_view.compute_profile_status(&profile);
                        let _ = app.emit("oracle-oauth-status-updated", &summary);
                        return;
                    }
                    Err((status_kind, err_msg)) => {
                        let _ = send_html_response(
                            &mut socket,
                            400,
                            "Authentication Not Completed",
                            "Oracle sign-in could not be completed. Return to FusionOps AI for details.",
                        ).await;
                        if let Ok(mut flows) = pending_flows.lock() {
                            flows.remove(&profile.id);
                        }
                        mgr_view.update_session_state(
                            &profile.id,
                            Some(status_kind),
                            Some(err_msg.clone()),
                            Some(err_msg),
                            None,
                            None,
                            None,
                        );
                        let summary = mgr_view.compute_profile_status(&profile);
                        let _ = app.emit("oracle-oauth-status-updated", &summary);
                        return;
                    }
                }
            }
        }
    }
}

struct ValidatedCallbackExchange {
    code: Zeroizing<String>,
    code_verifier: Zeroizing<String>,
    redirect_uri: String,
    token_endpoint: String,
    client_id: String,
    requested_scope: String,
}

fn validate_and_consume_callback(
    flow: &mut PendingPkceFlow,
    request_target: &str,
    now_epoch: u64,
) -> Result<ValidatedCallbackExchange, (OracleConnectionStatus, String)> {
    if flow.consumed {
        return Err((
            OracleConnectionStatus::Error,
            "Duplicate OAuth callback rejected.".to_string(),
        ));
    }

    if now_epoch > flow.expires_at_epoch {
        flow.consumed = true;
        return Err((
            OracleConnectionStatus::Error,
            "OAuth PKCE flow expired before callback was processed.".to_string(),
        ));
    }

    let full_url = format!("http://127.0.0.1{}", request_target);
    let parsed = Url::parse(&full_url).map_err(|_| {
        (
            OracleConnectionStatus::Error,
            "Malformed OAuth callback query string.".to_string(),
        )
    })?;

    if parsed.path() != flow.expected_path {
        return Err((
            OracleConnectionStatus::Error,
            "OAuth callback path mismatch.".to_string(),
        ));
    }

    let mut params_map: HashMap<String, String> = HashMap::new();
    for (k, v) in parsed.query_pairs() {
        let key = k.into_owned();
        if !matches!(
            key.as_str(),
            "code" | "state" | "error" | "error_description" | "error_uri" | "session_state"
        ) {
            return Err((
                OracleConnectionStatus::Error,
                format!(
                    "Unexpected OAuth callback parameter '{}' rejected.",
                    sanitize_short_text(&key, 40)
                ),
            ));
        }
        if params_map.contains_key(&key) {
            return Err((
                OracleConnectionStatus::Error,
                "Duplicate query parameter in OAuth callback rejected.".to_string(),
            ));
        }
        params_map.insert(key, v.into_owned());
    }

    let returned_state = params_map.get("state").ok_or_else(|| {
        flow.consumed = true;
        (
            OracleConnectionStatus::Error,
            "OAuth callback is missing required state parameter.".to_string(),
        )
    })?;

    if !constant_time_eq(returned_state.as_bytes(), flow.state.as_bytes()) {
        flow.consumed = true;
        return Err((
            OracleConnectionStatus::Error,
            "OAuth state validation failed (possible CSRF or stale session).".to_string(),
        ));
    }

    if let Some(oauth_err) = params_map.get("error") {
        flow.consumed = true;
        let sanitized_err = sanitize_short_text(oauth_err, 64);
        let desc = params_map
            .get("error_description")
            .map(|d| sanitize_short_text(d, 180))
            .unwrap_or_default();

        if oauth_err == "access_denied" {
            return Err((
                OracleConnectionStatus::AccessDenied,
                if desc.is_empty() {
                    "Oracle authentication was denied or cancelled by the user.".to_string()
                } else {
                    format!("Oracle authentication denied: {}", desc)
                },
            ));
        }

        return Err((
            OracleConnectionStatus::Error,
            if desc.is_empty() {
                format!("Oracle OAuth error: {}", sanitized_err)
            } else {
                format!("Oracle OAuth error ({}): {}", sanitized_err, desc)
            },
        ));
    }

    let code = params_map
        .get("code")
        .map(|c| c.trim().to_string())
        .filter(|c| !c.is_empty())
        .ok_or_else(|| {
            flow.consumed = true;
            (
                OracleConnectionStatus::Error,
                "OAuth callback did not contain an authorization code.".to_string(),
            )
        })?;

    flow.consumed = true;

    Ok(ValidatedCallbackExchange {
        code: Zeroizing::new(code),
        code_verifier: Zeroizing::new(flow.code_verifier.as_str().to_string()),
        redirect_uri: flow.redirect_uri.clone(),
        token_endpoint: flow.token_endpoint.clone(),
        client_id: flow.client_id.clone(),
        requested_scope: flow.requested_scope.clone(),
    })
}

fn parse_http_request_line(line: &str) -> Option<(&str, &str)> {
    let mut parts = line.split_whitespace();
    let method = parts.next()?;
    let target = parts.next()?;
    let version = parts.next()?;
    if !version.starts_with("HTTP/1.") || !target.starts_with('/') {
        return None;
    }
    Some((method, target))
}

async fn send_html_response(
    socket: &mut tokio::net::TcpStream,
    status_code: u16,
    heading: &str,
    body_text: &str,
) -> std::io::Result<()> {
    let status_text = match status_code {
        200 => "OK",
        400 => "Bad Request",
        404 => "Not Found",
        405 => "Method Not Allowed",
        _ => "Internal Server Error",
    };

    let html = format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>FusionOps AI — {}</title>\
        <style>body{{font-family:-apple-system,Segoe UI,sans-serif;background:#0b1221;color:#e2e8f0;\
        display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;}}\
        .card{{max-width:460px;background:#0f172a;border:1px solid #1e293b;border-radius:10px;padding:24px;}}\
        h1{{font-size:16px;margin:0 0 8px 0;}}p{{font-size:13px;line-height:1.5;color:#94a3b8;margin:0;}}</style>\
        </head><body><div class=\"card\"><h1>{}</h1><p>{}</p></div></body></html>",
        heading, heading, body_text
    );

    let response = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nPragma: no-cache\r\nX-Content-Type-Options: nosniff\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        status_code,
        status_text,
        html.len(),
        html
    );

    socket.write_all(response.as_bytes()).await?;
    socket.shutdown().await
}

pub fn generate_code_verifier() -> Zeroizing<String> {
    let mut bytes = [0u8; 64];
    OsRng.fill_bytes(&mut bytes);
    let encoded = URL_SAFE_NO_PAD.encode(bytes);
    bytes.zeroize();
    Zeroizing::new(encoded)
}

pub fn generate_code_challenge_s256(code_verifier: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(code_verifier.as_bytes());
    let digest = hasher.finalize();
    URL_SAFE_NO_PAD.encode(digest)
}

pub fn generate_oauth_state() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn extract_identity_domain_host(identity_domain: &str) -> Result<String, String> {
    let trimmed = identity_domain.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("OCI Identity Domain is required.".to_string());
    }
    if trimmed.contains("://") {
        let parsed = Url::parse(trimmed)
            .map_err(|_| "OCI Identity Domain URL is malformed.".to_string())?;
        if parsed.scheme() != "https" {
            return Err("OCI Identity Domain must use HTTPS.".to_string());
        }
        if !parsed.username().is_empty() || parsed.password().is_some() {
            return Err("OCI Identity Domain must not contain embedded credentials.".to_string());
        }
        let host = parsed
            .host_str()
            .ok_or_else(|| "OCI Identity Domain is missing a hostname.".to_string())?;
        if !host.contains('.') || host.eq_ignore_ascii_case("localhost") {
            return Err("OCI Identity Domain must specify a valid domain hostname.".to_string());
        }
        Ok(host.to_ascii_lowercase())
    } else {
        let url_str = format!("https://{}", trimmed);
        let parsed = Url::parse(&url_str)
            .map_err(|_| "OCI Identity Domain hostname is malformed.".to_string())?;
        let host = parsed
            .host_str()
            .ok_or_else(|| "OCI Identity Domain hostname is invalid.".to_string())?;
        if !host.contains('.') || host.eq_ignore_ascii_case("localhost") {
            return Err("OCI Identity Domain must specify a valid domain hostname.".to_string());
        }
        Ok(host.to_ascii_lowercase())
    }
}

pub fn build_idcs_discovery_url(identity_domain: &str) -> Result<Url, String> {
    let host = extract_identity_domain_host(identity_domain)?;
    let full = format!("https://{}/.well-known/idcs-configuration", host);
    Url::parse(&full).map_err(|_| "Failed to construct IDCS discovery URL.".to_string())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedDiscoveryEndpoints {
    pub authorization_endpoint: String,
    pub token_endpoint: String,
    pub issuer: String,
}

fn validate_oauth_endpoint_url(
    raw: &str,
    expected_identity_host: &str,
    field_name: &str,
    allow_http_for_test: bool,
) -> Result<String, String> {
    let parsed = Url::parse(raw.trim())
        .map_err(|_| format!("Discovered {} is not a valid URL.", field_name))?;
    if !allow_http_for_test && parsed.scheme() != "https" {
        return Err(format!("Discovered {} must use HTTPS.", field_name));
    }
    if allow_http_for_test && parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err(format!("Discovered {} has an invalid URL scheme.", field_name));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(format!(
            "Discovered {} must not contain embedded credentials.",
            field_name
        ));
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err(format!(
            "Discovered {} must not contain query parameters or fragments.",
            field_name
        ));
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| format!("Discovered {} is missing a hostname.", field_name))?;
    if !host.eq_ignore_ascii_case(expected_identity_host) {
        return Err(format!(
            "Discovered {} host '{}' does not match configured Identity Domain '{}'.",
            field_name, host, expected_identity_host
        ));
    }
    let path = parsed.path();
    if path.is_empty() || path == "/" || path.contains("..") {
        return Err(format!(
            "Discovered {} does not match expected OAuth endpoint path structure.",
            field_name
        ));
    }
    let lower_path = path.to_ascii_lowercase();
    let matches_structure = match field_name {
        "authorization_endpoint" => {
            lower_path.contains("authorize") || lower_path.contains("/oauth2/")
        }
        "token_endpoint" => lower_path.contains("token") || lower_path.contains("/oauth2/"),
        _ => true,
    };
    if !matches_structure {
        return Err(format!(
            "Discovered {} path '{}' does not match expected OAuth endpoint structure.",
            field_name, path
        ));
    }

    Ok(parsed.to_string())
}

async fn fetch_and_validate_discovery(
    client: &reqwest::Client,
    discovery_url: &Url,
    expected_identity_host: &str,
    allow_http_for_test: bool,
) -> Result<ValidatedDiscoveryEndpoints, String> {
    if !allow_http_for_test && discovery_url.scheme() != "https" {
        return Err("OAuth discovery URL must use HTTPS.".to_string());
    }

    let response = client
        .get(discovery_url.clone())
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|err| {
            if err.is_timeout() {
                "OAuth metadata discovery timed out reaching Identity Domain.".to_string()
            } else {
                "Unable to connect to Identity Domain /.well-known/idcs-configuration endpoint.".to_string()
            }
        })?;

    if !response.status().is_success() {
        return Err(format!(
            "OAuth metadata discovery failed with HTTP {} at /.well-known/idcs-configuration.",
            response.status().as_u16()
        ));
    }

    let bytes = response
        .bytes()
        .await
        .map_err(|_| "Failed reading OAuth discovery metadata response.".to_string())?;
    if bytes.len() > 512 * 1024 {
        return Err("OAuth discovery metadata response exceeded 512 KiB safety limit.".to_string());
    }

    let doc: IdcsDiscoveryDocument = serde_json::from_slice(&bytes)
        .map_err(|_| "Identity Domain returned invalid JSON for /.well-known/idcs-configuration.".to_string())?;

    let raw_auth = doc
        .authorization_endpoint
        .or_else(|| {
            doc.openid_configuration
                .as_ref()
                .and_then(|n| n.authorization_endpoint.clone())
        })
        .ok_or_else(|| {
            "Discovery metadata did not include authorization_endpoint.".to_string()
        })?;

    let raw_token = doc
        .token_endpoint
        .or_else(|| {
            doc.openid_configuration
                .as_ref()
                .and_then(|n| n.token_endpoint.clone())
        })
        .ok_or_else(|| "Discovery metadata did not include token_endpoint.".to_string())?;

    let issuer = doc
        .issuer
        .or_else(|| {
            doc.openid_configuration
                .as_ref()
                .and_then(|n| n.issuer.clone())
        })
        .unwrap_or_else(|| format!("https://{}", expected_identity_host));

    if !allow_http_for_test {
        let parsed_issuer = Url::parse(issuer.trim())
            .map_err(|_| "Discovered issuer URL is malformed.".to_string())?;
        if parsed_issuer.scheme() != "https" {
            return Err("Discovered OAuth issuer must use HTTPS.".to_string());
        }
    }

    let authorization_endpoint = validate_oauth_endpoint_url(
        &raw_auth,
        expected_identity_host,
        "authorization_endpoint",
        allow_http_for_test,
    )?;
    let token_endpoint = validate_oauth_endpoint_url(
        &raw_token,
        expected_identity_host,
        "token_endpoint",
        allow_http_for_test,
    )?;

    Ok(ValidatedDiscoveryEndpoints {
        authorization_endpoint,
        token_endpoint,
        issuer,
    })
}

pub fn parse_loopback_redirect_uri(redirect_uri: &str) -> Result<(SocketAddr, String), String> {
    let normalized = validate_oauth_redirect_uri_input(redirect_uri)?;
    let parsed = Url::parse(&normalized)
        .map_err(|_| "OAuth Redirect URI is malformed.".to_string())?;
    let port = parsed
        .port()
        .ok_or_else(|| "OAuth Redirect URI must include an explicit loopback port.".to_string())?;
    let path = parsed.path().to_string();
    Ok((SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), port), path))
}

pub fn build_authorize_url(
    authorization_endpoint: &str,
    client_id: &str,
    redirect_uri: &str,
    scope: &str,
    state: &str,
    code_challenge: &str,
) -> Result<String, String> {
    let mut url = Url::parse(authorization_endpoint.trim())
        .map_err(|_| "Discovered authorization_endpoint URL is invalid.".to_string())?;
    if url.scheme() != "https" {
        return Err("Authorization endpoint must use HTTPS.".to_string());
    }
    url.query_pairs_mut()
        .append_pair("response_type", "code")
        .append_pair("client_id", client_id.trim())
        .append_pair("redirect_uri", redirect_uri.trim())
        .append_pair("scope", scope.trim())
        .append_pair("state", state)
        .append_pair("code_challenge", code_challenge)
        .append_pair("code_challenge_method", "S256");
    Ok(url.to_string())
}

pub fn validate_oauth_token_response(
    resp: OAuthTokenResponse,
    fallback_scope: &str,
    now_epoch: u64,
) -> Result<StoredOracleToken, String> {
    let access_token = resp
        .access_token
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Oracle token response did not include an access_token.".to_string())?;

    let token_type = resp
        .token_type
        .map(|s| s.trim().to_string())
        .filter(|s| s.eq_ignore_ascii_case("bearer"))
        .ok_or_else(|| "Oracle token response returned an unsupported token_type (expected Bearer).".to_string())?;

    let expires_in = resp
        .expires_in
        .filter(|&secs| secs > 0)
        .ok_or_else(|| "Oracle token response did not include a valid positive expires_in lifetime.".to_string())?;

    let refresh_token = resp
        .refresh_token
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let scope = resp
        .scope
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| fallback_scope.trim().to_string());

    Ok(StoredOracleToken {
        access_token,
        refresh_token,
        token_type,
        scope,
        expires_at_epoch: now_epoch.saturating_add(expires_in),
        issued_at_epoch: now_epoch,
    })
}

async fn exchange_authorization_code(
    client: &reqwest::Client,
    token_endpoint: &str,
    client_id: &str,
    redirect_uri: &str,
    code: &str,
    code_verifier: &str,
    fallback_scope: &str,
) -> Result<StoredOracleToken, String> {
    let form_params = [
        ("grant_type", "authorization_code"),
        ("code", code),
        ("redirect_uri", redirect_uri),
        ("client_id", client_id),
        ("code_verifier", code_verifier),
    ];

    let response = client
        .post(token_endpoint)
        .header("Accept", "application/json")
        .form(&form_params)
        .send()
        .await
        .map_err(|err| {
            if err.is_timeout() {
                "Oracle OAuth token exchange timed out.".to_string()
            } else {
                "Unable to reach Oracle Identity Domain token endpoint.".to_string()
            }
        })?;

    if !response.status().is_success() {
        let code_status = response.status().as_u16();
        let body_text = response.text().await.unwrap_or_default();
        if let Ok(err_json) = serde_json::from_str::<serde_json::Value>(&body_text) {
            if let Some(err_code) = err_json.get("error").and_then(|v| v.as_str()) {
                return Err(format!(
                    "Oracle token endpoint rejected authorization code (HTTP {}, {}).",
                    code_status,
                    sanitize_short_text(err_code, 48)
                ));
            }
        }
        return Err(format!(
            "Oracle token exchange failed with HTTP {}.",
            code_status
        ));
    }

    let parsed: OAuthTokenResponse = response
        .json()
        .await
        .map_err(|_| "Oracle token endpoint returned invalid JSON.".to_string())?;

    validate_oauth_token_response(parsed, fallback_scope, unix_now_secs())
}

async fn refresh_oauth_token(
    client: &reqwest::Client,
    token_endpoint: &str,
    client_id: &str,
    refresh_token: &str,
    fallback_scope: &str,
) -> Result<StoredOracleToken, String> {
    let form_params = [
        ("grant_type", "refresh_token"),
        ("refresh_token", refresh_token),
        ("client_id", client_id),
    ];

    let response = client
        .post(token_endpoint)
        .header("Accept", "application/json")
        .form(&form_params)
        .send()
        .await
        .map_err(|_| "Unable to reach Oracle token endpoint for refresh.".to_string())?;

    if !response.status().is_success() {
        return Err(format!(
            "Oracle OAuth token refresh failed (HTTP {}); please re-authenticate.",
            response.status().as_u16()
        ));
    }

    let parsed: OAuthTokenResponse = response
        .json()
        .await
        .map_err(|_| "Oracle refresh token response returned invalid JSON.".to_string())?;

    validate_oauth_token_response(parsed, fallback_scope, unix_now_secs())
}

struct ProfileConfigValidationError {
    is_missing_required: bool,
    message: String,
}

fn validate_profile_for_oauth(
    profile: &ConnectionProfileRecord,
) -> Result<(), ProfileConfigValidationError> {
    if profile.auth_type.trim() != "OAuth 2.0 Authorization Code + PKCE" {
        return Err(ProfileConfigValidationError {
            is_missing_required: false,
            message: "Phase 5.1 supports OAuth 2.0 Authorization Code + PKCE only (Client Credentials is disabled for Fusion Applications REST APIs).".to_string(),
        });
    }

    if let Err(err) = Url::parse(profile.base_url.trim()).and_then(|u| {
        if u.scheme() == "https" && u.host_str().map(|h| h.contains('.')).unwrap_or(false) {
            Ok(u)
        } else {
            Err(url::ParseError::RelativeUrlWithoutBase)
        }
    }) {
        let _ = err;
        return Err(ProfileConfigValidationError {
            is_missing_required: false,
            message: "Fusion Base URL must be a valid HTTPS URL.".to_string(),
        });
    }

    if let Err(err) = extract_identity_domain_host(&profile.identity_domain) {
        return Err(ProfileConfigValidationError {
            is_missing_required: false,
            message: err,
        });
    }

    if profile.oauth_client_id.trim().is_empty() {
        return Err(ProfileConfigValidationError {
            is_missing_required: true,
            message: "OAuth Client ID (registered as a Mobile Application in Oracle Identity Domain) is required.".to_string(),
        });
    }

    if profile.oauth_scope.trim().is_empty() {
        return Err(ProfileConfigValidationError {
            is_missing_required: true,
            message: "OAuth Scope for your Fusion Applications REST resource is required.".to_string(),
        });
    }

    if let Err(err) = validate_oauth_redirect_uri_input(&profile.oauth_redirect_uri) {
        return Err(ProfileConfigValidationError {
            is_missing_required: false,
            message: err,
        });
    }

    Ok(())
}

fn load_profile_from_db(
    db_state: &DbState,
    profile_id: &str,
) -> Result<ConnectionProfileRecord, String> {
    let guard = db_state
        .conn
        .lock()
        .map_err(|_| "Database state lock unavailable.".to_string())?;
    let conn = guard
        .as_ref()
        .ok_or_else(|| "Database has not been initialized.".to_string())?;
    connection_profile_get_inner(conn, profile_id)?
        .ok_or_else(|| "Connection profile not found.".to_string())
}

fn non_empty_opt(s: &str) -> Option<String> {
    let trimmed = s.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn sanitize_short_text(raw: &str, max_len: usize) -> String {
    raw.chars()
        .filter(|c| !c.is_control())
        .take(max_len)
        .collect::<String>()
        .trim()
        .to_string()
}

fn unix_now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn epoch_to_iso_utc(epoch: u64) -> String {
    // Howard Hinnant civil-from-days algorithm for zero-dependency UTC ISO-8601 formatting
    let days = (epoch / 86_400) as i64;
    let rem = epoch % 86_400;
    let hour = rem / 3600;
    let minute = (rem % 3600) / 60;
    let second = rem % 60;

    let z = days + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };

    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
        year, m, d, hour, minute, second
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    struct InMemoryCredentialStore {
        map: Mutex<HashMap<String, StoredOracleToken>>,
    }

    impl InMemoryCredentialStore {
        fn new() -> Self {
            Self {
                map: Mutex::new(HashMap::new()),
            }
        }
    }

    impl CredentialStore for InMemoryCredentialStore {
        fn save_token(&self, profile_id: &str, token: &StoredOracleToken) -> Result<(), String> {
            self.map
                .lock()
                .unwrap()
                .insert(profile_id.to_string(), token.clone());
            Ok(())
        }

        fn load_token(&self, profile_id: &str) -> Result<Option<StoredOracleToken>, String> {
            Ok(self.map.lock().unwrap().get(profile_id).cloned())
        }

        fn delete_token(&self, profile_id: &str) -> Result<(), String> {
            self.map.lock().unwrap().remove(profile_id);
            Ok(())
        }
    }

    struct FailingCredentialStore;

    impl CredentialStore for FailingCredentialStore {
        fn save_token(&self, _profile_id: &str, _token: &StoredOracleToken) -> Result<(), String> {
            Err("Windows Credential Manager unavailable.".to_string())
        }

        fn load_token(&self, _profile_id: &str) -> Result<Option<StoredOracleToken>, String> {
            Err("Windows Credential Manager unavailable.".to_string())
        }

        fn delete_token(&self, _profile_id: &str) -> Result<(), String> {
            Ok(())
        }
    }

    fn make_test_profile() -> ConnectionProfileRecord {
        ConnectionProfileRecord {
            id: "conn-1".to_string(),
            profile_name: "Fusion DEV2".to_string(),
            environment_name: "DEV".to_string(),
            base_url: "https://example-dev2.fa.ocs.oraclecloud.com".to_string(),
            auth_type: "OAuth 2.0 Authorization Code + PKCE".to_string(),
            identity_domain: "idcs-demo.identity.oraclecloud.com".to_string(),
            oauth_client_id: "client-id-123".to_string(),
            oauth_redirect_uri: "http://127.0.0.1:48920/oauth/callback".to_string(),
            oauth_scope: "urn:opc:resource:fa:instance:rest".to_string(),
            discovered_auth_endpoint: "https://idcs-demo.identity.oraclecloud.com/oauth2/v1/authorize".to_string(),
            discovered_token_endpoint: "https://idcs-demo.identity.oraclecloud.com/oauth2/v1/token".to_string(),
            discovered_issuer: "https://identity.oraclecloud.com/".to_string(),
            discovered_at: "2026-11-30T12:00:00Z".to_string(),
            is_default: true,
            created_at: "2026-11-30T12:00:00Z".to_string(),
            updated_at: "2026-11-30T12:00:00Z".to_string(),
        }
    }

    #[test]
    fn test_pkce_s256_challenge_rfc7636_and_random_entropy() {
        // RFC 7636 Appendix B test vector
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        let challenge = generate_code_challenge_s256(verifier);
        assert_eq!(challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
        assert!(!challenge.contains('='));

        let v1 = generate_code_verifier();
        let v2 = generate_code_verifier();
        assert_ne!(v1.as_str(), v2.as_str());
        assert!(v1.len() >= 43 && v1.len() <= 128);

        let s1 = generate_oauth_state();
        let s2 = generate_oauth_state();
        assert_ne!(s1, s2);
        assert!(constant_time_eq(s1.as_bytes(), s1.as_bytes()));
        assert!(!constant_time_eq(s1.as_bytes(), s2.as_bytes()));
    }

    #[test]
    fn test_callback_validation_rejects_mismatch_duplicate_expired_unexpected_and_errors() {
        let mut base_flow = PendingPkceFlow {
            flow_id: "flow-1".to_string(),
            state: "expected-state-xyz".to_string(),
            code_verifier: Zeroizing::new("verifier-abc".to_string()),
            redirect_uri: "http://127.0.0.1:48920/oauth/callback".to_string(),
            expected_path: "/oauth/callback".to_string(),
            token_endpoint: "https://idcs-demo.identity.oraclecloud.com/oauth2/v1/token".to_string(),
            client_id: "client-id".to_string(),
            requested_scope: "scope-1".to_string(),
            expires_at_epoch: 1_000_300,
            consumed: false,
            cancel_tx: Arc::new(Mutex::new(None)),
        };

        // State mismatch rejected
        let mut f_mismatch = base_flow.clone();
        let mismatch = validate_and_consume_callback(
            &mut f_mismatch,
            "/oauth/callback?code=authcode&state=wrong-state",
            1_000_010,
        );
        let mismatch_err = mismatch.err().expect("expected callback validation failure");
        assert!(mismatch_err.1.contains("state"));

        // Expired flow rejected
        let mut f_expired = base_flow.clone();
        let expired = validate_and_consume_callback(
            &mut f_expired,
            "/oauth/callback?code=authcode&state=expected-state-xyz",
            1_000_500,
        );
        let expired_err = expired.err().expect("expected callback validation failure");
        assert!(expired_err.1.contains("expired"));

        // Unexpected query param rejected
        let mut f_unexpected = base_flow.clone();
        let unexpected = validate_and_consume_callback(
            &mut f_unexpected,
            "/oauth/callback?code=authcode&state=expected-state-xyz&access_token=bad",
            1_000_010,
        );
        let unexpected_err = unexpected.err().expect("expected callback validation failure");
        assert!(unexpected_err.1.contains("Unexpected"));

        // Access denied error handled safely
        let mut f_denied = base_flow.clone();
        let denied = validate_and_consume_callback(
            &mut f_denied,
            "/oauth/callback?error=access_denied&error_description=User%20cancelled&state=expected-state-xyz",
            1_000_010,
        );
        let denied_err = denied.err().expect("expected callback validation failure");
        assert_eq!(denied_err.0, OracleConnectionStatus::AccessDenied);

        // Valid callback succeeds once, then duplicate is rejected
        let ok = validate_and_consume_callback(
            &mut base_flow,
            "/oauth/callback?code=real-auth-code&state=expected-state-xyz",
            1_000_010,
        );
        assert!(ok.is_ok());

        let dup = validate_and_consume_callback(
            &mut base_flow,
            "/oauth/callback?code=real-auth-code&state=expected-state-xyz",
            1_000_011,
        );
        let dup_err = dup.err().expect("expected callback validation failure");
        assert!(dup_err.1.contains("Duplicate"));
    }

    #[test]
    fn test_token_response_validation_and_credential_store_isolation() {
        let valid = validate_oauth_token_response(
            OAuthTokenResponse {
                access_token: Some("eyJ_secret_access_token".to_string()),
                refresh_token: Some("rt_secret_refresh_token".to_string()),
                token_type: Some("Bearer".to_string()),
                expires_in: Some(3600),
                scope: Some("urn:opc:resource:fa:instance:rest".to_string()),
            },
            "fallback",
            1_700_000_000,
        )
        .unwrap();
        assert_eq!(valid.expires_at_epoch, 1_700_003_600);

        assert!(validate_oauth_token_response(
            OAuthTokenResponse {
                access_token: None,
                refresh_token: None,
                token_type: Some("Bearer".to_string()),
                expires_in: Some(3600),
                scope: None,
            },
            "fallback",
            1_700_000_000
        )
        .is_err());

        assert!(validate_oauth_token_response(
            OAuthTokenResponse {
                access_token: Some("tok".to_string()),
                refresh_token: None,
                token_type: Some("MAC".to_string()),
                expires_in: Some(3600),
                scope: None,
            },
            "fallback",
            1_700_000_000
        )
        .is_err());

        // Verify an already-expired token (2023 timestamp) is never reported as Authenticated
        let store = Arc::new(InMemoryCredentialStore::new());
        store.save_token("conn-1", &valid).unwrap();
        let manager = OracleOAuthManager::with_credential_store(store.clone());
        let profile = make_test_profile();
        let expired_summary = manager.compute_profile_status(&profile);
        assert_eq!(
            expired_summary.status,
            OracleConnectionStatus::AuthenticationExpired
        );
        assert!(expired_summary.has_token);

        // Save a currently active token issued at unix_now_secs() and verify Authenticated + zero token leaks
        let active_token = validate_oauth_token_response(
            OAuthTokenResponse {
                access_token: Some("eyJ_secret_access_token".to_string()),
                refresh_token: Some("rt_secret_refresh_token".to_string()),
                token_type: Some("Bearer".to_string()),
                expires_in: Some(3600),
                scope: Some("urn:opc:resource:fa:instance:rest".to_string()),
            },
            "fallback",
            unix_now_secs(),
        )
        .unwrap();
        let now_after_creation = unix_now_secs();
        eprintln!(
            "DIAG active: issued={}, expires={}, now={}",
            active_token.issued_at_epoch,
            active_token.expires_at_epoch,
            now_after_creation
        );
        assert!(
            active_token.expires_at_epoch > now_after_creation,
            "Active token already expired: issued={}, expires={}, now={}",
            active_token.issued_at_epoch,
            active_token.expires_at_epoch,
            now_after_creation
        );

        store.save_token("conn-1", &active_token).unwrap();
        let loaded_token = store
            .load_token("conn-1")
            .expect("load token")
            .expect("token must exist");
        eprintln!(
            "DIAG loaded: issued={}, expires={}, now={}",
            loaded_token.issued_at_epoch,
            loaded_token.expires_at_epoch,
            unix_now_secs()
        );
        assert_eq!(
            loaded_token.expires_at_epoch,
            active_token.expires_at_epoch,
            "Stored token expiry differs from active token"
        );

        let summary = manager.compute_profile_status(&profile);
        let serialized = serde_json::to_string(&summary).unwrap();
        assert!(!serialized.contains("eyJ_secret_access_token"));
        assert!(!serialized.contains("rt_secret_refresh_token"));
        eprintln!(
            "DIAG summary: status={:?}, has_token={}, now={}",
            summary.status,
            summary.has_token,
            unix_now_secs()
        );
        assert_eq!(summary.status, OracleConnectionStatus::Authenticated);
        assert!(summary.has_token);

        // Disconnect removes stored credentials
        store.delete_token("conn-1").unwrap();
        let after_del = manager.compute_profile_status(&profile);
        assert!(!after_del.has_token);
        assert_eq!(after_del.status, OracleConnectionStatus::ReadyToAuthenticate);

        // Failing OS credential store fails safely
        let fail_mgr = OracleOAuthManager::with_credential_store(Arc::new(FailingCredentialStore));
        let fail_summary = fail_mgr.compute_profile_status(&profile);
        assert_eq!(fail_summary.status, OracleConnectionStatus::Error);
        assert!(!fail_summary.has_token);
    }

    #[tokio::test]
    async fn test_discovery_endpoint_validation_rejects_http_and_mismatched_domains() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        tokio::spawn(async move {
            for idx in 0..2 {
                if let Ok((mut socket, _)) = listener.accept().await {
                    let mut buf = [0u8; 1024];
                    let _ = socket.read(&mut buf).await;
                    let body = if idx == 0 {
                        format!(
                            r#"{{"authorization_endpoint":"http://{}/oauth2/v1/authorize","token_endpoint":"http://{}/oauth2/v1/token","issuer":"https://identity.oraclecloud.com/"}}"#,
                            addr, addr
                        )
                    } else {
                        r#"{"authorization_endpoint":"https://evil.example.com/oauth2/v1/authorize","token_endpoint":"https://evil.example.com/oauth2/v1/token"}"#.to_string()
                    };
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    let _ = socket.write_all(resp.as_bytes()).await;
                    let _ = socket.shutdown().await;
                }
            }
        });

        let client = build_secure_http_client(Duration::from_secs(2)).unwrap();
        let disc_url = Url::parse(&format!("http://{}/.well-known/idcs-configuration", addr)).unwrap();

        // First response: HTTP endpoints rejected when allow_http_for_test=false
        let http_err = fetch_and_validate_discovery(&client, &disc_url, "127.0.0.1", false).await;
        assert!(http_err.is_err());

        // Second response: Mismatched domain rejected
        let domain_err = fetch_and_validate_discovery(
            &client,
            &disc_url,
            "idcs-demo.identity.oraclecloud.com",
            true,
        )
        .await;
        assert!(domain_err.is_err());
        assert!(domain_err.unwrap_err().contains("does not match"));
    }
}
