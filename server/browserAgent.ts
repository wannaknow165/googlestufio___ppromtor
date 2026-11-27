import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { zipSync, strToU8 } from 'fflate';
import type {
  BrowserDevicePresetId,
  BrowserInspectResult,
  UserAgentProfile,
} from '../src/types/workspace.ts';

const execFileAsync = promisify(execFile);

export const USER_AGENT_PRESETS: Record<Exclude<BrowserDevicePresetId, 'custom'>, UserAgentProfile> = {
  android_pixel8: {
    presetId: 'android_pixel8',
    label: 'Android 15 · Pixel 8 Pro (Chrome Mobile)',
    heLabel: 'אנדרואיד 15 · Pixel 8 Pro (Chrome נייד)',
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.6998.95 Mobile Safari/537.36',
    viewportWidth: 412,
    viewportHeight: 915,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2.625,
    platform: 'Android',
  },
  android_galaxy_s24: {
    presetId: 'android_galaxy_s24',
    label: 'Android 15 · Galaxy S24 Ultra',
    heLabel: 'אנדרואיד 15 · Samsung Galaxy S24 Ultra',
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.6998.95 Mobile Safari/537.36',
    viewportWidth: 384,
    viewportHeight: 854,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    platform: 'Android',
  },
  android_webview: {
    presetId: 'android_webview',
    label: 'Android Native WebView (APK Runtime)',
    heLabel: 'אנדרואיד Native WebView (סביבת אפליקציה)',
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 8 Build/AP4A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/134.0.6998.95 Mobile Safari/537.36 WannaAndroid/2.0',
    viewportWidth: 412,
    viewportHeight: 892,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2.625,
    platform: 'Android',
  },
  desktop_chrome: {
    presetId: 'desktop_chrome',
    label: 'Desktop Chrome (1440×900)',
    heLabel: 'דפדפן מחשב שולחני Chrome (1440×900)',
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.6998.95 Safari/537.36',
    viewportWidth: 1440,
    viewportHeight: 900,
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
    platform: 'Desktop',
  },
  ios_safari: {
    presetId: 'ios_safari',
    label: 'iPhone 16 Pro · Mobile Safari',
    heLabel: 'אייפון 16 Pro · Safari נייד',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
    viewportWidth: 393,
    viewportHeight: 852,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    platform: 'iOS',
  },
};

export function sanitizeUserAgent(raw: string): string {
  const cleaned = (raw || '')
    .replace(/[\r\n\0-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 512);
  return cleaned || USER_AGENT_PRESETS.android_pixel8.userAgent;
}

export function resolveUserAgentProfile(input?: Partial<UserAgentProfile>): UserAgentProfile {
  const presetId: BrowserDevicePresetId =
    input?.presetId && (input.presetId === 'custom' || input.presetId in USER_AGENT_PRESETS)
      ? input.presetId
      : 'android_pixel8';

  const base =
    presetId === 'custom'
      ? {
          presetId: 'custom' as const,
          label: 'Custom User-Agent Profile',
          heLabel: 'פרופיל User-Agent מותאם אישית',
          userAgent: USER_AGENT_PRESETS.android_pixel8.userAgent,
          viewportWidth: 412,
          viewportHeight: 915,
          isMobile: true,
          hasTouch: true,
          deviceScaleFactor: 2,
          platform: 'Android' as const,
        }
      : USER_AGENT_PRESETS[presetId];

  const width = Math.max(320, Math.min(2560, Math.round(Number(input?.viewportWidth) || base.viewportWidth)));
  const height = Math.max(480, Math.min(2560, Math.round(Number(input?.viewportHeight) || base.viewportHeight)));
  const ua = input?.userAgent ? sanitizeUserAgent(input.userAgent) : base.userAgent;
  const isMobile = typeof input?.isMobile === 'boolean' ? input.isMobile : base.isMobile;
  const hasTouch = typeof input?.hasTouch === 'boolean' ? input.hasTouch : base.hasTouch;
  const platform: UserAgentProfile['platform'] =
    input?.platform === 'Android' || input?.platform === 'Desktop' || input?.platform === 'iOS'
      ? input.platform
      : /android/i.test(ua)
        ? 'Android'
        : /iphone|ipad|ipod/i.test(ua)
          ? 'iOS'
          : base.platform;

  return {
    ...base,
    presetId,
    userAgent: ua,
    viewportWidth: width,
    viewportHeight: height,
    isMobile,
    hasTouch,
    platform,
  };
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

export function isBlockedIpOrHost(hostOrIp: string): boolean {
  const raw = (hostOrIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!raw) return true;

  if (
    raw === 'localhost' ||
    raw.endsWith('.localhost') ||
    raw.endsWith('.local') ||
    raw.endsWith('.internal') ||
    raw === 'metadata' ||
    raw === 'metadata.google.internal' ||
    raw === 'kubernetes.default' ||
    raw.endsWith('.cluster.local')
  ) {
    return true;
  }

  const ipVersion = net.isIP(raw);
  if (ipVersion === 4) {
    return isPrivateIpv4(raw);
  }
  if (ipVersion === 6) {
    if (raw === '::' || raw === '::1') return true;
    if (raw.startsWith('fc') || raw.startsWith('fd')) return true;
    if (/^fe[89ab]/i.test(raw)) return true;
    if (raw.startsWith('::ffff:')) {
      const mapped = raw.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) return isPrivateIpv4(mapped);
      return true;
    }
    return false;
  }

  // Block integer/hex/octal single-label numeric host tricks
  if (/^(0x[0-9a-f]+|\d+)$/i.test(raw)) return true;

  return false;
}

export function validatePublicTargetUrl(rawUrl: string): URL {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('Target URL is required.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format. Provide a full https:// or http:// address.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs containing embedded credentials are not permitted.');
  }
  if (isBlockedIpOrHost(parsed.hostname)) {
    throw new Error('Local, private-network, and metadata addresses are blocked.');
  }
  return parsed;
}

