export type ThemeMode = 'dark' | 'light';

export type NavRouteId =
  | 'dashboard'
  | 'scm-inventory'
  | 'scm-purchasing'
  | 'scm-orders'
  | 'scm-analytics'
  | 'hcm-users-active-locked'
  | 'hcm-workforce-analytics'
  | 'automation'
  | 'ai-assistant'
  | 'reports'
  | 'rest-explorer'
  | 'connections'
  | 'activity-logs'
  | 'settings';

export interface RouteMeta {
  id: NavRouteId;
  title: string;
  breadcrumb: string[];
  module: 'Dashboard' | 'SCM' | 'HCM' | 'Automation' | 'AI Assistant' | 'Reports' | 'REST Explorer' | 'Connections' | 'Activity Logs' | 'Settings';
  description: string;
}

export type OracleConnectionLifecycleStatus =
  | 'Not Configured'
  | 'Configuration Invalid'
  | 'OAuth Discovery Failed'
  | 'Ready to Authenticate'
  | 'Authenticating'
  | 'Authenticated'
  | 'Connected'
  | 'Authentication Expired'
  | 'Access Denied'
  | 'Disconnected'
  | 'Error';

export type FusionConnectionStatus =
  | OracleConnectionLifecycleStatus
  | 'Mock Validated';

export type AuthMethod =
  | 'OAuth 2.0 Authorization Code + PKCE'
  | 'OAuth 2.0 Client Credentials (Future)';

export interface FusionConnection {
  id: string;
  environmentName: string;
  environmentType: 'Sandbox' | 'DEV' | 'TEST' | 'PROD';
  fusionBaseUrl: string;
  identityDomain: string;
  authMethod: AuthMethod;
  status: FusionConnectionStatus;
  lastTestedAt: string | null;
  lastTestMessage: string | null;
  pkceRedirectUri: string;
  oauthClientId?: string;
  oauthScope?: string;
  discoveredAuthEndpoint?: string;
  discoveredTokenEndpoint?: string;
  discoveredIssuer?: string;
  discoveredAt?: string;
  notes?: string;
}

export type ValidationStepState = 'Passed' | 'Failed' | 'Not Configured' | 'Not Tested';

export type HcmAccountStatus = 'Active' | 'Inactive' | 'Suspended' | 'Unknown';

export interface HcmUserAccount {
  id: string;
  username: string;
  displayName: string;
  email: string;
  personNumber: string;
  department: string;
  accountStatus: HcmAccountStatus;
  /**
   * true = confirmed locked
   * false = confirmed unlocked
   * null = unknown / not supplied / unrecognized
   */
  locked: boolean | null;
  lockReason?: string;
  lastLogin: string | null;
  roleCount: number;
  source: 'Demo Dataset' | 'Imported File';
  importWarnings?: string[];
  importedAt?: string;
}

export interface InventoryItem {
  id: string;
  itemNumber: string;
  description: string;
  organizationCode: string;
  subinventory: string;
  locator: string;
  onHandQty: number;
  reservedQty: number;
  availableQty: number;
  uom: string;
  unitCostUsd: number;
  stockHealth: 'Nominal' | 'Low Stock' | 'Pending Putaway';
  lastTransactionDate: string;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierName: string;
  buyerName: string;
  businessUnit: string;
  currency: string;
  totalAmount: number;
  status: 'Open' | 'Pending Approval' | 'Closed for Receiving' | 'Requires Reapproval';
  approvalState: 'Approved' | 'In Process' | 'Incomplete';
  creationDate: string;
  promisedDate: string;
  lineCount: number;
}

export interface SalesOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  orderType: string;
  businessUnit: string;
  totalAmount: number;
  currency: string;
  fulfillmentStatus: 'Awaiting Shipping' | 'Backordered' | 'Partially Shipped' | 'Scheduled';
  requestedShipDate: string;
  lineCount: number;
  holdApplied: boolean;
}

export interface AutomationWorkflow {
  id: string;
  name: string;
  module: 'HCM' | 'SCM' | 'Platform';
  engine: 'Python REST Runner' | 'Playwright Browser Automation';
  schedule: string;
  lastRun: string | null;
  readiness: 'Template Ready (Backend Unconfigured)';
  safetyMode: 'Read-Only' | 'Requires Confirmation';
  description: string;
  steps: string[];
}

export type ReportCategory = 'SCM' | 'HCM' | 'Security & Audit' | 'Financial Controls';

export interface ReportDefinition {
  id: string;
  name: string;
  code: string;
  category: ReportCategory;
  sourceType: 'OTBI Analysis' | 'BI Publisher' | 'HCM Extract' | 'Local Export';
  format: 'CSV / XLSX' | 'XLSX' | 'CSV';
  lastGenerated: string | null;
  rowCountSample: number;
  description: string;
  columns: string[];
}

export type ActivityResult = 'Success' | 'Blocked' | 'Info' | 'Warning';

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  module: string;
  action: string;
  user: string;
  result: ActivityResult;
  details: string;
}

export type AiContextDomain = 'SCM' | 'HCM' | 'General';

export interface AiChatMessage {
  id: string;
  role: 'user' | 'system';
  context: AiContextDomain;
  content: string;
  timestamp: string;
  attachedFile?: {
    name: string;
    sizeBytes: number;
    type: string;
  };
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  category: 'Architecture' | 'Security' | 'Demo Data';
}
