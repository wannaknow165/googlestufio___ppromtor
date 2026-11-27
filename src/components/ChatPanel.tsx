import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Play,
  Pause,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  FileCode2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Database,
  Upload,
  FolderUp,
  Languages,
  FileArchive,
} from 'lucide-react';
import type {
  ChatMessage,
  SystemArchitecture,
  UploadedArchiveManifest,
  WorkflowRun,
} from '../types/workspace.ts';
import { UI_COPY, type UILang } from '../i18n.ts';

interface ChatPanelProps {
  lang: UILang;
  onToggleLang: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  messages: ChatMessage[];
  architecture: SystemArchitecture | null;
  currentRun: WorkflowRun | null;
  busy: boolean;
  uploading: boolean;
  uploadedArchives: UploadedArchiveManifest[];
  selectedFiles: string[];
  onChangeSelectedFiles: React.Dispatch<React.SetStateAction<string[]>>;
  lastRawUploadFile: File | null;
  onUploadFile: (file: File) => Promise<void>;
  onSaveUploadToDrive: (file: File) => void;
  onPlanSubmit: (params: {
    goal: string;
    mode: WorkflowRun['mode'];
    target: WorkflowRun['target'];
    depth: WorkflowRun['depth'];
    files: string[];
  }) => Promise<void>;
  onExecute: (runId: string, files: string[]) => Promise<void>;
  onControl: (action: 'pause' | 'resume' | 'rollback', runId: string) => Promise<void>;
  onOpenEvidence: () => void;
  onSelectNode: (nodeId: string) => void;
  googleConnected: boolean;
  onOpenGoogle: () => void;
}

const STARTER_PROMPTS_BY_LANG = {
  he: [
    { label: 'ניתוח קובץ טלגרם ZIP', text: 'נתח את קובץ הטלגרם שהעליתי, הפק תובנות מרכזיות ותכנן תהליך עבודה אוטומטי' },
    { label: 'סריקה והרצת בדיקות', text: 'סרוק את ארכיטקטורת המערכת והרץ את כל הבדיקות האוטומטיות' },
    { label: 'אפיון מערכת בעברית', text: 'תכנן מערכת ניהול הזמנות מאובטחת עם אישור מנהל והרשאות צוות' },
    { label: 'תרשים זרימה', text: 'צור תרשים זרימה לתהליך הרשמה, אימות מייל ואישור הרשאות' },
  ],
  en: [
    { label: 'Analyze Telegram ZIP', text: 'Analyze the uploaded Telegram ZIP export, summarize key threads, and plan an automated workflow' },
    { label: 'Scan & Run Tests', text: 'Analyze the system architecture and run the automated test suite' },
    { label: 'Hebrew Product Handoff', text: 'תכנן מערכת ניהול הזמנות מאובטחת עם אישור מנהל והרשאות צוות' },
    { label: 'Flow Diagram', text: 'צור תרשים זרימה לתהליך הרשמה, אימות מייל ואישור הרשאות' },
  ],
};

