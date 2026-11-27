import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { CouncilSeatId, CouncilPromptPack, CouncilEntryInput, CouncilLeaderboardResult, CouncilScoredEntry } from '../src/types/workspace.ts';
import { generateText, isGeminiConfigured } from './gemini.ts';

const require = createRequire(import.meta.url);
const builderTerms = require('../builder-terms.json');

export interface SeatConfig {
  id: CouncilSeatId;
  name: string;
  heTitle: string;
  specialty: string;
  heSpecialty: string;
  externalUrl: string;
  longThinkingDirective: string;
}

export const COUNCIL_SEATS: SeatConfig[] = [
  {
    id: 'claude',
    name: 'Claude (Deep Thinking)',
    heTitle: 'קלאוד (Claude · חשיבה ארכיטקטונית)',
    specialty: 'Architecture, Edge Cases, Product Clarity & Safety Boundaries',
    heSpecialty: 'ארכיטקטורה, מקרי קצה, חוויית משתמש וגבולות אבטחה',
    externalUrl: 'https://claude.ai/new',
    longThinkingDirective:
      'Think deeply step-by-step before answering. Identify hidden edge cases, exact user permissions, architectural failure modes, and concrete acceptance criteria. Optimize for reliability and cleanest UX.',
  },
  {
    id: 'fable',
    name: 'Fable / Omni Strategist',
    heTitle: 'פייבל / Omni (אסטרטגיה והשוואת עסקאות)',
    specialty: 'Deal & ROI Optimization, Business Tradeoffs, MVP Scope',
    heSpecialty: 'מיקסום ערך ועסקה מיטבית, עלות-תועלת, תעדוף MVP ומכירה',
    externalUrl: 'https://gemini.google.com/app',
    longThinkingDirective:
      'Evaluate total business value, cost-benefit ratio, commercial/operational deal terms, fastest path to revenue or measurable impact, and compare 2-3 strategic options before recommending the best deal.',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek R1 (Long Reasoning)',
    heTitle: 'דיפסיק R1 (חשיבה אנליטית ארוכה)',
    specialty: 'Formal Logic, Verification, Cost/Token Efficiency & Failure Recovery',
    heSpecialty: 'לוגיקה פורמלית, אימות סיכונים, יעילות משאבים והתאוששות מכשלים',
    externalUrl: 'https://chat.deepseek.com/',
    longThinkingDirective:
      'Perform extended analytical reasoning. Stress-test every assumption numerically and logically, propose concrete verification/test checks, minimize operational cost, and design safe rollback/recovery paths.',
  },
];

export function loadAttachedFileContext(rootDir: string, files: string[]): { file: string; excerpt: string }[] {
  const resolvedRoot = path.resolve(rootDir);
  const out: { file: string; excerpt: string }[] = [];
  for (const f of files.slice(0, 6)) {
    const full = path.resolve(resolvedRoot, f);
    if (!full.startsWith(resolvedRoot + path.sep) || !fs.existsSync(full)) continue;
    try {
      const stat = fs.statSync(full);
      if (!stat.isFile()) continue;
      const limit = f.startsWith('.wanna-workspace/uploads/') ? 10000 : 3500;
      out.push({ file: f, excerpt: fs.readFileSync(full, 'utf8').slice(0, limit) });
    } catch {
      // Skip unreadable file
    }
  }
  return out;
}

export function prepareCouncilPrompts(params: {
  rootDir: string;
  goal: string;
  files?: string[];
  depth?: 'short' | 'long';
}): CouncilPromptPack[] {
  const goal = (params.goal || '').trim();
  const depth = params.depth || 'long';
  const contexts = loadAttachedFileContext(params.rootDir, params.files || []);
  const securityChecklist = Object.values(builderTerms)
    .slice(0, 5)
    .map((t: any) => `- ${t.term}: ${t.example}`)
    .join('\n');

  const contextBlock = contexts.length
    ? `\n\nAttached Workspace / Archive Context (${contexts.length} file(s)):\n` +
      contexts.map((c) => `--- FILE: ${c.file} ---\n${c.excerpt}`).join('\n\n')
    : '';

  return COUNCIL_SEATS.map((seat) => {
    const prompt = [
      `[WANNA Deep-Thinking Council · Seat: ${seat.name}]`,
      `Primary Role: ${seat.specialty}`,
      `Thinking Depth: ${depth.toUpperCase()} (Extended Multi-Step Analysis)`,
      `Directive: ${seat.longThinkingDirective}`,
      '',
      `User Request / Goal:`,
      goal,
      contextBlock,
      '',
      'Mandatory Baseline Controls:',
      securityChecklist,
      '',
      'Required Output Structure:',
      '1. Executive Recommendation ("העסקה / הפתרון הכי טוב") & Why It Wins',
      '2. Step-by-Step Plan with Ownership, Dependencies & Permissions',
      '3. Cost / Benefit / Risk Comparison Table',
      '4. Concrete Verification & Acceptance Checks (including failure recovery)',
    ].join('\n');

    return {
      seatId: seat.id,
      seatName: seat.name,
      heTitle: seat.heTitle,
      heSpecialty: seat.heSpecialty,
      externalUrl: seat.externalUrl,
      prompt,
    };
  });
}

