import React, { useMemo, useState } from 'react';
import { Package, Search } from 'lucide-react';
import {
  filterInventoryItems,
  formatCurrency,
  getDemoInventoryItems,
} from '../../services/scmService';
import { InventoryItem } from '../../types';
import { EmptyIntegrationState } from '../../components/ui/EmptyIntegrationState';
import { MetricCard } from '../../components/ui/MetricCard';
import { Modal } from '../../components/ui/Modal';
import { StatusTag } from '../../components/ui/StatusTag';

export const InventoryManagementView: React.FC = () => {
  const [items] = useState<InventoryItem[]>(() => getDemoInventoryItems());
  const [searchQuery, setSearchQuery] = useState('');
  const [orgFilter, setOrgFilter] = useState('all');
  const [healthFilter, setHealthFilter] = useState('all');
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);
  const [showIntegrationPreview, setShowIntegrationPreview] = useState(false);

  const organizations = useMemo(
    () => Array.from(new Set(items.map((i) => i.organizationCode))),
    [items]
  );

  const filtered = useMemo(
    () => filterInventoryItems(items, searchQuery, orgFilter, healthFilter),
    [items, searchQuery, orgFilter, healthFilter]
  );

  const totalOnHandValue = useMemo(
    () => items.reduce((sum, i) => sum + i.onHandQty * i.unitCostUsd, 0),
    [items]
  );

  const lowStockCount = items.filter((i) => i.stockHealth === 'Low Stock').length;
  const pendingPutawayCount = items.filter(
    (i) => i.stockHealth === 'Pending Putaway'
  ).length;

  return (
    <div className="space-y-5">
      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Sample On-Hand Valuation"
          value={formatCurrency(totalOnHandValue)}
          sublabel={`${items.length} tracked SKU locations`}
          accentTone="blue"
        />
        <MetricCard
          label="Inventory Organizations"
          value={organizations.length}
          sublabel="US_EAST_DC · US_WEST_DC · DE_MUN_MFG"
        />
        <MetricCard
          label="Low Stock Alerts"
          value={lowStockCount}
          sublabel="Available qty below safety buffer"
          accentTone="rose"
        />
        <MetricCard
          label="Pending Putaway"
          value={pendingPutawayCount}
          sublabel="Staged in RECEIVING_DOCK"
          accentTone="amber"
        />
      </div>

      {/* Filters & View Toggle */}
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800/90 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search item number or subinventory..."
                className="w-full h-8 pl-8 pr-3 text-xs rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/70"
              />
            </div>

            <select
              value={orgFilter}
              onChange={(e) => setOrgFilter(e.target.value)}
              aria-label="Filter by Inventory Organization"
              className="h-8 px-2.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200"
            >
              <option value="all">Org: All Organizations</option>
              {organizations.map((org) => (
                <option key={org} value={org}>
                  {org}
                </option>
              ))}
            </select>

            <select
              value={healthFilter}
              onChange={(e) => setHealthFilter(e.target.value)}
              aria-label="Filter by Stock Health"
              className="h-8 px-2.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200"
            >
              <option value="all">Health: All</option>
              <option value="Nominal">Nominal</option>
              <option value="Low Stock">Low Stock</option>
              <option value="Pending Putaway">Pending Putaway</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowIntegrationPreview((v) => !v)}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              {showIntegrationPreview ? 'Show Demo Balances' : 'Live Sync State'}
            </button>
          </div>
        </div>

        {showIntegrationPreview ? (
          <div className="p-6">
            <EmptyIntegrationState
              moduleName="SCM Inventory Management"
              endpointPath="GET /fscmRestApi/resources/11.13.18.05/inventoryOnhandBalances"
              description="Live on-hand balances, lot/serial reservations, and pending material interface errors will stream from Oracle Fusion Inventory Management once connected."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B1221] text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pl-4 pr-3">Item Number</th>
                  <th className="py-2.5 px-3">Description</th>
                  <th className="py-2.5 px-3">Org / Subinventory</th>
                  <th className="py-2.5 px-3 text-right">On Hand</th>
                  <th className="py-2.5 px-3 text-right">Reserved</th>
                  <th className="py-2.5 px-3 text-right">Available</th>
                  <th className="py-2.5 px-3">Health</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Last Tx</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="py-10 text-center text-slate-500 dark:text-slate-400"
                    >
                      No inventory items match the selected filters.
                    </td>
                  </tr>
                ) : (
                  filtered.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => setSelectedItem(item)}
                      className="h-11 hover:bg-slate-50 dark:hover:bg-[#131F38]/70 cursor-pointer transition-colors"
                    >
                      <td className="py-2 pl-4 pr-3 font-mono font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">
                        {item.itemNumber}
                      </td>
                      <td className="py-2 px-3 text-slate-800 dark:text-slate-200 max-w-[260px] truncate">
                        {item.description}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span className="font-mono text-slate-700 dark:text-slate-300">
                          {item.organizationCode}
                        </span>
                        <span className="text-slate-400 mx-1">/</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {item.subinventory}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {item.onHandQty.toLocaleString()} {item.uom}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {item.reservedQty.toLocaleString()}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
                        {item.availableQty.toLocaleString()}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        {item.stockHealth === 'Nominal' ? (
                          <StatusTag label="Nominal" tone="success" icon="check" />
                        ) : item.stockHealth === 'Low Stock' ? (
                          <StatusTag label="Low Stock" tone="danger" icon="warn" />
                        ) : (
                          <StatusTag label="Pending Putaway" tone="warning" icon="info" />
                        )}
                      </td>
                      <td className="py-2 pl-3 pr-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {item.lastTransactionDate}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!showIntegrationPreview && (
        <EmptyIntegrationState
          moduleName="SCM Inventory Management"
          endpointPath="GET /fscmRestApi/resources/11.13.18.05/inventoryOnhandBalances"
          description="Displaying Demo Data. Attach a Fusion Cloud connection and local Python runner to inspect real subinventory balances and stuck interface transactions."
        />
      )}

      <Modal
        open={Boolean(selectedItem)}
        onClose={() => setSelectedItem(null)}
        title={selectedItem ? `${selectedItem.itemNumber} — Item Balance` : ''}
        subtitle="Demo Inventory Record Details"
        maxWidthClass="max-w-lg"
        footer={
          <button
            type="button"
            onClick={() => setSelectedItem(null)}
            className="px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white transition-colors"
          >
            Close
          </button>
        }
      >
        {selectedItem && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
              <Package className="w-4 h-4 text-blue-500" />
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {selectedItem.description}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-slate-500 dark:text-slate-400">Organization</div>
                <div className="mt-0.5 font-mono font-medium">
                  {selectedItem.organizationCode}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Subinventory / Locator</div>
                <div className="mt-0.5 font-mono font-medium">
                  {selectedItem.subinventory} · {selectedItem.locator}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Unit Cost</div>
                <div className="mt-0.5 font-mono tabular-nums font-medium">
                  {formatCurrency(selectedItem.unitCostUsd)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Extended Value</div>
                <div className="mt-0.5 font-mono tabular-nums font-medium">
                  {formatCurrency(selectedItem.onHandQty * selectedItem.unitCostUsd)}
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
