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
