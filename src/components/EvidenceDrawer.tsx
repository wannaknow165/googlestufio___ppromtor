import React, { useState } from 'react';
import {
  X,
  FileText,
  GitBranch,
  FlaskConical,
  Database,
  Download,
  Copy,
  Check,
  Trash2,
  Camera,
} from 'lucide-react';
import type { EvidenceBundle, KnowledgeEntry } from '../types/workspace.ts';
import { UI_COPY, type UILang } from '../i18n.ts';

interface EvidenceDrawerProps {
  lang: UILang;
  open: boolean;
  evidence: EvidenceBundle | null;
  knowledge: KnowledgeEntry[];
  runningTests: boolean;
  onClose: () => void;
  onRunTests: () => Promise<void>;
  onCaptureSnapshot: () => Promise<void>;
  onDeleteKnowledge: (id: string) => Promise<void>;
}

type Tab = 'diagrams' | 'reports' | 'tests' | 'knowledge';

export const EvidenceDrawer: React.FC<EvidenceDrawerProps> = ({
  lang,
  open,
  evidence,
  knowledge,
  runningTests,
  onClose,
  onRunTests,
  onCaptureSnapshot,
  onDeleteKnowledge,
}) => {
  const t = UI_COPY[lang];
  const [tab, setTab] = useState<Tab>('diagrams');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!open) return null;

  const copyText = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const downloadMarkdown = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div dir={lang === 'he' ? 'rtl' : 'ltr'} className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4">
      <div className="flex h-[min(86vh,760px)] w-[min(960px,96vw)] flex-col rounded-2xl border border-slate-700 bg-[#0d131b] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold text-slate-100">{t.evTitle}</h2>
            <p className="text-xs text-slate-400">
              {evidence
                ? `Run ${evidence.runId} · ${new Date(evidence.generatedAt).toLocaleString()}`
                : t.evSubDefault}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close Evidence drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 border-b border-slate-800 bg-[#0a0f15] px-5 pt-2">
          {(
            [
              ['diagrams', t.evDiagrams, GitBranch],
              ['reports', t.evReports, FileText],
              ['tests', t.evTests, FlaskConical],
              ['knowledge', t.evKnowledge(knowledge.length), Database],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center gap-1.5 border-b-2 px-3.5 py-2 text-xs font-medium transition-colors ${
                tab === id
                  ? 'border-emerald-400 text-emerald-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {tab === 'diagrams' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-800 bg-[#111822] p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-slate-200">System Architecture (Mermaid)</h3>
                  {evidence && (
                    <button
                      type="button"
                      onClick={() => copyText('arch', evidence.architectureMermaid)}
                      className="flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                    >
                      {copiedKey === 'arch' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                      <span>Copy</span>
                    </button>
                  )}
                </div>
                <pre className="max-h-96 overflow-auto rounded-lg bg-[#080b10] p-3 font-mono text-[11px] text-emerald-200/90">
                  {evidence?.architectureMermaid || 'Run a system scan or workflow to populate.'}
                </pre>
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#111822] p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-slate-200">Workflow Graph (Mermaid)</h3>
                  {evidence && (
                    <button
                      type="button"
                      onClick={() => copyText('wf', evidence.workflowMermaid)}
                      className="flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                    >
                      {copiedKey === 'wf' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                      <span>Copy</span>
                    </button>
                  )}
                </div>
                <pre className="max-h-96 overflow-auto rounded-lg bg-[#080b10] p-3 font-mono text-[11px] text-sky-200/90">
                  {evidence?.workflowMermaid || 'Plan a workflow to generate its Mermaid specification.'}
                </pre>
              </div>
            </div>
          )}

          {tab === 'reports' && (
            <div className="space-y-4">
              {evidence && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-slate-800 bg-[#111822] p-4 space-y-2">
                    <h3 className="font-semibold text-emerald-300">Recommendations</h3>
                    <ul className="list-disc pl-4 space-y-1 text-slate-300">
                      {evidence.recommendations.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#111822] p-4 space-y-2">
                    <h3 className="font-semibold text-amber-300">Unresolved Issues</h3>
                    {evidence.unresolvedIssues.length === 0 ? (
                      <p className="text-slate-400">No unresolved issues detected.</p>
                    ) : (
                      <ul className="list-disc pl-4 space-y-1 text-rose-200">
                        {evidence.unresolvedIssues.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-slate-800 bg-[#111822] p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-slate-200">Execution Report &amp; Technical Documentation</h3>
                  {evidence && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadMarkdown(
                          `wanna-evidence-${evidence.runId}.md`,
                          `${evidence.executionReportMd}\n\n---\n\n${evidence.technicalDocsMd}`,
                        )
                      }
                      className="flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download .md</span>
                    </button>
                  )}
                </div>
                <pre className="max-h-96 overflow-auto rounded-lg bg-[#080b10] p-3 font-mono text-[11px] text-slate-200 whitespace-pre-wrap">
                  {evidence
                    ? `${evidence.executionReportMd}\n\n${evidence.technicalDocsMd}`
                    : 'Execute a workflow or run diagnostics to compile the execution report.'}
                </pre>
              </div>
            </div>
          )}

          {tab === 'tests' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#111822] p-4">
                <div>
                  <h3 className="font-semibold text-slate-200">Live Automated Verification</h3>
                  <p className="text-[11px] text-slate-400">
                    Executes real Node.js test suites (`node --test *.test.cjs`) and captures 3D operational snapshots.
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={runningTests}
                    onClick={onRunTests}
                    className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <FlaskConical className="h-3.5 w-3.5" />
                    <span>{runningTests ? 'Running Suite...' : 'Run Test Suite'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onCaptureSnapshot}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span>Capture 3D Evidence</span>
                  </button>
                </div>
              </div>

              {evidence?.testResults && (
                <div className="rounded-xl border border-slate-800 bg-[#111822] p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">
                      Test Summary: {evidence.testResults.passed}/{evidence.testResults.total} Passed ({evidence.testResults.durationMs}ms)
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 font-mono text-[10px] uppercase ${
                        evidence.testResults.ok
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-700'
                          : 'bg-rose-950 text-rose-300 border border-rose-700'
                      }`}
                    >
                      {evidence.testResults.ok ? 'VERIFIED PASS' : 'FAILED'}
                    </span>
                  </div>
                  <pre className="max-h-60 overflow-auto rounded-lg bg-[#080b10] p-3 font-mono text-[11px] text-slate-300">
                    {evidence.testResults.output}
                  </pre>
                </div>
              )}

              {evidence && evidence.screenshots.length > 0 && (
                <div className="space-y-2">
                  <h3 className="font-semibold text-slate-200">Captured 3D Operational Screenshots</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {evidence.screenshots.map((shot) => (
                      <div key={shot.id} className="rounded-xl border border-slate-800 bg-[#111822] p-2.5 space-y-2">
                        <img src={shot.dataUrl} alt={shot.label} className="w-full rounded-lg border border-slate-800" />
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>{shot.label}</span>
                          <a
                            href={shot.dataUrl}
                            download={`${shot.id}.png`}
                            className="text-emerald-400 hover:underline"
                          >
                            Download PNG
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'knowledge' && (
            <div className="space-y-3">
              {knowledge.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-slate-800 bg-[#111822] p-3.5 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                            entry.outcome === 'verified_success'
                              ? 'bg-emerald-950 text-emerald-300'
                              : entry.outcome === 'failure_lesson'
                                ? 'bg-rose-950 text-rose-300'
                                : 'bg-sky-950 text-sky-300'
                          }`}
                        >
                          {entry.outcome.replace('_', ' ')}
                        </span>
                        <span className="font-semibold text-slate-100">{entry.title}</span>
                      </div>
                      <p className="mt-1 text-slate-300">{entry.summary}</p>
                      <p className="mt-1 text-[11px] text-emerald-300/90">Lesson: {entry.lesson}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteKnowledge(entry.id)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                      title="Delete Knowledge Entry"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 pt-1">
                    <span>Tags: {entry.tags.join(', ')}</span>
                    <span>Reused {entry.reuseCount}x · {new Date(entry.createdAt).toLocaleDateString()}</span>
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
