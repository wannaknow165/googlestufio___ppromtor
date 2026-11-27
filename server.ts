import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { WorkspaceOrchestrator } from './server/orchestrator.ts';
import { ingestUploadedArchive, listUploadedArchives } from './server/zipIntake.ts';
import { prepareCouncilPrompts, runConfiguredServerCouncil, scoreCouncilEntries } from './server/council.ts';
import {
  generateAndroidProjectZip,
  getSavedAgentProfile,
  runPlaywrightInspection,
  saveAgentProfile,
  USER_AGENT_PRESETS,
} from './server/browserAgent.ts';
import {
  deleteForgedAgent,
  forgeAgentAndAction,
  listForgedAgents,
  updateForgedAgentRun,
} from './server/agentForge.ts';
import type { WorkspaceServerEvent } from './src/types/workspace.ts';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const core = require('./core.js');
const schemaCfg = require('./spec.schema.json');
const modelsCfg = require('./models.json');
const contractsCfg = require('./contracts.json');
const studioCfg = require('./studio.json');

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

async function start() {
  const app = express();

  // Raw binary intake for direct Chat ZIP / file uploads (Telegram exports, archives, etc.)
  app.post(
    '/api/uploads/intake',
    express.raw({ type: () => true, limit: '45mb' }),
    (req, res) => {
      try {
        const rawHeader = req.headers['x-file-name'];
        const rawName = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader || 'upload.zip';
        let decodedName = 'upload.zip';
        try {
          decodedName = decodeURIComponent(rawName);
        } catch {
          decodedName = rawName;
        }
        const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
        const manifest = ingestUploadedArchive(__dirname, decodedName, buf);
        res.json({ manifest });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Failed to process uploaded file.' });
      }
    },
  );

  app.get('/api/uploads', (_req, res) => {
    res.json({ uploads: listUploadedArchives(__dirname) });
  });

  app.use(express.json({ limit: '4mb' }));

  const orchestrator = new WorkspaceOrchestrator(__dirname);

  // Health & state endpoints
  app.get('/api/workspace/state', (_req, res) => {
    res.json(orchestrator.getInitPayload());
  });

  app.get('/api/system/architecture', (_req, res) => {
    res.json(orchestrator.getArchitecture());
  });

  app.post('/api/system/rescan', (_req, res) => {
    try {
      const architecture = orchestrator.refreshArchitecture();
      res.json(architecture);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'System rescan failed.' });
    }
  });

  // Workflow Plan -> Simulate -> Execute -> Control
  app.post('/api/workflow/plan', async (req, res) => {
    try {
      const { goal, mode, target, depth, files } = req.body || {};
      const run = await orchestrator.planWorkflow({ goal, mode, target, depth, files });
      res.json({ run });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to plan workflow.' });
    }
  });

  app.post('/api/workflow/simulate', (req, res) => {
    try {
      const { runId } = req.body || {};
      const run = orchestrator.simulateWorkflow(runId);
      res.json({ run });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Simulation failed.' });
    }
  });

  app.post('/api/workflow/execute', async (req, res) => {
    try {
      const { runId, files } = req.body || {};
      const run = await orchestrator.executeWorkflow(runId, Array.isArray(files) ? files : []);
      res.json({ run });
    } catch (err: any) {
      res.status(422).json({ error: err?.message || 'Workflow execution failed.' });
    }
  });

  app.post('/api/workflow/control', (req, res) => {
    try {
      const { action, runId } = req.body || {};
      const run = orchestrator.controlWorkflow(action, runId);
      res.json({ run });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Control action failed.' });
    }
  });

  app.post('/api/workflow/node', (req, res) => {
    try {
      const { runId, nodeId, label, description } = req.body || {};
      const run = orchestrator.modifyNode(runId, nodeId, { label, description });
      res.json({ run });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Node modification failed.' });
    }
  });

  // Real Node.js Test Suite Runner
  app.post('/api/tests/run', async (_req, res) => {
    try {
      const result = await orchestrator.runTestSuite();
      res.json({ result });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Test runner failed.' });
    }
  });

  // Evidence Screenshot Capture
  app.post('/api/evidence/snapshot', (req, res) => {
    try {
      const { label, dataUrl } = req.body || {};
      const evidence = orchestrator.attachScreenshot(label, dataUrl);
      res.json({ evidence });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to save snapshot.' });
    }
  });

  // Persistent RAG Knowledge Store
  app.get('/api/knowledge', (_req, res) => {
    res.json({ knowledge: orchestrator.getKnowledge() });
  });

  app.delete('/api/knowledge/:id', (req, res) => {
    const ok = orchestrator.deleteKnowledge(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Knowledge entry not found.' });
    res.json({ ok: true });
  });

  // Multi-Model Deep-Thinking Council & Leaderboard (Zero-Key + Optional Server APIs)
  app.get('/api/council/status', (_req, res) => {
    const providers = orchestrator.getArchitecture().providers;
    res.json({
      geminiConfigured: providers.geminiConfigured,
      anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
      deepseekConfigured: Boolean(process.env.DEEPSEEK_API_KEY?.trim()),
      anyServerModelConfigured:
        providers.geminiConfigured ||
        Boolean(process.env.ANTHROPIC_API_KEY?.trim()) ||
        Boolean(process.env.DEEPSEEK_API_KEY?.trim()),
    });
  });

  app.post('/api/council/prepare', (req, res) => {
    try {
      const { goal, files, depth } = req.body || {};
      if (!goal || typeof goal !== 'string' || !goal.trim()) {
        return res.status(400).json({ error: 'Goal is required to prepare council prompts.' });
      }
      const packs = prepareCouncilPrompts({
        rootDir: __dirname,
        goal: goal.trim(),
        files: Array.isArray(files) ? files : [],
        depth: depth === 'short' ? 'short' : 'long',
      });
      res.json({ packs });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to prepare council prompts.' });
    }
  });

  app.post('/api/council/run', async (req, res) => {
    try {
      const { goal, files, depth } = req.body || {};
      if (!goal || typeof goal !== 'string' || !goal.trim()) {
        return res.status(400).json({ error: 'Goal is required to run server council.' });
      }
      const entries = await runConfiguredServerCouncil({
        rootDir: __dirname,
        goal: goal.trim(),
        files: Array.isArray(files) ? files : [],
        depth: depth === 'short' ? 'short' : 'long',
      });
      const leaderboard = scoreCouncilEntries(goal.trim(), entries);
      res.json({ entries, leaderboard });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Server council execution failed.' });
    }
  });

  app.post('/api/council/evaluate', (req, res) => {
    try {
      const { goal, entries, saveToRag } = req.body || {};
      if (!goal || typeof goal !== 'string' || !goal.trim()) {
        return res.status(400).json({ error: 'Goal is required to rank council responses.' });
      }
      if (!Array.isArray(entries)) {
        return res.status(400).json({ error: 'Entries array is required.' });
      }
      const leaderboard = scoreCouncilEntries(goal.trim(), entries);
      if (saveToRag) {
        orchestrator.recordCouncilKnowledge(leaderboard);
      }
      res.json({ leaderboard });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Council evaluation failed.' });
    }
  });

  // Playwright Browser Agent, User-Agent Control & Android Studio Bundle Endpoints
  app.get('/api/browser/profile', (_req, res) => {
    res.json({
      activeProfile: getSavedAgentProfile(__dirname),
      presets: Object.values(USER_AGENT_PRESETS),
    });
  });

  app.post('/api/browser/profile', (req, res) => {
    try {
      const saved = saveAgentProfile(__dirname, req.body || {});
      res.json({ activeProfile: saved });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to save User-Agent profile.' });
    }
  });

  app.post('/api/browser/inspect', async (req, res) => {
    try {
      const { url, profile, saveToEvidence } = req.body || {};
      const result = await runPlaywrightInspection({
        rootDir: __dirname,
        url: String(url || ''),
        profile: profile && typeof profile === 'object' ? profile : undefined,
      });
      if (saveToEvidence !== false && result.screenshotDataUrl) {
        try {
          orchestrator.attachScreenshot(
            `Playwright (${result.appliedProfile.platform}): ${result.title.slice(0, 36)}`,
            result.screenshotDataUrl,
          );
        } catch {
          // Non-fatal if evidence attachment skipped
        }
      }
      res.json({ result });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Playwright browser inspection failed.' });
    }
  });

  app.post('/api/android/bundle', (req, res) => {
    try {
      const { appName, packageName, targetUrl, userAgent } = req.body || {};
      const currentUa = userAgent || getSavedAgentProfile(__dirname).userAgent;
      const zipBuf = generateAndroidProjectZip({
        appName: String(appName || 'WANNA 3D AI'),
        packageName: String(packageName || 'com.wannaknow.workspace'),
        targetUrl: String(targetUrl || 'https://example.com'),
        userAgent: String(currentUa),
      });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="wanna-android-studio.zip"');
      res.send(zipBuf);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to generate Android project archive.' });
    }
  });

  // Dynamic Specialized Agent Forge & Action Executor ("המוח החכם · סוכן + פעולה ביחד")
  app.get('/api/agents', (_req, res) => {
    res.json({ agents: listForgedAgents(__dirname) });
  });

  app.post('/api/agents/forge', async (req, res) => {
    try {
      const { goal, files } = req.body || {};
      const agent = await forgeAgentAndAction({
        rootDir: __dirname,
        goal: String(goal || ''),
        files: Array.isArray(files) ? files : [],
      });
      orchestrator.emitAgentsUpdated();
      res.json({ agent });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to forge specialized agent.' });
    }
  });

  app.post('/api/agents/:id/execute', async (req, res) => {
    try {
      const agents = listForgedAgents(__dirname);
      const target = agents.find((a) => a.id === req.params.id);
      if (!target) {
        return res.status(404).json({ error: 'Specialized agent not found.' });
      }

      const overrideUrl = typeof req.body?.targetUrl === 'string' && req.body.targetUrl.trim()
        ? req.body.targetUrl.trim()
        : target.immediateAction.defaultTargetUrl || 'https://example.com';

      if (target.immediateAction.kind === 'playwright_live_scan') {
        const browserResult = await runPlaywrightInspection({
          rootDir: __dirname,
          url: overrideUrl,
          profile: target.userAgentProfile,
        });
        const summary = `נסרק ${browserResult.finalUrl} (HTTP ${browserResult.httpStatus}) ב־${browserResult.durationMs}ms · פלטפורמה: ${browserResult.appliedProfile.platform} · כותרת: "${browserResult.title}" · ${browserResult.linksCount} קישורים ו־${browserResult.buttonsCount} כפתורים.`;
        const updated = updateForgedAgentRun(__dirname, target.id, summary);
        orchestrator.emitAgentsUpdated();
        return res.json({ agent: updated, browserResult, output: summary });
      }

      if (target.immediateAction.kind === 'workspace_qa_runner') {
        const testResult = await orchestrator.runTestSuite();
        const summary = `הורצו ${testResult.total} בדיקות מערכת אוטומטיות: ${testResult.passed} עברו, ${testResult.failed} נכשלו (${testResult.durationMs}ms).`;
        const updated = updateForgedAgentRun(__dirname, target.id, summary);
        orchestrator.emitAgentsUpdated();
        return res.json({ agent: updated, testResult, output: summary });
      }

      if (target.immediateAction.kind === 'council_deal_ranking') {
        const packs = prepareCouncilPrompts({
          rootDir: __dirname,
          goal: target.triggerSummary,
          depth: 'long',
        });
        const summary = `הוכנו ${packs.length} פרומפטים אסטרטגיים לחשיבה ארוכה עבור קלאוד, פייבל/Omni ודיפסיק R1.`;
        const updated = updateForgedAgentRun(__dirname, target.id, summary);
        orchestrator.emitAgentsUpdated();
        return res.json({ agent: updated, councilPacks: packs, output: summary });
      }

      const summary = [
        `בוצע אימות יכולות לסוכן "${target.heName}":`,
        ...target.immediateAction.conclusions.map((c, idx) => `${idx + 1}. ${c}`),
      ].join('\n');
      const updated = updateForgedAgentRun(__dirname, target.id, summary);
      orchestrator.emitAgentsUpdated();
      return res.json({ agent: updated, output: summary });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Agent action execution failed.' });
    }
  });

  app.delete('/api/agents/:id', (req, res) => {
    const ok = deleteForgedAgent(__dirname, req.params.id);
    if (!ok) return res.status(404).json({ error: 'Agent not found.' });
    orchestrator.emitAgentsUpdated();
    res.json({ ok: true });
  });

  // Project folder connection (preserves project.cjs workflow)
  app.post('/api/project/open', (req, res) => {
    try {
      const folder = req.body?.folder || __dirname;
      const project = orchestrator.openProject(folder);
      res.json({ project });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to open project folder.' });
    }
  });

  // Legacy WANNA Prompt Studio endpoints & pages preserved cleanly
  app.get('/api/legacy/settings', (_req, res) => {
    res.json({
      schema: schemaCfg,
      models: modelsCfg,
      contracts: contractsCfg,
      studio: studioCfg,
    });
  });

  app.post('/api/legacy/validate-compact', (req, res) => {
    try {
      const { source, draft } = req.body || {};
      const inputErr = core.checkInput(source, modelsCfg);
      if (inputErr) return res.status(400).json({ error: inputErr });
      const review = core.review(draft, schemaCfg, source);
      res.json({
        valid: review.issues.length === 0,
        issues: review.issues.map((i: any) => ({
          ...i,
          message: core.errors[i.code] || i.code,
        })),
        value: review.value ?? null,
        summary: core.summary(source),
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Validation failed.' });
    }
  });

  // Serve original static legacy HTML & JS assets directly under /legacy/*
  const legacyFiles = new Map([
    ['/legacy/start', 'START.html'],
    ['/legacy/compact', 'Compact.html'],
    ['/legacy/classic', 'Classic.html'],
    ['/legacy/core.js', 'core.js'],
    ['/legacy/flow.js', 'flow.js'],
    ['/legacy/ui.js', 'ui.js'],
    ['/legacy/product-chat.js', 'product-chat.js'],
    ['/legacy/project-ui.js', 'project-ui.js'],
  ]);
  for (const [route, file] of legacyFiles) {
    app.get(route, (_req, res) => {
      const full = path.join(__dirname, file);
      res.type(file.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8');
      res.send(fs.readFileSync(full, 'utf8'));
    });
  }

  // Mount Vite dev middleware or production static build
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);

  // WebSocket server on same port 3000 for real-time backend orchestration events
  const wss = new WebSocketServer({ server, path: '/ws' });
  const broadcast = (event: WorkspaceServerEvent) => {
    const payload = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  };

  orchestrator.on('ws', broadcast);

  wss.on('connection', (ws) => {
    ws.send(JSON.stringify(orchestrator.getInitPayload()));
  });

  server.listen(PORT, HOST, () => {
    console.log(`WANNA 3D AI Workspace listening on http://${HOST}:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start WANNA 3D AI Workspace:', err);
  process.exit(1);
});
