//! Controlled, Read-Only Oracle Fusion Applications REST API Client.
//!
//! Security Boundaries:
//! - HTTPS only (no plaintext HTTP in production).
//! - GET requests only (POST/PUT/PATCH/DELETE are rejected).
//! - Bearer token injected exclusively inside Rust (never exposed to React).
//! - Strict timeout, no automatic unsafe retries, bounded response size, and
//!   no sensitive response body logging.

use reqwest::redirect::Policy;
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use std::time::Duration;
use url::Url;

pub const DEFAULT_REST_TIMEOUT_SECS: u64 = 15;
pub const MAX_REST_RESPONSE_BYTES: usize = 2 * 1024 * 1024; // 2 MiB cap

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OracleReadOnlyProbe {
    FscmDescribe,
    HcmDescribe,
}

impl OracleReadOnlyProbe {
    pub fn relative_path(self) -> &'static str {
        match self {
            OracleReadOnlyProbe::FscmDescribe => {
                "/fscmRestApi/resources/latest/describe?metadataMode=list"
            }
            OracleReadOnlyProbe::HcmDescribe => {
                "/hcmRestApi/resources/latest/describe?metadataMode=list"
            }
        }
    }

    pub fn from_scope_or_override(scope: &str, requested: Option<OracleReadOnlyProbe>) -> Self {
        if let Some(explicit) = requested {
            return explicit;
        }
        let lower = scope.to_ascii_lowercase();
        if lower.contains("hcmrestapi") && !lower.contains("fscmrestapi") {
            OracleReadOnlyProbe::HcmDescribe
        } else {
            OracleReadOnlyProbe::FscmDescribe
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RestMethod {
    Get,
    Post,
    Put,
    Patch,
    Delete,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RestProbeOutcome {
    pub connected: bool,
    pub http_status: u16,
    pub probe_path: String,
    pub response_bytes: usize,
    pub outcome_status: String,
    pub message: String,
}

pub fn build_read_only_probe_url(
    fusion_base_url: &str,
    probe: OracleReadOnlyProbe,
) -> Result<Url, String> {
    let parsed_base = Url::parse(fusion_base_url.trim())
        .map_err(|_| "Fusion Base URL is malformed.".to_string())?;
    validate_https_oracle_origin(&parsed_base, "Fusion Base URL")?;

    let base_origin = format!(
        "https://{}{}",
        parsed_base
            .host_str()
            .ok_or_else(|| "Fusion Base URL is missing host.".to_string())?,
        parsed_base
            .port()
            .map(|p| format!(":{}", p))
            .unwrap_or_default()
    );
    let full = format!("{}{}", base_origin, probe.relative_path());
    Url::parse(&full).map_err(|_| "Failed to construct Oracle REST probe URL.".to_string())
}

pub fn validate_https_oracle_origin(url: &Url, label: &str) -> Result<(), String> {
    if url.scheme() != "https" {
        return Err(format!("{} must use HTTPS.", label));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(format!("{} must not contain embedded credentials.", label));
    }
    let host = url
        .host_str()
        .ok_or_else(|| format!("{} must include a valid hostname.", label))?;
    if !host.contains('.') || host.eq_ignore_ascii_case("localhost") {
        return Err(format!("{} must specify a valid non-local hostname.", label));
    }
    if let Ok(ip) = host.parse::<std::net::IpAddr>() {
        if ip.is_loopback() || ip.is_unspecified() {
            return Err(format!("{} cannot target a loopback IP address.", label));
        }
    }
    Ok(())
}

pub fn ensure_read_only_method(method: RestMethod) -> Result<(), String> {
    match method {
        RestMethod::Get => Ok(()),
        _ => Err("Only HTTP GET requests are permitted in Phase 5.1 (read-only client).".to_string()),
    }
}

pub fn build_secure_http_client(timeout: Duration) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(timeout)
        .connect_timeout(Duration::from_secs(10))
        .redirect(Policy::none())
        .user_agent("FusionOpsAI/0.1.0")
        .build()
        .map_err(|_| "Failed to initialize HTTPS client.".to_string())
}

pub async fn execute_read_only_fusion_probe(
    fusion_base_url: &str,
    probe: OracleReadOnlyProbe,
    access_token: &str,
    timeout: Duration,
) -> Result<RestProbeOutcome, String> {
    let url = build_read_only_probe_url(fusion_base_url, probe)?;
    let client = build_secure_http_client(timeout)?;
    execute_read_only_get_request(
        &client,
        RestMethod::Get,
        &url,
        probe.relative_path(),
        access_token,
        MAX_REST_RESPONSE_BYTES,
        false,
    )
    .await
}

pub(crate) async fn execute_read_only_get_request(
    client: &reqwest::Client,
    method: RestMethod,
    url: &Url,
    probe_path: &str,
    access_token: &str,
    max_response_bytes: usize,
    allow_http_for_test: bool,
) -> Result<RestProbeOutcome, String> {
    ensure_read_only_method(method)?;

    if !allow_http_for_test {
        validate_https_oracle_origin(url, "Oracle REST endpoint")?;
    } else if url.scheme() != "http" && url.scheme() != "https" {
        return Err("Unsupported URL scheme for test probe.".to_string());
    }

    if access_token.trim().is_empty() {
        return Err("No OAuth access token is available for connection test.".to_string());
    }

    let response = client
        .get(url.clone())
        .bearer_auth(access_token)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|err| {
            if err.is_timeout() {
                "Oracle Fusion REST connection test timed out.".to_string()
            } else if err.is_connect() {
                "Unable to establish TLS/network connection to Oracle Fusion host.".to_string()
            } else {
                "Oracle Fusion REST connection test failed due to a network error.".to_string()
            }
        })?;

    let status = response.status();

    if let Some(content_len) = response.content_length() {
        if content_len as usize > max_response_bytes {
            return Err(format!(
                "Oracle REST response exceeded maximum allowed size ({} bytes).",
                max_response_bytes
            ));
        }
    }

    let body_bytes = response
        .bytes()
        .await
        .map_err(|_| "Failed reading Oracle Fusion REST response stream.".to_string())?;

    if body_bytes.len() > max_response_bytes {
        return Err(format!(
            "Oracle REST response exceeded maximum allowed size ({} bytes).",
            max_response_bytes
        ));
    }

    Ok(classify_fusion_http_status(
        status,
        probe_path,
        body_bytes.len(),
    ))
}

pub const ALLOWED_READ_ONLY_ORACLE_PATHS: &[&str] = &[
    "/fscmRestApi/resources/latest/describe",
    "/hcmRestApi/resources/latest/describe",
    "/fscmRestApi/resources/latest/inventoryOnhandBalances",
    "/fscmRestApi/resources/latest/itemsV2",
    "/fscmRestApi/resources/latest/inventoryCompletedTransactions",
    "/fscmRestApi/resources/latest/purchaseOrders",
    "/fscmRestApi/resources/latest/purchaseRequisitions",
    "/fscmRestApi/resources/latest/suppliers",
    "/fscmRestApi/resources/latest/salesOrdersForOrderHub",
    "/hcmRestApi/resources/latest/workers",
    "/hcmRestApi/resources/latest/publicWorkers",
    "/hcmRestApi/resources/latest/userAccounts",
];

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OracleRestQueryRequest {
    pub resource_path: String,
    pub limit: Option<u32>,
    pub offset: Option<u32>,
    pub only_data: Option<bool>,
    pub fields: Option<String>,
    pub q: Option<String>,
    pub metadata_mode: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OracleRestExecuteOutcome {
    pub connected: bool,
    pub http_status: u16,
    pub resource_path: String,
    pub request_path_with_query: String,
    pub response_bytes: usize,
    pub duration_ms: u64,
    pub outcome_status: String,
    pub message: String,
    pub payload_json: Option<serde_json::Value>,
}

pub fn validate_allowlisted_resource_path(resource_path: &str) -> Result<&'static str, String> {
    let trimmed = resource_path.trim();
    if trimmed.is_empty() {
        return Err("Oracle REST resource path is required.".to_string());
    }
    if trimmed.contains('?')
        || trimmed.contains('#')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || trimmed.contains('%')
        || trimmed.contains('@')
        || trimmed.contains("://")
        || trimmed.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(
            "Oracle REST resource path contains disallowed characters or query/traversal tokens."
                .to_string(),
        );
    }

    ALLOWED_READ_ONLY_ORACLE_PATHS
        .iter()
        .copied()
        .find(|&allowed| allowed == trimmed)
        .ok_or_else(|| {
            format!(
                "Resource path '{}' is not in the read-only Oracle REST allowlist.",
                trimmed
            )
        })
}

