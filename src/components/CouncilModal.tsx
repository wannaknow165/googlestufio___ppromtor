import React, { useState, useEffect } from 'react';
import {
  X,
  Trophy,
  Copy,
  Check,
  ExternalLink,
  Sparkles,
  Play,
  Award,
} from 'lucide-react';
import type {
  CouncilEntryInput,
  CouncilLeaderboardResult,
  CouncilPromptPack,
  CouncilSeatId,
} from '../types/workspace.ts';
import type { UILang } from '../i18n.ts';

interface CouncilModalProps {
  lang: UILang;
  open: boolean;
  initialGoal: string;
  attachedFiles: string[];
  onClose: () => void;
  onSendSynthesisToChat: (title: string, text: string) => void;
}

export const CouncilModal: React.FC<CouncilModalProps> = ({
  lang,
  open,
  initialGoal,
  attachedFiles,
  onClose,
  onSendSynthesisToChat,
}) => {
  const isRtl = lang === 'he';
  const [goal, setGoal] = useState(initialGoal || '');
  const [packs, setPacks] = useState<CouncilPromptPack[]>([]);
  const [responses, setResponses] = useState<Record<CouncilSeatId, string>>({
    claude: '',
    fable: '',
    deepseek: '',
  });
  const [serverAvailable, setServerAvailable] = useState(false);
  const [loadingPacks, setLoadingPacks] = useState(false);
  const [runningServer, setRunningServer] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [copiedSeat, setCopiedSeat] = useState<string | null>(null);
  const [leaderboard, setLeaderboard] = useState<CouncilLeaderboardResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open && initialGoal.trim() && !goal.trim()) {
      setGoal(initialGoal);
    }
  }, [open, initialGoal, goal]);

  useEffect(() => {
    if (!open) return;
    fetch('/api/council/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setServerAvailable(Boolean(d.anyServerModelConfigured));
      })
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  const handlePrepare = async () => {
    if (!goal.trim()) return;
    setLoadingPacks(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/council/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: goal.trim(), files: attachedFiles, depth: 'long' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to prepare prompts');
      setPacks(data.packs || []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to prepare prompts.');
    } finally {
      setLoadingPacks(false);
    }
  };

  const handleRunServerModels = async () => {
    if (!goal.trim()) return;
    setRunningServer(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/council/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: goal.trim(), files: attachedFiles, depth: 'long' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Server council execution failed');
      const next = { ...responses };
      for (const e of (data.entries || []) as CouncilEntryInput[]) {
        next[e.seatId] = e.response;
      }
      setResponses(next);
      if (data.leaderboard) setLeaderboard(data.leaderboard);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Server council failed.');
    } finally {
      setRunningServer(false);
    }
  };

  const handleEvaluate = async () => {
    if (!goal.trim()) return;
    setEvaluating(true);
    setErrorMsg(null);
    try {
      const entries: CouncilEntryInput[] = [
        { seatId: 'claude', seatName: 'Claude (Deep Thinking)', source: 'user_pasted', response: responses.claude },
        { seatId: 'fable', seatName: 'Fable / Omni Strategist', source: 'user_pasted', response: responses.fable },
        { seatId: 'deepseek', seatName: 'DeepSeek R1 (Long Reasoning)', source: 'user_pasted', response: responses.deepseek },
      ];
      const res = await fetch('/api/council/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: goal.trim(), entries, saveToRag: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to evaluate council');
      setLeaderboard(data.leaderboard);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to evaluate responses.');
    } finally {
      setEvaluating(false);
    }
  };

  const copyPrompt = async (seatId: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedSeat(seatId);
    setTimeout(() => setCopiedSeat(null), 1600);
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-3 md:p-6"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-700/90 bg-[#0c1219] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-500/35 bg-amber-500/15">
              <Trophy className="h-4 w-4 text-amber-400" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                {lang === 'he'
                  ? 'מועצת מודלים לחשיבה ארוכה · מדור הדירוגים (Claude · Fable/Omni · DeepSeek R1)'
                  : 'Deep-Thinking Multi-Model Council & Leaderboard'}
              </h2>
              <p className="text-[11px] text-slate-400">
                {lang === 'he'
                  ? 'עובד ללא צורך במפתחות מזויפים: הכן 3 פרומפטים מותאמים, הדבק תשובות וקבל דירוג 0–100 + העסקה המנצחת'
                  : 'Zero-Key ready: generate tailored prompts for Claude, Fable/Omni & DeepSeek R1, paste responses, and rank 0–100'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label={lang === 'he' ? 'סגור מועצת מודלים' : 'Close Council Modal'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          {/* Goal & Prepare Bar */}
          <div className="rounded-xl border border-slate-800 bg-[#101722] p-4 space-y-2.5">
            <label className="block text-xs font-medium text-slate-200">
              {lang === 'he' ? 'משימה / עסקה להשוואה וחשיבה ארוכה' : 'Goal / Deal Objective for Council'}
            </label>
            <textarea
              rows={2}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder={
                lang === 'he'
                  ? 'לדוגמה: השווה חלופות ארכיטקטורה ועלויות למערכת הזמנות אוטומטית והוצא את העסקה הכי משתלמת...'
                  : 'Describe the system, deal, or architecture decision to evaluate across all 3 seats...'
              }
              className="w-full rounded-lg border border-slate-700 bg-[#0b1017] p-2.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400">
                {attachedFiles.length > 0
                  ? lang === 'he'
                    ? `מצורפים אוטומטית ${attachedFiles.length} קבצים לפרומפטים`
                    : `${attachedFiles.length} attached file(s) included`
                  : lang === 'he'
                    ? 'ללא מפתחות? לחץ "הכן 3 פרומפטים", העתק למודלים והדבק תשובות לדירוג.'
                    : 'Zero-Key workflow: click Prepare 3 Prompts, copy to models, and paste answers below.'}
              </span>
              <div className="flex items-center gap-2">
                {serverAvailable && (
                  <button
                    type="button"
                    disabled={runningServer || !goal.trim()}
                    onClick={handleRunServerModels}
                    className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-950/50 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-900/50 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>{runningServer ? 'מריץ...' : lang === 'he' ? 'הרץ API מהשרת' : 'Run Server APIs'}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={loadingPacks || !goal.trim()}
                  onClick={handlePrepare}
                  className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {loadingPacks
                      ? lang === 'he'
                        ? 'מכין...'
                        : 'Preparing...'
                      : lang === 'he'
                        ? 'הכן 3 פרומפטים לחשיבה ארוכה'
                        : 'Prepare 3 Deep-Thinking Prompts'}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* 3 Model Seats */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(
              [
                {
                  id: 'claude' as CouncilSeatId,
                  title: lang === 'he' ? 'קלאוד (Claude)' : 'Claude (Deep Thinking)',
                  sub: lang === 'he' ? 'ארכיטקטורה, מקרי קצה ואבטחה' : 'Architecture & Edge Cases',
                  url: 'https://claude.ai/new',
                },
                {
                  id: 'fable' as CouncilSeatId,
                  title: lang === 'he' ? 'פייבל / Omni' : 'Fable / Omni Strategist',
                  sub: lang === 'he' ? 'עסקה מיטבית, עלות-תועלת ו־MVP' : 'Deal ROI & Tradeoffs',
                  url: 'https://gemini.google.com/app',
                },
                {
                  id: 'deepseek' as CouncilSeatId,
                  title: lang === 'he' ? 'דיפסיק R1' : 'DeepSeek R1',
                  sub: lang === 'he' ? 'לוגיקה ארוכה, אימות וסיכונים' : 'Extended Reasoning & QA',
                  url: 'https://chat.deepseek.com/',
                },
              ] as const
            ).map((seat) => {
              const pack = packs.find((p) => p.seatId === seat.id);
              return (
                <div
                  key={seat.id}
                  className="flex flex-col rounded-xl border border-slate-800 bg-[#0f1620] p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-100">{seat.title}</h3>
                      <p className="text-[10px] text-slate-400">{seat.sub}</p>
                    </div>
                    <a
                      href={seat.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300 hover:text-white"
                    >
                      <span>{lang === 'he' ? 'פתח' : 'Open'}</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </div>

                  {pack && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>{lang === 'he' ? 'פרומפט מותאם:' : 'Tailored Prompt:'}</span>
                        <button
                          type="button"
                          onClick={() => copyPrompt(seat.id, pack.prompt)}
                          className="flex items-center gap-1 text-emerald-300 hover:text-emerald-200"
                        >
                          {copiedSeat === seat.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          <span>{copiedSeat === seat.id ? (lang === 'he' ? 'הועתק' : 'Copied') : lang === 'he' ? 'העתק פרומפט' : 'Copy Prompt'}</span>
                        </button>
                      </div>
                      <pre
                        dir="auto"
                        className="max-h-24 overflow-y-auto rounded bg-[#090d12] p-2 text-[10px] text-slate-300 whitespace-pre-wrap"
                      >
                        {pack.prompt}
                      </pre>
                    </div>
                  )}

                  <div className="flex-1 flex flex-col">
                    <label className="mb-1 text-[10px] font-medium text-slate-300">
                      {lang === 'he' ? `הדבק כאן את תשובת ${seat.title}:` : `Paste ${seat.title} response:`}
                    </label>
                    <textarea
                      rows={4}
                      dir="auto"
                      value={responses[seat.id]}
                      onChange={(e) => setResponses((prev) => ({ ...prev, [seat.id]: e.target.value }))}
                      placeholder={
                        lang === 'he'
                          ? 'הדבק את תשובת המודל כדי לדרג במדור הדירוגים...'
                          : 'Paste model answer here for deterministic 0–100 scoring...'
                      }
                      className="w-full flex-1 rounded-lg border border-slate-700 bg-[#090d12] p-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={evaluating || !goal.trim()}
              onClick={handleEvaluate}
              className="flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              <Trophy className="h-4 w-4" />
              <span>
                {evaluating
                  ? lang === 'he'
                    ? 'מדרג תשובות...'
                    : 'Scoring...'
                  : lang === 'he'
                    ? 'דרג במדור הדירוגים והפק עסקה מנצחת'
                    : 'Rank Models & Synthesize Best Deal'}
              </span>
            </button>
          </div>

          {/* Leaderboard Result */}
          {leaderboard && (
            <div className="rounded-2xl border border-amber-500/35 bg-[#111823] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-amber-300 font-semibold text-sm">
                  <Award className="h-4 w-4" />
                  <span>{lang === 'he' ? 'מדור הדירוגים הרשמי (0–100)' : 'Model Council Leaderboard (0–100)'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSendSynthesisToChat('מועצת המודלים · העסקה המנצחת', leaderboard.bestDealSynthesis);
                    onClose();
                  }}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  {lang === 'he' ? 'שלח עסקה מנצחת לצ׳אט (נשמר ב־RAG)' : 'Send Winning Deal to Chat'}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {leaderboard.leaderboard.map((entry) => (
                  <div
                    key={entry.seatId}
                    className={`rounded-xl border p-3 space-y-2 ${
                      entry.rank === 1 && entry.totalScore > 0
                        ? 'border-amber-400/60 bg-amber-950/20'
                        : 'border-slate-800 bg-[#0b1017]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-100">
                        #{entry.rank} · {entry.seatName}
                      </span>
                      <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-xs font-bold text-amber-300">
                        {entry.totalScore}/100
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all"
                        style={{ width: `${Math.min(100, entry.totalScore)}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-[10px] text-slate-400" dir="ltr">
                      <span>Coverage: {entry.breakdown.requirementCoverage}/25</span>
                      <span>Depth: {entry.breakdown.reasoningDepth}/25</span>
                      <span>Security: {entry.breakdown.safetyAndControls}/20</span>
                      <span>Deal/ROI: {entry.breakdown.dealOptimization}/15</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#090d12] p-3 text-xs text-slate-200 whitespace-pre-wrap" dir="auto">
                {leaderboard.bestDealSynthesis}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
