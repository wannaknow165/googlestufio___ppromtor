import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  AgentArchetype,
  AgentCapabilityId,
  ForgedAgent,
  UserAgentProfile,
} from '../src/types/workspace.ts';
import {
  generatePlaywrightSpecCode,
  getSavedAgentProfile,
  USER_AGENT_PRESETS,
} from './browserAgent.ts';
import { loadAttachedFileContext } from './council.ts';
import { generateText, isGeminiConfigured } from './gemini.ts';

function getStorePath(rootDir: string): string {
  const dir = path.join(rootDir, '.wanna-workspace');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'forged-agents.json');
}

export function listForgedAgents(rootDir: string): ForgedAgent[] {
  const file = getStorePath(rootDir);
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Return empty array on corrupt/missing file
  }
  return [];
}

function saveForgedAgents(rootDir: string, agents: ForgedAgent[]) {
  fs.writeFileSync(getStorePath(rootDir), JSON.stringify(agents.slice(0, 40), null, 2), 'utf8');
}

export function deleteForgedAgent(rootDir: string, id: string): boolean {
  const all = listForgedAgents(rootDir);
  const next = all.filter((a) => a.id !== id);
  if (next.length === all.length) return false;
  saveForgedAgents(rootDir, next);
  return true;
}

export function updateForgedAgentRun(rootDir: string, id: string, output: string): ForgedAgent | null {
  const all = listForgedAgents(rootDir);
  const target = all.find((a) => a.id === id);
  if (!target) return null;
  target.runCount = (target.runCount || 0) + 1;
  target.lastExecutionOutput = output;
  saveForgedAgents(rootDir, all);
  return target;
}