pub fn build_allowlisted_rest_url(
    fusion_base_url: &str,
    req: &OracleRestQueryRequest,
) -> Result<(Url, &'static str, String), String> {
    let parsed_base = Url::parse(fusion_base_url.trim())
        .map_err(|_| "Fusion Base URL is malformed.".to_string())?;
    validate_https_oracle_origin(&parsed_base, "Fusion Base URL")?;

    let canonical_path = validate_allowlisted_resource_path(&req.resource_path)?;
    let base_origin = format!(
        "https://{}{}",
        parsed_base
            .host_str()
            .ok_or_else(|| "Fusion Base URL is missing host.".to_string())?,
        parsed_base
            .port()
            .map(|p| format!(":{}", p))
            .unwrap_or_default()
    );

    let full = format!("{}{}", base_origin, canonical_path);
    let mut url = Url::parse(&full)
        .map_err(|_| "Failed to construct allowlisted Oracle REST URL.".to_string())?;

    append_validated_query_params(&mut url, canonical_path, req)?;

    let relative_with_query = match url.query() {
        Some(q) if !q.is_empty() => format!("{}?{}", url.path(), q),
        _ => url.path().to_string(),
    };

    Ok((url, canonical_path, relative_with_query))
}

fn append_validated_query_params(
    url: &mut Url,
    canonical_path: &str,
    req: &OracleRestQueryRequest,
) -> Result<(), String> {
    if canonical_path.ends_with("/describe") {
        let mode = req
            .metadata_mode
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("list");
        if mode != "list" && mode != "all" {
            return Err("Invalid metadataMode parameter for /describe endpoint.".to_string());
        }
        url.query_pairs_mut().append_pair("metadataMode", mode);
        return Ok(());
    }

    let mut pairs: Vec<(&'static str, String)> = Vec::new();

    if let Some(limit) = req.limit {
        if limit == 0 || limit > 100 {
            return Err("Pagination limit must be between 1 and 100.".to_string());
        }
        pairs.push(("limit", limit.to_string()));
    }

    if let Some(offset) = req.offset {
        if offset > 100_000 {
            return Err("Pagination offset exceeds safe maximum (100000).".to_string());
        }
        pairs.push(("offset", offset.to_string()));
    }

    if let Some(only_data) = req.only_data {
        pairs.push((
            "onlyData",
            if only_data {
                "true".to_string()
            } else {
                "false".to_string()
            },
        ));
    }

    if let Some(fields_raw) = &req.fields {
        let trimmed = fields_raw.trim();
        if !trimmed.is_empty() {
            if trimmed.len() > 256
                || trimmed.contains("..")
                || !trimmed
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | ','))
            {
                return Err(
                    "Invalid 'fields' query parameter (only alphanumeric, '_', '.', ',' allowed)."
                        .to_string(),
                );
            }
            pairs.push(("fields", trimmed.to_string()));
        }
    }

    if let Some(q_raw) = &req.q {
        let trimmed = q_raw.trim();
        if !trimmed.is_empty() {
            if trimmed.len() > 256 || trimmed.chars().any(|c| c.is_control()) {
                return Err("Invalid 'q' filter parameter (max 256 printable characters).".to_string());
            }
            pairs.push(("q", trimmed.to_string()));
        }
    }

    if !pairs.is_empty() {
        let mut qp = url.query_pairs_mut();
        for (k, v) in pairs {
            qp.append_pair(k, &v);
        }
    }

    Ok(())
}

