import { DEMO_CONNECTIONS } from '../data/mockData';
import { AuthMethod, FusionConnection, ValidationStepState } from '../types';

export const DEFAULT_OAUTH_REDIRECT_URI = 'http://127.0.0.1:48920/oauth/callback';

export interface NewConnectionInput {
  environmentName: string;
  environmentType: 'Sandbox' | 'DEV' | 'TEST' | 'PROD';
  fusionBaseUrl: string;
  identityDomain: string;
  authMethod: AuthMethod;
  oauthClientId?: string;
  pkceRedirectUri?: string;
  oauthScope?: string;
  notes?: string;
}

export interface ConnectionValidationCheck {
  category:
    | 'Profile Format Validation'
    | 'OAuth Configuration Readiness'
    | 'Oracle Fusion Connectivity';
  label: string;
  state: ValidationStepState;
  detail: string;
}

export interface ConnectionValidationResult {
  profileFormatValid: boolean;
  oauthConfigured: boolean;
  liveConnected: boolean;
  errors: string[];
  checks: ConnectionValidationCheck[];
}

export function getInitialConnections(): FusionConnection[] {
  return DEMO_CONNECTIONS.map((c) => ({ ...c }));
}

const FORBIDDEN_INPUT_PATTERNS = [
  'password',
  'passwd',
  'secret',
  'client_secret',
  'access_token',
  'refresh_token',
  'id_token',
  'private_key',
  'api_key',
  'apikey',
  'bearer ',
  '-----begin ',
  'authorization:',
];

export function containsForbiddenCredentialText(val: string): boolean {
  const lower = val.toLowerCase();
  return FORBIDDEN_INPUT_PATTERNS.some((p) => lower.includes(p));
}

export function normalizeFusionBaseUrl(raw: string): {
  ok: boolean;
  value?: string;
  error?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) {
    return {
      ok: false,
      error: 'Fusion Base URL must be a valid HTTPS URL without whitespace.',
    };
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== 'https:' ||
      !parsed.hostname.includes('.') ||
      parsed.hostname.toLowerCase() === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      return {
        ok: false,
        error:
          'Fusion Base URL must use HTTPS with a valid non-local hostname and no embedded credentials or query strings.',
      };
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (cleanPath !== '') {
      return {
        ok: false,
        error:
          'Fusion Base URL must be the tenant origin only (e.g., https://tenant.fa.ocs.oraclecloud.com).',
      };
    }
    const hostPort = parsed.port
      ? `${parsed.hostname.toLowerCase()}:${parsed.port}`
      : parsed.hostname.toLowerCase();
    return { ok: true, value: `https://${hostPort}` };
  } catch {
    return {
      ok: false,
      error:
        'Fusion Base URL must be a valid HTTPS URL (e.g., https://tenant.fa.ocs.oraclecloud.com).',
    };
  }
}