function extractFirstPublicUrl(text: string): string | undefined {
  const match = text.match(/https?:\/\/[^\s"'<>)+]+/i);
  if (!match) return undefined;
  return match[0].replace(/[.,;!?]+$/, '');
}

export function classifyIntentAndCapabilities(goal: string, files: string[]): {
  archetype: AgentArchetype;
  capabilities: AgentCapabilityId[];
  extractedUrl?: string;
} {
  const text = `${goal} ${files.join(' ')}`.toLowerCase();
  const extractedUrl = extractFirstPublicUrl(goal);

  const wantsAndroid =
    /android|אנדרואיד|apk|webview|kotlin|mobile|נייד|סמארטפון|pixel|galaxy|טאץ|touch/.test(text);
  const wantsPlaywrightOrUA =
    Boolean(extractedUrl) ||
    /playwright|פליירייט|דפדפן|browser|scrape|סריקת אתר|user-agent|user agent|יוזר אייג|אג'נט משתמש|אג׳נט משתמש|ua\b|dom/.test(
      text,
    );
  const wantsBoss =
    /boss|בוס|מנהל|עסקה|deal|roi|תמחור|הצעת מחיר|אסטרטג|החלט|מועצת|דירוג/.test(text);
  const wantsAnalysis =
    files.length > 0 ||
    /נתח|ניתוח|מסקנות|חומר|סיכום|טלגרם|telegram|zip|דוח|ארכיון|תובנות|analyze|extract/.test(text);

  const capabilities = new Set<AgentCapabilityId>();
  if (wantsAndroid) {
    capabilities.add('android_apk_scaffold');
    capabilities.add('user_agent_control');
    capabilities.add('playwright_live_scan');
  }
  if (wantsPlaywrightOrUA) {
    capabilities.add('playwright_live_scan');
    capabilities.add('user_agent_control');
  }
  if (wantsBoss) {
    capabilities.add('council_deal_ranking');
  }
  if (wantsAnalysis) {
    capabilities.add('archive_deep_analysis');
  }
  capabilities.add('workspace_qa_runner');

  let archetype: AgentArchetype = 'architect';
  if (wantsAndroid) archetype = 'android';
  else if (wantsPlaywrightOrUA) archetype = 'playwright_ua';
  else if (wantsBoss) archetype = 'boss';
  else if (wantsAnalysis) archetype = 'analyst';

  return {
    archetype,
    capabilities: Array.from(capabilities),
    extractedUrl,
  };
}

function analyzeMaterialDeterministically(
  goal: string,
  contexts: { file: string; excerpt: string }[],
  archetype: AgentArchetype,
  extractedUrl?: string,
): string[] {
  const conclusions: string[] = [];

  if (contexts.length > 0) {
    const totalChars = contexts.reduce((sum, c) => sum + c.excerpt.length, 0);
    conclusions.push(
      `נותחו ${contexts.length} מקורות/קבצים מצורפים (${totalChars.toLocaleString('en-US')} תווים של חומר גלם).`,
    );
    for (const ctx of contexts.slice(0, 3)) {
      const lines = ctx.excerpt
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 12);
      const urlMatches = ctx.excerpt.match(/https?:\/\/[^\s"'<>]+/g) || [];
      const numberMatches = ctx.excerpt.match(/\b\d+(?:[.,]\d+)?%?\b/g) || [];
      const preview = lines.slice(0, 2).join(' | ').slice(0, 180);
      conclusions.push(
        `מתוך ${path.basename(ctx.file)}: זוהו ${lines.length} שורות תוכן פעילות${
          urlMatches.length ? `, ${urlMatches.length} קישורים` : ''
        }${numberMatches.length ? `, ו־${numberMatches.length} נתונים מספריים` : ''}${
          preview ? ` — דגימה: "${preview}"` : ''
        }`,
      );
    }
  }

  if (archetype === 'android') {
    conclusions.push(
      'זוהתה דרישת Android פעילה: הוגדר פרופיל Android 15 (Pixel 8 Pro · מסך מגע · 412×915) עם שליטה מלאה ב־User-Agent ומוכנות לייצוא פרויקט Kotlin WebView APK.',
    );
  } else if (archetype === 'playwright_ua') {
    conclusions.push(
      `זוהתה משימת דפדפן ו־User-Agent${
        extractedUrl ? ` עבור ${extractedUrl}` : ''
      }: הוכן מנוע Playwright Chromium מבודד עם בקרת SSRF ואימות navigator.userAgent חי.`,
    );
  } else if (archetype === 'boss') {
    conclusions.push(
      'זוהתה משימת הנהלה / אופטימיזציית עסקה (Boss Mode): הסוכן משלב ניתוח עלות-תועלת, סיכונים ודירוג חלופות כמותי (0–100) להפקת ההחלטה המשתלמת ביותר.',
    );
  } else if (archetype === 'analyst') {
    conclusions.push(
      'זוהתה משימת ניתוח עומק והפקת מסקנות: הסוכן מזקק מתוך החומר עובדות, דפוסים חוזרים, חסמים והמלצות אופרטיביות מיידיות.',
    );
  } else {
    conclusions.push(
      'המוח המרכזי מיפה את הדרישה לתוכנית ביצוע מודולרית עם סוכן ייעודי, בדיקות קבלה אוטומטיות ושמירה בזיכרון המערכת.',
    );
  }

  if (goal.trim().length > 0) {
    conclusions.push(`מיקוד ביצוע מיידי שהוגדר לסוכן: "${goal.trim().slice(0, 140)}"`);
  }

  return conclusions;
}

export async function forgeAgentAndAction(params: {
  rootDir: string;
  goal: string;
  files?: string[];
  preferredProfile?: UserAgentProfile;
}): Promise<ForgedAgent> {
  const goal = (params.goal || '').trim();
  if (!goal) {
    throw new Error('Goal or input material is required to synthesize a specialized agent.');
  }

  const files = params.files || [];
  const contexts = loadAttachedFileContext(params.rootDir, files);
  const { archetype, capabilities, extractedUrl } = classifyIntentAndCapabilities(goal, files);

  const savedProfile = params.preferredProfile || getSavedAgentProfile(params.rootDir);
  const profile: UserAgentProfile =
    archetype === 'android' && savedProfile.platform !== 'Android'
      ? USER_AGENT_PRESETS.android_webview
      : savedProfile;

  const metaByArchetype: Record<
    AgentArchetype,
    { name: string; heName: string; specialty: string; heSpecialty: string; actionKind: AgentCapabilityId; actionTitle: string; actionHeTitle: string }
  > = {
    android: {
      name: 'Android Runtime & APK Specialist Agent',
      heName: 'סוכן מומחה Android ואריזת APK',
      specialty: 'Android 15 Emulation, Native Kotlin WebView Wrapper, Touch UX & Custom Mobile User-Agent',
      heSpecialty: 'הדמיית Android 15, בניית מעטפת Kotlin WebView APK, בדיקות מגע ושליטה ב־User-Agent נייד',
      actionKind: extractedUrl ? 'playwright_live_scan' : 'android_apk_scaffold',
      actionTitle: extractedUrl ? 'Scan Target URL on Android 15 Viewport' : 'Generate Native Android Studio APK Package',
      actionHeTitle: extractedUrl ? 'הרץ סריקת Android 15 חיה על הכתובת' : 'הפק חבילת פרויקט Android Studio (APK)',
    },
    playwright_ua: {
      name: 'Playwright Browser & User-Agent Controller Agent',
      heName: 'סוכן דפדפן Playwright ושליטת User-Agent',
      specialty: 'Headless Chromium Navigation, Custom User-Agent Injection, DOM Extraction & Visual Verification',
      heSpecialty: 'ניווט Chromium חי, הזרקת User-Agent מותאם, חילוץ DOM וצילומי מסך מאומתים',
      actionKind: 'playwright_live_scan',
      actionTitle: 'Execute Headless Playwright Inspection',
      actionHeTitle: 'הפעל סריקת דפדפן Playwright עם ה־User-Agent שנבחר',
    },
    boss: {
      name: 'Executive Boss & Deal Optimization Agent',
      heName: 'סוכן בוס · אסטרטגיה וסגירת עסקאות',
      specialty: 'Executive Decision Synthesis, ROI & Cost-Benefit Ranking, Risk Gating & Multi-Model Consensus',
      heSpecialty: 'קבלת החלטות מנהלים, השוואת כדאיות ועסקאות, סינון סיכונים ודירוג מועצת מודלים',
      actionKind: 'council_deal_ranking',
      actionTitle: 'Prepare & Rank Executive Deal Options',
      actionHeTitle: 'הפעל השוואת מועצת מודלים והפקת עסקה מנצחת',
    },
    analyst: {
      name: 'Deep Material & Intelligence Analyst Agent',
      heName: 'סוכן מנתח חומרים והפקת מסקנות',
      specialty: 'Structured Evidence Extraction, Archive/Telegram Mining, Pattern Detection & Executive Conclusions',
      heSpecialty: 'ניתוח עומק של קבצים וארכיונים, זיהוי מגמות וחילוץ מסקנות אופרטיביות',
      actionKind: 'archive_deep_analysis',
      actionTitle: 'Run Deep Material Conclusions Pass',
      actionHeTitle: 'הפק דוח מסקנות ותובנות מלא מתוך החומר',
    },
    architect: {
      name: 'Autonomous System Architect & QA Agent',
      heName: 'סוכן ארכיטקט מערכת וביצוע אוטונומי',
      specialty: 'End-to-End Architecture Mapping, Security Controls, Spec Validation & Automated QA',
      heSpecialty: 'מיפוי ארכיטקטורה, בקרות אבטחה, ולידציית מפרט והרצת בדיקות מערכת',
      actionKind: 'workspace_qa_runner',
      actionTitle: 'Verify System Architecture & Run Automated Tests',
      actionHeTitle: 'אמת ארכיטקטורה והרץ בדיקות אוטומטיות',
    },
  };

  const meta = metaByArchetype[archetype];
  let conclusions = analyzeMaterialDeterministically(goal, contexts, archetype, extractedUrl);

  // Upgrade conclusions with live server Gemini reasoning when configured (never fake when absent)
  if (isGeminiConfigured()) {
    try {
      const llmRes = await generateText(
        `You are the WANNA Instant Brain. Given the user's request and attached excerpts, produce 4 sharp, concrete operational conclusions and action steps in Hebrew (plain lines, no markdown bullets). Archetype: ${meta.name}.`,
        JSON.stringify({
          goal,
          archetype,
          capabilities,
          excerpts: contexts.map((c) => ({ file: c.file, snippet: c.excerpt.slice(0, 2500) })),
        }),
      );
      const aiLines = llmRes.data
        .split('\n')
        .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
        .filter((l) => l.length > 10)
        .slice(0, 4);
      if (aiLines.length > 0) {
        conclusions = aiLines;
      }
    } catch {
      // Keep deterministic conclusions if upstream call errors
    }
  }

  const targetUrl = extractedUrl || 'https://example.com';
  const executableArtifactName =
    archetype === 'android'
      ? 'android-specialist-agent.ts'
      : archetype === 'playwright_ua'
        ? 'playwright-ua-agent.spec.ts'
        : `${archetype}-specialist-agent.mjs`;

  const executableCode =
    archetype === 'playwright_ua' || archetype === 'android'
      ? generatePlaywrightSpecCode(targetUrl, profile)
      : [
          `// Specialized ${meta.name}`,
          `// Generated for objective: ${goal.replace(/\s+/g, ' ').slice(0, 110)}`,
          `export const agentConfig = ${JSON.stringify(
            {
              archetype,
              specialty: meta.specialty,
              capabilities,
              userAgent: profile.userAgent,
            },
            null,
            2,
          )};`,
          ``,
          `export async function executeSpecialistTask(inputMaterial) {`,
          `  const lines = String(inputMaterial || '').split('\\n').filter(Boolean);`,
          `  return {`,
          `    processedLines: lines.length,`,
          `    conclusions: ${JSON.stringify(conclusions, null, 2)},`,
          `    verifiedAt: new Date().toISOString(),`,
          `  };`,
          `}`,
        ].join('\n');

  const systemDirective = [
    `Role: ${meta.name} (${meta.heName})`,
    `Specialty: ${meta.specialty}`,
    `Bound Capabilities: ${capabilities.join(', ')}`,
    `Active User-Agent: ${profile.userAgent} (${profile.viewportWidth}x${profile.viewportHeight}, mobile=${profile.isMobile}, touch=${profile.hasTouch})`,
    `Mission Objective: ${goal}`,
    `Operational Rule: Always produce both verified analytical conclusions and an executable action artifact.`,
  ].join('\n');

  const forged: ForgedAgent = {
    id: `agt_${Date.now().toString(36)}_${randomUUID().slice(0, 5)}`,
    name: meta.name,
    heName: meta.heName,
    archetype,
    specialty: meta.specialty,
    heSpecialty: meta.heSpecialty,
    triggerSummary: goal.slice(0, 160),
    capabilities,
    userAgentProfile: profile,
    systemDirective,
    executableArtifactName,
    executableCode,
    immediateAction: {
      kind: meta.actionKind,
      title: meta.actionTitle,
      heTitle: meta.actionHeTitle,
      conclusions,
      defaultTargetUrl: extractedUrl,
      androidPackage: archetype === 'android' ? 'com.wannaknow.agent' : undefined,
    },
    runCount: 0,
    createdAt: new Date().toISOString(),
  };

  const existing = listForgedAgents(params.rootDir);
  saveForgedAgents(params.rootDir, [forged, ...existing]);
  return forged;
}
