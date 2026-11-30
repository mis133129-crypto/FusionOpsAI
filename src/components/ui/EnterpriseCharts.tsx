import React, { useState } from 'react';

interface WeeklyPoint {
  day: string;
  inventoryTx: number;
  purchaseOrders: number;
}

export const ScmVolumeChart: React.FC<{ data: WeeklyPoint[] }> = ({ data }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxTx = Math.max(...data.map((d) => d.inventoryTx), 1);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-blue-500 inline-block" />
            Inventory Transactions
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
            Purchase Orders
          </span>
        </div>
        <span className="tabular-nums">7-Day Sample Window</span>
      </div>

      <div className="relative h-48 pt-6 pb-6 px-2">
        <div className="h-full flex items-end justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-1">
          {data.map((item, idx) => {
            const invHeightPct = Math.max(8, Math.round((item.inventoryTx / maxTx) * 100));
            const poHeightPct = Math.max(
              6,
              Math.round(((item.purchaseOrders * 4) / maxTx) * 100)
            );
            const isHovered = hoveredIdx === idx;

            return (
              <div
                key={item.day}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="relative flex-1 h-full flex flex-col justify-end items-center group"
              >
                {isHovered && (
                  <div className="absolute -top-6 z-10 px-2 py-1 rounded bg-slate-900 dark:bg-slate-800 text-white text-[11px] font-mono tabular-nums whitespace-nowrap shadow-md border border-slate-700">
                    {item.day}: {item.inventoryTx} Tx · {item.purchaseOrders} PO
                  </div>
                )}
                <div className="w-full max-w-[44px] h-full flex items-end justify-center gap-1">
                  <div
                    style={{ height: `${invHeightPct}%` }}
                    className={`w-1/2 rounded-t transition-opacity duration-150 ${
                      isHovered ? 'bg-blue-400' : 'bg-blue-600/85 dark:bg-blue-500/85'
                    }`}
                  />
                  <div
                    style={{ height: `${poHeightPct}%` }}
                    className={`w-1/2 rounded-t transition-opacity duration-150 ${
                      isHovered ? 'bg-emerald-400' : 'bg-emerald-600/80 dark:bg-emerald-500/80'
                    }`}
                  />
                </div>
                <span className="absolute -bottom-5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {item.day}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

interface BreakdownItem {
  label: string;
  count: number;
  color: string;
}

export const HcmAccountDistributionChart: React.FC<{ items: BreakdownItem[] }> = ({
  items,
}) => {
  const total = items.reduce((acc, item) => acc + item.count, 0) || 1;

  return (
    <div className="space-y-4">
      <div className="h-3.5 w-full rounded overflow-hidden flex bg-slate-100 dark:bg-slate-800">
        {items.map((item) => {
          const widthPct = (item.count / total) * 100;
          return (
            <div
              key={item.label}
              style={{ width: `${widthPct}%`, backgroundColor: item.color }}
              title={`${item.label}: ${item.count}`}
              className="h-full transition-all duration-150"
            />
          );
        })}
      </div>

      <div className="space-y-2.5">
        {items.map((item) => {
          const pct = Math.round((item.count / total) * 100);
          return (
            <div
              key={item.label}
              className="flex items-center justify-between text-xs py-1 border-b border-slate-100 dark:border-slate-800/70 last:border-0"
            >
              <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: item.color }}
                />
                <span>{item.label}</span>
              </div>
              <div className="flex items-center gap-3 font-mono tabular-nums">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {item.count}
                </span>
                <span className="text-slate-500 dark:text-slate-400 w-9 text-right">
                  {pct}%
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const HorizontalBarChart: React.FC<{
  rows: { label: string; value: number; formattedValue: string }[];
  barColorClass?: string;
}> = ({ rows, barColorClass = 'bg-blue-600 dark:bg-blue-500' }) => {
  const max = Math.max(...rows.map((r) => r.value), 1);

  return (
    <div className="space-y-3">
      {rows.map((row) => {
        const pct = Math.max(4, Math.round((row.value / max) * 100));
        return (
          <div key={row.label} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-700 dark:text-slate-300 font-medium truncate pr-2">
                {row.label}
              </span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                {row.formattedValue}
              </span>
            </div>
            <div className="h-2 w-full rounded bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                style={{ width: `${pct}%` }}
                className={`h-full rounded ${barColorClass}`}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};
