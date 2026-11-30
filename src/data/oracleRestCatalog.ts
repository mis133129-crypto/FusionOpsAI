export type OracleRestDomain = 'SCM' | 'HCM';

export type OracleRestModule =
  | 'SCM Inventory'
  | 'SCM Purchasing'
  | 'SCM Order Management'
  | 'HCM Workers'
  | 'Metadata';

export type OracleEndpointVerificationStatus =
  | 'Verified Oracle Path'
  | 'Needs Tenant Verification';

export interface OracleRestCatalogEntry {
  id: string;
  apiName: string;
  domain: OracleRestDomain;
  module: OracleRestModule;
  resourcePath: string;
  httpMethod: 'GET';
  description: string;
  verificationStatus: OracleEndpointVerificationStatus;
  verificationNote: string;
  supportsPagination: boolean;
  defaultLimit: number;
  defaultFields?: string;
  defaultQuery?: string;
  recommendedColumns: string[];
  sensitiveDataNotice?: string;
  docsReference: string;
}

export const ORACLE_REST_CATALOG: OracleRestCatalogEntry[] = [
  {
    id: 'scm-inv-onhand',
    apiName: 'Inventory On-Hand Balances',
    domain: 'SCM',
    module: 'SCM Inventory',
    resourcePath: '/fscmRestApi/resources/latest/inventoryOnhandBalances',
    httpMethod: 'GET',
    description:
      'Retrieves item on-hand quantities across inventory organizations, subinventories, and locators.',
    verificationStatus: 'Verified Oracle Path',
    verificationNote:
      'Verified Oracle Fusion SCM REST resource. Live Fusion tenants commonly require filtering by ItemNumber, OrganizationCode, InventoryItemId, or OrganizationId.',
    supportsPagination: true,
    defaultLimit: 25,
    defaultFields:
      'ItemNumber,OrganizationCode,SubinventoryCode,PrimaryUnitOfMeasure,OnhandQuantity,ReservedQuantity,AvailableToReserveQuantity',
    defaultQuery: 'OrganizationCode=US_EAST_DC',
    recommendedColumns: [
      'ItemNumber',
      'OrganizationCode',
      'SubinventoryCode',
      'OnhandQuantity',
      'ReservedQuantity',
      'AvailableToReserveQuantity',
      'PrimaryUnitOfMeasure',
    ],
    docsReference:
      'Oracle Fusion Cloud SCM REST API — Inventory On-Hand Balances',
  },
  {
    id: 'scm-inv-items',
    apiName: 'Product Items (itemsV2)',
    domain: 'SCM',
    module: 'SCM Inventory',
    resourcePath: '/fscmRestApi/resources/latest/itemsV2',
    httpMethod: 'GET',
    description:
      'Reads item master definitions, item descriptions, lifecycle phases, and primary UOM attributes.',
    verificationStatus: 'Verified Oracle Path',
    verificationNote:
      'Verified Oracle Fusion Product Management / SCM REST resource (`itemsV2`).',
    supportsPagination: true,
    defaultLimit: 25,
    defaultFields:
      'ItemId,ItemNumber,ItemDescription,OrganizationCode,PrimaryUOMValue,ItemStatusValue,LifecyclePhaseValue',
    recommendedColumns: [
      'ItemNumber',
      'ItemDescription',
      'OrganizationCode',
      'PrimaryUOMValue',
      'ItemStatusValue',
      'LifecyclePhaseValue',
    ],
    docsReference: 'Oracle Fusion Cloud SCM REST API — Items Version 2',
  },
  {
    id: 'scm-inv-completed-tx',
    apiName: 'Completed Inventory Transactions',
    domain: 'SCM',
    module: 'SCM Inventory',
    resourcePath:
      '/fscmRestApi/resources/latest/inventoryCompletedTransactions',
    httpMethod: 'GET',
    description:
      'Inspects historical completed material movements (issues, receipts, and subinventory transfers).',
    verificationStatus: 'Needs Tenant Verification',
    verificationNote:
      'Unverified against a live tenant: referenced in Oracle Inventory REST guidance as the read-only counterpart to POST inventoryTransactions, but exact tenant availability and attribute names must be confirmed via /fscmRestApi/resources/latest/describe.',
    supportsPagination: true,
    defaultLimit: 25,
    recommendedColumns: [
      'TransactionId',
      'ItemNumber',
      'OrganizationCode',
      'SubinventoryCode',
      'TransactionTypeName',
      'TransactionQuantity',
      'TransactionDate',
    ],
    docsReference:
      'Oracle Fusion Cloud SCM REST API — Completed Inventory Transactions (Unverified Schema)',
  },
  {
    id: 'scm-po-headers',
    apiName: 'Purchase Orders',
    domain: 'SCM',
    module: 'SCM Purchasing',
    resourcePath: '/fscmRestApi/resources/latest/purchaseOrders',
    httpMethod: 'GET',
    description:
      'Retrieves commercial purchase order headers, supplier names, procurement BUs, currencies, and approval statuses.',
    verificationStatus: 'Verified Oracle Path',
    verificationNote:
      'Verified Oracle Fusion Cloud Procurement REST resource (`purchaseOrders`).',
    supportsPagination: true,
    defaultLimit: 25,
    defaultFields:
      'POHeaderId,OrderNumber,ProcurementBU,Supplier,Buyer,CurrencyCode,Total,Status,CreationDate',
    recommendedColumns: [
      'OrderNumber',
      'Supplier',
      'ProcurementBU',
      'Buyer',
      'Status',
      'Total',
      'CurrencyCode',
      'CreationDate',
    ],
    docsReference: 'Oracle Fusion Cloud Procurement REST API — Purchase Orders',
  },
  {
    id: 'scm-po-requisitions',
    apiName: 'Purchase Requisitions',
    domain: 'SCM',
    module: 'SCM Purchasing',
    resourcePath: '/fscmRestApi/resources/latest/purchaseRequisitions',
    httpMethod: 'GET',
    description:
      'Reads self-service and back-office purchase requisitions, preparers, and approval statuses.',
    verificationStatus: 'Verified Oracle Path',
    verificationNote:
      'Verified Oracle Fusion Cloud Procurement REST resource (`purchaseRequisitions`).',
    supportsPagination: true,
    defaultLimit: 25,
    defaultFields:
      'RequisitionHeaderId,Requisition,RequisitioningBU,Preparer,DocumentStatus,Description,CreationDate',
    recommendedColumns: [
      'Requisition',
      'RequisitioningBU',
      'Preparer',
      'DocumentStatus',
      'Description',
      'CreationDate',
    ],
    docsReference:
      'Oracle Fusion Cloud Procurement REST API — Purchase Requisitions',
  },
  {
    id: 'scm-po-suppliers',
    apiName: 'Suppliers',
    domain: 'SCM',
    module: 'SCM Purchasing',
    resourcePath: '/fscmRestApi/resources/latest/suppliers',
    httpMethod: 'GET',
    description:
      'Queries registered supplier master profiles, supplier numbers, business classifications, and status.',
    verificationStatus: 'Verified Oracle Path',
    verificationNote:
      'Verified Oracle Fusion Cloud Procurement REST resource (`suppliers`).',
    supportsPagination: true,
    defaultLimit: 25,
    defaultFields:
      'SupplierId,Supplier,SupplierNumber,TaxpayerCountry,Status,BusinessRelationship',
    recommendedColumns: [
      'SupplierNumber',
      'Supplier',
      'Status',
      'BusinessRelationship',
      'TaxpayerCountry',
    ],
    docsReference: 'Oracle Fusion Cloud Procurement REST API — Suppliers',
  },
  {
    id: 'scm-om-sales-orders',
    apiName: 'Sales Orders for Order Hub',
    domain: 'SCM',
    module: 'SCM Order Management',
    resourcePath: '/fscmRestApi/resources/latest/salesOrdersForOrderHub',
    httpMethod: 'GET',
    description:
      'Retrieves sales order headers, customer details, business units, fulfillment statuses, and requested ship dates.',
    verificationStatus: 'Verified Oracle Path',
    verificationNote:
      'Verified Oracle Fusion Cloud Order Management REST resource (`salesOrdersForOrderHub`).',
    supportsPagination: true,
    defaultLimit: 25,
    defaultFields:
      'HeaderId,OrderNumber,BuyingPartyName,BusinessUnitName,StatusCode,TransactionalCurrencyCode,RequestedShipDate',
    recommendedColumns: [
      'OrderNumber',
      'BuyingPartyName',
      'BusinessUnitName',
      'StatusCode',
      'TransactionalCurrencyCode',
      'RequestedShipDate',
    ],
    docsReference:
      'Oracle Fusion Cloud Order Management REST API — Sales Orders for Order Hub',
  },
  {
    id: 'hcm-workers',
    apiName: 'Workers',
    domain: 'HCM',
    module: 'HCM Workers',
    resourcePath: '/hcmRestApi/resources/latest/workers',
    httpMethod: 'GET',
    description:
      'Reads worker identity and employment summary fields (PersonId, PersonNumber, DisplayName).',
    verificationStatus: 'Verified Oracle Path',
    verificationNote:
      'Verified Oracle Fusion Cloud HCM REST resource (`workers`). Restrict fields via the `fields` query parameter to minimize payload size.',
    supportsPagination: true,
    defaultLimit: 25,
    defaultFields: 'PersonId,PersonNumber,DisplayName,WorkEmail',
    recommendedColumns: [
      'PersonId',
      'PersonNumber',
      'DisplayName',
      'WorkEmail',
    ],
    sensitiveDataNotice:
      'Worker records are read-only in memory and are NEVER persisted to local SQLite.',
    docsReference: 'Oracle Fusion Cloud HCM REST API — Workers',
  },
  {
    id: 'hcm-public-workers',
    apiName: 'Public Workers Directory',
    domain: 'HCM',
    module: 'HCM Workers',
    resourcePath: '/hcmRestApi/resources/latest/publicWorkers',
    httpMethod: 'GET',
    description:
      'Retrieves public directory attributes for active enterprise workers without sensitive compensation or national IDs.',
    verificationStatus: 'Verified Oracle Path',
    verificationNote:
      'Verified Oracle Fusion Cloud HCM REST resource (`publicWorkers`).',
    supportsPagination: true,
    defaultLimit: 25,
    defaultFields:
      'PersonId,PersonNumber,DisplayName,DepartmentName,LocationName,WorkEmail',
    recommendedColumns: [
      'PersonNumber',
      'DisplayName',
      'DepartmentName',
      'LocationName',
      'WorkEmail',
    ],
    sensitiveDataNotice:
      'Directory records remain strictly in memory and are never cached in SQLite.',
    docsReference: 'Oracle Fusion Cloud HCM REST API — Public Workers',
  },
  {
    id: 'hcm-user-accounts',
    apiName: 'HCM User Accounts',
    domain: 'HCM',
    module: 'HCM Workers',
    resourcePath: '/hcmRestApi/resources/latest/userAccounts',
    httpMethod: 'GET',
    description:
      'Inspects Oracle Fusion security user accounts (`Username`, `SuspendedFlag`, `CredentialsEmailSentFlag`) in read-only mode.',
    verificationStatus: 'Verified Oracle Path',
    verificationNote:
      'Verified Oracle Fusion Cloud HCM REST resource (`userAccounts`). Only read-only GET inspection is permitted.',
    supportsPagination: true,
    defaultLimit: 25,
    defaultFields: 'UserId,Username,PersonNumber,SuspendedFlag',
    recommendedColumns: [
      'UserId',
      'Username',
      'PersonNumber',
      'SuspendedFlag',
    ],
    sensitiveDataNotice:
      'IAM account rows are kept strictly in volatile memory; never written to SQLite.',
    docsReference: 'Oracle Fusion Cloud HCM REST API — User Accounts',
  },
  {
    id: 'meta-fscm-describe',
    apiName: 'FSCM REST Service Describe',
    domain: 'SCM',
    module: 'Metadata',
    resourcePath: '/fscmRestApi/resources/latest/describe',
    httpMethod: 'GET',
    description:
      'Discovers the live list of SCM & Procurement REST endpoints published by the connected Fusion tenant.',
    verificationStatus: 'Verified Oracle Path',
    verificationNote:
      'Verified Oracle ADF/Fusion REST metadata catalog endpoint (`?metadataMode=list`).',
    supportsPagination: false,
    defaultLimit: 25,
    recommendedColumns: ['ResourceName', 'Href'],
    docsReference: 'Oracle Fusion REST API — Service Describe',
  },
  {
    id: 'meta-hcm-describe',
    apiName: 'HCM REST Service Describe',
    domain: 'HCM',
    module: 'Metadata',
    resourcePath: '/hcmRestApi/resources/latest/describe',
    httpMethod: 'GET',
    description:
      'Discovers the live list of HCM REST endpoints published by the connected Fusion tenant.',
    verificationStatus: 'Verified Oracle Path',
    verificationNote:
      'Verified Oracle ADF/Fusion REST metadata catalog endpoint (`?metadataMode=list`).',
    supportsPagination: false,
    defaultLimit: 25,
    recommendedColumns: ['ResourceName', 'Href'],
    docsReference: 'Oracle Fusion REST API — Service Describe',
  },
];

