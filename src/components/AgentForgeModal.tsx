import React, { useState } from 'react';
import {
  X,
  Play,
  Download,
  Copy,
  Check,
  Trash2,
  Cpu,
  Smartphone,
  Globe,
  Briefcase,
  FileSearch,
  Layers,
} from 'lucide-react';
import type { BrowserInspectResult, ForgedAgent } from '../types/workspace.ts';
import type { UILang } from '../i18n.ts';

interface AgentForgeModalProps {
  lang: UILang;
  open: boolean;
  agents: ForgedAgent[];
  selectedFiles: string[];
  onClose: () => void;
  onAgentForged: (agent: ForgedAgent) => void;
  onAgentExecuted: (agent: ForgedAgent, output: string, browserResult?: BrowserInspectResult) => void;
  onDeleteAgent: (id: string) => Promise<void>;
  onOpenCouncilWithGoal: (goal: string) => void;
}

const ARCHETYPE_ICON: Record<ForgedAgent['archetype'], React.ReactNode> = {
  android: <Smartphone className="h-4 w-4 text-emerald-400" />,
  playwright_ua: <Globe className="h-4 w-4 text-sky-400" />,
  boss: <Briefcase className="h-4 w-4 text-amber-400" />,
  analyst: <FileSearch className="h-4 w-4 text-violet-400" />,
  architect: <Layers className="h-4 w-4 text-slate-300" />,
};