export async function resolveAndVerifyPublicUrl(rawUrl: string): Promise<URL> {
  const parsed = validatePublicTargetUrl(rawUrl);
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) === 0) {
    const records = await dns.promises.lookup(host, { all: true });
    if (!records.length) {
      throw new Error(`Could not resolve hostname: ${host}`);
    }
    for (const rec of records) {
      if (isBlockedIpOrHost(rec.address)) {
        throw new Error('Resolved destination points to a restricted private or loopback network.');
      }
    }
  }
  return parsed;
}

export function generatePlaywrightSpecCode(url: string, profile: UserAgentProfile): string {
  const safeUrl = JSON.stringify(url);
  const safeUa = JSON.stringify(profile.userAgent);
  return [
    `import { test, expect } from '@playwright/test';`,
    ``,
    `test.use({`,
    `  userAgent: ${safeUa},`,
    `  viewport: { width: ${profile.viewportWidth}, height: ${profile.viewportHeight} },`,
    `  isMobile: ${profile.isMobile},`,
    `  hasTouch: ${profile.hasTouch},`,
    `  deviceScaleFactor: ${profile.deviceScaleFactor},`,
    `});`,
    ``,
    `test('Verify ${profile.platform} session & UI on target URL', async ({ page }) => {`,
    `  const response = await page.goto(${safeUrl}, { waitUntil: 'domcontentloaded' });`,
    `  expect(response?.ok()).toBeTruthy();`,
    ``,
    `  const activeUA = await page.evaluate(() => navigator.userAgent);`,
    `  expect(activeUA).toBe(${safeUa});`,
    ``,
    `  await expect(page.locator('body')).toBeVisible();`,
    `  await page.screenshot({ path: 'evidence-${profile.platform.toLowerCase()}.png', fullPage: false });`,
    `});`,
  ].join('\n');
}

export function getSavedAgentProfile(rootDir: string): UserAgentProfile {
  const file = path.join(rootDir, '.wanna-workspace', 'agent-profile.json');
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      return resolveUserAgentProfile(parsed);
    }
  } catch {
    // Fallback to default preset
  }
  return USER_AGENT_PRESETS.android_pixel8;
}

export function saveAgentProfile(rootDir: string, input: Partial<UserAgentProfile>): UserAgentProfile {
  const resolved = resolveUserAgentProfile(input);
  const dir = path.join(rootDir, '.wanna-workspace');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'agent-profile.json'), JSON.stringify(resolved, null, 2), 'utf8');
  return resolved;
}

