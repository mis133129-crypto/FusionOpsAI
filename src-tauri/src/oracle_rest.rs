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
