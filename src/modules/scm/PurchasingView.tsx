import React, { useMemo, useState } from 'react';
import { Search, ShoppingCart } from 'lucide-react';
import {
  filterPurchaseOrders,
  formatCurrency,
  getDemoPurchaseOrders,
} from '../../services/scmService';
import { PurchaseOrder } from '../../types';
import { EmptyIntegrationState } from '../../components/ui/EmptyIntegrationState';
import { MetricCard } from '../../components/ui/MetricCard';
import { Modal } from '../../components/ui/Modal';
import { StatusTag } from '../../components/ui/StatusTag';

export const PurchasingView: React.FC = () => {
  const [orders] = useState<PurchaseOrder[]>(() => getDemoPurchaseOrders());
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedPo, setSelectedPo] = useState<PurchaseOrder | null>(null);

  const filtered = useMemo(
    () => filterPurchaseOrders(orders, searchQuery, statusFilter),
    [orders, searchQuery, statusFilter]
  );

  const openPoCount = orders.filter((o) => o.status === 'Open').length;
  const pendingApprovalCount = orders.filter(
    (o) => o.status === 'Pending Approval' || o.status === 'Requires Reapproval'
  ).length;
  const totalCommitment = orders.reduce((acc, o) => acc + o.totalAmount, 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Open Purchase Orders"
          value={openPoCount}
          sublabel="Approved & open for receiving"
          accentTone="emerald"
        />
        <MetricCard
          label="Pending / Reapproval"
          value={pendingApprovalCount}
          sublabel="Awaiting BPM workflow action"
          accentTone="amber"
        />
        <MetricCard
          label="Sample PO Commitment"
          value={formatCurrency(totalCommitment)}
          sublabel="Mixed USD / EUR demo totals"
          accentTone="blue"
        />
        <MetricCard
          label="Avg Lines per PO"
          value={(
            orders.reduce((s, o) => s + o.lineCount, 0) / orders.length
          ).toFixed(1)}
          sublabel="Demo procurement sample"
        />
      </div>

      <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800/90 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search PO number, supplier, or buyer..."
                className="w-full h-8 pl-8 pr-3 text-xs rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/70"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter Purchase Orders by Status"
              className="h-8 px-2.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200"
            >
              <option value="all">Status: All</option>
              <option value="Open">Open</option>
              <option value="Pending Approval">Pending Approval</option>
              <option value="Requires Reapproval">Requires Reapproval</option>
              <option value="Closed for Receiving">Closed for Receiving</option>
            </select>
          </div>

          <span className="text-xs text-slate-500 dark:text-slate-400">
            Showing {filtered.length} of {orders.length} Demo POs
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B1221] text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pl-4 pr-3">PO Number</th>
                <th className="py-2.5 px-3">Supplier</th>
                <th className="py-2.5 px-3">Buyer / BU</th>
                <th className="py-2.5 px-3 text-right">Amount</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Approval</th>
                <th className="py-2.5 pl-3 pr-4 text-right">Promised Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No purchase orders match your filter criteria.
                  </td>
                </tr>
              ) : (
                filtered.map((po) => (
                  <tr
                    key={po.id}
                    onClick={() => setSelectedPo(po)}
                    className="h-11 hover:bg-slate-50 dark:hover:bg-[#131F38]/70 cursor-pointer transition-colors"
                  >
                    <td className="py-2 pl-4 pr-3 font-mono font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">
                      {po.poNumber}
                    </td>
                    <td className="py-2 px-3 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {po.supplierName}
                    </td>
                    <td className="py-2 px-3">
                      <div className="text-slate-800 dark:text-slate-200">{po.buyerName}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {po.businessUnit}
                      </div>
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                      {formatCurrency(po.totalAmount, po.currency)}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {po.status === 'Open' ? (
                        <StatusTag label="Open" tone="success" icon="check" />
                      ) : po.status === 'Closed for Receiving' ? (
                        <StatusTag label="Closed for Receiving" tone="neutral" icon="info" />
                      ) : (
                        <StatusTag label={po.status} tone="warning" icon="warn" />
                      )}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {po.approvalState}
                    </td>
                    <td className="py-2 pl-3 pr-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {po.promisedDate}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <EmptyIntegrationState
        moduleName="SCM Purchasing"
        endpointPath="GET /fscmRestApi/resources/11.13.18.05/purchaseOrders"
        description="Connect Oracle Fusion Procurement to inspect live PO approval queues, buyer assignments, and open receipt accruals."
      />

      <Modal
        open={Boolean(selectedPo)}
        onClose={() => setSelectedPo(null)}
        title={selectedPo ? `${selectedPo.poNumber} — Purchase Order Summary` : ''}
        subtitle="Demo Purchasing Record"
        maxWidthClass="max-w-lg"
        footer={
          <button
            type="button"
            onClick={() => setSelectedPo(null)}
            className="px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white"
          >
            Close
          </button>
        }
      >
        {selectedPo && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
              <ShoppingCart className="w-4 h-4 text-blue-500" />
              <span>{selectedPo.supplierName}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-slate-500">Business Unit</div>
                <div className="mt-0.5 font-medium">{selectedPo.businessUnit}</div>
              </div>
              <div>
                <div className="text-slate-500">Buyer</div>
                <div className="mt-0.5 font-medium">{selectedPo.buyerName}</div>
              </div>
              <div>
                <div className="text-slate-500">Line Count</div>
                <div className="mt-0.5 font-mono tabular-nums">{selectedPo.lineCount} lines</div>
              </div>
              <div>
                <div className="text-slate-500">Total Amount</div>
                <div className="mt-0.5 font-mono tabular-nums font-semibold">
                  {formatCurrency(selectedPo.totalAmount, selectedPo.currency)}
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
