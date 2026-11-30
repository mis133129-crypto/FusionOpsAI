import React, { useMemo, useState } from 'react';
import { Search, Truck } from 'lucide-react';
import {
  filterSalesOrders,
  formatCurrency,
  getDemoSalesOrders,
} from '../../services/scmService';
import { SalesOrder } from '../../types';
import { EmptyIntegrationState } from '../../components/ui/EmptyIntegrationState';
import { MetricCard } from '../../components/ui/MetricCard';
import { Modal } from '../../components/ui/Modal';
import { StatusTag } from '../../components/ui/StatusTag';

export const OrderManagementView: React.FC = () => {
  const [orders] = useState<SalesOrder[]>(() => getDemoSalesOrders());
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedOrder, setSelectedOrder] = useState<SalesOrder | null>(null);

  const filtered = useMemo(
    () => filterSalesOrders(orders, searchQuery, statusFilter),
    [orders, searchQuery, statusFilter]
  );

  const backorderedCount = orders.filter(
    (o) => o.fulfillmentStatus === 'Backordered'
  ).length;
  const holdsCount = orders.filter((o) => o.holdApplied).length;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Open Sales Orders"
          value={orders.length}
          sublabel="Active fulfillment sample"
          accentTone="blue"
        />
        <MetricCard
          label="Backordered Orders"
          value={backorderedCount}
          sublabel="Supply allocation required"
          accentTone="rose"
        />
        <MetricCard
          label="Orders on Hold"
          value={holdsCount}
          sublabel="Credit or shipping hold active"
          accentTone="amber"
        />
        <MetricCard
          label="Sample Fulfillment Rate"
          value="94.2%"
          sublabel="Rolling 30-day demo baseline"
          accentTone="emerald"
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
                placeholder="Search order number or customer..."
                className="w-full h-8 pl-8 pr-3 text-xs rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/70"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter Sales Orders by Fulfillment Status"
              className="h-8 px-2.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200"
            >
              <option value="all">Fulfillment: All</option>
              <option value="Awaiting Shipping">Awaiting Shipping</option>
              <option value="Backordered">Backordered</option>
              <option value="Partially Shipped">Partially Shipped</option>
              <option value="Scheduled">Scheduled</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B1221] text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pl-4 pr-3">Order Number</th>
                <th className="py-2.5 px-3">Customer</th>
                <th className="py-2.5 px-3">Order Type</th>
                <th className="py-2.5 px-3 text-right">Amount</th>
                <th className="py-2.5 px-3">Fulfillment Status</th>
                <th className="py-2.5 px-3">Holds</th>
                <th className="py-2.5 pl-3 pr-4 text-right">Req. Ship Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No sales orders match your filter criteria.
                  </td>
                </tr>
              ) : (
                filtered.map((so) => (
                  <tr
                    key={so.id}
                    onClick={() => setSelectedOrder(so)}
                    className="h-11 hover:bg-slate-50 dark:hover:bg-[#131F38]/70 cursor-pointer transition-colors"
                  >
                    <td className="py-2 pl-4 pr-3 font-mono font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">
                      {so.orderNumber}
                    </td>
                    <td className="py-2 px-3 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {so.customerName}
                    </td>
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {so.orderType}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                      {formatCurrency(so.totalAmount, so.currency)}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {so.fulfillmentStatus === 'Backordered' ? (
                        <StatusTag label="Backordered" tone="danger" icon="warn" />
                      ) : so.fulfillmentStatus === 'Awaiting Shipping' ? (
                        <StatusTag label="Awaiting Shipping" tone="info" icon="info" />
                      ) : so.fulfillmentStatus === 'Partially Shipped' ? (
                        <StatusTag label="Partially Shipped" tone="warning" icon="info" />
                      ) : (
                        <StatusTag label="Scheduled" tone="success" icon="check" />
                      )}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {so.holdApplied ? (
                        <StatusTag label="Hold Applied" tone="warning" icon="lock" />
                      ) : (
                        <span className="text-slate-400">None</span>
                      )}
                    </td>
                    <td className="py-2 pl-3 pr-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {so.requestedShipDate}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <EmptyIntegrationState
        moduleName="SCM Order Management"
        endpointPath="GET /fscmRestApi/resources/11.13.18.05/salesOrdersForOrderHub"
        description="Connect Oracle Fusion Order Management to inspect live fulfillment orchestration lines, hold codes, and Global Order Promising (GOP) schedules."
      />

      <Modal
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        title={selectedOrder ? `${selectedOrder.orderNumber} — Sales Order Overview` : ''}
        subtitle="Demo Order Management Record"
        maxWidthClass="max-w-lg"
        footer={
          <button
            type="button"
            onClick={() => setSelectedOrder(null)}
            className="px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white"
          >
            Close
          </button>
        }
      >
        {selectedOrder && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
              <Truck className="w-4 h-4 text-blue-500" />
              <span>{selectedOrder.customerName}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-slate-500">Business Unit</div>
                <div className="mt-0.5 font-medium">{selectedOrder.businessUnit}</div>
              </div>
              <div>
                <div className="text-slate-500">Order Type</div>
                <div className="mt-0.5 font-medium">{selectedOrder.orderType}</div>
              </div>
              <div>
                <div className="text-slate-500">Fulfillment Lines</div>
                <div className="mt-0.5 font-mono tabular-nums">{selectedOrder.lineCount} lines</div>
              </div>
              <div>
                <div className="text-slate-500">Order Total</div>
                <div className="mt-0.5 font-mono tabular-nums font-semibold">
                  {formatCurrency(selectedOrder.totalAmount, selectedOrder.currency)}
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
