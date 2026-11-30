import React, { useMemo } from 'react';
import { DEMO_HCM_USERS } from '../../data/mockData';
import { useApp } from '../../context/AppContext';
import { EmptyIntegrationState } from '../../components/ui/EmptyIntegrationState';
import {
  HcmAccountDistributionChart,
  HorizontalBarChart,
} from '../../components/ui/EnterpriseCharts';
import { MetricCard } from '../../components/ui/MetricCard';

export const WorkforceAnalyticsView: React.FC = () => {
  const { navigate } = useApp();

  const deptRows = useMemo(() => {
    const counts = new Map<string, number>();
    DEMO_HCM_USERS.forEach((u) => {
      counts.set(u.department, (counts.get(u.department) ?? 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([label, value]) => ({
        label,
        value,
        formattedValue: `${value} user${value === 1 ? '' : 's'}`,
      }))
      .sort((a, b) => b.value - a.value);
  }, []);

  const totalRoles = DEMO_HCM_USERS.reduce((sum, u) => sum + u.roleCount, 0);
  const avgRoles = (totalRoles / DEMO_HCM_USERS.length).toFixed(1);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Sample Worker Directory"
          value={DEMO_HCM_USERS.length}
          sublabel="Across 12 departments"
        />
        <MetricCard
          label="Active Assignments"
          value={DEMO_HCM_USERS.filter((u) => u.accountStatus === 'Active').length}
          sublabel="Eligible for SSO & Fusion access"
          accentTone="emerald"
        />
        <MetricCard
          label="Inactive / Suspended"
          value={DEMO_HCM_USERS.filter((u) => u.accountStatus !== 'Active').length}
          sublabel="Protected by unlock blocklist"
          accentTone="amber"
          onClick={() => navigate('hcm-users-active-locked')}
        />
        <MetricCard
          label="Avg Security Roles / User"
          value={avgRoles}
          sublabel="Sample RBAC footprint"
          accentTone="blue"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
              Department Footprint (Sample Dataset)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Distribution of sample HCM user accounts by organization · Demo Data
            </p>
          </div>
          <HorizontalBarChart rows={deptRows} />
        </div>

        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
              Account Access & Lock Breakdown
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Security posture across active and inactive worker accounts · Demo Data
            </p>
          </div>
          <HcmAccountDistributionChart
            items={[
              {
                label: 'Active Unlocked',
                count: DEMO_HCM_USERS.filter(
                  (u) => u.accountStatus === 'Active' && u.locked === false
                ).length,
                color: '#10B981',
              },
              {
                label: 'Active Locked (Eligible for Review)',
                count: DEMO_HCM_USERS.filter(
                  (u) => u.accountStatus === 'Active' && u.locked === true
                ).length,
                color: '#3B82F6',
              },
              {
                label: 'Inactive / Suspended',
                count: DEMO_HCM_USERS.filter((u) => u.accountStatus !== 'Active')
                  .length,
                color: '#F59E0B',
              },
            ]}
          />
        </div>
      </div>

      <EmptyIntegrationState
        moduleName="HCM Workforce Analytics"
        endpointPath="GET /hcmRestApi/resources/11.13.18.05/workers?expand=workRelationships.assignments"
        description="Connect an Oracle Fusion Cloud environment via OAuth 2.0 Authorization Code + PKCE to hydrate live worker headcount, assignment statuses, and HCM Extract metrics."
      />
    </div>
  );
};