fn redact_unexpected_secret_keys(value: serde_json::Value) -> serde_json::Value {
    match value {
        serde_json::Value::Object(map) => {
            let mut cleaned = serde_json::Map::new();
            for (k, v) in map {
                let lower = k.to_ascii_lowercase();
                if matches!(
                    lower.as_str(),
                    "access_token"
                        | "accesstoken"
                        | "refresh_token"
                        | "refreshtoken"
                        | "id_token"
                        | "idtoken"
                        | "client_secret"
                        | "clientsecret"
                        | "code_verifier"
                ) {
                    continue;
                }
                cleaned.insert(k, redact_unexpected_secret_keys(v));
            }
            serde_json::Value::Object(cleaned)
        }
        serde_json::Value::Array(arr) => serde_json::Value::Array(
            arr.into_iter()
                .map(redact_unexpected_secret_keys)
                .collect(),
        ),
        other => other,
    }
}

pub async fn execute_allowlisted_fusion_get(
    fusion_base_url: &str,
    req: &OracleRestQueryRequest,
    access_token: &str,
    timeout: Duration,
) -> Result<OracleRestExecuteOutcome, String> {
    let (url, canonical_path, request_path_with_query) =
        build_allowlisted_rest_url(fusion_base_url, req)?;
    let client = build_secure_http_client(timeout)?;
    execute_allowlisted_get_with_url(
        &client,
        RestMethod::Get,
        &url,
        canonical_path,
        &request_path_with_query,
        access_token,
        MAX_REST_RESPONSE_BYTES,
        false,
    )
    .await
}

