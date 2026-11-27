import React, { useState, useEffect } from 'react';
import {
  X,
  Globe,
  Smartphone,
  UserCog,
  Play,
  Copy,
  Check,
  Download,
  Sparkles,
  ShieldCheck,
  Code2,
} from 'lucide-react';
import type {
  BrowserDevicePresetId,
  BrowserInspectResult,
  UserAgentProfile,
} from '../types/workspace.ts';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import type { UILang } from '../i18n.ts';

interface BrowserAndroidModalProps {
  lang: UILang;
  open: boolean;
  onClose: () => void;
  onSendToOrchestrator: (goal: string) => void;
}

type LabTab = 'playwright' | 'user_agent' | 'android';

export const BrowserAndroidModal: React.FC<BrowserAndroidModalProps> = ({
  lang,
  open,
  onClose,
  onSendToOrchestrator,
}) => {
  const isRtl = lang === 'he';
  const { isInstallable, isInstalled, install } = usePWAInstall();

  const [tab, setTab] = useState<LabTab>('playwright');
  const [presets, setPresets] = useState<UserAgentProfile[]>([]);
  const [presetId, setPresetId] = useState<BrowserDevicePresetId>('android_pixel8');
  const [userAgent, setUserAgent] = useState(
    'Mozilla/5.0 (Linux; Android 15; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.6998.95 Mobile Safari/537.36',
  );
  const [viewportWidth, setViewportWidth] = useState(412);
  const [viewportHeight, setViewportHeight] = useState(915);
  const [isMobile, setIsMobile] = useState(true);
  const [hasTouch, setHasTouch] = useState(true);

  const [targetUrl, setTargetUrl] = useState('https://example.com');
  const [inspecting, setInspecting] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [downloadingApkZip, setDownloadingApkZip] = useState(false);
  const [result, setResult] = useState<BrowserInspectResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copiedSpec, setCopiedSpec] = useState(false);

  // Android project generator fields
  const [androidAppName, setAndroidAppName] = useState('WANNA 3D AI');
  const [androidPackage, setAndroidPackage] = useState('com.wannaknow.workspace');
  const [androidUrl, setAndroidUrl] = useState(() =>
    typeof window !== 'undefined' ? window.location.origin : 'https://example.com',
  );

  useEffect(() => {
    if (!open) return;
    fetch('/api/browser/profile')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.presets) setPresets(data.presets);
        if (data?.activeProfile) {
          const p = data.activeProfile as UserAgentProfile;
          setPresetId(p.presetId);
          setUserAgent(p.userAgent);
          setViewportWidth(p.viewportWidth);
          setViewportHeight(p.viewportHeight);
          setIsMobile(p.isMobile);
          setHasTouch(p.hasTouch);
        }
      })
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  const handleSelectPreset = (id: BrowserDevicePresetId) => {
    setPresetId(id);
    const found = presets.find((p) => p.presetId === id);
    if (found) {
      setUserAgent(found.userAgent);
      setViewportWidth(found.viewportWidth);
      setViewportHeight(found.viewportHeight);
      setIsMobile(found.isMobile);
      setHasTouch(found.hasTouch);
    }
  };

  const handleSaveProfile = async () => {
    setSavingProfile(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/browser/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          presetId,
          userAgent,
          viewportWidth,
          viewportHeight,
          isMobile,
          hasTouch,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save profile');
      const saved = data.activeProfile as UserAgentProfile;
      setUserAgent(saved.userAgent);
      setViewportWidth(saved.viewportWidth);
      setViewportHeight(saved.viewportHeight);
      setStatusMsg(
        lang === 'he'
          ? 'פרופיל ה־User-Agent והתצוגה נשמר כברירת מחדל בשרת.'
          : 'Active User-Agent & device profile saved on server.',
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save User-Agent profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRunInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUrl.trim() || inspecting) return;
    setInspecting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/browser/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: targetUrl.trim(),
          profile: {
            presetId,
            userAgent,
            viewportWidth,
            viewportHeight,
            isMobile,
            hasTouch,
          },
          saveToEvidence: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Playwright inspection failed');
      setResult(data.result as BrowserInspectResult);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Playwright inspection failed.');
    } finally {
      setInspecting(false);
    }
  };

  const handleCopySpec = async () => {
    if (!result?.playwrightSpecCode) return;
    await navigator.clipboard.writeText(result.playwrightSpecCode);
    setCopiedSpec(true);
    setTimeout(() => setCopiedSpec(false), 1800);
  };

  const handleDownloadAndroidZip = async () => {
    setDownloadingApkZip(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/android/bundle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appName: androidAppName,
          packageName: androidPackage,
          targetUrl: androidUrl,
          userAgent,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to generate Android bundle');
      }
      const blob = await res.blob();
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = `${androidPackage.replace(/\./g, '-')}-android-studio.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(dlUrl);
      setStatusMsg(
        lang === 'he'
          ? 'חבילת פרויקט Android Studio (Kotlin WebView + User-Agent מותאם) הורדה בהצלחה!'
          : 'Android Studio Kotlin WebView project archive downloaded!',
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Android bundle export failed.');
    } finally {
      setDownloadingApkZip(false);
    }
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-3 md:p-6"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700/90 bg-[#0c1219] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/15">
              <Globe className="h-4 w-4 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                {lang === 'he'
                  ? 'מעבדת Playwright, אמולציית Android ושליטה ב־User-Agent'
                  : 'Playwright Browser Engine, Android Lab & User-Agent Control'}
              </h2>
              <p className="text-[11px] text-slate-400">
                {lang === 'he'
                  ? 'דפדפן Chromium חי בצד שרת, הדמיית מכשירי אנדרואיד ומגע, שליטה מלאה ב־User-Agent וייצוא פרויקט Android Studio'
                  : 'Live headless Chromium inspection, Android touch/viewport emulation, custom User-Agent control & Android APK scaffold'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label={lang === 'he' ? 'סגור מעבדת Playwright ו-Android' : 'Close Playwright & Android Lab'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-slate-800 bg-[#090e14] px-5 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => setTab('playwright')}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-medium transition-colors ${
              tab === 'playwright'
                ? 'bg-emerald-600 text-white'
                : 'border border-slate-800 bg-[#111823] text-slate-300 hover:text-white'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            <span>{lang === 'he' ? 'דפדפן Playwright חי' : 'Playwright Live Browser'}</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('user_agent')}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-medium transition-colors ${
              tab === 'user_agent'
                ? 'bg-emerald-600 text-white'
                : 'border border-slate-800 bg-[#111823] text-slate-300 hover:text-white'
            }`}
          >
            <UserCog className="h-3.5 w-3.5" />
            <span>{lang === 'he' ? 'שליטה ב־User-Agent' : 'User-Agent Control'}</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('android')}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-medium transition-colors ${
              tab === 'android'
                ? 'bg-emerald-600 text-white'
                : 'border border-slate-800 bg-[#111823] text-slate-300 hover:text-white'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span>{lang === 'he' ? 'יכולות Android וייצוא APK' : 'Android & APK Studio'}</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}
          {statusMsg && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-200">
              {statusMsg}
            </div>
          )}

          {tab === 'playwright' && (
            <div className="space-y-4">
              <form onSubmit={handleRunInspect} className="rounded-xl border border-slate-800 bg-[#101722] p-4 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="md:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-300 mb-1">
                      {lang === 'he' ? 'כתובת אתר ציבורית לסריקה (https://)' : 'Public Target URL (https://)'}
                    </label>
                    <input
                      type="url"
                      required
                      dir="ltr"
                      value={targetUrl}
                      onChange={(e) => setTargetUrl(e.target.value)}
                      placeholder="https://example.com"
                      className="w-full rounded-lg border border-slate-700 bg-[#0b1017] px-3 py-2 text-xs font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-300 mb-1">
                      {lang === 'he' ? 'מכשיר / פרופיל אג׳נט' : 'Device / User-Agent Preset'}
                    </label>
                    <select
                      value={presetId}
                      onChange={(e) => handleSelectPreset(e.target.value as BrowserDevicePresetId)}
                      className="w-full rounded-lg border border-slate-700 bg-[#0b1017] px-2.5 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    >
                      {presets.map((p) => (
                        <option key={p.presetId} value={p.presetId}>
                          {lang === 'he' ? p.heLabel : p.label}
                        </option>
                      ))}
                      <option value="custom">
                        {lang === 'he' ? 'פרופיל User-Agent מותאם אישית' : 'Custom User-Agent Profile'}
                      </option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2 text-[11px] text-slate-400">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                    <span dir="ltr" className="font-mono">
                      {viewportWidth}×{viewportHeight} · {isMobile ? 'Mobile' : 'Desktop'} ·{' '}
                      {hasTouch ? 'Touch=ON' : 'Touch=OFF'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTab('user_agent')}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
                    >
                      {lang === 'he' ? 'ערוך User-Agent' : 'Edit User-Agent'}
                    </button>
                    <button
                      type="submit"
                      disabled={inspecting || !targetUrl.trim()}
                      className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>
                        {inspecting
                          ? lang === 'he'
                            ? 'מריץ דפדפן Playwright...'
                            : 'Running Playwright...'
                          : lang === 'he'
                            ? 'הרץ סריקת Playwright חיה'
                            : 'Run Live Playwright Scan'}
                      </span>
                    </button>
                  </div>
                </div>
              </form>

              {result && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  {/* Live Screenshot Frame */}
                  <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#0b1017] p-3 flex flex-col items-center">
                    <div className="mb-2 flex w-full items-center justify-between text-[11px] text-slate-400">
                      <span>
                        {lang === 'he' ? 'צילום מסך חי (Chromium)' : 'Live Chromium Capture'}
                      </span>
                      <span dir="ltr" className="font-mono text-emerald-300">
                        HTTP {result.httpStatus} · {result.durationMs}ms
                      </span>
                    </div>
                    <img
                      src={result.screenshotDataUrl}
                      alt={result.title}
                      className="max-h-80 w-auto rounded-lg border border-slate-700 object-contain shadow-lg"
                    />
                  </div>

                  {/* Verified Telemetry & Script */}
                  <div className="lg:col-span-7 space-y-3">
                    <div className="rounded-xl border border-slate-800 bg-[#101722] p-3.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-semibold text-slate-100 truncate">{result.title}</h3>
                        <button
                          type="button"
                          onClick={() => {
                            onSendToOrchestrator(
                              lang === 'he'
                                ? `נתח את דף האינטרנט שנסרק ב-Playwright (${result.finalUrl}, כותרת: "${result.title}", פלטפורמה: ${result.appliedProfile.platform}, ${result.linksCount} קישורים, ${result.buttonsCount} כפתורים) ובנה תוכנית אוטומציה ובדיקות:\n${result.textExcerpt.slice(0, 600)}`
                                : `Analyze the Playwright-inspected page (${result.finalUrl}, title: "${result.title}", platform: ${result.appliedProfile.platform}) and plan an automation & QA workflow:\n${result.textExcerpt.slice(0, 600)}`,
                            );
                            onClose();
                          }}
                          className="flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600/20 border border-emerald-500/40 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-600/30"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>{lang === 'he' ? 'שלח למתזמר 3D' : 'Send to 3D Orchestrator'}</span>
                        </button>
                      </div>

                      <div className="rounded-lg bg-[#090d12] p-2 font-mono text-[11px] text-emerald-300 break-all" dir="ltr">
                        navigator.userAgent = "{result.verifiedNavigatorUA}"
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-[11px]" dir="ltr">
                        <div className="rounded-lg border border-slate-800 bg-[#0b1017] p-2">
                          <div className="text-slate-400">Viewport</div>
                          <div className="font-mono font-semibold text-slate-100">
                            {result.verifiedViewport.width}×{result.verifiedViewport.height}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-[#0b1017] p-2">
                          <div className="text-slate-400">Touch Points</div>
                          <div className="font-mono font-semibold text-slate-100">
                            {result.verifiedViewport.maxTouchPoints}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-[#0b1017] p-2">
                          <div className="text-slate-400">Links / Buttons</div>
                          <div className="font-mono font-semibold text-slate-100">
                            {result.linksCount} / {result.buttonsCount}
                          </div>
                        </div>
                      </div>

                      {result.headings.length > 0 && (
                        <div className="text-[11px] text-slate-300">
                          <span className="font-semibold text-slate-400">
                            {lang === 'he' ? 'כותרות שזוהו: ' : 'Headings: '}
                          </span>
                          {result.headings.join(' · ')}
                        </div>
                      )}
                    </div>

                    {/* Generated Playwright Test Code */}
                    <div className="rounded-xl border border-slate-800 bg-[#0b1017] p-3">
                      <div className="mb-1.5 flex items-center justify-between text-[11px]">
                        <span className="flex items-center gap-1.5 font-medium text-slate-300">
                          <Code2 className="h-3.5 w-3.5 text-sky-400" />
                          <span>
                            {lang === 'he'
                              ? 'קוד אוטומציה מוכן של Playwright (.spec.ts)'
                              : 'Generated Playwright Automation Spec (.spec.ts)'}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={handleCopySpec}
                          className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-200 hover:border-emerald-500"
                        >
                          {copiedSpec ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                          <span>{copiedSpec ? (lang === 'he' ? 'הועתק' : 'Copied') : lang === 'he' ? 'העתק' : 'Copy'}</span>
                        </button>
                      </div>
                      <pre
                        dir="ltr"
                        className="max-h-36 overflow-auto rounded-lg bg-[#070a0e] p-2.5 font-mono text-[10px] text-slate-300"
                      >
                        {result.playwrightSpecCode}
                      </pre>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'user_agent' && (
            <div className="rounded-xl border border-slate-800 bg-[#101722] p-4 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">
                    {lang === 'he' ? 'בחר תבנית מכשיר / דפדפן' : 'Select Device / Browser Preset'}
                  </label>
                  <select
                    value={presetId}
                    onChange={(e) => handleSelectPreset(e.target.value as BrowserDevicePresetId)}
                    className="w-full rounded-lg border border-slate-700 bg-[#0b1017] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  >
                    {presets.map((p) => (
                      <option key={p.presetId} value={p.presetId}>
                        {lang === 'he' ? p.heLabel : p.label}
                      </option>
                    ))}
                    <option value="custom">
                      {lang === 'he' ? 'פרופיל מותאם אישית (Custom)' : 'Custom User-Agent'}
                    </option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-300 mb-1">
                      {lang === 'he' ? 'רוחב (px)' : 'Viewport Width'}
                    </label>
                    <input
                      type="number"
                      min={320}
                      max={2560}
                      value={viewportWidth}
                      onChange={(e) => {
                        setPresetId('custom');
                        setViewportWidth(Number(e.target.value));
                      }}
                      className="w-full rounded-lg border border-slate-700 bg-[#0b1017] px-2.5 py-2 text-xs font-mono text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-300 mb-1">
                      {lang === 'he' ? 'גובה (px)' : 'Viewport Height'}
                    </label>
                    <input
                      type="number"
                      min={480}
                      max={2560}
                      value={viewportHeight}
                      onChange={(e) => {
                        setPresetId('custom');
                        setViewportHeight(Number(e.target.value));
                      }}
                      className="w-full rounded-lg border border-slate-700 bg-[#0b1017] px-2.5 py-2 text-xs font-mono text-slate-100"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  {lang === 'he'
                    ? 'מחרוזת User-Agent פעילה (עבור Playwright וייצוא Android WebView)'
                    : 'Active User-Agent String (used in Playwright & Android WebView)'}
                </label>
                <textarea
                  rows={3}
                  dir="ltr"
                  value={userAgent}
                  onChange={(e) => {
                    setPresetId('custom');
                    setUserAgent(e.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-[#0b1017] p-2.5 font-mono text-xs text-emerald-300 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-4 text-xs text-slate-300">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isMobile}
                      onChange={(e) => {
                        setPresetId('custom');
                        setIsMobile(e.target.checked);
                      }}
                      className="rounded border-slate-600"
                    />
                    <span>{lang === 'he' ? 'מצב נייד (isMobile)' : 'Mobile Viewport (isMobile)'}</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasTouch}
                      onChange={(e) => {
                        setPresetId('custom');
                        setHasTouch(e.target.checked);
                      }}
                      className="rounded border-slate-600"
                    />
                    <span>{lang === 'he' ? 'מסך מגע אנדרואיד (hasTouch)' : 'Touch Emulation (hasTouch)'}</span>
                  </label>
                </div>

                <button
                  type="button"
                  disabled={savingProfile}
                  onClick={handleSaveProfile}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  {savingProfile
                    ? lang === 'he'
                      ? 'שומר...'
                      : 'Saving...'
                    : lang === 'he'
                      ? 'שמור פרופיל User-Agent בשרת'
                      : 'Save Active User-Agent Profile'}
                </button>
              </div>
            </div>
          )}

          {tab === 'android' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Installable Android PWA Card */}
              <div className="rounded-xl border border-slate-800 bg-[#101722] p-4 space-y-3">
                <div className="flex items-center gap-2 text-emerald-300 font-semibold text-xs">
                  <Smartphone className="h-4 w-4" />
                  <span>
                    {lang === 'he'
                      ? '1. התקנה ישירה למכשיר Android (WebAPK / PWA)'
                      : '1. Direct Android Home Screen Install (PWA)'}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-300">
                  {lang === 'he'
                    ? 'המערכת מוגדרת כ־PWA תקני עם אייקונים מותאמים ל־Android (Maskable 512px) ו־Service Worker פעיל לעבודה מהירה כמו אפליקציה מקומית.'
                    : 'Configured with Android maskable 512px icons, standalone display manifest, and Workbox service worker.'}
                </p>
                {isInstalled ? (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300">
                    {lang === 'he' ? 'האפליקציה כבר מותקנת במכשיר זה ✓' : 'App is already installed in standalone mode ✓'}
                  </div>
                ) : isInstallable ? (
                  <button
                    type="button"
                    onClick={install}
                    className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    <Download className="h-4 w-4" />
                    <span>{lang === 'he' ? 'התקן עכשיו על Android / מחשב' : 'Install App Now'}</span>
                  </button>
                ) : (
                  <div className="rounded-lg border border-slate-800 bg-[#0b1017] p-2.5 text-[11px] text-slate-400">
                    {lang === 'he'
                      ? 'ב־Chrome באנדרואיד: פתח את כתובת האפליקציה בטאב מלא ולחץ "Install app", או ייצא פרויקט Android Studio מלא משמאל.'
                      : 'In Android Chrome: open the app URL in a standalone tab and tap "Install app", or export a native Kotlin project.'}
                  </div>
                )}
              </div>

              {/* Native Android Studio Kotlin WebView Zip Exporter */}
              <div className="rounded-xl border border-slate-800 bg-[#101722] p-4 space-y-3">
                <div className="flex items-center gap-2 text-sky-300 font-semibold text-xs">
                  <Download className="h-4 w-4" />
                  <span>
                    {lang === 'he'
                      ? '2. ייצוא פרויקט Android Studio מלא (Kotlin + User-Agent)'
                      : '2. Export Native Android Studio Project (.zip)'}
                  </span>
                </div>
                <div className="space-y-2 text-xs">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-0.5">
                      {lang === 'he' ? 'שם האפליקציה באנדרואיד' : 'Android App Name'}
                    </label>
                    <input
                      type="text"
                      value={androidAppName}
                      onChange={(e) => setAndroidAppName(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-[#0b1017] px-2.5 py-1.5 text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-0.5">Package ID</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={androidPackage}
                      onChange={(e) => setAndroidPackage(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-[#0b1017] px-2.5 py-1.5 font-mono text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-0.5">
                      {lang === 'he' ? 'כתובת יעד לטעינה ב־WebView' : 'WebView Target URL'}
                    </label>
                    <input
                      type="url"
                      dir="ltr"
                      value={androidUrl}
                      onChange={(e) => setAndroidUrl(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-[#0b1017] px-2.5 py-1.5 font-mono text-slate-100"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={downloadingApkZip}
                  onClick={handleDownloadAndroidZip}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  <span>
                    {downloadingApkZip
                      ? lang === 'he'
                        ? 'אורז פרויקט Android...'
                        : 'Packaging Android ZIP...'
                      : lang === 'he'
                        ? 'הורד פרויקט Android Studio (.zip)'
                        : 'Download Android Studio Project (.zip)'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
