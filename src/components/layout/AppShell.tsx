import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Sidebar } from './Sidebar';
import { TopHeader } from './TopHeader';

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { persistenceError, clearPersistenceError } = useApp();

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#070D19] text-slate-900 dark:text-slate-100">
      <Sidebar />
      <div className="flex-1 min-w-0 flex flex-col">
        <TopHeader />
        <main className="flex-1 p-5 lg:p-6 max-w-[1680px] w-full mx-auto space-y-4">
          {persistenceError && (
            <div
              role="alert"
              className="flex items-start justify-between gap-3 px-4 py-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-200 text-xs"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Local Persistence Error: </span>
                  <span>{persistenceError}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={clearPersistenceError}
                aria-label="Dismiss persistence error"
                className="p-0.5 rounded hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
};