export async function runPlaywrightInspection(params: {
  rootDir: string;
  url: string;
  profile?: Partial<UserAgentProfile>;
}): Promise<BrowserInspectResult> {
  const started = Date.now();
  const validatedUrl = await resolveAndVerifyPublicUrl(params.url);
  const profile = resolveUserAgentProfile(params.profile || getSavedAgentProfile(params.rootDir));

  const workDir = path.join(params.rootDir, '.wanna-workspace', 'browser-agent');
  fs.mkdirSync(workDir, { recursive: true });

  const runId = `pw_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`;
  const sessionName = `wanna_${runId}`;
  const scriptPath = path.join(workDir, `${runId}.mjs`);
  const outJsonPath = path.join(workDir, `${runId}.json`);
  const shotPath = path.join(workDir, `${runId}.png`);

  const runnerSource = `async (page) => {
  const fs = await import('node:fs');
  const targetUrl = ${JSON.stringify(validatedUrl.toString())};
  const ua = ${JSON.stringify(profile.userAgent)};
  const viewport = { width: ${profile.viewportWidth}, height: ${profile.viewportHeight} };
  const isMobile = ${profile.isMobile};
  const hasTouch = ${profile.hasTouch};
  const deviceScaleFactor = ${profile.deviceScaleFactor};
  const shotFile = ${JSON.stringify(shotPath)};
  const jsonFile = ${JSON.stringify(outJsonPath)};

  const isBlockedHost = (hostname) => {
    const h = String(hostname || '').toLowerCase().replace(/^\\[|\\]$/g, '');
    if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h === 'metadata' || h === 'metadata.google.internal') return true;
    if (/^(127\\.|10\\.|0\\.|169\\.254\\.|192\\.168\\.|172\\.(1[6-9]|2\\d|3[01])\\.)/.test(h)) return true;
    if (h === '::1' || h === '::' || h.startsWith('fc') || h.startsWith('fd') || /^fe[89ab]/i.test(h) || h.startsWith('::ffff:127.') || h.startsWith('::ffff:10.') || h.startsWith('::ffff:169.254.')) return true;
    return false;
  };

  const browser = page.context().browser();
  const ctx = await browser.newContext({
    userAgent: ua,
    viewport,
    isMobile,
    hasTouch,
    deviceScaleFactor,
  });

  try {
    await ctx.route('**/*', async (route) => {
      try {
        const u = new URL(route.request().url());
        if ((u.protocol !== 'http:' && u.protocol !== 'https:') || isBlockedHost(u.hostname)) {
          await route.abort('blockedbyclient');
          return;
        }
        await route.continue();
      } catch {
        await route.abort('blockedbyclient');
      }
    });

    const p = await ctx.newPage();
    const resp = await p.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 16000 });
    await p.waitForTimeout(400);

    const inspected = await p.evaluate(() => {
      const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
        .map((el) => (el.textContent || '').trim())
        .filter(Boolean)
        .slice(0, 12);
      const metaDesc = document.querySelector('meta[name="description"]')?.getAttribute('content') || '';
      const bodyText = (document.body?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 1600);
      return {
        title: document.title || '',
        metaDescription: metaDesc,
        verifiedNavigatorUA: navigator.userAgent,
        verifiedViewport: {
          width: window.innerWidth,
          height: window.innerHeight,
          maxTouchPoints: navigator.maxTouchPoints || 0,
        },
        headings,
        linksCount: document.querySelectorAll('a[href]').length,
        buttonsCount: document.querySelectorAll('button, [role="button"], input[type="submit"]').length,
        textExcerpt: bodyText,
      };
    });

    await p.screenshot({ path: shotFile, type: 'png', timeout: 15000 });
    fs.writeFileSync(
      jsonFile,
      JSON.stringify({
        finalUrl: p.url(),
        httpStatus: resp ? resp.status() : 0,
        ...inspected,
      }),
      'utf8',
    );
  } finally {
    await ctx.close();
  }
}
`;

  fs.writeFileSync(scriptPath, runnerSource, 'utf8');

  try {
    await execFileAsync('playwright-cli', [`-s=${sessionName}`, 'open', '--browser=chromium', 'about:blank'], {
      cwd: params.rootDir,
      timeout: 25000,
    });
    await execFileAsync('playwright-cli', [`-s=${sessionName}`, 'run-code', '--filename', scriptPath], {
      cwd: params.rootDir,
      timeout: 30000,
    });

    if (!fs.existsSync(outJsonPath) || !fs.existsSync(shotPath)) {
      throw new Error('Playwright session completed without producing inspection artifacts.');
    }

    const parsed = JSON.parse(fs.readFileSync(outJsonPath, 'utf8'));
    const shotBase64 = fs.readFileSync(shotPath).toString('base64');

    return {
      id: runId,
      requestedUrl: validatedUrl.toString(),
      finalUrl: parsed.finalUrl || validatedUrl.toString(),
      httpStatus: Number(parsed.httpStatus || 200),
      title: parsed.title || validatedUrl.hostname,
      metaDescription: parsed.metaDescription || '',
      appliedProfile: profile,
      verifiedNavigatorUA: parsed.verifiedNavigatorUA || profile.userAgent,
      verifiedViewport: parsed.verifiedViewport || {
        width: profile.viewportWidth,
        height: profile.viewportHeight,
        maxTouchPoints: profile.hasTouch ? 5 : 0,
      },
      headings: Array.isArray(parsed.headings) ? parsed.headings : [],
      linksCount: Number(parsed.linksCount || 0),
      buttonsCount: Number(parsed.buttonsCount || 0),
      textExcerpt: parsed.textExcerpt || '',
      screenshotDataUrl: `data:image/png;base64,${shotBase64}`,
      playwrightSpecCode: generatePlaywrightSpecCode(validatedUrl.toString(), profile),
      durationMs: Date.now() - started,
      inspectedAt: new Date().toISOString(),
    };
  } finally {
    try {
      await execFileAsync('playwright-cli', [`-s=${sessionName}`, 'close'], {
        cwd: params.rootDir,
        timeout: 8000,
      });
    } catch {
      // Ignore cleanup errors if already closed
    }
    for (const f of [scriptPath, outJsonPath, shotPath]) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {
        // Ignore temp file cleanup errors
      }
    }
  }
}