const DEMO_ITEMS_BY_PATH: Record<string, Record<string, unknown>[]> = {
  '/fscmRestApi/resources/latest/inventoryOnhandBalances': [
    {
      ItemNumber: 'AX-4900-M',
      OrganizationCode: 'US_EAST_DC',
      SubinventoryCode: 'FG_MAIN',
      PrimaryUnitOfMeasure: 'EA',
      OnhandQuantity: 1420,
      ReservedQuantity: 280,
      AvailableToReserveQuantity: 1140,
    },
    {
      ItemNumber: 'BR-2180-S',
      OrganizationCode: 'US_EAST_DC',
      SubinventoryCode: 'RAW_STORES',
      PrimaryUnitOfMeasure: 'EA',
      OnhandQuantity: 380,
      ReservedQuantity: 310,
      AvailableToReserveQuantity: 70,
    },
    {
      ItemNumber: 'CF-9012-K',
      OrganizationCode: 'US_WEST_DC',
      SubinventoryCode: 'RECEIVING_DOCK',
      PrimaryUnitOfMeasure: 'BOX',
      OnhandQuantity: 640,
      ReservedQuantity: 0,
      AvailableToReserveQuantity: 640,
    },
    {
      ItemNumber: 'EL-7741-P',
      OrganizationCode: 'DE_MUN_MFG',
      SubinventoryCode: 'SUB_CLEAN',
      PrimaryUnitOfMeasure: 'EA',
      OnhandQuantity: 92,
      ReservedQuantity: 78,
      AvailableToReserveQuantity: 14,
    },
    {
      ItemNumber: 'HY-3310-V',
      OrganizationCode: 'US_WEST_DC',
      SubinventoryCode: 'FG_MAIN',
      PrimaryUnitOfMeasure: 'EA',
      OnhandQuantity: 515,
      ReservedQuantity: 110,
      AvailableToReserveQuantity: 405,
    },
  ],
  '/fscmRestApi/resources/latest/itemsV2': [
    {
      ItemId: 30000004412001,
      ItemNumber: 'AX-4900-M',
      ItemDescription: 'Precision Servo Actuator Assembly M4',
      OrganizationCode: 'V1',
      PrimaryUOMValue: 'Each',
      ItemStatusValue: 'Active',
      LifecyclePhaseValue: 'Production',
    },
    {
      ItemId: 30000004412002,
      ItemNumber: 'BR-2180-S',
      ItemDescription: 'Stainless Flange Bearing 28mm',
      OrganizationCode: 'V1',
      PrimaryUOMValue: 'Each',
      ItemStatusValue: 'Active',
      LifecyclePhaseValue: 'Production',
    },
    {
      ItemId: 30000004412003,
      ItemNumber: 'CF-9012-K',
      ItemDescription: 'Optical Line Filter Module',
      OrganizationCode: 'V1',
      PrimaryUOMValue: 'Box',
      ItemStatusValue: 'Active',
      LifecyclePhaseValue: 'Production',
    },
  ],
  '/fscmRestApi/resources/latest/inventoryCompletedTransactions': [
    {
      TransactionId: 88901244,
      ItemNumber: 'AX-4900-M',
      OrganizationCode: 'US_EAST_DC',
      SubinventoryCode: 'FG_MAIN',
      TransactionTypeName: 'Subinventory Transfer',
      TransactionQuantity: 120,
      TransactionDate: '2026-11-29T16:40:00Z',
    },
    {
      TransactionId: 88901245,
      ItemNumber: 'CF-9012-K',
      OrganizationCode: 'US_WEST_DC',
      SubinventoryCode: 'RECEIVING_DOCK',
      TransactionTypeName: 'PO Receipt',
      TransactionQuantity: 40,
      TransactionDate: '2026-11-29T18:15:00Z',
    },
  ],
  '/fscmRestApi/resources/latest/purchaseOrders': [
    {
      POHeaderId: 3000001902201,
      OrderNumber: 'PO-2026-88412',
      Supplier: 'Kestrel Precision Components',
      ProcurementBU: 'US1 Business Unit',
      Buyer: 'Elena Vasquez',
      Status: 'OPEN',
      Total: 148900,
      CurrencyCode: 'USD',
      CreationDate: '2026-11-21',
    },
    {
      POHeaderId: 3000001902202,
      OrderNumber: 'PO-2026-88419',
      Supplier: 'Nordic Motion Systems GmbH',
      ProcurementBU: 'DE1 Business Unit',
      Buyer: 'Kenji Tanaka',
      Status: 'PENDING APPROVAL',
      Total: 84250,
      CurrencyCode: 'EUR',
      CreationDate: '2026-11-25',
    },
    {
      POHeaderId: 3000001902203,
      OrderNumber: 'PO-2026-88430',
      Supplier: 'Apex Industrial Polymers',
      ProcurementBU: 'US1 Business Unit',
      Buyer: 'Elena Vasquez',
      Status: 'CLOSED FOR RECEIVING',
      Total: 39400,
      CurrencyCode: 'USD',
      CreationDate: '2026-11-18',
    },
  ],
  '/fscmRestApi/resources/latest/purchaseRequisitions': [
    {
      RequisitionHeaderId: 300000511001,
      Requisition: 'REQ-2026-4410',
      RequisitioningBU: 'US1 Business Unit',
      Preparer: 'Marcus Childress',
      DocumentStatus: 'APPROVED',
      Description: 'Q4 Warehouse Sensor Replenishment',
      CreationDate: '2026-11-24',
    },
    {
      RequisitionHeaderId: 300000511002,
      Requisition: 'REQ-2026-4418',
      RequisitioningBU: 'DE1 Business Unit',
      Preparer: 'Anna Kowalski',
      DocumentStatus: 'PENDING APPROVAL',
      Description: 'Munich Cleanroom Calibration Kits',
      CreationDate: '2026-11-28',
    },
  ],
  '/fscmRestApi/resources/latest/suppliers': [
    {
      SupplierId: 300000010201,
      SupplierNumber: 'SUP-10412',
      Supplier: 'Kestrel Precision Components',
      Status: 'ACTIVE',
      BusinessRelationship: 'Spend Authorized',
      TaxpayerCountry: 'US',
    },
    {
      SupplierId: 300000010202,
      SupplierNumber: 'SUP-10885',
      Supplier: 'Nordic Motion Systems GmbH',
      Status: 'ACTIVE',
      BusinessRelationship: 'Spend Authorized',
      TaxpayerCountry: 'DE',
    },
    {
      SupplierId: 300000010203,
      SupplierNumber: 'SUP-11204',
      Supplier: 'Apex Industrial Polymers',
      Status: 'ACTIVE',
      BusinessRelationship: 'Prospective',
      TaxpayerCountry: 'US',
    },
  ],
  '/fscmRestApi/resources/latest/salesOrdersForOrderHub': [
    {
      HeaderId: 300000772011,
      OrderNumber: 'SO-904512',
      BuyingPartyName: 'Vanguard Aerospace Corp',
      BusinessUnitName: 'US1 Business Unit',
      StatusCode: 'AWAIT_SHIP',
      TransactionalCurrencyCode: 'USD',
      RequestedShipDate: '2026-12-03',
    },
    {
      HeaderId: 300000772012,
      OrderNumber: 'SO-904518',
      BuyingPartyName: 'Rheinland MedTech AG',
      BusinessUnitName: 'DE1 Business Unit',
      StatusCode: 'BACKORDERED',
      TransactionalCurrencyCode: 'EUR',
      RequestedShipDate: '2026-12-01',
    },
    {
      HeaderId: 300000772013,
      OrderNumber: 'SO-904525',
      BuyingPartyName: 'Pacific Grid Infrastructure',
      BusinessUnitName: 'US1 Business Unit',
      StatusCode: 'SCHEDULED',
      TransactionalCurrencyCode: 'USD',
      RequestedShipDate: '2026-12-07',
    },
  ],
  '/hcmRestApi/resources/latest/workers': [
    {
      PersonId: 300000012345001,
      PersonNumber: '100482',
      DisplayName: 'Childress, Marcus',
      WorkEmail: 'm.childress@demo-enterprise.example',
    },
    {
      PersonId: 300000012345002,
      PersonNumber: '100519',
      DisplayName: 'Vasquez, Elena',
      WorkEmail: 'e.vasquez@demo-enterprise.example',
    },
    {
      PersonId: 300000012345003,
      PersonNumber: '100604',
      DisplayName: 'Tanaka, Kenji',
      WorkEmail: 'k.tanaka@demo-enterprise.example',
    },
    {
      PersonId: 300000012345004,
      PersonNumber: '100812',
      DisplayName: 'Lindqvist, Sofia',
      WorkEmail: 's.lindqvist@demo-enterprise.example',
    },
  ],
  '/hcmRestApi/resources/latest/publicWorkers': [
    {
      PersonNumber: '100482',
      DisplayName: 'Childress, Marcus',
      DepartmentName: 'Global Supply Chain',
      LocationName: 'Atlanta HQ',
      WorkEmail: 'm.childress@demo-enterprise.example',
    },
    {
      PersonNumber: '100519',
      DisplayName: 'Vasquez, Elena',
      DepartmentName: 'Procurement Operations',
      LocationName: 'Austin Hub',
      WorkEmail: 'e.vasquez@demo-enterprise.example',
    },
    {
      PersonNumber: '100604',
      DisplayName: 'Tanaka, Kenji',
      DepartmentName: 'Warehouse & Logistics',
      LocationName: 'Seattle DC',
      WorkEmail: 'k.tanaka@demo-enterprise.example',
    },
  ],
  '/hcmRestApi/resources/latest/userAccounts': [
    {
      UserId: 'USR-DEMO-101',
      Username: 'M.CHILDRESS',
      PersonNumber: '100482',
      SuspendedFlag: false,
    },
    {
      UserId: 'USR-DEMO-102',
      Username: 'E.VASQUEZ',
      PersonNumber: '100519',
      SuspendedFlag: false,
    },
    {
      UserId: 'USR-DEMO-104',
      Username: 'R.HOLLOWAY',
      PersonNumber: '100231',
      SuspendedFlag: true,
    },
  ],
};

