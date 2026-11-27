import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { prepareCouncilPrompts, scoreCouncilEntries } from './council.ts';

test('prepareCouncilPrompts builds 3 specialized prompts without requiring API keys', () => {
  const packs = prepareCouncilPrompts({
    rootDir: os.tmpdir(),
    goal: 'Compare supplier quotes and design an order approval workflow',
    depth: 'long',
  });

  assert.equal(packs.length, 3);
  assert.deepEqual(
    packs.map((p) => p.seatId),
    ['claude', 'fable', 'deepseek'],
  );
  assert.ok(packs[0].prompt.includes('Compare supplier quotes'));
  assert.ok(packs[2].prompt.includes('DeepSeek R1'));
});

test('scoreCouncilEntries ranks detailed safe deal-oriented answer #1 above shallow answer', () => {
  const result = scoreCouncilEntries('Build an automated supplier quote comparison deal engine with approval', [
    {
      seatId: 'claude',
      seatName: 'Claude (Deep Thinking)',
      source: 'user_pasted',
      response: [
        '1. Best Deal Recommendation: Build a phased supplier quote comparison workflow.',
        '2. Security & Permissions: Server-side authorization checks roles before approval, input validation enforces numeric types, secrets stay in server env, and full audit log + rollback exist.',
        '3. Tradeoffs & Cost ROI: Option A saves 35% cost in MVP phase 1 vs Option B full enterprise ERP.',
        '4. Acceptance Test Checklist: Verify unauthorized approval fails with 403, valid quote persists across reload.',
      ].join('\n'),
    },
    {
      seatId: 'fable',
      seatName: 'Fable / Omni Strategist',
      source: 'user_pasted',
      response: 'Sounds good, just make a page for quotes.',
    },
    {
      seatId: 'deepseek',
      seatName: 'DeepSeek R1 (Long Reasoning)',
      source: 'user_pasted',
      response: '',
    },
  ]);

  assert.equal(result.winnerSeatId, 'claude');
  assert.equal(result.leaderboard[0].seatId, 'claude');
  assert.equal(result.leaderboard[0].rank, 1);
  assert.ok(result.leaderboard[0].totalScore > result.leaderboard[1].totalScore);
  assert.equal(result.leaderboard[2].totalScore, 0);
  assert.ok(result.bestDealSynthesis.includes('Claude (Deep Thinking)'));
});
