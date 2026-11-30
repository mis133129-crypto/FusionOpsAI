import React from 'react';
import { Link2, Terminal } from 'lucide-react';
import { useApp } from '../../context/AppContext';

interface EmptyIntegrationStateProps {
  moduleName: string;
  endpointPath: string;
  description: string;
}

export const EmptyIntegrationState: React.FC<EmptyIntegrationStateProps> = ({
  moduleName,
  endpointPath,
  description,
}) => {
  const { navigate } = useApp();

  return (
    <div className="bg-white dark:bg-[#0F172A] border border-dashed border-slate-300 dark:border-slate-700/90 rounded-lg p-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Terminal className="w-3.5 h-3.5 text-blue-500 shrink-0" />
            <span>Live Integration Architecture · {moduleName}</span>
          </div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
            Oracle Fusion Cloud REST Endpoint Not Connected
          </h3>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {description}
          </p>
          <div className="pt-1">
            <code className="inline-block px-2 py-1 text-[11px] font-mono rounded bg-slate-100 dark:bg-[#09101E] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800">
              {endpointPath}
            </code>
          </div>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => navigate('connections')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Configure Connection</span>
          </button>
        </div>
      </div>
    </div>
  );
};