export function buildDemoOracleRestPayload(
  entry: OracleRestCatalogEntry,
  options?: { limit?: number; offset?: number }
): Record<string, unknown> {
  if (entry.resourcePath.endsWith('/describe')) {
    const matching = ORACLE_REST_CATALOG.filter(
      (item) =>
        item.domain === entry.domain && !item.resourcePath.endsWith('/describe')
    );
    const resources: Record<string, { links: Array<{ rel: string; href: string }> }> =
      {};
    for (const item of matching) {
      const resourceKey = item.resourcePath.split('/').pop() ?? item.id;
      resources[resourceKey] = {
        links: [
          {
            rel: 'describe',
            href: `https://demo-sandbox.invalid${item.resourcePath}/describe`,
          },
        ],
      };
    }
    return {
      Resources: resources,
      _demoNotice:
        'Synthetic Demo Mode describe metadata — not fetched from a live Oracle Fusion tenant.',
    };
  }

  const allItems = DEMO_ITEMS_BY_PATH[entry.resourcePath] ?? [];
  const limit = Math.max(1, Math.min(100, options?.limit ?? entry.defaultLimit));
  const offset = Math.max(0, options?.offset ?? 0);
  const sliced = allItems.slice(offset, offset + limit);

  return {
    items: sliced,
    count: sliced.length,
    hasMore: offset + sliced.length < allItems.length,
    limit,
    offset,
    totalResults: allItems.length,
    _demoNotice:
      'Synthetic Demo Mode fixture payload — not fetched from a live Oracle Fusion tenant.',
  };
}