pub(crate) async fn execute_allowlisted_get_with_url(
    client: &reqwest::Client,
    method: RestMethod,
    url: &Url,
    canonical_path: &str,
    request_path_with_query: &str,
    access_token: &str,
    max_response_bytes: usize,
    allow_http_for_test: bool,
) -> Result<OracleRestExecuteOutcome, String> {
    ensure_read_only_method(method)?;
    let validated_path = validate_allowlisted_resource_path(canonical_path)?;

    if !allow_http_for_test {
        validate_https_oracle_origin(url, "Oracle REST endpoint")?;
    } else if url.scheme() != "http" && url.scheme() != "https" {
        return Err("Unsupported URL scheme for test REST request.".to_string());
    }

    if access_token.trim().is_empty() {
        return Err("No OAuth access token is available for this Oracle REST request.".to_string());
    }

    let started = std::time::Instant::now();
    let response = client
        .get(url.clone())
        .bearer_auth(access_token)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|err| {
            if err.is_timeout() {
                "Oracle Fusion REST request timed out.".to_string()
            } else if err.is_connect() {
                "Unable to establish TLS/network connection to Oracle Fusion host.".to_string()
            } else {
                "Oracle Fusion REST request failed due to a network error.".to_string()
            }
        })?;

    let status = response.status();
    if let Some(content_len) = response.content_length() {
        if content_len as usize > max_response_bytes {
            return Err(format!(
                "Oracle REST response exceeded maximum allowed size ({} bytes).",
                max_response_bytes
            ));
        }
    }

    let body_bytes = response
        .bytes()
        .await
        .map_err(|_| "Failed reading Oracle Fusion REST response stream.".to_string())?;
    let duration_ms = started.elapsed().as_millis() as u64;

    if body_bytes.len() > max_response_bytes {
        return Err(format!(
            "Oracle REST response exceeded maximum allowed size ({} bytes).",
            max_response_bytes
        ));
    }

    let classified = classify_fusion_http_status(status, request_path_with_query, body_bytes.len());
    let payload_json = if status.is_success() {
        let parsed: serde_json::Value = serde_json::from_slice(&body_bytes)
            .map_err(|_| "Oracle Fusion REST endpoint returned non-JSON payload.".to_string())?;
        Some(redact_unexpected_secret_keys(parsed))
    } else {
        None
    };

    Ok(OracleRestExecuteOutcome {
        connected: classified.connected,
        http_status: classified.http_status,
        resource_path: validated_path.to_string(),
        request_path_with_query: request_path_with_query.to_string(),
        response_bytes: classified.response_bytes,
        duration_ms,
        outcome_status: classified.outcome_status,
        message: classified.message,
        payload_json,
    })
}