export const AgentForgeModal: React.FC<AgentForgeModalProps> = ({
  lang,
  open,
  agents,
  selectedFiles,
  onClose,
  onAgentForged,
  onAgentExecuted,
  onDeleteAgent,
  onOpenCouncilWithGoal,
}) => {
  const isRtl = lang === 'he';
  const [goalInput, setGoalInput] = useState('');
  const [forging, setForging] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [liveBrowserCapture, setLiveBrowserCapture] = useState<BrowserInspectResult | null>(null);

  if (!open) return null;

  const handleForge = async (customGoal?: string) => {
    const text = (customGoal ?? goalInput).trim();
    if (!text || forging) return;
    setForging(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/agents/forge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: text, files: selectedFiles }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to forge agent');
      setGoalInput('');
      onAgentForged(data.agent as ForgedAgent);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Agent synthesis failed.');
    } finally {
      setForging(false);
    }
  };

  const handleExecuteAgent = async (agent: ForgedAgent) => {
    if (agent.immediateAction.kind === 'council_deal_ranking') {
      onClose();
      onOpenCouncilWithGoal(agent.triggerSummary);
      return;
    }

    if (agent.immediateAction.kind === 'android_apk_scaffold') {
      setRunningId(agent.id);
      setErrorMsg(null);
      try {
        const res = await fetch('/api/android/bundle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            appName: agent.heName,
            packageName: agent.immediateAction.androidPackage || 'com.wannaknow.agent',
            targetUrl: agent.immediateAction.defaultTargetUrl || window.location.origin,
            userAgent: agent.userAgentProfile.userAgent,
          }),
        });
        if (!res.ok) throw new Error('Failed to package Android project');
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${agent.id}-android-studio.zip`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);

        const execRes = await fetch(`/api/agents/${encodeURIComponent(agent.id)}/execute`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        const execData = await execRes.json();
        if (execRes.ok && execData.agent) {
          onAgentExecuted(execData.agent, execData.output);
        }
      } catch (err: any) {
        setErrorMsg(err?.message || 'Android action failed.');
      } finally {
        setRunningId(null);
      }
      return;
    }

    setRunningId(agent.id);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/agents/${encodeURIComponent(agent.id)}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Agent execution failed');
      if (data.browserResult) {
        setLiveBrowserCapture(data.browserResult as BrowserInspectResult);
      }
      onAgentExecuted(data.agent as ForgedAgent, data.output, data.browserResult);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Agent execution failed.');
    } finally {
      setRunningId(null);
    }
  };

  const handleCopyCode = async (agent: ForgedAgent) => {
    await navigator.clipboard.writeText(agent.executableCode);
    setCopiedId(agent.id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const quickTemplates =
    lang === 'he'
      ? [
          {
            label: 'סוכן Android + APK',
            goal: 'צור סוכן מומחה ל-Android עם שליטה ב-User-Agent נייד ואריזת פרויקט Kotlin WebView APK',
          },
          {
            label: 'סוכן Playwright + User-Agent',
            goal: 'צור סוכן Playwright דפדפן חי שסורק את https://example.com עם User-Agent מותאם ומחלץ מבנה עמוד',
          },
          {
            label: 'סוכן בוס לעסקאות',
            goal: 'צור סוכן בוס אסטרטגי שמנתח הצעות ספקים, מחשב ROI ומוציא את העסקה הכי משתלמת',
          },
          {
            label: 'סוכן מנתח חומר ומסקנות',
            goal: 'צור סוכן שמתמחה בניתוח קבצים, חומרים וייצוא טלגרם והפקת מסקנות אופרטיביות',
          },
        ]
      : [
          {
            label: 'Android + APK Agent',
            goal: 'Create a specialized Android 15 Agent with mobile User-Agent control and Kotlin WebView APK packaging',
          },
          {
            label: 'Playwright + UA Agent',
            goal: 'Create a live Playwright browser agent to inspect https://example.com with custom User-Agent',
          },
          {
            label: 'Executive Boss Agent',
            goal: 'Create an Executive Boss agent to evaluate options, calculate ROI, and rank the best deal',
          },
          {
            label: 'Material Analyst Agent',
            goal: 'Create a dedicated analyst agent to extract structured conclusions from uploaded material',
          },
        ];

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 md:p-6"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-[#0b1017] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-3">
            <Cpu className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                {lang === 'he'
                  ? 'המוח החכם · מפעל סוכנים ופעולות (Agent & Action Forge)'
                  : 'Instant Brain · Specialized Agent & Action Forge'}
              </h2>
              <p className="text-xs text-slate-400">
                {lang === 'he'
                  ? 'מבין מיידית כל חומר או דרישה (Android, Playwright, User-Agent, בוס, ניתוח מידע) ומייצר גם את הסוכן המומחה וגם את הפעולה ביחד'
                  : 'Instantly understands your material or request and synthesizes both a specialized agent and its executable action'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label={lang === 'he' ? 'סגור מפעל סוכנים' : 'Close Agent Forge'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {errorMsg && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          {/* Instant Forge Composer */}
          <div className="rounded-xl border border-slate-800 bg-[#0f1620] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-200">
                {lang === 'he'
                  ? 'הזן חומר, קישור או משימה — והמערכת תייצר סוכן מתמחה + פעולה מיידית:'
                  : 'Describe any task, URL, or material — synthesize a specialized agent + immediate action:'}
              </span>
              <span className="text-xs text-slate-400 tabular-nums">
                {selectedFiles.length > 0
                  ? lang === 'he'
                    ? `${selectedFiles.length} קבצים מחוברים למוח`
                    : `${selectedFiles.length} attached file(s)`
                  : lang === 'he'
                    ? `${agents.length} סוכנים פעילים במערכת`
                    : `${agents.length} active forged agent(s)`}
              </span>
            </div>

            <textarea
              rows={2}
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              placeholder={
                lang === 'he'
                  ? 'למשל: קיבלתי משימת Android עם אתר https://example.com — בנה לי סוכן Android שיודע לסרוק אותו ולטפל בזה...'
                  : 'e.g., We received an Android requirement for https://example.com — forge an Android + UA agent to handle it...'
              }
              className="w-full rounded-lg border border-slate-700/90 bg-[#080c11] p-3 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {quickTemplates.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    disabled={forging}
                    onClick={() => void handleForge(tpl.goal)}
                    className="rounded-lg border border-slate-700/80 bg-[#0b1017] px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-emerald-500/50 hover:text-white whitespace-nowrap"
                  >
                    + {tpl.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={forging || !goalInput.trim()}
                onClick={() => void handleForge()}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-45 whitespace-nowrap"
              >
                {forging
                  ? lang === 'he'
                    ? 'מייצר סוכן ופעולה...'
                    : 'Forging Agent...'
                  : lang === 'he'
                    ? 'ייצר סוכן מתמחה + פעולה'
                    : 'Forge Agent + Action'}
              </button>
            </div>
          </div>

          {/* Live Playwright Capture Result (when an agent ran a live scan) */}
          {liveBrowserCapture && (
            <div className="rounded-xl border border-emerald-500/40 bg-[#0e1620] p-4 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
              <div className="md:col-span-4 flex justify-center">
                <img
                  src={liveBrowserCapture.screenshotDataUrl}
                  alt={liveBrowserCapture.title}
                  className="max-h-56 rounded-lg border border-slate-700 object-contain"
                />
              </div>
              <div className="md:col-span-8 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-emerald-300">
                    {lang === 'he'
                      ? `תוצאת פעולה חיה של הסוכן: ${liveBrowserCapture.title}`
                      : `Live Agent Execution Capture: ${liveBrowserCapture.title}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setLiveBrowserCapture(null)}
                    className="text-slate-400 hover:text-white"
                  >
                    {lang === 'he' ? 'סגור תצוגה' : 'Dismiss'}
                  </button>
                </div>
                <p className="font-mono text-[11px] text-slate-300 break-all" dir="ltr">
                  {liveBrowserCapture.finalUrl} · HTTP {liveBrowserCapture.httpStatus} ·{' '}
                  {liveBrowserCapture.verifiedViewport.width}×{liveBrowserCapture.verifiedViewport.height} · TouchPoints=
                  {liveBrowserCapture.verifiedViewport.maxTouchPoints}
                </p>
                <p className="text-slate-300 line-clamp-3" dir="auto">
                  {liveBrowserCapture.textExcerpt}
                </p>
              </div>
            </div>
          )}

          {/* Forged Agents List */}
          {agents.length === 0 ? (
            <div className="rounded-xl border border-slate-800/80 bg-[#0e141d] p-8 text-center space-y-2">
              <p className="text-sm font-medium text-slate-200">
                {lang === 'he'
                  ? 'עדיין לא נוצרו סוכנים מתמחים בסשן זה'
                  : 'No specialized agents forged yet'}
              </p>
              <p className="text-xs text-slate-400">
                {lang === 'he'
                  ? 'בחר אחת מהתבניות למעלה או שלח כל בקשה בצ׳אט — המערכת תייצר אוטומטית סוכן מומחה + פעולה תואמת.'
                  : 'Pick a quick template above or send any message in Chat to automatically synthesize a specialist agent and action.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {agents.map((agent, idx) => (
                <div
                  key={agent.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#0e151f] p-4 space-y-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {ARCHETYPE_ICON[agent.archetype]}
                        <h3 className="truncate text-sm font-semibold text-slate-100">
                          0{idx + 1}. {lang === 'he' ? agent.heName : agent.name}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onDeleteAgent(agent.id)}
                        className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-300"
                        aria-label={lang === 'he' ? `מחק ${agent.heName}` : `Delete ${agent.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Unboxed clean metadata per frontend-design */}
                    <div className="text-xs text-slate-400">
                      <span>{lang === 'he' ? agent.heSpecialty : agent.specialty}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono tabular-nums" dir="ltr">
                        {agent.userAgentProfile.platform} {agent.userAgentProfile.viewportWidth}×
                        {agent.userAgentProfile.viewportHeight}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">
                        {lang === 'he' ? `${agent.runCount} הרצות` : `${agent.runCount} runs`}
                      </span>
                    </div>

                    {/* Immediate Brain Conclusions */}
                    <div className="border-t border-slate-800/80 pt-2.5 space-y-1 text-xs text-slate-300">
                      {agent.immediateAction.conclusions.slice(0, 3).map((c, cIdx) => (
                        <p key={cIdx} className="leading-relaxed" dir="auto">
                          {cIdx + 1}. {c}
                        </p>
                      ))}
                    </div>

                    {agent.lastExecutionOutput && (
                      <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-3 py-2 text-xs text-emerald-200" dir="auto">
                        {agent.lastExecutionOutput}
                      </div>
                    )}
                  </div>

                  {/* Agent Action Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                    <button
                      type="button"
                      onClick={() => void handleCopyCode(agent)}
                      className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090d12] px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap"
                    >
                      {copiedId === agent.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {copiedId === agent.id
                          ? lang === 'he'
                            ? 'קוד הסוכן הועתק'
                            : 'Agent Code Copied'
                          : agent.executableArtifactName}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={runningId === agent.id}
                      onClick={() => void handleExecuteAgent(agent)}
                      className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
                    >
                      {agent.immediateAction.kind === 'android_apk_scaffold' ? (
                        <Download className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {runningId === agent.id
                          ? lang === 'he'
                            ? 'מבצע פעולה...'
                            : 'Running Action...'
                          : lang === 'he'
                            ? agent.immediateAction.heTitle
                            : agent.immediateAction.title}
                      </span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
