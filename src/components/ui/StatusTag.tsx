import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Lock,
  MinusCircle,
  ShieldAlert,
  Unlock,
  WifiOff,
} from 'lucide-react';

export type SemanticTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

interface StatusTagProps {
  label: string;
  tone?: SemanticTone;
  icon?: 'check' | 'warn' | 'error' | 'info' | 'lock' | 'unlock' | 'disconnected' | 'blocked';
}

const TONE_CLASSES: Record<SemanticTone, string> = {
  success:
    'bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:bg-emerald-500/12 dark:text-emerald-400 dark:border-emerald-500/25',
  warning:
    'bg-amber-500/10 text-amber-700 border-amber-500/25 dark:bg-amber-500/12 dark:text-amber-400 dark:border-amber-500/25',
  danger:
    'bg-rose-500/10 text-rose-700 border-rose-500/25 dark:bg-rose-500/12 dark:text-rose-400 dark:border-rose-500/25',
  info:
    'bg-blue-500/10 text-blue-700 border-blue-500/25 dark:bg-blue-500/12 dark:text-blue-400 dark:border-blue-500/25',
  neutral:
    'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700',
};

export const StatusTag: React.FC<StatusTagProps> = ({
  label,
  tone = 'neutral',
  icon,
}) => {
  const renderIcon = () => {
    const cls = 'w-3.5 h-3.5 shrink-0';
    switch (icon) {
      case 'check':
        return <CheckCircle2 className={cls} aria-hidden="true" />;
      case 'warn':
        return <AlertTriangle className={cls} aria-hidden="true" />;
      case 'error':
        return <ShieldAlert className={cls} aria-hidden="true" />;
      case 'info':
        return <Info className={cls} aria-hidden="true" />;
      case 'lock':
        return <Lock className={cls} aria-hidden="true" />;
      case 'unlock':
        return <Unlock className={cls} aria-hidden="true" />;
      case 'disconnected':
        return <WifiOff className={cls} aria-hidden="true" />;
      case 'blocked':
        return <MinusCircle className={cls} aria-hidden="true" />;
      default:
        return null;
    }
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium rounded border whitespace-nowrap shrink-0 ${TONE_CLASSES[tone]}`}
    >
      {renderIcon()}
      <span>{label}</span>
    </span>
  );
};