pub fn classify_fusion_http_status(
    status: StatusCode,
    probe_path: &str,
    response_bytes: usize,
) -> RestProbeOutcome {
    let code = status.as_u16();
    if status.is_success() {
        return RestProbeOutcome {
            connected: true,
            http_status: code,
            probe_path: probe_path.to_string(),
            response_bytes,
            outcome_status: "Connected".to_string(),
            message: format!(
                "Verified read-only Oracle Fusion REST access via {} (HTTP {}).",
                probe_path, code
            ),
        };
    }

    match status {
        StatusCode::UNAUTHORIZED => RestProbeOutcome {
            connected: false,
            http_status: code,
            probe_path: probe_path.to_string(),
            response_bytes,
            outcome_status: "Authentication Expired".to_string(),
            message: "Oracle Fusion rejected the access token (HTTP 401 Unauthorized). Re-authenticate to continue.".to_string(),
        },
        StatusCode::FORBIDDEN => RestProbeOutcome {
            connected: false,
            http_status: code,
            probe_path: probe_path.to_string(),
            response_bytes,
            outcome_status: "Access Denied".to_string(),
            message: format!(
                "Authenticated, but Oracle Fusion denied access to {} (HTTP 403 Forbidden). Verify Fusion role privileges and OAuth scope.",
                probe_path
            ),
        },
        StatusCode::NOT_FOUND => RestProbeOutcome {
            connected: false,
            http_status: code,
            probe_path: probe_path.to_string(),
            response_bytes,
            outcome_status: "Error".to_string(),
            message: format!(
                "Oracle Fusion probe endpoint {} returned HTTP 404 Not Found. Verify the Fusion Base URL.",
                probe_path
            ),
        },
        StatusCode::TOO_MANY_REQUESTS => RestProbeOutcome {
            connected: false,
            http_status: code,
            probe_path: probe_path.to_string(),
            response_bytes,
            outcome_status: "Error".to_string(),
            message: "Oracle Fusion rate-limited the request (HTTP 429 Too Many Requests). Retry manually later.".to_string(),
        },
        _ if status.is_server_error() => RestProbeOutcome {
            connected: false,
            http_status: code,
            probe_path: probe_path.to_string(),
            response_bytes,
            outcome_status: "Error".to_string(),
            message: format!(
                "Oracle Fusion returned a server error (HTTP {}).",
                code
            ),
        },
        _ => RestProbeOutcome {
            connected: false,
            http_status: code,
            probe_path: probe_path.to_string(),
            response_bytes,
            outcome_status: "Error".to_string(),
            message: format!(
                "Oracle Fusion returned unexpected HTTP status {}.",
                code
            ),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn spawn_mock_http_server(
        status_line: &'static str,
        body: &'static [u8],
        delay: Option<Duration>,
    ) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        tokio::spawn(async move {
            if let Ok((mut socket, _)) = listener.accept().await {
                let mut buf = [0u8; 2048];
                let _ = socket.read(&mut buf).await;
                if let Some(d) = delay {
                    tokio::time::sleep(d).await;
                }
                let header = format!(
                    "{}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    status_line,
                    body.len()
                );
                let _ = socket.write_all(header.as_bytes()).await;
                let _ = socket.write_all(body).await;
                let _ = socket.shutdown().await;
            }
        });

        format!("http://{}", addr)
    }

    #[test]
    fn test_rejects_non_get_methods_and_non_https_urls() {
        assert!(ensure_read_only_method(RestMethod::Get).is_ok());
        assert!(ensure_read_only_method(RestMethod::Post).is_err());
        assert!(ensure_read_only_method(RestMethod::Put).is_err());
        assert!(ensure_read_only_method(RestMethod::Patch).is_err());
        assert!(ensure_read_only_method(RestMethod::Delete).is_err());

        assert!(build_read_only_probe_url(
            "http://example.fa.ocs.oraclecloud.com",
            OracleReadOnlyProbe::FscmDescribe
        )
        .is_err());
        assert!(build_read_only_probe_url(
            "https://user:pass@example.fa.ocs.oraclecloud.com",
            OracleReadOnlyProbe::FscmDescribe
        )
        .is_err());
        assert!(build_read_only_probe_url(
            "https://127.0.0.1",
            OracleReadOnlyProbe::FscmDescribe
        )
        .is_err());

        let ok_url = build_read_only_probe_url(
            "https://example-dev2.fa.ocs.oraclecloud.com/",
            OracleReadOnlyProbe::HcmDescribe,
        )
        .unwrap();
        assert_eq!(
            ok_url.as_str(),
            "https://example-dev2.fa.ocs.oraclecloud.com/hcmRestApi/resources/latest/describe?metadataMode=list"
        );
    }

    #[test]
    fn test_allowlist_path_and_query_validation() {
        assert_eq!(
            validate_allowlisted_resource_path("/fscmRestApi/resources/latest/purchaseOrders")
                .unwrap(),
            "/fscmRestApi/resources/latest/purchaseOrders"
        );
        assert_eq!(
            validate_allowlisted_resource_path("/hcmRestApi/resources/latest/workers").unwrap(),
            "/hcmRestApi/resources/latest/workers"
        );

        // Non-allowlisted / traversal / injection attempts rejected
        assert!(validate_allowlisted_resource_path("/fscmRestApi/resources/latest/invoices").is_err());
        assert!(validate_allowlisted_resource_path("/fscmRestApi/resources/latest/purchaseOrders?limit=5").is_err());
        assert!(validate_allowlisted_resource_path("/fscmRestApi/resources/latest/../workers").is_err());
        assert!(validate_allowlisted_resource_path("https://evil.example.com/workers").is_err());

        let req = OracleRestQueryRequest {
            resource_path: "/fscmRestApi/resources/latest/purchaseOrders".to_string(),
            limit: Some(25),
            offset: Some(50),
            only_data: Some(true),
            fields: Some("POHeaderId,OrderNumber,Status".to_string()),
            q: Some("Status=OPEN".to_string()),
            metadata_mode: None,
        };
        let (built_url, canonical, rel) =
            build_allowlisted_rest_url("https://example-dev2.fa.ocs.oraclecloud.com", &req).unwrap();
        assert_eq!(canonical, "/fscmRestApi/resources/latest/purchaseOrders");
        assert!(built_url.as_str().starts_with("https://example-dev2.fa.ocs.oraclecloud.com/fscmRestApi/resources/latest/purchaseOrders?"));
        assert!(rel.contains("limit=25"));
        assert!(rel.contains("offset=50"));

        // Invalid limit / fields rejected
        let bad_limit = OracleRestQueryRequest {
            limit: Some(500),
            ..req.clone()
        };
        assert!(build_allowlisted_rest_url("https://example-dev2.fa.ocs.oraclecloud.com", &bad_limit).is_err());

        let bad_fields = OracleRestQueryRequest {
            fields: Some("OrderNumber;DROP TABLE".to_string()),
            ..req
        };
        assert!(build_allowlisted_rest_url("https://example-dev2.fa.ocs.oraclecloud.com", &bad_fields).is_err());
    }

    #[tokio::test]
    async fn test_allowlisted_catalog_get_parses_json_and_blocks_non_get_and_leaks() {
        let client = build_secure_http_client(Duration::from_millis(250)).unwrap();
        let body = br#"{"items":[{"POHeaderId":1,"OrderNumber":"PO-1001","access_token":"strip-me"}],"count":1,"hasMore":false,"limit":25,"offset":0}"#;
        let base = spawn_mock_http_server("HTTP/1.1 200 OK", body, None).await;
        let url = Url::parse(&format!(
            "{}/fscmRestApi/resources/latest/purchaseOrders?limit=25&offset=0",
            base
        ))
        .unwrap();

        let outcome = execute_allowlisted_get_with_url(
            &client,
            RestMethod::Get,
            &url,
            "/fscmRestApi/resources/latest/purchaseOrders",
            "/fscmRestApi/resources/latest/purchaseOrders?limit=25&offset=0",
            "test-token",
            MAX_REST_RESPONSE_BYTES,
            true,
        )
        .await
        .unwrap();

        assert!(outcome.connected);
        assert_eq!(outcome.http_status, 200);
        assert_eq!(outcome.resource_path, "/fscmRestApi/resources/latest/purchaseOrders");
        let payload = outcome.payload_json.expect("expected parsed JSON payload");
        let serialized = serde_json::to_string(&payload).unwrap();
        assert!(serialized.contains("PO-1001"));
        assert!(!serialized.contains("strip-me"));

        // Non-GET rejected
        assert!(execute_allowlisted_get_with_url(
            &client,
            RestMethod::Post,
            &url,
            "/fscmRestApi/resources/latest/purchaseOrders",
            "/fscmRestApi/resources/latest/purchaseOrders",
            "test-token",
            MAX_REST_RESPONSE_BYTES,
            true,
        )
        .await
        .is_err());
    }

    #[tokio::test]
    async fn test_rest_client_handles_200_401_403_404_429_500_timeout_and_size_limit() {
        let client = build_secure_http_client(Duration::from_millis(250)).unwrap();

        // 200 OK
        let base_200 = spawn_mock_http_server("HTTP/1.1 200 OK", b"{\"Resources\":{}}", None).await;
        let url_200 = Url::parse(&format!("{}/fscmRestApi/resources/latest/describe?metadataMode=list", base_200)).unwrap();
        let res_200 = execute_read_only_get_request(
            &client,
            RestMethod::Get,
            &url_200,
            "/fscmRestApi/resources/latest/describe?metadataMode=list",
            "test-token",
            MAX_REST_RESPONSE_BYTES,
            true,
        )
        .await
        .unwrap();
        assert!(res_200.connected);
        assert_eq!(res_200.outcome_status, "Connected");
        assert_eq!(res_200.http_status, 200);

        // Non-GET rejected even against valid test URL
        let post_err = execute_read_only_get_request(
            &client,
            RestMethod::Post,
            &url_200,
            "/fscmRestApi/resources/latest/describe?metadataMode=list",
            "test-token",
            MAX_REST_RESPONSE_BYTES,
            true,
        )
        .await;
        assert!(post_err.is_err());

        // 401 Unauthorized -> Authentication Expired
        let base_401 = spawn_mock_http_server("HTTP/1.1 401 Unauthorized", b"{}", None).await;
        let url_401 = Url::parse(&base_401).unwrap();
        let res_401 = execute_read_only_get_request(
            &client, RestMethod::Get, &url_401, "/probe", "tok", 1024, true
        ).await.unwrap();
        assert!(!res_401.connected);
        assert_eq!(res_401.outcome_status, "Authentication Expired");

        // 403 Forbidden -> Access Denied
        let base_403 = spawn_mock_http_server("HTTP/1.1 403 Forbidden", b"{}", None).await;
        let url_403 = Url::parse(&base_403).unwrap();
        let res_403 = execute_read_only_get_request(
            &client, RestMethod::Get, &url_403, "/probe", "tok", 1024, true
        ).await.unwrap();
        assert!(!res_403.connected);
        assert_eq!(res_403.outcome_status, "Access Denied");

        // 404 Not Found -> Error
        let base_404 = spawn_mock_http_server("HTTP/1.1 404 Not Found", b"{}", None).await;
        let url_404 = Url::parse(&base_404).unwrap();
        let res_404 = execute_read_only_get_request(
            &client, RestMethod::Get, &url_404, "/probe", "tok", 1024, true
        ).await.unwrap();
        assert!(!res_404.connected);
        assert_eq!(res_404.outcome_status, "Error");
        assert_eq!(res_404.http_status, 404);

        // 429 Too Many Requests -> Error
        let base_429 = spawn_mock_http_server("HTTP/1.1 429 Too Many Requests", b"{}", None).await;
        let url_429 = Url::parse(&base_429).unwrap();
        let res_429 = execute_read_only_get_request(
            &client, RestMethod::Get, &url_429, "/probe", "tok", 1024, true
        ).await.unwrap();
        assert!(!res_429.connected);
        assert_eq!(res_429.http_status, 429);

        // 503 Server Error -> Error
        let base_503 = spawn_mock_http_server("HTTP/1.1 503 Service Unavailable", b"{}", None).await;
        let url_503 = Url::parse(&base_503).unwrap();
        let res_503 = execute_read_only_get_request(
            &client, RestMethod::Get, &url_503, "/probe", "tok", 1024, true
        ).await.unwrap();
        assert!(!res_503.connected);
        assert_eq!(res_503.http_status, 503);

        // Response size limit exceeded
        let base_big = spawn_mock_http_server("HTTP/1.1 200 OK", &[b'x'; 2048], None).await;
        let url_big = Url::parse(&base_big).unwrap();
        let res_big = execute_read_only_get_request(
            &client, RestMethod::Get, &url_big, "/probe", "tok", 512, true
        ).await;
        assert!(res_big.is_err());
        assert!(res_big.unwrap_err().contains("maximum allowed size"));

        // Timeout handling
        let base_slow = spawn_mock_http_server(
            "HTTP/1.1 200 OK",
            b"{}",
            Some(Duration::from_millis(600)),
        )
        .await;
        let url_slow = Url::parse(&base_slow).unwrap();
        let res_slow = execute_read_only_get_request(
            &client, RestMethod::Get, &url_slow, "/probe", "tok", 1024, true
        ).await;
        assert!(res_slow.is_err());
        assert!(res_slow.unwrap_err().contains("timed out"));
    }
}
