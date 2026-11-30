# FusionOps AI — Oracle Identity Domain & Fusion Cloud Setup Guide (Phase 5.1)

Reference: Oracle Fusion Cloud Applications 26D — *Configure OAuth for Fusion Applications REST APIs*

## 1. Register a Mobile Application in OCI Identity Domain (IAM / IDCS)

FusionOps AI runs locally on Windows as a desktop native application. Per Oracle's Fusion Applications REST API guidance, register it as a **Mobile Application** (public OAuth client with PKCE, **no** client secret) — **do not** use a Confidential Client Credentials application.

1. Sign in to your **Oracle Cloud Infrastructure (OCI) Console** -> **Identity & Security** -> **Domains** -> select the Identity Domain associated with your Fusion Cloud environment.
2. Navigate to **Integrated applications** -> **Add application** -> select **Mobile Application**.
3. Enter an application name (e.g., `FusionOps AI Desktop`).
4. Under **Configure OAuth** -> **Client configuration**:
   - Select **Configure this application as a client now**.
   - **Allowed Grant Types**: Enable **Authorization Code** (and optionally **Refresh Token** if your security policy permits offline refresh).
   - **PKCE**: Require PKCE (`S256`).
   - **Allow non-HTTPS URLs** (for loopback redirect): Enable if required by your OCI Domain for `http://127.0.0.1` loopback redirects.
   - **Redirect URL**: Enter the exact loopback URI configured in FusionOps AI:
     ```
     http://127.0.0.1:48920/oauth/callback
     ```
   - **Post-logout redirect URL**: Optional or leave blank.
5. Under **Resources** -> **Add scope**:
   - Select your Oracle Fusion Cloud Applications resource server (for example `urn:opc:resource:fa:instance:...` or your tenant's Fusion REST resource) and grant the required REST API scope.
   - Copy the exact **Scope** string to enter into FusionOps AI.
6. Save and **Activate** the application, then copy the generated **Client ID**.

## 2. Required Read-Only Oracle Fusion Functional Privileges

During **Connection Test**, FusionOps AI executes a read-only `GET` request to one of:
- `GET /fscmRestApi/resources/latest/describe?metadataMode=list`
- `GET /hcmRestApi/resources/latest/describe?metadataMode=list`

The authenticated Fusion user account must have appropriate Fusion role/functional privileges to access the Fusion REST API catalog (`FSCM` or `HCM` REST services) and must exist as an active user mapped to the OCI Identity Domain.

## 3. Configure FusionOps AI Connection Profile

1. Open **Connections** in FusionOps AI on Windows.
2. Click **Add Connection** (or **Edit** on an existing profile).
3. Fill in:
   - **Fusion Base URL**: `https://<your-tenant>.fa.ocs.oraclecloud.com`
   - **OCI Identity Domain**: `idcs-<your-domain>.identity.oraclecloud.com`
   - **Authentication Method**: `OAuth 2.0 Authorization Code + PKCE (Mobile Application)`
   - **OAuth Client ID**: Client ID from Step 1
   - **OAuth Redirect URI**: `http://127.0.0.1:48920/oauth/callback`
   - **OAuth Scope**: Exact Fusion REST scope string from Step 1 (plus `offline_access` if Refresh Token is enabled)
4. Click **Save Profile**.
5. Click **Discover OAuth** to retrieve and validate `/.well-known/idcs-configuration`. Status becomes `Ready to Authenticate`.
6. Click **Connect to Oracle** to sign in via your system browser. Once redirected, status updates to `Authenticated`.
7. Click **Connection Test** (FSCM Probe or HCM Probe) to verify live read-only REST access (`Connected`).
