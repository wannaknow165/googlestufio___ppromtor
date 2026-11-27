import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Play,
  Pause,
  RotateCcw,
  ShieldCheck,
  FileCode2,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  Database,
  Upload,
  FolderUp,
  FileArchive,
  Cpu,
  Download,
} from 'lucide-react';
import type {
  ChatMessage,
  ForgedAgent,
  SystemArchitecture,
  UploadedArchiveManifest,
  WorkflowRun,
} from '../types/workspace.ts';
import { UI_COPY, type UILang } from '../i18n.ts';

interface ChatPanelProps {
  lang: UILang;
  collapsed: boolean;
  onToggleCollapse: () => void;
  messages: ChatMessage[];
  architecture: SystemArchitecture | null;
  currentRun: WorkflowRun | null;
  latestForgedAgent: ForgedAgent | null;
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
  onOpenAgentForge: () => void;
  onRunForgedAgentAction: (agent: ForgedAgent) => Promise<void>;
  onSelectNode: (nodeId: string) => void;
}

const STARTER_PROMPTS_BY_LANG = {
  he: [
    {
      label: '01. סוכן Android + פעולת APK',
      text: 'קיבלתי משימת Android חדשה — צור סוכן מומחה ל-Android עם שליטה ב-User-Agent נייד והפקת חבילת WebView APK',
    },
    {
      label: '02. סוכן Playwright + סריקת אתר',
      text: 'צור סוכן Playwright חי שסורק את https://example.com עם User-Agent מותאם ומחלץ מסקנות',
    },
    {
      label: '03. סוכן בוס לעסקאות ודירוג',
      text: 'אני צריך סוכן בוס שינתח חלופות ספקים, ישווה עלות-תועלת ויוציא את העסקה הכי טובה',
    },
    {
      label: '04. מנתח חומר / טלגרם ZIP',
      text: 'נתח את החומר והקבצים שהעליתי, הפק מסקנות מרכזיות ובנה סוכן מותאם להמשך טיפול',
    },
  ],
  en: [
    {
      label: '01. Android Specialist + APK Action',
      text: 'We have a new Android requirement — synthesize an Android 15 Agent with mobile User-Agent control and APK scaffold',
    },
    {
      label: '02. Playwright + Live URL Agent',
      text: 'Synthesize a live Playwright agent to scan https://example.com with custom User-Agent and extract insights',
    },
    {
      label: '03. Executive Boss & Deal Agent',
      text: 'Create an Executive Boss agent to compare supplier options, calculate ROI, and output the winning deal',
    },
    {
      label: '04. Material & Telegram ZIP Analyst',
      text: 'Analyze the uploaded material/ZIP, extract operational conclusions, and build a dedicated specialist agent',
    },
  ],
};

