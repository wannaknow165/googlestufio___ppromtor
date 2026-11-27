import fs from 'node:fs';
import path from 'node:path';
import type {
  NodeKind,
  SystemArchitecture,
  WorkflowEdge,
  WorkflowNode,
} from '../src/types/workspace.ts';
import { isGeminiConfigured } from './gemini.ts';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.wanna-studio',
  '.wanna-workspace',
  'dist',
  'build',
  '.venv',
  '__pycache__',
]);

const CODE_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.cjs',
  '.mjs',
  '.json',
  '.html',
  '.txt',
  '.md',
]);

interface ScannedFile {
  relPath: string;
  ext: string;
  bytes: number;
  lines: number;
  imports: string[];
  exports: string[];
  externalApis: string[];
  routes: string[];
}

function classifyFile(rel: string): {
  kind: NodeKind;
  layer: WorkflowNode['layer'];
  description: string;
} {
  const base = path.basename(rel);
  if (base === 'server.ts' || base === 'server.cjs') {
    return {
      kind: 'orchestrator',
      layer: 'control',
      description: 'HTTP / WebSocket Runtime Entrypoint & Router',
    };
  }
  if (base === 'architect.cjs' || base === 'orchestrator.ts' || base === 'council.ts' || base === 'browserAgent.ts') {
    return {
      kind: 'agent',
      layer: 'agents',
      description: 'Multi-Agent Coordinator, Council, Playwright & Android Engine',
    };
  }
  if (base === 'product-provider.cjs' || base === 'core.js' || base === 'flow.js' || base === 'zipIntake.ts') {
    return {
      kind: 'module',
      layer: 'services',
      description: 'Core Specification Validator, Archive Intake & Graph Engine',
    };
  }
  if (base === 'openai.cjs' || base === 'venice.cjs' || base === 'gemini.ts') {
    return {
      kind: 'api',
      layer: 'services',
      description: 'External LLM Inference Provider Adapter',
    };
  }
  if (base === 'project.cjs' || base === 'knowledge.ts' || base.endsWith('.json')) {
    return {
      kind: 'database',
      layer: 'data',
      description: 'Persistent State, Contracts, Schemas & RAG Memory',
    };
  }
  if (base === 'builder-terms.json' || base.includes('security')) {
    return {
      kind: 'security',
      layer: 'services',
      description: 'Defensive Security Review & Policy Controls',
    };
  }
  if (base.endsWith('.test.cjs') || base.endsWith('.test.ts')) {
    return {
      kind: 'qa',
      layer: 'services',
      description: 'Automated Node.js & TypeScript Test Suite',
    };
  }
  return {
    kind: 'module',
    layer: 'services',
    description: 'Application Module',
  };
}

function walkFiles(root: string, dir = '', depth = 0, out: string[] = []): string[] {
  if (depth > 3 || out.length >= 160) return out;
  const full = path.join(root, dir);
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(full, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return out;
  }
  for (const ent of entries) {
    if (ent.isSymbolicLink()) continue;
    if (SKIP_DIRS.has(ent.name) || ent.name.startsWith('.env')) continue;
    const rel = dir ? path.posix.join(dir, ent.name) : ent.name;
    if (ent.isDirectory()) {
      walkFiles(root, rel, depth + 1, out);
    } else if (ent.isFile() && CODE_EXTS.has(path.extname(ent.name).toLowerCase())) {
      out.push(rel);
    }
  }
  return out;
}

