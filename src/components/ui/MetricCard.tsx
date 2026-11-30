import React from 'react';

interface MetricCardProps {
  label: string;
  value: string | number;
  sublabel: string;
  sourceNote?: string;
  onClick?: () => void;
  accentTone?: 'default' | 'blue' | 'amber' | 'emerald' | 'rose';
}

const ACCENT_VALUE_MAP = {
  default: 'text-slate-900 dark:text-slate-100',
  blue: 'text-blue-600 dark:text-blue-400',
  amber: 'text-amber-600 dark:text-amber-400',
  emerald: 'text-emerald-600 dark:text-emerald-400',
  rose: 'text-rose-600 dark:text-rose-400',
};

export const MetricCard: React.FC<MetricCardProps> = ({
  label,
  value,
  sublabel,
  sourceNote = 'Demo Data',
  onClick,
  accentTone = 'default',
}) => {
  const baseClass =
    'bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-4 text-left transition-colors duration-150';
  const interactiveClass = onClick
    ? 'hover:border-blue-500/50 dark:hover:border-blue-500/40 hover:bg-slate-50/70 dark:hover:bg-[#131F38] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500'
    : '';

  const content = (
    <>
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-400 truncate">
          {label}
        </span>
        <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
          {sourceNote}
        </span>
      </div>
      <div
        className={`text-2xl font-semibold tracking-tight font-display tabular-nums ${ACCENT_VALUE_MAP[accentTone]}`}
      >
        {value}
      </div>
      <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
        {sublabel}
      </div>
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`${baseClass} ${interactiveClass} w-full`}>
        {content}
      </button>
    );
  }

  return <div className={baseClass}>{content}</div>;
};
