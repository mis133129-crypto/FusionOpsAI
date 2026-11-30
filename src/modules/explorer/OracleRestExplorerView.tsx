import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Globe,
  Info,
  Lock,
  Play,
  Search,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  ORACLE_REST_CATALOG,
  OracleRestCatalogEntry,
  OracleRestDomain,
  OracleRestModule,
} from '../../data/oracleRestCatalog';
import { detectTauriRuntime } from '../../services/backendBridge';
import { getOracleStatusPresentation } from '../../services/oracleConnectionService';
import {
  buildSafeRestActivityLog,
  canUseLiveRestMode,
  executeDemoOracleRestGet,
  executeLiveOracleRestGet,
  ExplorerExecutionMode,
  ExplorerQueryExecutionResult,
  filterOracleRestCatalog,
  parseOracleRestResponse,
} from '../../services/oracleRestExplorerService';
import { ReadOnlyDataViewer } from '../../components/ui/ReadOnlyDataViewer';
import { StatusTag } from '../../components/ui/StatusTag';

const MODULE_FILTERS: Array<'ALL' | OracleRestModule> = [
  'ALL',
  'SCM Inventory',
  'SCM Purchasing',
  'SCM Order Management',
  'HCM Workers',
  'Metadata',
];

export const OracleRestExplorerView: React.FC = () => {
  const {
    connections,
    oracleStatuses,
    addActivityLog,
    navigate,
  } = useApp();

  const isTauri = detectTauriRuntime();

  const [selectedProfileId, setSelectedProfileId] = useState<string>(
    () => connections[0]?.id ?? ''
  );
  const [executionMode, setExecutionMode] =
    useState<ExplorerExecutionMode>('demo');
  const [domainFilter, setDomainFilter] = useState<'ALL' | OracleRestDomain>(
    'ALL'
  );
  const [moduleFilter, setModuleFilter] = useState<'ALL' | OracleRestModule>(
    'ALL'
  );
  const [catalogSearch, setCatalogSearch] = useState('');
  const [selectedEntryId, setSelectedEntryId] = useState<string>(
    ORACLE_REST_CATALOG[0].id
  );

  const [limit, setLimit] = useState<number>(ORACLE_REST_CATALOG[0].defaultLimit);
  const [offset, setOffset] = useState<number>(0);
  const [fieldsParam, setFieldsParam] = useState<string>(
    ORACLE_REST_CATALOG[0].defaultFields ?? ''
  );
  const [queryParam, setQueryParam] = useState<string>(
    ORACLE_REST_CATALOG[0].defaultQuery ?? ''
  );
  const [onlyData, setOnlyData] = useState<boolean>(true);

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [lastResult, setLastResult] =
    useState<ExplorerQueryExecutionResult | null>(null);
  const [modeNotice, setModeNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedProfileId && connections.length > 0) {
      setSelectedProfileId(connections[0].id);
    } else if (
      selectedProfileId &&
      connections.length > 0 &&
      !connections.some((c) => c.id === selectedProfileId)
    ) {
      setSelectedProfileId(connections[0].id);
    }
  }, [connections, selectedProfileId]);

  const selectedConnection = useMemo(
    () => connections.find((c) => c.id === selectedProfileId) ?? null,
    [connections, selectedProfileId]
  );

  const selectedOAuthSummary = selectedConnection
    ? oracleStatuses[selectedConnection.id] ?? null
    : null;

  const liveEligibility = useMemo(
    () =>
      canUseLiveRestMode(isTauri, selectedConnection, selectedOAuthSummary),
    [isTauri, selectedConnection, selectedOAuthSummary]
  );

  useEffect(() => {
    if (executionMode === 'live' && !liveEligibility.allowed) {
      setExecutionMode('demo');
      setModeNotice(
        'Switched back to Demo Mode because Live Oracle OAuth authentication is not verified for the selected environment.'
      );
    }
  }, [executionMode, liveEligibility.allowed]);

  const filteredCatalog = useMemo(
    () =>
      filterOracleRestCatalog(ORACLE_REST_CATALOG, {
        domain: domainFilter,
        module: moduleFilter,
        search: catalogSearch,
      }),
    [domainFilter, moduleFilter, catalogSearch]
  );

  const selectedEntry: OracleRestCatalogEntry = useMemo(
    () =>
      ORACLE_REST_CATALOG.find((item) => item.id === selectedEntryId) ??
      ORACLE_REST_CATALOG[0],
    [selectedEntryId]
  );

  const handleSelectEntry = (entry: OracleRestCatalogEntry) => {
    setSelectedEntryId(entry.id);
    setLimit(entry.defaultLimit);
    setOffset(0);
    setFieldsParam(entry.defaultFields ?? '');
    setQueryParam(entry.defaultQuery ?? '');
    setLastResult(null);
  };

  const handleModeSwitch = (targetMode: ExplorerExecutionMode) => {
    if (targetMode === 'live') {
      if (!liveEligibility.allowed) {
        setModeNotice(liveEligibility.reason);
        return;
      }
      setModeNotice(null);
      setExecutionMode('live');
      setLastResult(null);
      return;
    }
    setModeNotice(null);
    setExecutionMode('demo');
    setLastResult(null);
  };

  const runReadOnlyQuery = async (
    targetOffset = offset,
    targetLimit = limit
  ) => {
    const requestPayload = {
      resourcePath: selectedEntry.resourcePath,
      limit: targetLimit,
      offset: targetOffset,
      onlyData,
      fields: fieldsParam.trim() || undefined,
      q: queryParam.trim() || undefined,
      metadataMode: selectedEntry.resourcePath.endsWith('/describe')
        ? ('list' as const)
        : undefined,
    };

    if (executionMode === 'demo') {
      setIsLoading(true);
      const demoOutcome = executeDemoOracleRestGet(selectedEntry, requestPayload);
      setLastResult(demoOutcome);
      setIsLoading(false);

      const parsed = demoOutcome.payloadJson
        ? parseOracleRestResponse(demoOutcome.payloadJson)
        : null;
      const safeLog = buildSafeRestActivityLog({
        module: selectedEntry.module,
        resourcePath: selectedEntry.resourcePath,
        httpMethod: 'GET',
        result: demoOutcome.ok ? 'Info' : 'Blocked',
        httpStatus: demoOutcome.httpStatus,
        durationMs: demoOutcome.durationMs,
        mode: 'demo',
        rowCount: parsed?.count,
      });
      addActivityLog(
        safeLog.module,
        safeLog.action,
        safeLog.result,
        safeLog.details
      );
      return;
    }

    if (!liveEligibility.allowed || !selectedConnection) {
      setModeNotice(liveEligibility.reason);
      return;
    }

    setIsLoading(true);
    const liveOutcome = await executeLiveOracleRestGet(
      selectedConnection.id,
      requestPayload
    );
    setLastResult(liveOutcome);
    setIsLoading(false);

    const parsed = liveOutcome.payloadJson
      ? parseOracleRestResponse(liveOutcome.payloadJson)
      : null;
    const safeLog = buildSafeRestActivityLog({
      module: selectedEntry.module,
      resourcePath: selectedEntry.resourcePath,
      httpMethod: 'GET',
      result: liveOutcome.ok
        ? 'Success'
        : liveOutcome.outcomeStatus === 'Blocked'
        ? 'Blocked'
        : 'Warning',
      httpStatus: liveOutcome.httpStatus,
      durationMs: liveOutcome.durationMs,
      mode: 'live',
      rowCount: parsed?.count,
    });
    addActivityLog(
      safeLog.module,
      safeLog.action,
      safeLog.result,
      safeLog.details
    );
  };

  const handlePageChange = (nextOffset: number, nextLimit: number) => {
    setOffset(nextOffset);
    setLimit(nextLimit);
    void runReadOnlyQuery(nextOffset, nextLimit);
  };

  const parsedCollection = useMemo(() => {
    if (!lastResult?.payloadJson) return null;
    return parseOracleRestResponse(lastResult.payloadJson);
  }, [lastResult]);

  const effectiveLifecycleStatus = selectedConnection
    ? selectedOAuthSummary?.status ??
      (selectedConnection.status === 'Mock Validated'
        ? 'Not Configured'
        : selectedConnection.status)
    : 'Disconnected';

  const statusMeta = getOracleStatusPresentation(effectiveLifecycleStatus);

  return (
    <div className="space-y-5">
      {/* Environment & Execution Mode Bar */}
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-4 space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-blue-500 shrink-0" />
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Target Environment
              </span>
            </div>

            {connections.length > 0 ? (
              <select
                value={selectedProfileId}
                onChange={(e) => setSelectedProfileId(e.target.value)}
                aria-label="Target Oracle Fusion environment"
                className="h-8 px-2.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200"
              >
                {connections.map((conn) => (
                  <option key={conn.id} value={conn.id}>
                    {conn.environmentName} ({conn.environmentType})
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                No environment profiles configured
              </span>
            )}

            <StatusTag
              label={isTauri ? statusMeta.label : 'Demo Mode (Browser)'}
              tone={isTauri ? statusMeta.tone : 'warning'}
              icon={isTauri ? statusMeta.icon : 'disconnected'}
            />

            <button
              type="button"
              onClick={() => navigate('connections')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              <span>Manage Connections</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Explicit Demo vs Live Switch */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Execution Mode:
            </span>
            <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1221] p-0.5">
              <button
                type="button"
                onClick={() => handleModeSwitch('demo')}
                className={`h-7 px-3 text-xs font-medium rounded transition-colors ${
                  executionMode === 'demo'
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Demo Mode (Mock)
              </button>
              <button
                type="button"
                onClick={() => handleModeSwitch('live')}
                aria-disabled={!liveEligibility.allowed}
                title={liveEligibility.reason}
                className={`h-7 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded transition-colors ${
                  executionMode === 'live'
                    ? 'bg-emerald-600 text-white'
                    : liveEligibility.allowed
                    ? 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    : 'text-slate-400 dark:text-slate-500 cursor-not-allowed'
                }`}
              >
                {!liveEligibility.allowed && <Lock className="w-3 h-3" />}
                <span>Live Oracle (Read-Only)</span>
              </button>
            </div>
          </div>
        </div>

        {/* Mode Banner */}
        <div
          className={`px-3.5 py-2.5 rounded-md border text-xs flex items-start gap-2.5 ${
            executionMode === 'live'
              ? 'bg-emerald-500/8 border-emerald-500/25 text-emerald-800 dark:text-emerald-300'
              : 'bg-amber-500/8 border-amber-500/25 text-amber-800 dark:text-amber-300'
          }`}
        >
          {executionMode === 'live' ? (
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <div className="space-y-0.5">
            <p className="font-medium">
              {executionMode === 'live'
                ? 'Live Read-Only Mode Active — Executing GET requests via Rust backend with Windows Credential Manager OAuth tokens.'
                : 'Demo Mode Active — Displaying synthetic Oracle-shaped sample payloads. Not connected to a live Oracle Fusion tenant.'}
            </p>
            {!liveEligibility.allowed && (
              <p className="text-[11px] opacity-90">{liveEligibility.reason}</p>
            )}
            {modeNotice && (
              <p className="text-[11px] font-medium text-rose-700 dark:text-rose-400 pt-0.5">
                {modeNotice}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Main Split Workspace: Left Catalog + Right Inspector & Viewer */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* API Catalog Pane */}
        <div className="xl:col-span-4 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800/90 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                Read-Only API Catalog
              </h2>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {filteredCatalog.length} / {ORACLE_REST_CATALOG.length}
              </span>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Search API name, path, or description..."
                aria-label="Search Oracle REST API catalog"
                className="w-full h-8 pl-8 pr-3 text-xs rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/70"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={domainFilter}
                onChange={(e) =>
                  setDomainFilter(e.target.value as 'ALL' | OracleRestDomain)
                }
                aria-label="Filter catalog by domain"
                className="h-7 px-2 text-[11px] rounded bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200"
              >
                <option value="ALL">Domain: All (SCM & HCM)</option>
                <option value="SCM">SCM</option>
                <option value="HCM">HCM</option>
              </select>

              <select
                value={moduleFilter}
                onChange={(e) =>
                  setModuleFilter(e.target.value as 'ALL' | OracleRestModule)
                }
                aria-label="Filter catalog by module"
                className="h-7 px-2 text-[11px] rounded bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 flex-1 min-w-0"
              >
                {MODULE_FILTERS.map((mod) => (
                  <option key={mod} value={mod}>
                    {mod === 'ALL' ? 'Module: All Resources' : mod}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[640px] overflow-y-auto">
            {filteredCatalog.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No catalog endpoints match your search or filter.
              </div>
            ) : (
              filteredCatalog.map((entry) => {
                const isSelected = entry.id === selectedEntry.id;
                const isVerified =
                  entry.verificationStatus === 'Verified Oracle Path';
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => handleSelectEntry(entry)}
                    className={`w-full text-left p-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
                      isSelected
                        ? 'bg-blue-600/8 dark:bg-blue-500/12 border-l-2 border-l-blue-600 dark:border-l-blue-400'
                        : 'hover:bg-slate-50 dark:hover:bg-[#131F38]/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {entry.apiName}
                      </span>
                      <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                        {entry.httpMethod}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {entry.module}
                      </span>
                      <span
                        className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                          isVerified
                            ? 'bg-blue-500/10 text-blue-700 dark:text-blue-400'
                            : 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {isVerified ? 'Verified Path' : 'Unverified Schema'}
                      </span>
                    </div>

                    <div className="mt-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {entry.resourcePath}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                      {entry.description}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Request Inspector & Data Viewer Pane */}
        <div className="xl:col-span-8 space-y-4 min-w-0">
          <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 text-[11px] font-mono font-semibold rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25">
                    GET ONLY
                  </span>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
                    {selectedEntry.apiName}
                  </h2>
                  <StatusTag
                    label={selectedEntry.verificationStatus}
                    tone={
                      selectedEntry.verificationStatus ===
                      'Verified Oracle Path'
                        ? 'info'
                        : 'warning'
                    }
                    icon={
                      selectedEntry.verificationStatus ===
                      'Verified Oracle Path'
                        ? 'check'
                        : 'warn'
                    }
                  />
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {selectedEntry.description}
                </p>
              </div>

              <button
                type="button"
                disabled={isLoading}
                onClick={() => void runReadOnlyQuery(offset, limit)}
                className="h-9 px-4 inline-flex items-center justify-center gap-2 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0 shadow-xs"
              >
                <Play className="w-3.5 h-3.5" />
                <span>
                  {executionMode === 'live'
                    ? 'Run Live GET'
                    : 'Run Demo GET'}
                </span>
              </button>
            </div>

            {/* Allowlisted Path Display */}
            <div className="px-3 py-2 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 overflow-x-auto">
              <code className="text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-nowrap">
                {selectedEntry.httpMethod} {selectedEntry.resourcePath}
              </code>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                Allowlisted Read-Only Resource
              </span>
            </div>

            {/* Verification & Sensitivity Notes */}
            <div className="space-y-2">
              <div className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                <Info className="w-3.5 h-3.5 text-blue-500 shrink-0 mt-0.5" />
                <span>
                  {selectedEntry.verificationNote} ({selectedEntry.docsReference})
                </span>
              </div>
              {selectedEntry.sensitiveDataNotice && (
                <div className="flex items-start gap-2 text-[11px] text-amber-700 dark:text-amber-400">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{selectedEntry.sensitiveDataNotice}</span>
                </div>
              )}
            </div>

            {/* Read-Only Query Controls */}
            {!selectedEntry.resourcePath.endsWith('/describe') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800/80">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Limit (1–100)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={limit}
                    onChange={(e) => {
                      const val = Math.max(
                        1,
                        Math.min(100, Number(e.target.value) || 25)
                      );
                      setLimit(val);
                    }}
                    className="w-full h-8 px-2.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Offset
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={offset}
                    onChange={(e) =>
                      setOffset(Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-full h-8 px-2.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Fields Projection (optional)
                  </label>
                  <input
                    type="text"
                    value={fieldsParam}
                    onChange={(e) => setFieldsParam(e.target.value)}
                    placeholder="e.g. PersonNumber,DisplayName"
                    className="w-full h-8 px-2.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Oracle Query Filter `q` (optional)
                  </label>
                  <input
                    type="text"
                    value={queryParam}
                    onChange={(e) => setQueryParam(e.target.value)}
                    placeholder="e.g. OrganizationCode=US_EAST_DC"
                    className="w-full h-8 px-2.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyData}
                  onChange={(e) => setOnlyData(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
                />
                <span>Include `onlyData=true` (omit HATEOAS child links)</span>
              </label>

              {lastResult && (
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    {lastResult.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
                    )}
                    HTTP {lastResult.httpStatus ?? 'N/A'} ({lastResult.outcomeStatus})
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {lastResult.durationMs}ms
                  </span>
                  <span>{lastResult.responseBytes.toLocaleString()} bytes</span>
                </div>
              )}
            </div>
          </div>

          <ReadOnlyDataViewer
            title={`${selectedEntry.apiName} — Read-Only Result`}
            parsed={parsedCollection}
            rawJson={lastResult?.payloadJson ?? null}
            recommendedColumns={selectedEntry.recommendedColumns}
            loading={isLoading}
            error={lastResult && !lastResult.ok ? lastResult.error || lastResult.message : null}
            modeLabel={executionMode === 'live' ? 'Live Oracle' : 'Demo Mode'}
            limit={limit}
            offset={offset}
            onPageChange={
              selectedEntry.supportsPagination ? handlePageChange : undefined
            }
          />
        </div>
      </div>
    </div>
  );
};