export function normalizeIdentityDomainInput(raw: string): {
  ok: boolean;
  value?: string;
  host?: string;
  error?: string;
} {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (trimmed.length < 5 || /\s/.test(trimmed)) {
    return {
      ok: false,
      error:
        'Oracle Identity Domain must be a valid HTTPS URL or hostname (e.g., idcs-tenant.identity.oraclecloud.com).',
    };
  }
  if (trimmed.includes('@') || trimmed.includes('?') || trimmed.includes('#')) {
    return {
      ok: false,
      error:
        'Oracle Identity Domain must not contain credentials, query strings, or fragments.',
    };
  }
  try {
    const asUrl = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
    const parsed = new URL(asUrl);
    if (
      parsed.protocol !== 'https:' ||
      !parsed.hostname.includes('.') ||
      parsed.hostname.toLowerCase() === 'localhost' ||
      parsed.username ||
      parsed.password
    ) {
      return {
        ok: false,
        error: 'Oracle Identity Domain must use HTTPS with a valid domain hostname.',
      };
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (cleanPath !== '') {
      return {
        ok: false,
        error: 'Oracle Identity Domain must not include a URL path.',
      };
    }
    const host = parsed.hostname.toLowerCase();
    const hostWithPort = parsed.port ? `${host}:${parsed.port}` : host;
    return {
      ok: true,
      host,
      value: trimmed.includes('://') ? `https://${hostWithPort}` : hostWithPort,
    };
  } catch {
    return {
      ok: false,
      error: 'Oracle Identity Domain is malformed.',
    };
  }
}

export function validateLoopbackRedirectUri(raw: string): {
  ok: boolean;
  value?: string;
  error?: string;
} {
  const trimmed = raw.trim() || DEFAULT_OAUTH_REDIRECT_URI;
  if (/\s/.test(trimmed)) {
    return {
      ok: false,
      error: 'OAuth Redirect URI must not contain whitespace.',
    };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:') {
      return {
        ok: false,
        error: 'Desktop loopback Redirect URI must use http://127.0.0.1:<port>/oauth/callback.',
      };
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== '127.0.0.1' && host !== 'localhost') {
      return {
        ok: false,
        error: 'OAuth Redirect URI must target strictly 127.0.0.1 or localhost.',
      };
    }
    const portNum = Number(parsed.port);
    if (!parsed.port || !Number.isInteger(portNum) || portNum < 1024 || portNum > 65535) {
      return {
        ok: false,
        error: 'OAuth Redirect URI must include an explicit loopback port (>= 1024).',
      };
    }
    if (!parsed.pathname || parsed.pathname === '/') {
      return {
        ok: false,
        error: 'OAuth Redirect URI must include a callback path (e.g., /oauth/callback).',
      };
    }
    if (parsed.search || parsed.hash || parsed.username || parsed.password) {
      return {
        ok: false,
        error: 'OAuth Redirect URI must not include credentials, query strings, or fragments.',
      };
    }
    return {
      ok: true,
      value: `http://${host}:${portNum}${parsed.pathname}`,
    };
  } catch {
    return {
      ok: false,
      error: 'OAuth Redirect URI is malformed.',
    };
  }
}