function tokenizeKeywords(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3),
    ),
  );
}

export function scoreCouncilEntries(goal: string, entries: CouncilEntryInput[]): CouncilLeaderboardResult {
  const goalTokens = tokenizeKeywords(goal);
  const scored: CouncilScoredEntry[] = entries.map((entry) => {
    const text = (entry.response || '').trim();
    const lower = text.toLowerCase();

    if (!text) {
      return {
        seatId: entry.seatId,
        seatName: entry.seatName,
        source: entry.source,
        response: '',
        totalScore: 0,
        rank: 0,
        breakdown: {
          requirementCoverage: 0,
          reasoningDepth: 0,
          safetyAndControls: 0,
          actionabilityAndTests: 0,
          dealOptimization: 0,
        },
        strengths: [],
        gaps: ['No response supplied yet for this seat.'],
        latencyMs: entry.latencyMs,
        tokensUsed: entry.tokensUsed,
      };
    }

    // 1. Requirement coverage (0..25)
    const matchedKeywords = goalTokens.filter((tok) => lower.includes(tok));
    const kwRatio = goalTokens.length ? matchedKeywords.length / Math.min(goalTokens.length, 10) : 0.6;
    const requirementCoverage = Math.min(25, Math.round(kwRatio * 20 + (text.length > 250 ? 5 : 2)));

    // 2. Reasoning depth & edge cases (0..25)
    const lines = text.split('\n').filter((l: string) => l.trim().length > 0).length;
    const structureSignals = [
      /tradeoff|alternative|risk|edge case|fallback|failure|סיכון|חלופה|מקרה קצה|גיבוי|שלב/i.test(text),
      /1\.|2\.|3\.|\n-\s|\n\*\s/.test(text),
      text.length >= 600,
      lines >= 6,
      /\bwhy\b|\bbecause\b|למה|משום ש|מכיוון/i.test(text),
    ].filter(Boolean).length;
    const reasoningDepth = Math.min(25, Math.round((structureSignals / 5) * 20 + Math.min(5, text.length / 400)));

    // 3. Safety, permissions & human approval (0..20)
    const safetyMatches = [
      /auth|permission|role|הרשא|אישור|גישה/i.test(text),
      /validat|sanitiz|אימות|ולידציה|בדיקת קלט/i.test(text),
      /secret|key|token|מפתח|סוד|הצפנה/i.test(text),
      /audit|log|rollback|recover|שחזור|תיעוד|לוג/i.test(text),
    ].filter(Boolean).length;
    const safetyAndControls = Math.min(20, safetyMatches * 5);

    // 4. Actionability & acceptance tests (0..15)
    const actionMatches = [
      /test|verify|accept|assert|checklist|בדיק|אימות|קבלה/i.test(text),
      /api|endpoint|schema|json|ui|screen|מסך|ממשק|שרת/i.test(text),
      /step|phase|action|צעד|שלב|פעולה/i.test(text),
    ].filter(Boolean).length;
    const actionabilityAndTests = Math.min(15, actionMatches * 5);

    // 5. Deal / Value Optimization (0..15)
    const dealMatches = [
      /cost|price|roi|value|budget|saving|best|optimal|עסקה|עלות|חיסכון|תמורה|יעיל|מומלץ|רווח/i.test(text),
      /mvp|phase 1|priority|שלב ראשון|עדיפות/i.test(text),
      /compare|option|vs|השוואה|אופצי|חלופה/i.test(text),
    ].filter(Boolean).length;
    const dealOptimization = Math.min(15, dealMatches * 5);

    const totalScore =
      requirementCoverage + reasoningDepth + safetyAndControls + actionabilityAndTests + dealOptimization;

    const strengths: string[] = [];
    const gaps: string[] = [];
    if (requirementCoverage >= 18) strengths.push('Strong goal & context alignment');
    else gaps.push('Cover more specific terms from the prompt/files');

    if (reasoningDepth >= 18) strengths.push('Deep structured reasoning & edge-case analysis');
    else gaps.push('Add clearer step-by-step reasoning and failure alternatives');

    if (safetyAndControls >= 15) strengths.push('Covers permissions, validation & recovery controls');
    else gaps.push('Missing explicit permission, validation, or rollback controls');

    if (actionabilityAndTests >= 10) strengths.push('Actionable steps & acceptance checks');
    else gaps.push('Add observable acceptance criteria / verification tests');

    if (dealOptimization >= 10) strengths.push('Clear cost-benefit & deal optimization');
    else gaps.push('Compare cost/ROI tradeoffs to justify the best deal');

    return {
      seatId: entry.seatId,
      seatName: entry.seatName,
      source: entry.source,
      response: text,
      totalScore,
      rank: 0,
      breakdown: {
        requirementCoverage,
        reasoningDepth,
        safetyAndControls,
        actionabilityAndTests,
        dealOptimization,
      },
      strengths,
      gaps,
      latencyMs: entry.latencyMs,
      tokensUsed: entry.tokensUsed,
    };
  });

  scored.sort((a, b) => b.totalScore - a.totalScore);
  scored.forEach((s, idx) => {
    s.rank = idx + 1;
  });

  const nonEmpty = scored.filter((s) => s.response.length > 0);
  const winner = nonEmpty[0] || scored[0];

  const consensusLines: string[] = [];
  if (!nonEmpty.length) {
    consensusLines.push('No council responses have been submitted yet. Copy the prompts above to Claude, Fable/Gemini, and DeepSeek, then paste their answers back here to rank and synthesize the winning deal.');
  } else {
    consensusLines.push(`🏆 Top Ranked Seat: #1 ${winner.seatName} (${winner.totalScore}/100)`);
    consensusLines.push('');
    consensusLines.push('### Core Winning Plan (from #1)');
    consensusLines.push(winner.response.slice(0, 1400));
    if (nonEmpty.length > 1) {
      consensusLines.push('');
      consensusLines.push('### High-Value Additions from Runner-Up Seats');
      for (const runnerUp of nonEmpty.slice(1)) {
        const snippet = runnerUp.response
          .split('\n')
          .filter((l: string) => l.trim().length > 15)
          .slice(0, 4)
          .join('\n');
        consensusLines.push(`- **${runnerUp.seatName} (#${runnerUp.rank}, ${runnerUp.totalScore}/100):**\n${snippet}`);
      }
    }
  }

  return {
    goal,
    evaluatedAt: new Date().toISOString(),
    winnerSeatId: winner?.seatId || 'claude',
    leaderboard: scored,
    bestDealSynthesis: consensusLines.join('\n'),
  };
}

