import { DEMO_CONNECTIONS } from '../data/mockData';
import { AuthMethod, FusionConnection, ValidationStepState } from '../types';

export interface NewConnectionInput {
  environmentName: string;
  environmentType: 'Sandbox' | 'DEV' | 'TEST' | 'PROD';
  fusionBaseUrl: string;
  identityDomain: string;
  authMethod: AuthMethod;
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

function containsForbiddenCredentialText(val: string): boolean {
  const lower = val.toLowerCase();
  return FORBIDDEN_INPUT_PATTERNS.some((p) => lower.includes(p));
}

export function validateConnectionInput(input: NewConnectionInput): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  const trimmedName = input.environmentName.trim();
  const trimmedUrl = input.fusionBaseUrl.trim();
  const trimmedDomain = input.identityDomain.trim();

  if (!trimmedName) {
    errors.push('Environment Name is required.');
  }

  try {
    const parsed = new URL(trimmedUrl);
    if (
      parsed.protocol !== 'https:' ||
      !parsed.hostname.includes('.') ||
      parsed.username ||
      parsed.password
    ) {
      errors.push(
        'Fusion Base URL must use HTTPS with a valid hostname and no embedded credentials (e.g., https://tenant.fa.ocs.oraclecloud.com).'
      );
    }
  } catch {
    errors.push(
      'Fusion Base URL must be a valid HTTPS URL (e.g., https://tenant.fa.ocs.oraclecloud.com).'
    );
  }

  if (
    trimmedDomain.length < 5 ||
    /\s/.test(trimmedDomain) ||
    !trimmedDomain.includes('.')
  ) {
    errors.push(
      'Oracle Identity Domain must be a valid domain identifier (e.g., idcs-tenant.identity.oraclecloud.com).'
    );
  }

  if (
    containsForbiddenCredentialText(trimmedName) ||
    containsForbiddenCredentialText(trimmedUrl) ||
    containsForbiddenCredentialText(trimmedDomain) ||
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

/**
 * Phase 1 Connection Diagnostics:
 * Strictly separates local profile format validation from OAuth configuration
 * readiness and actual Oracle Fusion connectivity.
 *
 * - Never marks OAuth / PKCE as Passed without an implemented & verified OAuth flow.
 * - Never marks Fusion connectivity as Connected without a live Python backend handshake.
 * - Never requests or stores passwords.
 */
export function runMockConnectionTest(
  connection: FusionConnection
): ConnectionValidationResult {
  const checks: ConnectionValidationCheck[] = [];
  const errors: string[] = [];

  let urlValid = false;
  try {
    const parsed = new URL(connection.fusionBaseUrl.trim());
    urlValid = parsed.protocol === 'https:' && parsed.hostname.includes('.');
  } catch {
    urlValid = false;
  }

  checks.push({
    category: 'Profile Format Validation',
    label: 'Fusion Base URL Syntax & HTTPS Scheme',
    state: urlValid ? 'Passed' : 'Failed',
    detail: urlValid
      ? `URL syntax is valid (${connection.fusionBaseUrl}). Note: URL format validity does not indicate network reachability.`
      : 'Invalid or non-HTTPS Fusion Base URL.',
  });
  if (!urlValid) errors.push('Invalid Fusion Base URL.');

  const trimmedDomain = connection.identityDomain.trim();
  const domainValid =
    trimmedDomain.length >= 5 && !/\s/.test(trimmedDomain) && trimmedDomain.includes('.');

  checks.push({
    category: 'Profile Format Validation',
    label: 'Identity Domain Format',
    state: domainValid ? 'Passed' : 'Failed',
    detail: domainValid
      ? `Domain string format is valid (${trimmedDomain}). Note: Presence of a domain string does not mean OAuth is configured.`
      : 'Identity Domain is missing, contains spaces, or lacks a domain structure.',
  });
  if (!domainValid) errors.push('Invalid Identity Domain.');

  checks.push({
    category: 'OAuth Configuration Readiness',
    label: `${connection.authMethod} Client & Discovery`,
    state: 'Not Configured',
    detail:
      'OAuth client registration, IAM metadata discovery, and the local PKCE loopback listener are not configured in Phase 1.',
  });

  checks.push({
    category: 'Oracle Fusion Connectivity',
    label: 'Local Python Backend Runtime',
    state: 'Not Configured',
    detail:
      'Python sidecar service is not attached; outbound TLS/REST calls from the desktop shell are disabled.',
  });

  checks.push({
    category: 'Oracle Fusion Connectivity',
    label: 'Live Oracle Fusion Handshake & Token Exchange',
    state: 'Not Tested',
    detail:
      'Connection remains Disconnected. Live connectivity cannot be tested until the local Python backend and OAuth flow are configured.',
  });

  return {
    profileFormatValid: errors.length === 0,
    oauthConfigured: false,
    liveConnected: false,
    errors,
    checks,
  };
}
