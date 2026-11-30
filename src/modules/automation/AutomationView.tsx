import React, { useState } from 'react';
import { Play, ShieldAlert, Workflow } from 'lucide-react';
import { DEMO_AUTOMATION_WORKFLOWS } from '../../data/mockData';
import { useApp } from '../../context/AppContext';
import { buildNotConfiguredResponse } from '../../services/backendBridge';
import { AutomationWorkflow } from '../../types';
import { Modal } from '../../components/ui/Modal';
import { StatusTag } from '../../components/ui/StatusTag';

export const AutomationView: React.FC = () => {
  const { addActivityLog } = useApp();
  const [moduleFilter, setModuleFilter] = useState<'all' | 'HCM' | 'SCM' | 'Platform'>('all');
  const [selectedWorkflow, setSelectedWorkflow] = useState<AutomationWorkflow | null>(null);
  const [executionNotice, setExecutionNotice] = useState<string | null>(null);

  const workflows = DEMO_AUTOMATION_WORKFLOWS.filter(
    (w) => moduleFilter === 'all' || w.module === moduleFilter
  );

  const handleInspect = (wf: AutomationWorkflow) => {
    setExecutionNotice(null);
    setSelectedWorkflow(wf);
  };

  const handleAttemptRun = (wf: AutomationWorkflow) => {
    const res = buildNotConfiguredResponse(
      wf.name,
      wf.engine === 'Playwright Browser Automation'
        ? 'the local Python Playwright automation runner'
        : 'the local Python REST worker service'
    );
    setExecutionNotice(res.message);
    addActivityLog('Automation', `Run Blocked: ${wf.name}`, 'Blocked', res.message);
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <StatusTag label="Playbook Templates · Demo Mode" tone="info" icon="info" />
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Local Python & Playwright runner required for live execution
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Review approved automation sequences before binding them to an Oracle Fusion
            environment.
          </p>
        </div>

        <div className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800 shrink-0">
          {(['all', 'HCM', 'SCM', 'Platform'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setModuleFilter(tab)}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                moduleFilter === tab
                  ? 'bg-white dark:bg-[#162238] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab === 'all' ? 'All Playbooks' : tab}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {workflows.map((wf) => (
          <div
            key={wf.id}
            className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-5 flex flex-col justify-between space-y-4"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Workflow className="w-4 h-4 text-blue-500 shrink-0" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
                    {wf.name}
                  </h3>
                </div>
                <StatusTag
                  label={wf.safetyMode}
                  tone={wf.safetyMode === 'Requires Confirmation' ? 'warning' : 'neutral'}
                  icon={wf.safetyMode === 'Requires Confirmation' ? 'warn' : 'check'}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>{wf.module}</span>
                <span aria-hidden="true">·</span>
                <span>{wf.engine}</span>
                <span aria-hidden="true">·</span>
                <span>{wf.schedule}</span>
              </div>

              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {wf.description}
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-3">
              <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                {wf.readiness}
              </span>
              <button
                type="button"
                onClick={() => handleInspect(wf)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5 text-blue-500" />
                <span>Inspect Pipeline</span>
              </button>
            </div>
          </div>
        ))}
      </div>

      <Modal
        open={Boolean(selectedWorkflow)}
        onClose={() => setSelectedWorkflow(null)}
        title={selectedWorkflow?.name ?? ''}
        subtitle={
          selectedWorkflow
            ? `${selectedWorkflow.module} · ${selectedWorkflow.engine}`
            : undefined
        }
        footer={
          <>
            <button
              type="button"
              onClick={() => setSelectedWorkflow(null)}
              className="px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Close
            </button>
            {selectedWorkflow && (
              <button
                type="button"
                onClick={() => handleAttemptRun(selectedWorkflow)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Run Playbook</span>
              </button>
            )}
          </>
        }
      >
        {selectedWorkflow && (
          <div className="space-y-4 text-xs">
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              {selectedWorkflow.description}
            </p>

            <div className="space-y-2">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                Execution Steps
              </div>
              <ol className="space-y-2">
                {selectedWorkflow.steps.map((step, i) => (
                  <li
                    key={step}
                    className="flex items-start gap-2.5 p-2.5 rounded-md bg-slate-50 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800"
                  >
                    <span className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                      0{i + 1}.
                    </span>
                    <span className="text-slate-700 dark:text-slate-300">{step}</span>
                  </li>
                ))}
              </ol>
            </div>

            {executionNotice && (
              <div className="p-3.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold">Local Runner Not Configured</div>
                  <p>{executionNotice}</p>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
