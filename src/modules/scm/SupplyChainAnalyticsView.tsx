import React from 'react';
import { DASHBOARD_CHARTS } from '../../data/mockData';
import { formatCurrency } from '../../services/scmService';
import { EmptyIntegrationState } from '../../components/ui/EmptyIntegrationState';
import {
  HorizontalBarChart,
  ScmVolumeChart,
} from '../../components/ui/EnterpriseCharts';
import { MetricCard } from '../../components/ui/MetricCard';

export const SupplyChainAnalyticsView: React.FC = () => {
  const spendRows = DASHBOARD_CHARTS.scmSpendByCategory.map((item) => ({
    label: item.category,
    value: item.amountUsd,
    formattedValue: formatCurrency(item.amountUsd),
  }));

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Inventory Turnover Ratio"
          value="6.4x"
          sublabel="Annualized sample velocity"
          accentTone="blue"
        />
        <MetricCard
          label="On-Time In-Full (OTIF)"
          value="94.2%"
          sublabel="Rolling 30-day demo target"
          accentTone="emerald"
        />
        <MetricCard
          label="PO Cycle Time (Avg)"
          value="2.8 days"
          sublabel="Requisition to PO approval"
        />
        <MetricCard
          label="Interface Error Rate"
          value="0.41%"
          sublabel="Staged transaction exceptions"
          accentTone="amber"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
              Weekly Material & Procurement Cadence
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Daily inventory movements vs. Purchase Order issuances · Demo Data
            </p>
          </div>
          <ScmVolumeChart data={DASHBOARD_CHARTS.scmWeeklyVolume} />
        </div>

        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
              Procurement Spend by Category
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sample committed PO value distribution · Demo Data
            </p>
          </div>
          <HorizontalBarChart rows={spendRows} barColorClass="bg-emerald-600 dark:bg-emerald-500" />
        </div>
      </div>

      <EmptyIntegrationState
        moduleName="Supply Chain Analytics"
        endpointPath="POST /xmlpserver/services/ExternalReportWSSService (OTBI / BIP)"
        description="Attach an Oracle Fusion connection and local SQLite cache to aggregate cross-organization OTBI inventory, purchasing, and shipment analytics."
      />
    </div>
  );
};