export function generateAndroidProjectZip(params: {
  appName: string;
  packageName: string;
  targetUrl: string;
  userAgent: string;
}): Buffer {
  const appName = (params.appName || 'WANNA 3D AI').replace(/[<>"'&]/g, '').trim().slice(0, 48) || 'WANNA 3D AI';
  const rawPkg = (params.packageName || 'com.wannaknow.workspace').toLowerCase().trim();
  const packageName = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(rawPkg)
    ? rawPkg
    : 'com.wannaknow.workspace';

  let safeUrl = 'https://example.com';
  try {
    const u = new URL(params.targetUrl);
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      safeUrl = u.toString();
    }
  } catch {
    // Keep fallback URL
  }

  const ua = sanitizeUserAgent(params.userAgent);
  const pkgPath = packageName.replace(/\./g, '/');

  const manifestXml = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />

    <application
        android:allowBackup="true"
        android:label="${appName}"
        android:supportsRtl="true"
        android:usesCleartextTraffic="false"
        android:theme="@android:style/Theme.DeviceDefault.NoActionBar">
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:configChanges="orientation|screenSize|keyboardHidden">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`;

  const mainActivityKt = `package ${packageName}

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Bundle
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient

class MainActivity : Activity() {
    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this)
        setContentView(webView)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_DEFAULT
            userAgentString = ${JSON.stringify(ua)}
        }

        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val scheme = request?.url?.scheme?.lowercase() ?: return true
                return scheme != "https" && scheme != "http"
            }
        }

        webView.loadUrl(${JSON.stringify(safeUrl)})
    }

    override fun onBackPressed() {
        if (this::webView.isInitialized && webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }
}
`;

  const appGradle = `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "${packageName}"
    compileSdk = 35

    defaultConfig {
        applicationId = "${packageName}"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "2.0.0"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
}
`;

  const settingsGradle = `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "${appName.replace(/[^a-zA-Z0-9_-]/g, '-')}"
include(":app")
`;

  const rootGradle = `plugins {
    id("com.android.application") version "8.7.2" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}
`;

  const readmeMd = `# ${appName} — Android Studio Wrapper Project

- **Application ID:** \`${packageName}\`
- **Target URL:** \`${safeUrl}\`
- **Configured User-Agent:** \`${ua}\`

## Build Instructions (Android Studio / Gradle)
1. Unzip this archive and open the folder in **Android Studio Ladybug (or newer)**.
2. Let Gradle sync SDK 35.
3. Connect an Android device (USB Debugging / Wireless Debugging) or launch a Pixel 8 emulator.
4. Run \`./gradlew assembleDebug\` to produce \`app/build/outputs/apk/debug/app-debug.apk\`.
`;

  const archiveEntries: Record<string, Uint8Array> = {
    'settings.gradle.kts': strToU8(settingsGradle),
    'build.gradle.kts': strToU8(rootGradle),
    'README-ANDROID.md': strToU8(readmeMd),
    'app/build.gradle.kts': strToU8(appGradle),
    'app/src/main/AndroidManifest.xml': strToU8(manifestXml),
    [`app/src/main/java/${pkgPath}/MainActivity.kt`]: strToU8(mainActivityKt),
  };

  return Buffer.from(zipSync(archiveEntries));
}