export const ChatPanel: React.FC<ChatPanelProps> = ({
  lang,
  collapsed,
  onToggleCollapse,
  messages,
  architecture,
  currentRun,
  latestForgedAgent,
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
  onOpenAgentForge,
  onRunForgedAgentAction,
  onSelectNode,
}) => {
  const t = UI_COPY[lang];
  const isRtl = lang === 'he';

  const [goal, setGoal] = useState('');
  const [mode, setMode] = useState<WorkflowRun['mode']>('orchestrate');
  const [target, setTarget] = useState<WorkflowRun['target']>('Auto');
  const [depth, setDepth] = useState<WorkflowRun['depth']>('long');
  const [showFiles, setShowFiles] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [runningAgent, setRunningAgent] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, currentRun?.phase, latestForgedAgent?.id]);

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
    await onUploadFile(fileList[0]);
  };

  const handleTriggerForgedAgent = async (agent: ForgedAgent) => {
    setRunningAgent(true);
    try {
      await onRunForgedAgentAction(agent);
    } finally {
      setRunningAgent(false);
    }
  };

  if (collapsed) {
    return (
      <div className={`fixed top-16 z-20 ${isRtl ? 'right-4' : 'left-4'}`}>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="flex items-center gap-2 rounded-xl border border-slate-700/80 bg-[#0b1017] px-4 py-2.5 text-xs font-semibold text-slate-100 shadow-lg hover:border-emerald-500/60 transition-colors whitespace-nowrap"
          title={t.openWorkspace}
        >
          <Cpu className="h-4 w-4 text-emerald-400" />
          <span>{t.openWorkspace}</span>
          {isRtl ? <ChevronLeft className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
        </button>
      </div>
    );
  }

  const activeAgent = currentRun?.forgedAgent || latestForgedAgent;

  return (
    <aside
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`fixed top-16 bottom-4 z-20 flex w-[min(436px,93vw)] flex-col rounded-2xl border border-slate-800/90 bg-[#0b1017]/95 shadow-2xl ${
        isRtl ? 'right-4' : 'left-4'
      }`}
    >
      {/* Clean Brain Header */}
      <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5">
        <div className="min-w-0">
          <div className="text-xs font-medium text-emerald-400">{t.brainKicker}</div>
          <p className="mt-0.5 truncate text-xs text-slate-400 tabular-nums">
            {architecture
              ? t.filesAndComponents(architecture.totalFiles, architecture.nodes.length)
              : t.scanning}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenAgentForge}
            className="rounded-lg border border-slate-700/80 bg-[#101722] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-white whitespace-nowrap"
          >
            {t.openAgentForgeBtn}
          </button>
          <button
            type="button"
            onClick={onToggleCollapse}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            title={t.collapseSidebar}
            aria-label={t.collapseSidebar}
          >
            {isRtl ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Execution Mode / Target / Depth Controls */}
      <div className="grid grid-cols-3 gap-2 border-b border-slate-800/80 bg-[#080c12] px-4 py-2.5 text-xs">
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value as WorkflowRun['mode'])}
          className="rounded-lg border border-slate-800 bg-[#101722] px-2.5 py-1.5 text-slate-200 focus:border-emerald-500 focus:outline-none"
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
          className="rounded-lg border border-slate-800 bg-[#101722] px-2.5 py-1.5 text-slate-200 focus:border-emerald-500 focus:outline-none"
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
          className="rounded-lg border border-slate-800 bg-[#101722] px-2.5 py-1.5 text-slate-200 focus:border-emerald-500 focus:outline-none"
          aria-label="Specification Depth"
        >
          <option value="long">{t.depthLong}</option>
          <option value="short">{t.depthShort}</option>
        </select>
      </div>

      {/* Main Scrollable Thread */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {messages.length === 0 && !activeAgent && (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-slate-300">{t.introText}</p>
            <div className="space-y-1.5">
              {STARTER_PROMPTS_BY_LANG[lang].map((sp) => (
                <button
                  key={sp.label}
                  type="button"
                  onClick={() => setGoal(sp.text)}
                  className="w-full rounded-xl border border-slate-800/90 bg-[#101722] px-3.5 py-2.5 text-start transition-colors hover:border-emerald-500/45 hover:bg-[#131c29]"
                >
                  <div className="text-xs font-semibold text-slate-100">{sp.label}</div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-400" dir="auto">
                    {sp.text}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Synthesized Specialist Agent + Action Card (Agent + Action Together!) */}
        {activeAgent && (
          <div className="rounded-xl border border-emerald-500/35 bg-[#0e1621] p-4 space-y-3">
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-emerald-400">{t.forgedCardTitle}</div>
              <h3 className="text-sm font-semibold text-slate-100">
                {lang === 'he' ? activeAgent.heName : activeAgent.name}
              </h3>
              {/* Clean unboxed metadata */}
              <div className="text-xs text-slate-400">
                <span>{lang === 'he' ? activeAgent.heSpecialty : activeAgent.specialty}</span>
                <span aria-hidden="true"> · </span>
                <span className="font-mono tabular-nums" dir="ltr">
                  {activeAgent.userAgentProfile.platform} {activeAgent.userAgentProfile.viewportWidth}×
                  {activeAgent.userAgentProfile.viewportHeight}
                </span>
              </div>
            </div>

            <div className="border-t border-slate-800/80 pt-2.5 space-y-1 text-xs text-slate-300">
              {activeAgent.immediateAction.conclusions.slice(0, 3).map((c, idx) => (
                <p key={idx} className="leading-relaxed" dir="auto">
                  {idx + 1}. {c}
                </p>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5">
              <button
                type="button"
                onClick={onOpenAgentForge}
                className="text-xs font-medium text-slate-300 underline-offset-4 hover:text-white hover:underline whitespace-nowrap"
              >
                {lang === 'he' ? 'צפה בקוד הסוכן' : 'Inspect Agent Code'}
              </button>
              <button
                type="button"
                disabled={runningAgent}
                onClick={() => void handleTriggerForgedAgent(activeAgent)}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
              >
                {activeAgent.immediateAction.kind === 'android_apk_scaffold' ? (
                  <Download className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                <span>
                  {runningAgent
                    ? t.workingBtn
                    : lang === 'he'
                      ? activeAgent.immediateAction.heTitle
                      : activeAgent.immediateAction.title}
                </span>
              </button>
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`rounded-xl px-4 py-3 text-[13px] leading-relaxed ${
              msg.role === 'user'
                ? 'border border-slate-700/70 bg-[#15202e] text-slate-100'
                : msg.error
                  ? 'border border-rose-800/70 bg-rose-950/50 text-rose-200'
                  : 'border border-slate-800/90 bg-[#101722] text-slate-200'
            }`}
          >
            <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
              <span className="font-medium">
                {msg.role === 'user' ? t.ownerLabel : msg.model || t.orchestratorLabel}
              </span>
              <span className="font-mono">{new Date(msg.ts).toLocaleTimeString()}</span>
            </div>
            <div className="whitespace-pre-wrap break-words" dir="auto">
              {msg.content}
            </div>
          </div>
        ))}

        {/* Live 3D Workflow Execution Gate */}
        {currentRun && (
          <div className="rounded-xl border border-slate-800 bg-[#101823] p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-100">
                {t.workflowLabel} <span aria-hidden="true">·</span>{' '}
                <span className="font-mono text-slate-400" dir="ltr">
                  {currentRun.id}
                </span>
              </span>
              <span className="font-mono text-[11px] text-emerald-400">
                {currentRun.phase.replace('_', ' ')}
              </span>
            </div>

            <p className="text-xs leading-relaxed text-slate-300" dir="auto">
              {currentRun.planSummary}
            </p>

            {currentRun.ragMatches.length > 0 && (
              <div className="flex items-center gap-2 text-xs text-sky-300">
                <Database className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                <span className="truncate">{t.ragReused(currentRun.ragMatches.length)}</span>
              </div>
            )}

            {currentRun.simulationReport && (
              <div className="space-y-1.5 border-t border-slate-800/80 pt-2.5">
                {currentRun.simulationReport.checks.map((c) => (
                  <div key={c.name} className="flex items-start gap-2 text-xs">
                    {c.passed ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    )}
                    <div>
                      <div className="font-medium text-slate-200">{c.name}</div>
                      <div className="text-[11px] text-slate-400">{c.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Interactive 3D Node Selectors */}
            <div className="flex flex-wrap gap-1.5 pt-1" dir="ltr">
              {currentRun.nodes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onSelectNode(n.id)}
                  className={`rounded-md px-2 py-1 text-[10px] font-mono border transition-colors ${
                    n.status === 'completed'
                      ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-300'
                      : n.status === 'running'
                        ? 'border-sky-400/60 bg-sky-950/50 text-sky-200'
                        : n.status === 'failed'
                          ? 'border-rose-500/50 bg-rose-950/45 text-rose-300'
                          : 'border-slate-800 bg-[#0b1017] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {n.id}:{n.label.slice(0, 15)}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 border-t border-slate-800/80 pt-3">
              {(currentRun.phase === 'awaiting_approval' ||
                currentRun.phase === 'simulated' ||
                currentRun.phase === 'rolled_back') && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onExecute(currentRun.id, selectedFiles)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{t.approveExecute}</span>
                </button>
              )}

              {currentRun.phase === 'running' && (
                <button
                  type="button"
                  onClick={() => onControl('pause', currentRun.id)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-500 whitespace-nowrap"
                >
                  <Pause className="h-3.5 w-3.5" />
                  <span>{t.pause}</span>
                </button>
              )}

              {currentRun.phase === 'paused' && (
                <button
                  type="button"
                  onClick={() => onControl('resume', currentRun.id)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{t.resume}</span>
                </button>
              )}

              {currentRun.canRollback && currentRun.phase !== 'running' && (
                <button
                  type="button"
                  onClick={() => onControl('rollback', currentRun.id)}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0b1017] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 whitespace-nowrap"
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
                  className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/35 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-900/50 whitespace-nowrap"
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

      {/* File Context Selector */}
      {showFiles && (
        <div className="max-h-48 overflow-y-auto border-t border-slate-800 bg-[#080c12] px-4 py-3 space-y-2.5">
          {uploadedArchives.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-emerald-300">{t.uploadedArchivesTitle}</div>
              <div className="flex flex-wrap gap-1.5" dir="ltr">
                {uploadedArchives
                  .flatMap((arch) => arch.attachedFiles)
                  .slice(0, 12)
                  .map((f) => {
                    const active = selectedFiles.includes(f);
                    return (
                      <button
                        key={f}
                        type="button"
                        onClick={() => toggleFile(f)}
                        className={`rounded-md px-2 py-1 font-mono text-[10px] border ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                            : 'border-slate-700 bg-[#0f1620] text-slate-300 hover:text-white'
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
              <div className="mb-1.5 flex items-center justify-between text-xs text-slate-400">
                <span>{t.attachWorkspaceTitle(selectedFiles.length)}</span>
                <button
                  type="button"
                  onClick={() => onChangeSelectedFiles([])}
                  className="text-slate-400 hover:text-slate-200"
                >
                  {t.clear}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5" dir="ltr">
                {architecture.files.slice(0, 28).map((f) => {
                  const active = selectedFiles.includes(f);
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => toggleFile(f)}
                      className={`rounded-md px-2 py-1 font-mono text-[10px] border ${
                        active
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                          : 'border-slate-800 bg-[#0f1620] text-slate-400 hover:text-slate-200'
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

      {/* Uploaded Archive Summary Line */}
      {uploadedArchives.length > 0 && (
        <div className="border-t border-slate-800/80 bg-[#090e15] px-4 py-2 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0 text-emerald-300">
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
              className="flex shrink-0 items-center gap-1 rounded-md border border-sky-500/40 bg-sky-950/40 px-2.5 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-900/50 whitespace-nowrap"
            >
              <FolderUp className="h-3 w-3" />
              <span>{t.saveToDrive}</span>
            </button>
          )}
        </div>
      )}

      {/* Composer */}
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
        className="border-t border-slate-800/90 p-3.5"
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
          className={`rounded-xl border p-3 transition-colors ${
            dragOver
              ? 'border-emerald-400 bg-emerald-950/20'
              : 'border-slate-700/80 bg-[#101722] focus-within:border-emerald-500/70'
          }`}
        >
          {dragOver && <div className="mb-1.5 text-xs font-medium text-emerald-300">{t.dropHint}</div>}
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
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0b1017] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-50 whitespace-nowrap"
                title={t.uploadZipBtn}
              >
                <Upload className="h-3.5 w-3.5 text-emerald-400" />
                <span>{uploading ? t.uploading : t.uploadZipBtn}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowFiles((s) => !s)}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs whitespace-nowrap ${
                  selectedFiles.length
                    ? 'bg-sky-500/15 text-sky-300 font-medium'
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
              className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40 whitespace-nowrap"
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
