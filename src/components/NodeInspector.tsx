import React, { useState, useEffect } from 'react';
import {
  X,
  Cpu,
  Clock,
  Coins,
  AlertCircle,
  Edit3,
  Save,
  ArrowRight,
  Terminal,
} from 'lucide-react';
import type { WorkflowNode } from '../types/workspace.ts';
import { UI_COPY, type UILang } from '../i18n.ts';

interface NodeInspectorProps {
  lang: UILang;
  node: WorkflowNode | null;
  editable: boolean;
  onClose: () => void;
  onSelectNode: (id: string) => void;
  onSaveEdit: (nodeId: string, label: string, description: string) => Promise<void>;
}

const STATUS_BADGE: Record<WorkflowNode['status'], string> = {
  idle: 'bg-slate-800 text-slate-300 border-slate-700',
  pending: 'bg-slate-800 text-slate-300 border-slate-700',
  queued: 'bg-sky-950 text-sky-300 border-sky-700',
  running: 'bg-emerald-950 text-emerald-300 border-emerald-600',
  verifying: 'bg-violet-950 text-violet-300 border-violet-700',
  completed: 'bg-emerald-950/70 text-emerald-300 border-emerald-700',
  failed: 'bg-rose-950 text-rose-300 border-rose-700',
  paused: 'bg-amber-950 text-amber-300 border-amber-700',
  rolled_back: 'bg-orange-950 text-orange-300 border-orange-700',
};

export const NodeInspector: React.FC<NodeInspectorProps> = ({
  lang,
  node,
  editable,
  onClose,
  onSelectNode,
  onSaveEdit,
}) => {
  const t = UI_COPY[lang];
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (node) {
      setLabel(node.label);
      setDescription(node.description);
      setEditing(false);
    }
  }, [node?.id]);

  if (!node) return null;

  const handleSave = async () => {
    await onSaveEdit(node.id, label, description);
    setEditing(false);
  };

  return (
    <aside
      dir={lang === 'he' ? 'rtl' : 'ltr'}
      className={`fixed top-16 bottom-4 z-20 flex w-[min(380px,92vw)] flex-col rounded-2xl border border-slate-800/90 bg-[#0b1017]/95 shadow-2xl ${
        lang === 'he' ? 'left-4' : 'right-4'
      }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between border-b border-slate-800 px-4 py-3">
        <div className="space-y-1 pr-2">
          <div className="flex items-center gap-2">
            <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${STATUS_BADGE[node.status]}`}>
              {node.status}
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              {node.id} · {node.role || node.kind}
            </span>
          </div>
          <h2 className="text-sm font-semibold text-slate-100">{node.label}</h2>
        </div>

        <div className="flex items-center gap-1">
          {editable && !editing && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              title="Edit Node"
            >
              <Edit3 className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            title="Close Inspector"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4 text-xs">
        {editing ? (
          <div className="space-y-2 rounded-xl border border-slate-700 bg-[#121923] p-3">
            <label className="block text-[11px] font-medium text-slate-300">Label</label>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#0b1016] px-2.5 py-1.5 text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
            <label className="block text-[11px] font-medium text-slate-300">Description</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="w-full rounded-lg border border-slate-700 bg-[#0b1016] px-2.5 py-1.5 text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-lg px-2.5 py-1 text-slate-400 hover:text-slate-200"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-500"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{t.save}</span>
              </button>
            </div>
          </div>
        ) : (
          <p className="leading-relaxed text-slate-300" dir="auto">{node.description}</p>
        )}

        {/* Progress */}
        <div>
          <div className="mb-1 flex justify-between text-[11px] text-slate-400">
            <span>{t.executionProgress}</span>
            <span className="font-mono">{node.progress}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all duration-300 ${
                node.status === 'failed' ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
              style={{ width: `${node.progress}%` }}
            />
          </div>
        </div>

        {/* Real Metered Metrics */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-slate-800 bg-[#111822] p-2.5">
            <div className="flex items-center gap-1 text-[10px] text-slate-400">
              <Cpu className="h-3 w-3 text-sky-400" />
              <span>{t.tokens}</span>
            </div>
            <div className="mt-1 font-mono text-xs font-semibold text-slate-100">
              {node.metrics.tokensIn + node.metrics.tokensOut}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#111822] p-2.5">
            <div className="flex items-center gap-1 text-[10px] text-slate-400">
              <Clock className="h-3 w-3 text-emerald-400" />
              <span>{t.duration}</span>
            </div>
            <div className="mt-1 font-mono text-xs font-semibold text-slate-100">
              {node.metrics.durationMs} ms
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#111822] p-2.5">
            <div className="flex items-center gap-1 text-[10px] text-slate-400">
              <Coins className="h-3 w-3 text-amber-400" />
              <span>{t.cost}</span>
            </div>
            <div className="mt-1 font-mono text-xs font-semibold text-slate-100">
              ${node.metrics.costUsd.toFixed(5)}
            </div>
          </div>
        </div>

        {/* Error Banner */}
        {node.error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-800/70 bg-rose-950/40 p-3 text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <div>
              <div className="font-semibold">{t.executionError}</div>
              <div className="mt-0.5 text-[11px]">{node.error}</div>
            </div>
          </div>
        )}

        {/* Dependencies */}
        {node.dependencies.length > 0 && (
          <div>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {t.upstreamDeps}
            </div>
            <div className="flex flex-wrap gap-1.5" dir="ltr">
              {node.dependencies.map((dep) => (
                <button
                  key={dep}
                  type="button"
                  onClick={() => onSelectNode(dep)}
                  className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-300 hover:border-emerald-500/50 hover:text-white"
                >
                  <span>{dep}</span>
                  <ArrowRight className="h-3 w-3 text-slate-500" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Inputs */}
        {node.inputs && Object.keys(node.inputs).length > 0 && (
          <div>
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {t.inputs}
            </div>
            <pre dir="ltr" className="max-h-40 overflow-auto rounded-xl border border-slate-800 bg-[#090d12] p-2.5 font-mono text-[11px] text-slate-300">
              {JSON.stringify(node.inputs, null, 2)}
            </pre>
          </div>
        )}

        {/* Outputs */}
        {node.outputs && Object.keys(node.outputs).length > 0 && (
          <div>
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {t.outputs}
            </div>
            <pre dir="ltr" className="max-h-48 overflow-auto rounded-xl border border-slate-800 bg-[#090d12] p-2.5 font-mono text-[11px] text-emerald-200/90">
              {JSON.stringify(node.outputs, null, 2)}
            </pre>
          </div>
        )}

        {/* Execution Logs */}
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <Terminal className="h-3.5 w-3.5" />
            <span>{t.logs(node.logs.length)}</span>
          </div>
          <div className="space-y-1.5 rounded-xl border border-slate-800 bg-[#090d12] p-2.5" dir="ltr">
            {node.logs.length === 0 ? (
              <div className="text-[11px] text-slate-500">{t.awaitingLogs}</div>
            ) : (
              node.logs.map((l, idx) => (
                <div key={idx} className="font-mono text-[11px] leading-snug">
                  <span className="text-slate-500">[{new Date(l.ts).toLocaleTimeString()}] </span>
                  <span
                    className={
                      l.level === 'error'
                        ? 'text-rose-400'
                        : l.level === 'warn'
                          ? 'text-amber-300'
                          : l.level === 'success'
                            ? 'text-emerald-400'
                            : 'text-slate-300'
                    }
                  >
                    {l.message}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </aside>
  );
};
