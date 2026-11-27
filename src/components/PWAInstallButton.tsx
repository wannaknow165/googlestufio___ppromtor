import React, { useState } from 'react';
import { Smartphone, Download, WifiOff, X } from 'lucide-react';
import { usePWAInstall, useOnlineStatus } from '../hooks/usePWAInstall.ts';
import type { UILang } from '../i18n.ts';

export const PWAInstallButton: React.FC<{ lang: UILang }> = ({ lang }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-950/50 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-900/60 transition-colors"
        title={lang === 'he' ? 'התקן אפליקציה (Android / מחשב)' : 'Install App (Android / Desktop)'}
      >
        <Download className="h-3 w-3" />
        <span>{lang === 'he' ? 'התקן' : 'Install'}</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300 transition-colors"
        title={lang === 'he' ? 'התקנה על Android / מסך הבית' : 'Install on Android / Home Screen'}
      >
        <Smartphone className="h-3 w-3 text-emerald-400" />
        <span className="hidden sm:inline">{lang === 'he' ? 'אפליקציה' : 'App'}</span>
      </button>

      {showGuide && (
        <div
          dir={lang === 'he' ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-[#0e151f] p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">
                {lang === 'he' ? 'התקנת האפליקציה ב־Android / נייד' : 'Install on Android / Mobile'}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                aria-label={lang === 'he' ? 'סגור מדריך התקנה' : 'Close install guide'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
              {isIOS
                ? lang === 'he'
                  ? '1. לחץ על כפתור השיתוף (Share) בסרגל Safari.\n2. בחר "הוסף למסך הבית" (Add to Home Screen).'
                  : '1. Tap the Share button in Safari.\n2. Tap "Add to Home Screen".'
                : lang === 'he'
                  ? 'במכשיר Android (דפדפן Chrome): פתח את הקישור החיצוני של האפליקציה, לחץ על תפריט ⋮ ובחר "התקן אפליקציה" (Install app) או הורד פרויקט Android APK מלא מתוך מעבדת Playwright & Android.'
                  : 'On Android Chrome: open the app URL in a full tab, tap the ⋮ menu and select "Install app", or export a native Android Kotlin APK project from the Playwright & Android Studio modal.'}
            </p>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              {lang === 'he' ? 'הבנתי' : 'Got it'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC<{ lang: UILang }> = ({ lang }) => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      dir={lang === 'he' ? 'rtl' : 'ltr'}
      className="fixed bottom-16 right-4 z-50 flex items-center gap-2 rounded-xl border border-amber-500/50 bg-amber-950/95 px-3 py-1.5 text-xs font-medium text-amber-200 shadow-lg"
    >
      <WifiOff className="h-3.5 w-3.5 text-amber-400" />
      <span>
        {lang === 'he'
          ? 'מצב לא מקוון — מוצגים נתונים שמורים במטמון'
          : 'Offline Mode — Cached workspace data is active'}
      </span>
    </div>
  );
};