export async function runConfiguredServerCouncil(params: {
  rootDir: string;
  goal: string;
  files?: string[];
  depth?: 'short' | 'long';
}): Promise<CouncilEntryInput[]> {
  const packs = prepareCouncilPrompts(params);
  const results: CouncilEntryInput[] = [];

  for (const pack of packs) {
    // Only invoke real configured server APIs; never invent fake keys or synthetic model outputs
    if (pack.seatId === 'fable' && isGeminiConfigured()) {
      const res = await generateText(
        `Adopt the analytical role: ${pack.seatName}. ${COUNCIL_SEATS.find((s) => s.id === 'fable')?.longThinkingDirective}`,
        pack.prompt,
      );
      results.push({
        seatId: pack.seatId,
        seatName: `${pack.seatName} (${res.model})`,
        source: 'server_api',
        response: res.data,
        latencyMs: res.durationMs,
        tokensUsed: res.tokensIn + res.tokensOut,
      });
    } else if (pack.seatId === 'claude' && process.env.ANTHROPIC_API_KEY?.trim()) {
      const started = Date.now();
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': process.env.ANTHROPIC_API_KEY.trim(),
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: 'claude-sonnet-4-20250514',
          max_tokens: 1800,
          messages: [{ role: 'user', content: pack.prompt }],
        }),
        signal: AbortSignal.timeout(45000),
      });
      if (r.ok) {
        const d: any = await r.json();
        const text = d.content?.[0]?.text || '';
        results.push({
          seatId: pack.seatId,
          seatName: pack.seatName,
          source: 'server_api',
          response: text,
          latencyMs: Date.now() - started,
          tokensUsed: (d.usage?.input_tokens || 0) + (d.usage?.output_tokens || 0),
        });
      }
    } else if (pack.seatId === 'deepseek' && process.env.DEEPSEEK_API_KEY?.trim()) {
      const started = Date.now();
      const r = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY.trim()}`,
        },
        body: JSON.stringify({
          model: 'deepseek-reasoner',
          messages: [{ role: 'user', content: pack.prompt }],
        }),
        signal: AbortSignal.timeout(60000),
      });
      if (r.ok) {
        const d: any = await r.json();
        const text = d.choices?.[0]?.message?.content || '';
        results.push({
          seatId: pack.seatId,
          seatName: pack.seatName,
          source: 'server_api',
          response: text,
          latencyMs: Date.now() - started,
          tokensUsed: d.usage?.total_tokens || 0,
        });
      }
    }
  }

  return results;
}