export const ChatPanel: React.FC<ChatPanelProps> = ({
  lang,
  onToggleLang,
  collapsed,
  onToggleCollapse,
  messages,
  architecture,
  currentRun,
  busy,
  uploading,
  uploadedArchives,
  selectedFiles,
  onChangeSelectedFiles,
  lastRawUploadFile,
  onUploadFile,
  onSaveUploadToDrive,
  onPlanSubmit,
  onExecute,
  onControl,
  onOpenEvidence,
  onSelectNode,
  googleConnected,
  onOpenGoogle,
}) => {
  const t = UI_COPY[lang];
  const isRtl = lang === 'he';

  const [goal, setGoal] = useState('');
  const [mode, setMode] = useState<WorkflowRun['mode']>('orchestrate');
  const [target, setTarget] = useState<WorkflowRun['target']>('Auto');
  const [depth, setDepth] = useState<WorkflowRun['depth']>('long');
  const [showFiles, setShowFiles] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, currentRun?.phase]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goal.trim() || busy || uploading) return;
    const text = goal;
    setGoal('');
    await onPlanSubmit({ goal: text, mode, target, depth, files: selectedFiles });
  };

  const toggleFile = (file: string) => {
    onChangeSelectedFiles((prev) => {
      if (prev.includes(file)) return prev.filter((f) => f !== file);
      if (prev.length >= 6) return [...prev.slice(1), file];
      return [...prev, file];
    });
  };

  const handlePickedFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const picked = fileList[0];
    await onUploadFile(picked);
  };

  if (collapsed) {
    return (
      <div className="fixed top-4 left-4 z-20 flex flex-col gap-2">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="flex items-center gap-2 rounded-xl border border-slate-700/80 bg-[#10161e] px-3.5 py-2.5 text-sm font-semibold text-slate-100 shadow-lg hover:border-emerald-500/60 hover:bg-[#151e29] transition-colors"
          title={t.openWorkspace}
        >
          <Sparkles className="h-4 w-4 text-emerald-400" />
          <span>{t.openWorkspace}</span>
          <ChevronRight className="h-4 w-4 text-slate-400" />
        </button>
      </div>
    );
  }

  return (
    <aside
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed top-3 left-3 bottom-3 z-20 flex w-[min(430px,93vw)] flex-col rounded-2xl border border-slate-800 bg-[#0d131b]/95 shadow-2xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800/90 px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 border border-emerald-500/30">
            <Sparkles className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold tracking-tight text-slate-100">
              {t.appTitle}
            </h1>
            <p className="truncate text-[11px] text-slate-400">
              {architecture
                ? t.filesAndComponents(architecture.totalFiles, architecture.nodes.length)
                : t.scanning}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleLang}
            className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300"
            title={t.switchLangTitle}
            aria-label={t.switchLangTitle}
          >
            <Languages className="h-3 w-3 text-emerald-400" />
            <span>{t.switchLangLabel}</span>
          </button>
          <button
            type="button"
            onClick={onOpenGoogle}
            className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
              googleConnected
                ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
            }`}
            title={t.workspaceBtn}
          >
            {googleConnected ? t.googleConnected : t.google}
          </button>
          <a
            href="/legacy/start"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-600 hover:text-white"
            title={t.classic}
          >
            <span>{t.classic}</span>
            <ExternalLink className="h-3 w-3" />
          </a>
          <button
            type="button"
            onClick={onToggleCollapse}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            title={t.collapseSidebar}
            aria-label={t.collapseSidebar}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Mode / Target / Depth Bar */}
      <div className="grid grid-cols-3 gap-1.5 border-b border-slate-800/80 bg-[#0b1016] px-3 py-2 text-xs">
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value as WorkflowRun['mode'])}
          className="rounded-lg border border-slate-800 bg-[#121923] px-2 py-1.5 text-slate-200 focus:border-emerald-500 focus:outline-none"
          aria-label="Workflow Mode"
        >
          <option value="orchestrate">{t.modeOrchestrate}</option>
          <option value="discuss">{t.modeDiscuss}</option>
          <option value="handoff">{t.modeHandoff}</option>
          <option value="spec">{t.modeSpec}</option>
          <option value="prompt">{t.modePrompt}</option>
          <option value="flow">{t.modeFlow}</option>
          <option value="compact">{t.modeCompact}</option>
          <option value="brief">{t.modeBrief}</option>
        </select>

        <select
          value={target}
          onChange={(e) => setTarget(e.target.value as WorkflowRun['target'])}
          className="rounded-lg border border-slate-800 bg-[#121923] px-2 py-1.5 text-slate-200 focus:border-emerald-500 focus:outline-none"
          aria-label="Builder Target"
        >
          <option value="Auto">{t.targetAuto}</option>
          <option value="Claude">Claude</option>
          <option value="Claude Code">Claude Code</option>
          <option value="Lovable">Lovable</option>
        </select>

        <select
          value={depth}
          onChange={(e) => setDepth(e.target.value as WorkflowRun['depth'])}
          className="rounded-lg border border-slate-800 bg-[#121923] px-2 py-1.5 text-slate-200 focus:border-emerald-500 focus:outline-none"
          aria-label="Specification Depth"
        >
          <option value="long">{t.depthLong}</option>
          <option value="short">{t.depthShort}</option>
        </select>
      </div>

      {/* Conversation Thread */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
        {messages.length === 0 && (
          <div className="rounded-xl border border-slate-800/80 bg-[#111822] p-3.5 space-y-3">
            <p className="text-xs leading-relaxed text-slate-300">
              {t.introText}
            </p>
            <div className="grid grid-cols-1 gap-1.5">
              {STARTER_PROMPTS_BY_LANG[lang].map((sp) => (
                <button
                  key={sp.label}
                  type="button"
                  onClick={() => setGoal(sp.text)}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0d131b] px-2.5 py-2 text-start text-xs text-slate-300 hover:border-emerald-500/40 hover:bg-slate-900"
                >
                  <span className="font-medium text-emerald-400 shrink-0">{sp.label}</span>
                  <span className="truncate max-w-[205px] text-[11px] text-slate-500" dir="auto">
                    {sp.text}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
              msg.role === 'user'
                ? 'bg-[#182332] border border-slate-700/70 text-slate-100'
                : msg.error
                  ? 'bg-rose-950/50 border border-rose-800/70 text-rose-200'
                  : 'bg-[#111822] border border-slate-800 text-slate-200'
            }`}
          >
            <div className="mb-1 flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
              <span>{msg.role === 'user' ? t.ownerLabel : msg.model || t.orchestratorLabel}</span>
              <span>{new Date(msg.ts).toLocaleTimeString()}</span>
            </div>
            <div className="whitespace-pre-wrap break-words" dir="auto">
              {msg.content}
            </div>
          </div>
        ))}

        {/* Live Interactive Plan / Simulation / Execution Gate Card */}
        {currentRun && (
          <div className="rounded-xl border border-emerald-500/30 bg-[#101923] p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-300">
                {t.workflowLabel} · <span dir="ltr">{currentRun.id}</span>
              </span>
              <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] uppercase text-slate-200">
                {currentRun.phase.replace('_', ' ')}
              </span>
            </div>

            <p className="text-xs text-slate-300" dir="auto">
              {currentRun.planSummary}
            </p>

            {/* Matched RAG Knowledge */}
            {currentRun.ragMatches.length > 0 && (
              <div className="rounded-lg border border-sky-500/20 bg-sky-950/20 px-2.5 py-1.5 text-[11px] text-sky-200">
                <div className="flex items-center gap-1.5 font-medium">
                  <Database className="h-3.5 w-3.5 text-sky-400" />
                  <span>{t.ragReused(currentRun.ragMatches.length)}</span>
                </div>
                <div className="mt-1 text-[10px] text-sky-300/80 truncate" dir="auto">
                  {currentRun.ragMatches.map((m) => m.title).join(' · ')}
                </div>
              </div>
            )}

            {/* Simulation & Permission Checks */}
            {currentRun.simulationReport && (
              <div className="space-y-1 border-t border-slate-800 pt-2">
                {currentRun.simulationReport.checks.map((c) => (
                  <div key={c.name} className="flex items-start gap-1.5 text-[11px]">
                    {c.passed ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    )}
                    <div>
                      <div className="font-medium text-slate-200">{c.name}</div>
                      <div className="text-[10px] text-slate-400">{c.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Node quick-chips */}
            <div className="flex flex-wrap gap-1 pt-1" dir="ltr">
              {currentRun.nodes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onSelectNode(n.id)}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-mono border transition-colors ${
                    n.status === 'completed'
                      ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                      : n.status === 'running'
                        ? 'border-sky-400/60 bg-sky-950/60 text-sky-200'
                        : n.status === 'failed'
                          ? 'border-rose-500/50 bg-rose-950/50 text-rose-300'
                          : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  {n.id}:{n.label.slice(0, 14)}
                </button>
              ))}
            </div>

            {/* Execution Controls */}
            <div className="flex flex-wrap gap-1.5 border-t border-slate-800 pt-2.5">
              {(currentRun.phase === 'awaiting_approval' || currentRun.phase === 'simulated' || currentRun.phase === 'rolled_back') && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onExecute(currentRun.id, selectedFiles)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{t.approveExecute}</span>
                </button>
              )}

              {currentRun.phase === 'running' && (
                <button
                  type="button"
                  onClick={() => onControl('pause', currentRun.id)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
                >
                  <Pause className="h-3.5 w-3.5" />
                  <span>{t.pause}</span>
                </button>
              )}

              {currentRun.phase === 'paused' && (
                <button
                  type="button"
                  onClick={() => onControl('resume', currentRun.id)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{t.resume}</span>
                </button>
              )}

              {currentRun.canRollback && currentRun.phase !== 'running' && (
                <button
                  type="button"
                  onClick={() => onControl('rollback', currentRun.id)}
                  className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
                  title={t.rollback}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t.rollback}</span>
                </button>
              )}

              {(currentRun.phase === 'completed' || currentRun.phase === 'failed') && (
                <button
                  type="button"
                  onClick={onOpenEvidence}
                  className="flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-2.5 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-900/50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{t.evidence}</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Optional File & Uploaded ZIP Context Picker */}
      {showFiles && (
        <div className="max-h-48 overflow-y-auto border-t border-slate-800 bg-[#0b1016] px-3 py-2 space-y-2">
          {uploadedArchives.length > 0 && (
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-emerald-300">
                {t.uploadedArchivesTitle}
              </div>
              <div className="flex flex-wrap gap-1" dir="ltr">
                {uploadedArchives.flatMap((arch) => arch.attachedFiles).slice(0, 12).map((f) => {
                  const active = selectedFiles.includes(f);
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => toggleFile(f)}
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] border ${
                        active
                          ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200'
                          : 'border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
                      }`}
                    >
                      {f.split('/').slice(-2).join('/')}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {architecture && (
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                <span>{t.attachWorkspaceTitle(selectedFiles.length)}</span>
                <button
                  type="button"
                  onClick={() => onChangeSelectedFiles([])}
                  className="text-slate-400 hover:text-slate-200"
                >
                  {t.clear}
                </button>
              </div>
              <div className="flex flex-wrap gap-1" dir="ltr">
                {architecture.files.slice(0, 30).map((f) => {
                  const active = selectedFiles.includes(f);
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => toggleFile(f)}
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] border ${
                        active
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                          : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {f}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Uploaded Archive Summary Pill (if any uploaded) */}
      {uploadedArchives.length > 0 && (
        <div className="border-t border-slate-800/80 bg-[#0b1118] px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5 min-w-0 text-emerald-300">
            <FileArchive className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {uploadedArchives[0].isTelegramExport && uploadedArchives[0].telegramSummary
                ? t.telegramBadge(
                    uploadedArchives[0].telegramSummary.chatName,
                    uploadedArchives[0].telegramSummary.messageCount,
                  )
                : t.zipBadge(uploadedArchives[0].originalName, uploadedArchives[0].extractedTextFiles.length)}
            </span>
          </div>
          {lastRawUploadFile && (
            <button
              type="button"
              onClick={() => onSaveUploadToDrive(lastRawUploadFile)}
              className="flex shrink-0 items-center gap-1 rounded border border-sky-500/40 bg-sky-950/40 px-2 py-0.5 text-[10px] font-medium text-sky-200 hover:bg-sky-900/50"
            >
              <FolderUp className="h-3 w-3" />
              <span>{t.saveToDrive}</span>
            </button>
          )}
        </div>
      )}

      {/* Composer with Direct ZIP Upload & Drag-and-Drop */}
      <form
        onSubmit={handleSubmit}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setDragOver(false);
          await handlePickedFiles(e.dataTransfer.files);
        }}
        className="border-t border-slate-800/90 p-3"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".zip,.json,.txt,.md,.html,.htm,.csv,.js,.ts,.tsx,.cjs,.py"
          className="hidden"
          onChange={async (e) => {
            await handlePickedFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <div
          className={`rounded-xl border p-2 transition-colors ${
            dragOver
              ? 'border-emerald-400 bg-emerald-950/20'
              : 'border-slate-700/80 bg-[#121923] focus-within:border-emerald-500/70'
          }`}
        >
          {dragOver && (
            <div className="mb-1 text-[11px] font-medium text-emerald-300">
              {t.dropHint}
            </div>
          )}
          <textarea
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit(e);
              }
            }}
            rows={2}
            dir={goal.trim() ? 'auto' : isRtl ? 'rtl' : 'ltr'}
            placeholder={t.composerPlaceholder}
            className="w-full resize-none bg-transparent text-sm text-slate-100 placeholder-slate-500 focus:outline-none"
          />
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-950/35 px-2 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-900/45 disabled:opacity-50"
                title={t.uploadZipBtn}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{uploading ? t.uploading : t.uploadZipBtn}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowFiles((s) => !s)}
                className={`flex items-center gap-1 rounded-lg px-2 py-1 text-xs ${
                  selectedFiles.length
                    ? 'bg-sky-500/15 text-sky-300'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                <FileCode2 className="h-3.5 w-3.5" />
                <span>{selectedFiles.length ? t.attachedCount(selectedFiles.length) : t.attachCode}</span>
              </button>
            </div>

            <button
              type="submit"
              disabled={busy || uploading || !goal.trim()}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
            >
              <span>{busy ? t.workingBtn : t.planBtn}</span>
              <Send className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </form>
    </aside>
  );
};
