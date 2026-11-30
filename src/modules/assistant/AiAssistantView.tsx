import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  FileText,
  Paperclip,
  Send,
  Settings as SettingsIcon,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { AiChatMessage, AiContextDomain } from '../../types';
import { StatusTag } from '../../components/ui/StatusTag';

const SUGGESTED_QUESTIONS: Record<AiContextDomain, string[]> = {
  SCM: [
    'Which Oracle Fusion REST endpoint retrieves stuck inventory interface transactions?',
    'How do I audit Purchase Orders pending BPM approval for more than 48 hours?',
    'What causes a Sales Order line to remain in Awaiting Shipping with a GOP hold?',
  ],
  HCM: [
    'How do I safely filter out terminated workers before reviewing locked HCM user accounts?',
    'What is the difference between SuspendedFlag and CredentialsEmailSent in HCM userAccounts?',
    'Which columns are required when importing an HCM security extract CSV?',
  ],
  General: [
    'How will OAuth 2.0 Authorization Code + PKCE authenticate with Oracle IAM?',
    'What data is stored locally in SQLite versus fetched on demand from Fusion REST APIs?',
    'How do Playwright browser automations complement Oracle Fusion REST endpoints?',
  ],
};

export const AiAssistantView: React.FC = () => {
  const { navigate, addActivityLog } = useApp();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [context, setContext] = useState<AiContextDomain>('HCM');
  const [input, setInput] = useState('');
  const [attachedFile, setAttachedFile] = useState<{
    name: string;
    sizeBytes: number;
    type: string;
  } | null>(null);

  const [messages, setMessages] = useState<AiChatMessage[]>([
    {
      id: 'init-1',
      role: 'system',
      context: 'General',
      timestamp: 'Session Ready',
      content:
        'AI Operations Assistant workspace is ready. No AI model or enterprise inference endpoint is currently configured in Phase 1. You can draft prompts, select SCM/HCM context, or attach local extracts to verify the workflow.',
    },
  ]);

  const handleSend = (promptText?: string) => {
    const text = (promptText ?? input).trim();
    if (!text && !attachedFile) return;

    const now = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    const userMsg: AiChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      context,
      timestamp: now,
      content: text || `Analyze attached file: ${attachedFile?.name}`,
      attachedFile: attachedFile ?? undefined,
    };

    const unconfiguredReply: AiChatMessage = {
      id: `s-${Date.now() + 1}`,
      role: 'system',
      context,
      timestamp: now,
      content: `AI Service Not Configured (${context} Context): FusionOps AI does not simulate or fabricate live AI responses while disconnected. To enable Oracle Fusion troubleshooting and ${
        attachedFile
          ? `automated inspection of "${attachedFile.name}"`
          : 'file analysis'
      }, attach the local Python AI bridge and configure an approved enterprise or local LLM provider in Settings.`,
    };

    setMessages((prev) => [...prev, userMsg, unconfiguredReply]);
    setInput('');
    setAttachedFile(null);
    addActivityLog(
      'AI Assistant',
      `Prompt Submitted (${context})`,
      'Warning',
      'AI service not configured — returned honest unconfigured status without simulating AI output.'
    );
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAttachedFile({
      name: file.name,
      sizeBytes: file.size,
      type: file.type || 'Local Document',
    });
    e.target.value = '';
  };

  return (
    <div className="space-y-4 h-[calc(100vh-8.5rem)] flex flex-col">
      {/* Unconfigured AI Notice */}
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shrink-0">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                AI Service Not Configured
              </span>
              <StatusTag label="Unconfigured" tone="warning" icon="warn" />
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              This Phase 1 desktop foundation does not send data to external LLMs or fake
              AI answers. Configure an approved provider once the local Python backend is
              connected.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate('settings')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
        >
          <SettingsIcon className="w-3.5 h-3.5" />
          <span>AI Settings</span>
        </button>
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-4 gap-4">
        {/* Left: Context Selector & Suggested Questions */}
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg p-4 flex flex-col gap-4 overflow-y-auto">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-900 dark:text-slate-100 block">
              Operational Context
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-slate-100 dark:bg-[#0B1221] border border-slate-200 dark:border-slate-800">
              {(['SCM', 'HCM', 'General'] as AiContextDomain[]).map((ctx) => (
                <button
                  key={ctx}
                  type="button"
                  onClick={() => setContext(ctx)}
                  className={`py-1.5 text-xs font-medium rounded transition-colors ${
                    context === ctx
                      ? 'bg-white dark:bg-[#162238] text-blue-600 dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {ctx}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Suggested {context} Questions
            </div>
            <div className="space-y-2">
              {SUGGESTED_QUESTIONS[context].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => handleSend(q)}
                  className="w-full text-left p-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0B1221] hover:border-blue-500/50 text-xs leading-relaxed text-slate-700 dark:text-slate-300 transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-auto pt-3 border-t border-slate-200 dark:border-slate-800/80 space-y-2">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              File Analysis Entry Point
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Attach CSV, XLSX, JSON, or ESS log files for local AI inspection once
              configured.
            </p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
            >
              <Paperclip className="w-3.5 h-3.5" />
              <span>Attach Report / Log File</span>
            </button>
          </div>
        </div>

        {/* Right: Chat Conversation Area */}
        <div className="lg:col-span-3 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800/90 rounded-lg flex flex-col min-h-0 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800/90 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <Bot className="w-4 h-4 text-blue-500" />
              <span>Conversation Workspace · {context} Context</span>
            </div>
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              No live LLM connected
            </span>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${
                  msg.role === 'user' ? 'justify-end' : 'justify-start'
                }`}
              >
                <div
                  className={`max-w-2xl rounded-lg px-4 py-3 text-xs leading-relaxed border ${
                    msg.role === 'user'
                      ? 'bg-blue-600 text-white border-blue-500'
                      : 'bg-slate-50 dark:bg-[#0B1221] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div
                    className={`flex items-center justify-between gap-4 mb-1 text-[11px] ${
                      msg.role === 'user'
                        ? 'text-blue-100'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <span className="font-medium">
                      {msg.role === 'user' ? 'Operator' : 'System Notice'} · {msg.context}
                    </span>
                    <span className="font-mono tabular-nums">{msg.timestamp}</span>
                  </div>
                  <p>{msg.content}</p>
                  {msg.attachedFile && (
                    <div className="mt-2 inline-flex items-center gap-1.5 px-2 py-1 rounded bg-white/15 text-[11px] font-mono">
                      <FileText className="w-3 h-3" />
                      <span>
                        {msg.attachedFile.name} (
                        {Math.max(1, Math.round(msg.attachedFile.sizeBytes / 1024))} KB)
                      </span>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Composer */}
          <div className="p-3.5 border-t border-slate-200 dark:border-slate-800/90 bg-slate-50/70 dark:bg-[#0B1221] space-y-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls,.json,.log,.txt"
              onChange={handleFileChange}
              className="hidden"
            />

            {attachedFile && (
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-blue-500/10 border border-blue-500/25 text-xs text-blue-700 dark:text-blue-300">
                <FileText className="w-3.5 h-3.5" />
                <span className="font-mono">{attachedFile.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachedFile(null)}
                  aria-label="Remove attached file"
                  className="hover:text-rose-500"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="flex items-center gap-2"
            >
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Attach file for analysis"
                aria-label="Attach file"
                className="h-9 w-9 shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={`Ask an Oracle Fusion ${context} question (AI backend unconfigured)...`}
                className="flex-1 h-9 px-3 text-xs rounded-md bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/70"
              />
              <button
                type="submit"
                className="h-9 px-4 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