export function validateConnectionInput(input: NewConnectionInput): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  const trimmedName = input.environmentName.trim();
  const trimmedUrl = input.fusionBaseUrl.trim();
  const trimmedDomain = input.identityDomain.trim();
  const trimmedClientId = (input.oauthClientId ?? '').trim();
  const trimmedRedirect = (input.pkceRedirectUri ?? '').trim();
  const trimmedScope = (input.oauthScope ?? '').trim();

  if (!trimmedName) {
    errors.push('Environment Name is required.');
  }

  const baseUrlRes = normalizeFusionBaseUrl(trimmedUrl);
  if (!baseUrlRes.ok && baseUrlRes.error) {
    errors.push(baseUrlRes.error);
  }

  const domainRes = normalizeIdentityDomainInput(trimmedDomain);
  if (!domainRes.ok && domainRes.error) {
    errors.push(domainRes.error);
  }

  if (trimmedClientId && /\s/.test(trimmedClientId)) {
    errors.push('OAuth Client ID must not contain whitespace.');
  }

  if (trimmedRedirect) {
    const redirectRes = validateLoopbackRedirectUri(trimmedRedirect);
    if (!redirectRes.ok && redirectRes.error) {
      errors.push(redirectRes.error);
    }
  }

  if (
    containsForbiddenCredentialText(trimmedName) ||
    containsForbiddenCredentialText(trimmedUrl) ||
    containsForbiddenCredentialText(trimmedDomain) ||
    containsForbiddenCredentialText(trimmedClientId) ||
    containsForbiddenCredentialText(trimmedRedirect) ||
    containsForbiddenCredentialText(trimmedScope) ||
    containsForbiddenCredentialText(input.notes ?? '')
  ) {
    errors.push(
      'Connection profiles must not contain passwords, tokens, client secrets, or private keys.'
    );
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function validateOAuthProfileConfig(conn: FusionConnection): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (conn.authMethod !== 'OAuth 2.0 Authorization Code + PKCE') {
    errors.push(
      'Phase 5.1 supports OAuth 2.0 Authorization Code + PKCE only (Client Credentials is not supported for Fusion Applications REST APIs).'
    );
  }

  const baseUrlRes = normalizeFusionBaseUrl(conn.fusionBaseUrl);
  if (!baseUrlRes.ok && baseUrlRes.error) errors.push(baseUrlRes.error);

  const domainRes = normalizeIdentityDomainInput(conn.identityDomain);
  if (!domainRes.ok && domainRes.error) errors.push(domainRes.error);

  const clientId = (conn.oauthClientId ?? '').trim();
  if (!clientId) {
    errors.push('OAuth Client ID (Mobile Application public client) is required.');
  } else if (/\s/.test(clientId)) {
    errors.push('OAuth Client ID must not contain whitespace.');
  }

  const scope = (conn.oauthScope ?? '').trim();
  if (!scope) {
    errors.push('OAuth Scope for your Oracle Fusion REST resource is required.');
  }

  const redirectRes = validateLoopbackRedirectUri(
    conn.pkceRedirectUri || DEFAULT_OAUTH_REDIRECT_URI
  );
  if (!redirectRes.ok && redirectRes.error) errors.push(redirectRes.error);

  if (
    containsForbiddenCredentialText(clientId) ||
    containsForbiddenCredentialText(scope) ||
    containsForbiddenCredentialText(conn.pkceRedirectUri || '')
  ) {
    errors.push(
      'OAuth configuration fields must not contain client secrets, passwords, or raw tokens.'
    );
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Local Format & Readiness Diagnostics:
 * Strictly separates local profile format validation from OAuth configuration
 * readiness and actual Oracle Fusion connectivity.
 */
export function runMockConnectionTest(
  connection: FusionConnection
): ConnectionValidationResult {
  const checks: ConnectionValidationCheck[] = [];
  const errors: string[] = [];

  const urlCheck = normalizeFusionBaseUrl(connection.fusionBaseUrl);
  const urlValid = urlCheck.ok;

  checks.push({
    category: 'Profile Format Validation',
    label: 'Fusion Base URL Syntax & HTTPS Scheme',
    state: urlValid ? 'Passed' : 'Failed',
    detail: urlValid
      ? `URL syntax is valid (${urlCheck.value}). Note: URL format validity does not indicate network reachability.`
      : urlCheck.error || 'Invalid or non-HTTPS Fusion Base URL.',
  });
  if (!urlValid) errors.push('Invalid Fusion Base URL.');

  const domainCheck = normalizeIdentityDomainInput(connection.identityDomain);
  const domainValid = domainCheck.ok;

  checks.push({
    category: 'Profile Format Validation',
    label: 'Identity Domain Format',
    state: domainValid ? 'Passed' : 'Failed',
    detail: domainValid
      ? `Domain string format is valid (${domainCheck.value}). Note: Presence of a domain string does not mean OAuth is configured.`
      : domainCheck.error || 'Identity Domain is missing or malformed.',
  });
  if (!domainValid) errors.push('Invalid Identity Domain.');

  const hasClientAndScope =
    Boolean(connection.oauthClientId?.trim()) &&
    Boolean(connection.oauthScope?.trim());
  const hasDiscovery =
    Boolean(connection.discoveredAuthEndpoint?.trim()) &&
    Boolean(connection.discoveredTokenEndpoint?.trim());

  checks.push({
    category: 'OAuth Configuration Readiness',
    label: `${connection.authMethod} Client & Discovery`,
    state: hasClientAndScope && hasDiscovery ? 'Passed' : 'Not Configured',
    detail:
      hasClientAndScope && hasDiscovery
        ? 'Public Client ID, Scope, and /.well-known/idcs-configuration endpoints are configured.'
        : 'OAuth Client ID, Scope, or /.well-known/idcs-configuration discovery has not been completed yet.',
  });

  checks.push({
    category: 'Oracle Fusion Connectivity',
    label: 'Desktop OAuth PKCE & Read-Only REST Runtime',
    state: hasClientAndScope && hasDiscovery ? 'Not Tested' : 'Not Configured',
    detail:
      'Use Discover OAuth -> Connect to Oracle -> Connection Test in desktop mode to perform live verification.',
  });

  checks.push({
    category: 'Oracle Fusion Connectivity',
    label: 'Live Oracle Fusion Handshake & Token Exchange',
    state: 'Not Tested',
    detail:
      'Format check does not initiate network calls or browser authentication.',
  });

  return {
    profileFormatValid: errors.length === 0,
    oauthConfigured: hasClientAndScope && hasDiscovery,
    liveConnected: false,
    errors,
    checks,
  };
}
