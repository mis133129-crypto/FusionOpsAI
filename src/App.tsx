import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { AppShell } from './components/layout/AppShell';
import { AiAssistantView } from './modules/assistant/AiAssistantView';
import { AutomationView } from './modules/automation/AutomationView';
import { ConnectionsView } from './modules/connections/ConnectionsView';
import { DashboardView } from './modules/dashboard/DashboardView';
import { OracleRestExplorerView } from './modules/explorer/OracleRestExplorerView';
import { ActiveLockedUsersView } from './modules/hcm/ActiveLockedUsersView';
import { WorkforceAnalyticsView } from './modules/hcm/WorkforceAnalyticsView';
import { ActivityLogsView } from './modules/logs/ActivityLogsView';
import { ReportsView } from './modules/reports/ReportsView';
import { InventoryManagementView } from './modules/scm/InventoryManagementView';
import { OrderManagementView } from './modules/scm/OrderManagementView';
import { PurchasingView } from './modules/scm/PurchasingView';
import { SupplyChainAnalyticsView } from './modules/scm/SupplyChainAnalyticsView';
import { SettingsView } from './modules/settings/SettingsView';

const ActiveRouteView: React.FC = () => {
  const { activeRoute } = useApp();

  switch (activeRoute) {
    case 'dashboard':
      return <DashboardView />;
    case 'scm-inventory':
      return <InventoryManagementView />;
    case 'scm-purchasing':
      return <PurchasingView />;
    case 'scm-orders':
      return <OrderManagementView />;
    case 'scm-analytics':
      return <SupplyChainAnalyticsView />;
    case 'hcm-users-active-locked':
      return <ActiveLockedUsersView />;
    case 'hcm-workforce-analytics':
      return <WorkforceAnalyticsView />;
    case 'automation':
      return <AutomationView />;
    case 'ai-assistant':
      return <AiAssistantView />;
    case 'reports':
      return <ReportsView />;
    case 'rest-explorer':
      return <OracleRestExplorerView />;
    case 'connections':
      return <ConnectionsView />;
    case 'activity-logs':
      return <ActivityLogsView />;
    case 'settings':
      return <SettingsView />;
    default:
      return <DashboardView />;
  }
};

export default function App() {
  return (
    <AppProvider>
      <AppShell>
        <ActiveRouteView />
      </AppShell>
    </AppProvider>
  );
}