function inspectFile(root: string, relPath: string): ScannedFile {
  const full = path.join(root, relPath);
  const raw = fs.readFileSync(full, 'utf8');
  const lines = raw.split(/\r?\n/).length;
  const bytes = Buffer.byteLength(raw, 'utf8');

  const imports = new Set<string>();
  const requireMatches = raw.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g);
  for (const m of requireMatches) imports.add(m[1]);
  const esmMatches = raw.matchAll(/from\s+['"]([^'"]+)['"]/g);
  for (const m of esmMatches) imports.add(m[1]);

  const exportsList = new Set<string>();
  const modExports = raw.match(/module\.exports\s*=\s*\{([^}]+)\}/);
  if (modExports) {
    for (const part of modExports[1].split(',')) {
      const clean = part.trim().split(':')[0].trim();
      if (clean) exportsList.add(clean);
    }
  }
  for (const m of raw.matchAll(/export\s+(?:async\s+)?(?:function|const|class|interface|type)\s+([A-Za-z0-9_]+)/g)) {
    exportsList.add(m[1]);
  }

  const externalApis = new Set<string>();
  if (raw.includes('api.openai.com')) externalApis.add('OpenAI Responses API');
  if (raw.includes('api.venice.ai')) externalApis.add('Venice AI Chat API');
  if (raw.includes('@google/genai') || raw.includes('GEMINI_API_KEY')) externalApis.add('Google Gemini API');
  if (raw.includes('chatgpt.com')) externalApis.add('ChatGPT Web / Plugin');

  const routes = new Set<string>();
  for (const m of raw.matchAll(/["'](\/(?:api\/)?[a-z0-9_/-]+)["']/gi)) {
    if (m[1].length > 1 && m[1].length < 48 && !m[1].includes('//')) {
      routes.add(m[1]);
    }
  }

  return {
    relPath,
    ext: path.extname(relPath).toLowerCase(),
    bytes,
    lines,
    imports: [...imports],
    exports: [...exportsList].slice(0, 12),
    externalApis: [...externalApis],
    routes: [...routes].slice(0, 10),
  };
}

export function analyzeSystem(rootDir: string): SystemArchitecture {
  const files = walkFiles(rootDir);
  const scanned = files.map((f) => inspectFile(rootDir, f));
  const totalBytes = scanned.reduce((acc, f) => acc + f.bytes, 0);

  // Select key architectural components for clear 3D visualization (up to 16 primary nodes + external APIs)
  const priorityOrder = [
    'server.ts',
    'server.cjs',
    'server/orchestrator.ts',
    'architect.cjs',
    'server/analyzer.ts',
    'server/gemini.ts',
    'server/knowledge.ts',
    'product-provider.cjs',
    'core.js',
    'flow.js',
    'project.cjs',
    'openai.cjs',
    'venice.cjs',
    'src/three/WorkflowScene.ts',
    'src/App.tsx',
    'START.html',
    'Compact.html',
    'Classic.html',
    'models.json',
    'provider.json',
    'studio.json',
    'spec.schema.json',
    'builder-terms.json',
  ];

  const chosenFiles = priorityOrder
    .map((p) => scanned.find((s) => s.relPath === p))
    .filter((x): x is ScannedFile => Boolean(x));

  for (const s of scanned) {
    if (chosenFiles.length >= 16) break;
    if (!chosenFiles.includes(s) && !s.relPath.endsWith('.test.cjs') && s.bytes > 100) {
      chosenFiles.push(s);
    }
  }

  const testFiles = scanned.filter((s) => s.relPath.endsWith('.test.cjs'));
  const nodes: WorkflowNode[] = [];
  const fileToId = new Map<string, string>();

  // Group into layers for spatial 3D layout
  const layerBuckets: Record<WorkflowNode['layer'], ScannedFile[]> = {
    control: [],
    agents: [],
    services: [],
    data: [],
  };

  for (const f of chosenFiles) {
    const info = classifyFile(f.relPath);
    layerBuckets[info.layer].push(f);
  }

  const layerZ: Record<WorkflowNode['layer'], number> = {
    control: -5.5,
    agents: -1.8,
    services: 2.2,
    data: 6.0,
  };
  const layerY: Record<WorkflowNode['layer'], number> = {
    control: 1.6,
    agents: 1.0,
    services: 0.4,
    data: 0.0,
  };

  let idx = 1;
  for (const layer of ['control', 'agents', 'services', 'data'] as const) {
    const list = layerBuckets[layer];
    const spacing = 4.2;
    list.forEach((f, i) => {
      const id = `sys_${idx++}`;
      fileToId.set(f.relPath, id);
      const info = classifyFile(f.relPath);
      const x = (i - (list.length - 1) / 2) * spacing;
      nodes.push({
        id,
        label: path.basename(f.relPath),
        kind: info.kind,
        status: 'completed',
        layer,
        position: { x, y: layerY[layer], z: layerZ[layer] },
        description: `${info.description} (${f.lines} lines, ${f.bytes} B)`,
        inputs: {
          imports: f.imports,
          routes: f.routes,
        },
        outputs: {
          exports: f.exports,
          externalApis: f.externalApis,
        },
        dependencies: [],
        logs: [
          {
            ts: new Date().toISOString(),
            level: 'info',
            message: `Discovered ${f.relPath} (${f.lines} LOC, ${f.exports.length} exports)`,
          },
        ],
        progress: 100,
        metrics: {
          tokensIn: 0,
          tokensOut: 0,
          costUsd: 0,
          durationMs: 0,
        },
        meta: {
          filePath: f.relPath,
          lines: f.lines,
          bytes: f.bytes,
          externalApis: f.externalApis,
        },
      });
    });
  }

  // Add QA Test Suite summary node
  if (testFiles.length > 0) {
    const qaId = `sys_qa`;
    nodes.push({
      id: qaId,
      label: `Node Tests (${testFiles.length} suites)`,
      role: 'qa',
      kind: 'qa',
      status: 'idle',
      layer: 'services',
      position: { x: 8.5, y: 0.6, z: 2.2 },
      description: `Automated test suites: ${testFiles.map((t) => t.relPath).join(', ')}`,
      inputs: { suites: testFiles.map((t) => t.relPath) },
      outputs: { totalSuites: testFiles.length },
      dependencies: [],
      logs: [
        {
          ts: new Date().toISOString(),
          level: 'info',
          message: `Indexed ${testFiles.length} test files ready for execution.`,
        },
      ],
      progress: 0,
      metrics: { tokensIn: 0, tokensOut: 0, costUsd: 0, durationMs: 0 },
    });
  }

  // Add discovered external AI APIs as service nodes
  const providerCfgPath = path.join(rootDir, 'provider.json');
  let customBaseUrl = '';
  try {
    customBaseUrl = JSON.parse(fs.readFileSync(providerCfgPath, 'utf8')).base_url || '';
  } catch {
    customBaseUrl = '';
  }

  const providers = {
    geminiConfigured: isGeminiConfigured(),
    openaiConfigured: Boolean(process.env.OPENAI_API_KEY?.trim()),
    veniceConfigured: Boolean(process.env.VENICE_API_KEY?.trim()),
    customBaseUrl,
  };

  const extApis = [
    {
      id: 'ext_gemini',
      label: 'Gemini 4 API',
      configured: providers.geminiConfigured,
      x: -5.5,
      matchFile: 'server/gemini.ts',
    },
    {
      id: 'ext_openai',
      label: 'OpenAI Responses',
      configured: providers.openaiConfigured,
      x: 0,
      matchFile: 'openai.cjs',
    },
    {
      id: 'ext_venice',
      label: 'Venice AI Chat',
      configured: providers.veniceConfigured,
      x: 3.5,
      matchFile: 'venice.cjs',
    },
    {
      id: 'ext_google_workspace',
      label: 'Google Workspace APIs',
      configured: fs.existsSync(path.join(rootDir, 'firebase-applet-config.json')),
      x: 8.2,
      matchFile: 'src/services/googleWorkspace.ts',
    },
  ];

  const edges: WorkflowEdge[] = [];
  let edgeCounter = 1;

  for (const apiNode of extApis) {
    nodes.push({
      id: apiNode.id,
      label: apiNode.label,
      kind: 'api',
      status: apiNode.configured ? 'completed' : 'idle',
      layer: 'data',
      position: { x: apiNode.x, y: 0.4, z: 9.8 },
      description: apiNode.configured
        ? 'External AI inference endpoint (server-side key detected)'
        : 'External AI inference endpoint (awaiting server-side credential)',
      inputs: { configured: apiNode.configured },
      outputs: {},
      dependencies: [],
      logs: [
        {
          ts: new Date().toISOString(),
          level: apiNode.configured ? 'success' : 'warn',
          message: apiNode.configured ? 'Server credential configured.' : 'No server API key configured.',
        },
      ],
      progress: apiNode.configured ? 100 : 0,
      metrics: { tokensIn: 0, tokensOut: 0, costUsd: 0, durationMs: 0 },
    });

    const adapterId = fileToId.get(apiNode.matchFile);
    if (adapterId) {
      edges.push({
        id: `e_${edgeCounter++}`,
        from: adapterId,
        to: apiNode.id,
        label: 'HTTPS API',
        kind: 'data',
      });
    }
  }

  // Build real dependency edges from parsed imports/requires
  for (const f of chosenFiles) {
    const fromId = fileToId.get(f.relPath);
    if (!fromId) continue;
    for (const imp of f.imports) {
      if (!imp.startsWith('.')) continue;
      const resolvedBase = path.posix.normalize(path.posix.join(path.posix.dirname(f.relPath), imp));
      const candidates = [
        resolvedBase,
        `${resolvedBase}.ts`,
        `${resolvedBase}.tsx`,
        `${resolvedBase}.js`,
        `${resolvedBase}.cjs`,
      ];
      for (const cand of candidates) {
        const toId = fileToId.get(cand);
        if (toId && toId !== fromId) {
          const targetNode: WorkflowNode | undefined = nodes.find((n) => n.id === toId);
          if (targetNode && !targetNode.dependencies.includes(fromId)) {
            targetNode.dependencies.push(fromId);
          }
          edges.push({
            id: `e_${edgeCounter++}`,
            from: fromId,
            to: toId,
            label: imp.replace(/^\.\//, ''),
            kind: 'dependency',
          });
          break;
        }
      }
    }
  }

  // Generate clean Mermaid architecture diagram
  const safeId = (s: string) => s.replace(/[^a-zA-Z0-9_]/g, '_');
  const mermaidLines = [
    'flowchart TD',
    ...nodes.map((n) => `    ${safeId(n.id)}["${n.label.replace(/"/g, "'")}"]`),
    ...edges.slice(0, 32).map(
      (e) =>
        `    ${safeId(e.from)} -->${e.label ? `|"${e.label.replace(/"/g, "'")}"|` : ''} ${safeId(e.to)}`,
    ),
  ];

  return {
    scannedAt: new Date().toISOString(),
    rootName: path.basename(rootDir) || 'WANNA-Prompt-Studio',
    rootPath: rootDir,
    totalFiles: files.length,
    totalBytes,
    nodes,
    edges,
    mermaid: mermaidLines.join('\n'),
    providers,
    files,
  };
}
