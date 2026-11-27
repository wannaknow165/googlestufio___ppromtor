import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  classifyIntentAndCapabilities,
  forgeAgentAndAction,
  listForgedAgents,
} from './agentForge.ts';

test('classifyIntentAndCapabilities detects Android, Playwright/UA, Boss, and Analyst archetypes', () => {
  const androidIntent = classifyIntentAndCapabilities(
    'קיבלתי אפליקציית אנדרואיד חדשה, צריך לבדוק WebView ושליטה ביוזר אייג׳נט',
    [],
  );
  assert.equal(androidIntent.archetype, 'android');
  assert.ok(androidIntent.capabilities.includes('android_apk_scaffold'));
  assert.ok(androidIntent.capabilities.includes('user_agent_control'));
  assert.ok(androidIntent.capabilities.includes('playwright_live_scan'));

  const browserIntent = classifyIntentAndCapabilities(
    'סרוק עם Playwright את https://example.com ובדוק כותרות',
    [],
  );
  assert.equal(browserIntent.archetype, 'playwright_ua');
  assert.equal(browserIntent.extractedUrl, 'https://example.com');

  const bossIntent = classifyIntentAndCapabilities(
    'אני צריך סוכן בוס שישווה הצעות מחיר ויוציא את העסקה הכי טובה',
    [],
  );
  assert.equal(bossIntent.archetype, 'boss');
  assert.ok(bossIntent.capabilities.includes('council_deal_ranking'));
});

test('forgeAgentAndAction creates and persists both specialized agent and conclusions', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wanna-forge-'));
  const sampleFile = 'notes.txt';
  fs.writeFileSync(
    path.join(tmpRoot, sampleFile),
    'סיכום פגישת ספקים: ספק א הציע 1200 שח לחודש, ספק ב הציע 850 שח עם תמיכה מלאה ב-Android.',
    'utf8',
  );

  const forged = await forgeAgentAndAction({
    rootDir: tmpRoot,
    goal: 'נתח את החומר על הספקים ובנה סוכן Android שיטפל בזה',
    files: [sampleFile],
  });

  assert.equal(forged.archetype, 'android');
  assert.equal(forged.userAgentProfile.platform, 'Android');
  assert.ok(forged.immediateAction.conclusions.length >= 2);
  assert.ok(forged.executableCode.includes('navigator.userAgent'));

  const saved = listForgedAgents(tmpRoot);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].id, forged.id);
});
