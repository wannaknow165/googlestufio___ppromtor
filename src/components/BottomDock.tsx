import React from 'react';
import {
  ChevronDown,
  ChevronUp,
  Layers,
  Workflow,
  Eye,
  EyeOff,
  RefreshCw,
  FlaskConical,
  Camera,
  FileCheck2,
  Compass,
  Cloud,
} from 'lucide-react';

import { UI_COPY, type UILang } from '../i18n.ts';

interface BottomDockProps {
  lang: UILang;
  collapsed: boolean;
  onToggleCollapse: () => void;
  viewMode: 'architecture' | 'workflow';
  hasWorkflow: boolean;
  onChangeViewMode: (mode: 'architecture' | 'workflow') => void;
  onCameraPreset: (preset: 'overview' | 'top' | 'workflow') => void;
  labelsVisible: boolean;
  onToggleLabels: () => void;
  onRescanSystem: () => void;
  onRunTests: () => void;
  onCaptureSnapshot: () => void;
  onOpenEvidence: () => void;
  onOpenGoogle: () => void;
  googleConnected: boolean;
  runningTests: boolean;
}

export const BottomDock: React.FC<BottomDockProps> = ({
  lang,
  collapsed,
  onToggleCollapse,
  viewMode,
  hasWorkflow,
  onChangeViewMode,
  onCameraPreset,
  labelsVisible,
  onToggleLabels,
  onRescanSystem,
  onRunTests,
  onCaptureSnapshot,
  onOpenEvidence,
  onOpenGoogle,
  googleConnected,
  runningTests,
}) => {
  const t = UI_COPY[lang];
  return (
    <div
      dir={lang === 'he' ? 'rtl' : 'ltr'}
      className={`fixed bottom-4 left-1/2 z-10 -translate-x-1/2 flex flex-col items-center max-w-[94vw] ${
        lang === 'he' ? 'xl:left-[calc(50%-210px)]' : 'xl:left-[calc(50%+210px)]'
      }`}
    >
      <button
        type="button"
        onClick={onToggleCollapse}
        className="mb-1.5 flex items-center gap-1.5 rounded-t-xl border border-slate-700/80 bg-[#0d131b] px-3 py-1 text-[11px] font-medium text-slate-300 hover:text-white"
      >
        {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        <span>{collapsed ? t.showControls : t.hideControls}</span>
      </button>

      {!collapsed && (
        <div className="flex flex-wrap items-center justify-center gap-1 rounded-2xl border border-slate-800 bg-[#0d131b]/95 px-2.5 py-1.5 shadow-2xl">
          {/* Scene Mode Switch */}
          <div className="flex rounded-xl border border-slate-800 bg-[#080c11] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => onChangeViewMode('architecture')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium transition-colors ${
                viewMode === 'architecture'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>{t.architecture}</span>
            </button>
            <button
              type="button"
              disabled={!hasWorkflow}
              onClick={() => onChangeViewMode('workflow')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium transition-colors disabled:opacity-40 ${
                viewMode === 'workflow'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Workflow className="h-3.5 w-3.5" />
              <span>{t.liveWorkflow}</span>
            </button>
          </div>

          <div className="h-5 w-px bg-slate-800 mx-0.5 hidden sm:block" />

          {/* Camera Presets */}
          <div className="flex items-center gap-1 text-[11px]">
            <Compass className="h-3.5 w-3.5 text-slate-500 ml-1" />
            {(
              [
                ['overview', t.orbit],
                ['workflow', t.lane],
                ['top', t.top],
              ] as const
            ).map(([preset, label]) => (
              <button
                key={preset}
                type="button"
                onClick={() => onCameraPreset(preset)}
                className="rounded-lg border border-slate-800 bg-[#121923] px-2 py-1.5 text-slate-300 hover:border-slate-600 hover:text-white"
              >
                {label}
              </button>
            ))}
          </div>

          <div className="h-5 w-px bg-slate-800 mx-0.5 hidden sm:block" />

          {/* Operational Actions */}
          <div className="flex items-center gap-1 text-[11px]">
            <button
              type="button"
              onClick={onToggleLabels}
              className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#121923] px-2.5 py-1.5 text-slate-300 hover:border-slate-600 hover:text-white"
              title={t.labels}
            >
              {labelsVisible ? <Eye className="h-3.5 w-3.5 text-emerald-400" /> : <EyeOff className="h-3.5 w-3.5" />}
              <span className="hidden md:inline">{t.labels}</span>
            </button>

            <button
              type="button"
              onClick={onRescanSystem}
              className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#121923] px-2.5 py-1.5 text-slate-300 hover:border-slate-600 hover:text-white"
              title={t.rescan}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{t.rescan}</span>
            </button>

            <button
              type="button"
              disabled={runningTests}
              onClick={onRunTests}
              className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#121923] px-2.5 py-1.5 text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-50"
              title={t.runTests}
            >
              <FlaskConical className="h-3.5 w-3.5 text-sky-400" />
              <span className="hidden sm:inline">{runningTests ? t.testing : t.runTests}</span>
            </button>

            <button
              type="button"
              onClick={onCaptureSnapshot}
              className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#121923] px-2.5 py-1.5 text-slate-300 hover:border-slate-600 hover:text-white"
              title={t.evCapture3d}
              aria-label={t.evCapture3d}
            >
              <Camera className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onOpenGoogle}
              className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-medium transition-colors ${
                googleConnected
                  ? 'border-sky-500/40 bg-sky-950/50 text-sky-300 hover:bg-sky-900/50'
                  : 'border-slate-800 bg-[#121923] text-slate-300 hover:border-slate-600 hover:text-white'
              }`}
              title={t.workspaceBtn}
            >
              <Cloud className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t.workspaceBtn}</span>
            </button>

            <button
              type="button"
              onClick={onOpenEvidence}
              className="flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-950/50 px-2.5 py-1.5 font-medium text-emerald-300 hover:bg-emerald-900/50"
            >
              <FileCheck2 className="h-3.5 w-3.5" />
              <span>{t.evidenceBtn}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
