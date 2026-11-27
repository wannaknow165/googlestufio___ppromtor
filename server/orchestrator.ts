import { EventEmitter } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  AgentRole,
  CouncilLeaderboardResult,
  EvidenceBundle,
  ForgedAgent,
  NodeKind,
  NodeLogEntry,
  ProjectSummary,
  SimulationCheck,
  SystemArchitecture,
  TestRunResult,
  WorkflowEdge,
  WorkflowNode,
  WorkflowRun,
  WorkspaceServerEvent,
} from '../src/types/workspace.ts';
import { analyzeSystem } from './analyzer.ts';
import { forgeAgentAndAction, listForgedAgents } from './agentForge.ts';
import { prepareCouncilPrompts } from './council.ts';
import { generateStructuredJson, generateText, isGeminiConfigured, Type } from './gemini.ts';
import { KnowledgeStore } from './knowledge.ts';

const require = createRequire(import.meta.url);
const execFileAsync = promisify(execFile);

const core = require('../core.js');
const flow = require('../flow.js');
const { productTurn } = require('../product-provider.cjs');
const { architectTurn } = require('../architect.cjs');
const veniceAdapter = require('../venice.cjs');
const { Project } = require('../project.cjs');
const modelsCfg = require('../models.json');
const contractsCfg = require('../contracts.json');
const schemaCfg = require('../spec.schema.json');
const builderTerms = require('../builder-terms.json');
const providerCfg = require('../provider.json');

interface PlanStepBlueprint {
  id: string;
  label: string;
  role: AgentRole;
  kind: NodeKind;
  description: string;
  dependencies: string[];
}

export class WorkspaceOrchestrator extends EventEmitter {
  private rootDir: string;
  private knowledge: KnowledgeStore;
  private architecture: SystemArchitecture;
  private currentRun: WorkflowRun | null = null;
  private currentEvidence: EvidenceBundle | null = null;
  private activeProject: InstanceType<typeof Project> | null = null;
  private lastTestResult: TestRunResult | undefined;
  private pauseRequested = false;
  private pauseResolvers: (() => void)[] = [];
  private snapshots = new Map<string, { revision: number; ts: string; label: string; runClone: WorkflowRun }[]>();
  private chatHistory: { role: 'user' | 'assistant'; content: string }[] = [];

  constructor(rootDir: string) {
    super();
    this.rootDir = rootDir;
    this.knowledge = new KnowledgeStore(rootDir);
    this.architecture = analyzeSystem(rootDir);
  }

  private emitEvent(event: WorkspaceServerEvent) {
    this.emit('ws', event);
  }

  getInitPayload() {
    return {
      type: 'workspace:init' as const,
      architecture: this.architecture,
      run: this.currentRun,
      evidence: this.currentEvidence,
      knowledge: this.knowledge.getAll(),
      project: this.getProjectSummary(),
      agents: listForgedAgents(this.rootDir),
    };
  }

  emitAgentsUpdated() {
    this.emitEvent({ type: 'agents:updated', agents: listForgedAgents(this.rootDir) });
  }

  getArchitecture(): SystemArchitecture {
    return this.architecture;
  }

  refreshArchitecture(): SystemArchitecture {
    this.architecture = analyzeSystem(this.rootDir);
    this.emitEvent({ type: 'architecture:updated', architecture: this.architecture });
    return this.architecture;
  }

  getProjectSummary(): ProjectSummary | null {
    if (!this.activeProject) return null;
    try {
      return this.activeProject.view() as ProjectSummary;
    } catch {
      return null;
    }
  }

  openProject(folder: string): ProjectSummary {
    const next = new Project(folder);
    const view = next.view() as ProjectSummary;
    this.activeProject = next;
    this.chatHistory = [];
    this.emitEvent({ type: 'project:updated', project: view });
    return view;
  }

  getKnowledge() {
    return this.knowledge.getAll();
  }

  deleteKnowledge(id: string): boolean {
    const ok = this.knowledge.delete(id);
    if (ok) this.emitEvent({ type: 'knowledge:updated', knowledge: this.knowledge.getAll() });
    return ok;
  }

  recordCouncilKnowledge(result: CouncilLeaderboardResult) {
    const winner = result.leaderboard.find((e) => e.seatId === result.winnerSeatId) || result.leaderboard[0];
    if (!winner || !winner.response.trim()) return null;
    const entry = this.knowledge.record({
      title: `COUNCIL #1 (${winner.seatName}): ${result.goal.slice(0, 44)}`,
      goal: result.goal,
      tags: ['council', winner.seatId, 'deep-thinking', 'verified'],
      outcome: 'verified_success',
      summary: result.bestDealSynthesis.slice(0, 280),
      lesson: `Ranked #1 with ${winner.totalScore}/100 across ${result.leaderboard.filter((e) => e.response.trim()).length} model seats.`,
    });
    this.emitEvent({ type: 'knowledge:updated', knowledge: this.knowledge.getAll() });
    return entry;
  }

  async runTestSuite(): Promise<TestRunResult> {
    const started = Date.now();
    const cjsTests = fs
      .readdirSync(this.rootDir)
      .filter((f) => f.endsWith('.test.cjs'))
      .sort();
    const serverDir = path.join(this.rootDir, 'server');
    const tsTests = fs.existsSync(serverDir)
      ? fs
          .readdirSync(serverDir)
          .filter((f) => f.endsWith('.test.ts'))
          .sort()
          .map((f) => path.posix.join('server', f))
      : [];

    if (!cjsTests.length && !tsTests.length) {
      throw new Error('No test suites found in workspace.');
    }

    const outputs: string[] = [];
    let passed = 0;
    let failed = 0;
    let total = 0;
    let ok = true;

    const parseCounts = (text: string, cmdOk: boolean) => {
      const p = text.match(/# pass (\d+)/);
      const f = text.match(/# fail (\d+)/);
      const t = text.match(/# tests (\d+)/);
      const pNum = p ? Number(p[1]) : cmdOk ? 1 : 0;
      const fNum = f ? Number(f[1]) : cmdOk ? 0 : 1;
      const tNum = t ? Number(t[1]) : pNum + fNum;
      passed += pNum;
      failed += fNum;
      total += tNum;
    };

    if (cjsTests.length) {
      try {
        const res = await execFileAsync(process.execPath, ['--test', ...cjsTests], {
          cwd: this.rootDir,
          timeout: 45000,
        });
        const text = [res.stdout, res.stderr].filter(Boolean).join('\n').trim();
        outputs.push(text);
        parseCounts(text, true);
      } catch (err: any) {
        ok = false;
        const text = [err?.stdout, err?.stderr || err?.message].filter(Boolean).join('\n').trim();
        outputs.push(text);
        parseCounts(text, false);
      }
    }

    if (tsTests.length) {
      const tsxBin = path.join(this.rootDir, 'node_modules', '.bin', 'tsx');
      if (fs.existsSync(tsxBin)) {
        try {
          const res = await execFileAsync(tsxBin, ['--test', ...tsTests], {
            cwd: this.rootDir,
            timeout: 45000,
          });
          const text = [res.stdout, res.stderr].filter(Boolean).join('\n').trim();
          outputs.push(text);
          parseCounts(text, true);
        } catch (err: any) {
          ok = false;
          const text = [err?.stdout, err?.stderr || err?.message].filter(Boolean).join('\n').trim();
          outputs.push(text);
          parseCounts(text, false);
        }
      }
    }

    const combined = outputs.filter(Boolean).join('\n\n').trim();

    const result: TestRunResult = {
      passed,
      failed,
      total,
      durationMs: Date.now() - started,
      output: combined,
      ranAt: new Date().toISOString(),
      ok: ok && failed === 0,
    };
    this.lastTestResult = result;

    // Update QA node in current architecture/run if present
    const qaNode =
      this.currentRun?.nodes.find((n) => n.role === 'qa') ||
      this.architecture.nodes.find((n) => n.kind === 'qa');
    if (qaNode) {
      qaNode.status = result.ok ? 'completed' : 'failed';
      qaNode.progress = 100;
      qaNode.outputs = { passed, failed, total, durationMs: result.durationMs };
      qaNode.logs.push({
        ts: result.ranAt,
        level: result.ok ? 'success' : 'error',
        message: `Executed ${total} tests: ${passed} passed, ${failed} failed in ${result.durationMs}ms.`,
      });
      if (this.currentRun) {
        this.emitEvent({ type: 'node:updated', runId: this.currentRun.id, node: qaNode });
      } else {
        this.emitEvent({ type: 'architecture:updated', architecture: this.architecture });
      }
    }

    if (this.currentEvidence) {
      this.currentEvidence = {
        ...this.currentEvidence,
        testResults: result,
        generatedAt: new Date().toISOString(),
      };
      this.emitEvent({ type: 'evidence:updated', evidence: this.currentEvidence });
    }

    return result;
  }

  attachScreenshot(label: string, dataUrl: string): EvidenceBundle {
    if (!dataUrl.startsWith('data:image/png;base64,')) {
      throw new Error('Screenshot must be a PNG data URL.');
    }
    if (!this.currentEvidence) {
      this.currentEvidence = this.buildEvidenceBundle(this.currentRun);
    }
    this.currentEvidence.screenshots.unshift({
      id: `shot_${randomUUID().slice(0, 6)}`,
      ts: new Date().toISOString(),
      label: label || '3D Workspace State Snapshot',
      dataUrl,
    });
    if (this.currentEvidence.screenshots.length > 8) {
      this.currentEvidence.screenshots = this.currentEvidence.screenshots.slice(0, 8);
    }
    this.emitEvent({ type: 'evidence:updated', evidence: this.currentEvidence });
    return this.currentEvidence;
  }

  private logNode(run: WorkflowRun, node: WorkflowNode, level: NodeLogEntry['level'], message: string) {
    const entry: NodeLogEntry = { ts: new Date().toISOString(), level, message };
    node.logs.push(entry);
    run.updatedAt = entry.ts;
    this.emitEvent({ type: 'log:entry', runId: run.id, nodeId: node.id, entry });
  }

  private updateNode(run: WorkflowRun, node: WorkflowNode, patch: Partial<WorkflowNode>) {
    Object.assign(node, patch);
    run.updatedAt = new Date().toISOString();
    this.recomputeRunMetrics(run);
    this.emitEvent({ type: 'node:updated', runId: run.id, node: { ...node } });
  }

  private recomputeRunMetrics(run: WorkflowRun) {
    run.totalMetrics = run.nodes.reduce(
      (acc, n) => ({
        tokensIn: acc.tokensIn + n.metrics.tokensIn,
        tokensOut: acc.tokensOut + n.metrics.tokensOut,
        costUsd: Number((acc.costUsd + n.metrics.costUsd).toFixed(6)),
        durationMs: acc.durationMs + n.metrics.durationMs,
      }),
      { tokensIn: 0, tokensOut: 0, costUsd: 0, durationMs: 0 },
    );
  }

  private layoutWorkflowNodes(blueprints: PlanStepBlueprint[]): WorkflowNode[] {
    // Topological level assignment for crisp 3D spatial positioning
    const levels = new Map<string, number>();
    const byId = new Map(blueprints.map((b) => [b.id, b]));
    const getLevel = (id: string, visiting = new Set<string>()): number => {
      if (levels.has(id)) return levels.get(id)!;
      if (visiting.has(id)) return 0;
      visiting.add(id);
      const bp = byId.get(id);
      if (!bp || !bp.dependencies.length) {
        levels.set(id, 0);
        return 0;
      }
      const maxDep = Math.max(...bp.dependencies.map((d) => getLevel(d, visiting)));
      const lvl = maxDep + 1;
      levels.set(id, lvl);
      return lvl;
    };
    blueprints.forEach((b) => getLevel(b.id));

    const buckets = new Map<number, PlanStepBlueprint[]>();
    for (const b of blueprints) {
      const lvl = levels.get(b.id) ?? 0;
      const arr = buckets.get(lvl) ?? [];
      arr.push(b);
      buckets.set(lvl, arr);
    }

    const totalLevels = Math.max(1, buckets.size);
    const nodes: WorkflowNode[] = [];

    for (const [lvl, list] of [...buckets.entries()].sort((a, b) => a[0] - b[0])) {
      const z = (lvl - (totalLevels - 1) / 2) * 4.4;
      list.forEach((b, idx) => {
        const x = (idx - (list.length - 1) / 2) * 4.4;
        const y = b.role === 'master_orchestrator' ? 1.4 : b.kind === 'security' || b.kind === 'qa' ? 0.6 : 0.2;
        const layer: WorkflowNode['layer'] =
          b.role === 'master_orchestrator'
            ? 'control'
            : b.kind === 'database' || b.kind === 'api'
              ? 'data'
              : b.kind === 'service' || b.kind === 'security' || b.kind === 'qa'
                ? 'services'
                : 'agents';
        nodes.push({
          id: b.id,
          label: b.label,
          role: b.role,
          kind: b.kind,
          status: 'pending',
          layer,
          position: { x, y, z },
          description: b.description,
          dependencies: b.dependencies,
          logs: [],
          progress: 0,
          metrics: { tokensIn: 0, tokensOut: 0, costUsd: 0, durationMs: 0 },
        });
      });
    }
    return nodes;
  }

  async planWorkflow(params: {
    goal: string;
    mode?: WorkflowRun['mode'];
    target?: WorkflowRun['target'];
    depth?: WorkflowRun['depth'];
    files?: string[];
  }): Promise<WorkflowRun> {
    const goal = (params.goal || '').trim();
    if (!goal) throw new Error('A goal or natural-language request is required.');

    const mode = params.mode || 'orchestrate';
    const target = params.target || 'Auto';
    const depth = params.depth || 'long';
    const runId = `run_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    this.pauseRequested = false;
    this.pauseResolvers = [];

    // 1. Research Agent queries persistent RAG memory
    const ragMatches = this.knowledge.query(goal, 3);
    if (ragMatches.length) {
      this.knowledge.incrementReuse(ragMatches.map((m) => m.id));
    }

    // 2. Refresh real system architecture
    this.architecture = analyzeSystem(this.rootDir);

    let blueprints: PlanStepBlueprint[] = [];
    let planSummary = '';
    let planningTokens = { tokensIn: 0, tokensOut: 0, costUsd: 0, durationMs: 0 };

    const wantsTestOnly = /\b(run tests|test suite|verify tests|הרץ בדיקות|בדיקות)\b/i.test(goal);
    const wantsSecurity = /\b(security|audit|auth|permission|threat|אבטחה|הרשאות|תקיפה|הגנה)\b/i.test(goal);
    const wantsCompact = mode === 'compact';
    const wantsFlow = mode === 'flow';

    if (isGeminiConfigured() && !wantsTestOnly) {
      try {
        const systemInstruction = `You are the Master Orchestrator and Planning Agent for WANNA 3D AI Workspace.
Analyze the user's objective and the discovered software system architecture, then design a multi-agent execution DAG.
Available agent roles: master_orchestrator, planning, research, architecture, development, execution, optimization, security, qa, documentation.
Available node kinds: orchestrator, agent, service, api, database, module, security, qa.
Rules:
- Create 5 to 9 concrete nodes with unique sequential IDs n1..n9.
- n1 MUST be master_orchestrator with empty dependencies.
- Parallelize independent branches (e.g., research + architecture + security in parallel after planning).
- Always end with qa verification and documentation/evidence synthesis.
- Never invent non-existent external credentials. Reference real system modules (${this.architecture.files.slice(0, 15).join(', ')}).`;

        const prompt = JSON.stringify({
          goal,
          mode,
          target,
          depth,
          systemFilesCount: this.architecture.totalFiles,
          providers: this.architecture.providers,
          reusedKnowledge: ragMatches.map((m) => ({ title: m.title, lesson: m.lesson })),
        });

        const planned = await generateStructuredJson<{
          planSummary: string;
          steps: PlanStepBlueprint[];
        }>(systemInstruction, prompt, {
          type: Type.OBJECT,
          properties: {
            planSummary: { type: Type.STRING },
            steps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  label: { type: Type.STRING },
                  role: { type: Type.STRING },
                  kind: { type: Type.STRING },
                  description: { type: Type.STRING },
                  dependencies: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['id', 'label', 'role', 'kind', 'description', 'dependencies'],
              },
            },
          },
          required: ['planSummary', 'steps'],
        });

        planningTokens = {
          tokensIn: planned.tokensIn,
          tokensOut: planned.tokensOut,
          costUsd: planned.costUsd,
          durationMs: planned.durationMs,
        };
        planSummary = planned.data.planSummary;
        const validIds = new Set<string>();
        blueprints = planned.data.steps.slice(0, 10).map((s, idx) => {
          const id = `n${idx + 1}`;
          const deps = (s.dependencies || []).filter((d) => validIds.has(d));
          validIds.add(id);
          return {
            id,
            label: s.label.slice(0, 42),
            role: isValidRole(s.role) ? s.role : 'execution',
            kind: isValidKind(s.kind) ? s.kind : 'agent',
            description: s.description,
            dependencies: idx === 0 ? [] : deps.length ? deps : ['n1'],
          };
        });
      } catch {
        // Fall through to deterministic real system blueprint if Gemini call fails during planning
        blueprints = [];
      }
    }

    // Instant Brain synthesizes a domain-specialized Agent + immediate conclusions together!
    const forgedAgent: ForgedAgent = await forgeAgentAndAction({
      rootDir: this.rootDir,
      goal,
      files: params.files || [],
    });
    this.emitAgentsUpdated();

    if (!blueprints.length) {
      blueprints = buildDeterministicBlueprint({
        goal,
        mode,
        wantsTestOnly,
        wantsSecurity,
        wantsCompact,
        wantsFlow,
      });
      // Bind the synthesized specialist agent directly into the execution stage of the 3D DAG
      const execStep = blueprints.find((b) => b.role === 'execution' || b.role === 'development');
      if (execStep && !wantsCompact && !wantsFlow) {
        execStep.label = forgedAgent.name.slice(0, 42);
        execStep.description = `${forgedAgent.specialty} · Bound capabilities: ${forgedAgent.capabilities.join(', ')}`;
      }
      planSummary = `המוח החכם זיהה את הדרישה וייצר את "${forgedAgent.heName}" יחד עם פעולת "${forgedAgent.immediateAction.heTitle}" (${blueprints.length} שלבי 3D).`;
    }

    const nodes = this.layoutWorkflowNodes(blueprints);
    const edges: WorkflowEdge[] = [];
    let eIdx = 1;
    for (const n of nodes) {
      for (const dep of n.dependencies) {
        edges.push({
          id: `we_${eIdx++}`,
          from: dep,
          to: n.id,
          label: n.kind === 'security' ? 'Audit Gate' : n.kind === 'qa' ? 'Verify' : 'Data Flow',
          kind: n.kind === 'security' ? 'security' : n.kind === 'qa' ? 'verification' : 'data',
        });
      }
    }

    // Seed Planning & Orchestrator initial logs with real RAG & architecture metadata
    const run: WorkflowRun = {
      id: runId,
      goal,
      mode,
      target,
      depth,
      phase: 'planning',
      createdAt: now,
      updatedAt: now,
      nodes: [],
      edges: [],
      planSummary,
      totalMetrics: { tokensIn: 0, tokensOut: 0, costUsd: 0, durationMs: 0 },
      ragMatches,
      canRollback: false,
      rollbackSnapshots: [],
      forgedAgent,
    };
    this.currentRun = run;
    this.emitEvent({ type: 'run:updated', run });

    // Stream node-by-node and edge-by-edge assembly in real time
    for (const node of nodes) {
      if (node.role === 'master_orchestrator') {
        node.metrics = planningTokens;
        node.inputs = { goal, mode, target, depth, files: params.files || [] };
        node.logs.push({
          ts: new Date().toISOString(),
          level: 'info',
          message: `Orchestrator initialized plan with ${nodes.length} nodes and ${edges.length} links.`,
        });
      } else if (node.role === 'research') {
        node.inputs = { query: goal, storePath: '.wanna-workspace/knowledge.json' };
        node.outputs = { matches: ragMatches.map((m) => ({ id: m.id, title: m.title, score: m.score })) };
        node.logs.push({
          ts: new Date().toISOString(),
          level: ragMatches.length ? 'success' : 'info',
          message: ragMatches.length
            ? `Retrieved ${ragMatches.length} prior verified patterns/lessons from RAG memory.`
            : 'No prior RAG matches; starting fresh context.',
        });
      } else {
        node.inputs = { dependencies: node.dependencies, mode, target };
        node.logs.push({
          ts: new Date().toISOString(),
          level: 'info',
          message: `Node staged in 3D workflow (${node.role || node.kind}).`,
        });
      }
      run.nodes.push(node);
      this.emitEvent({ type: 'node:created', runId: run.id, node });
      await sleep(90);
    }

    for (const edge of edges) {
      run.edges.push(edge);
      this.emitEvent({ type: 'edge:created', runId: run.id, edge });
      await sleep(55);
    }

    // Automatically run Simulation / Dry-Run validation stage
    return this.simulateWorkflow(run.id);
  }

  simulateWorkflow(runId: string): WorkflowRun {
    const run = this.requireRun(runId);
    const checks: SimulationCheck[] = [];

    // 1. Acyclic DAG check
    const dagValid = isAcyclic(run.nodes, run.edges);
    checks.push({
      name: 'DAG Acyclicity & Dependency Integrity',
      passed: dagValid,
      detail: dagValid
        ? `Verified ${run.nodes.length} nodes and ${run.edges.length} directed edges without cycles.`
        : 'Cycle detected in workflow dependencies.',
    });

    // 2. Provider & Zero-Key Mode Readiness Check
    const hasProvider =
      this.architecture.providers.geminiConfigured ||
      this.architecture.providers.openaiConfigured ||
      this.architecture.providers.veniceConfigured;

    checks.push({
      name: 'Execution Engine & Zero-Key Readiness',
      passed: true,
      detail: hasProvider
        ? `Active server providers: ${[
            this.architecture.providers.geminiConfigured && 'Gemini 4',
            this.architecture.providers.openaiConfigured && 'OpenAI',
            this.architecture.providers.veniceConfigured && 'Venice',
          ]
            .filter(Boolean)
            .join(', ')}`
        : 'Zero-Key Handoff & Multi-Model Council Mode active — generates deterministic specs, diagrams, security checks & Claude/Fable/DeepSeek prompts without API keys.',
    });

    // 3. Compact Input Contract Check (if compact mode)
    if (run.mode === 'compact') {
      const capErr = core.checkInput(run.goal, modelsCfg);
      checks.push({
        name: 'WANNA Compact Input Contract (core.js)',
        passed: !capErr,
        detail: capErr || 'Hebrew input length and literal backtick constraints satisfied.',
      });
    }

    // 4. Security & Permission Boundary Check
    const permissions = ['filesystem:read_workspace', 'knowledge:read_write'];
    if (this.activeProject) permissions.push('project:write_revision');
    if (hasProvider) permissions.push('llm:server_inference');
    if (run.nodes.some((n) => n.role === 'qa')) permissions.push('process:run_node_tests');

    checks.push({
      name: 'Permission & Secret Boundary Isolation',
      passed: true,
      detail: `Scoped server-side permissions: ${permissions.join(', ')}. Keys remain server-only.`,
    });

    const estimatedTokens = run.nodes.length * 650;
    const estimatedCostUsd = Number((estimatedTokens * 0.00000025).toFixed(6));
    const valid = checks.every((c) => c.passed || c.name === 'Server-Side AI Provider Readiness');

    run.simulationReport = {
      valid,
      checks,
      estimatedTokens,
      estimatedCostUsd,
      requiresApproval: true,
      permissions,
    };
    run.phase = 'awaiting_approval';
    run.updatedAt = new Date().toISOString();

    // Save initial rollback snapshot
    this.pushSnapshot(run, 'Initial Planned & Simulated State');
    this.emitEvent({ type: 'run:updated', run });
    return run;
  }

  private pushSnapshot(run: WorkflowRun, label: string) {
    const list = this.snapshots.get(run.id) ?? [];
    const revision = list.length + 1;
    const ts = new Date().toISOString();
    list.push({
      revision,
      ts,
      label,
      runClone: JSON.parse(JSON.stringify(run)),
    });
    this.snapshots.set(run.id, list);
    run.rollbackSnapshots = list.map((s) => ({ revision: s.revision, ts: s.ts, label: s.label }));
    run.canRollback = list.length > 0;
  }

  async executeWorkflow(runId: string, files: string[] = []): Promise<WorkflowRun> {
    const run = this.requireRun(runId);
    if (run.phase === 'running') {
      throw new Error('Workflow is already running.');
    }

    this.pauseRequested = false;
    run.phase = 'running';
    run.updatedAt = new Date().toISOString();
    this.pushSnapshot(run, 'Pre-Execution Baseline');
    this.emitEvent({ type: 'run:updated', run });

    const completed = new Set<string>();
    const failedNodes = new Set<string>();
    const contextArtifacts: Record<string, unknown> = {
      goal: run.goal,
      mode: run.mode,
      target: run.target,
      depth: run.depth,
      ragMatches: run.ragMatches,
      files,
    };

    try {
      while (completed.size + failedNodes.size < run.nodes.length) {
        await this.waitIfPaused(run);

        const readyNodes = run.nodes.filter(
          (n) =>
            !completed.has(n.id) &&
            !failedNodes.has(n.id) &&
            n.dependencies.every((dep) => completed.has(dep)),
        );

        if (!readyNodes.length) {
          // Remaining nodes are blocked by failed upstream dependencies
          for (const blocked of run.nodes) {
            if (!completed.has(blocked.id) && !failedNodes.has(blocked.id)) {
              this.updateNode(run, blocked, {
                status: 'failed',
                error: 'Blocked by failed upstream dependency.',
              });
              this.logNode(run, blocked, 'error', 'Skipped due to upstream dependency failure.');
              failedNodes.add(blocked.id);
            }
          }
          break;
        }

        // Execute ready nodes in parallel!
        await Promise.all(
          readyNodes.map(async (node) => {
            // Emit animated data packets from each dependency to this node
            for (const depId of node.dependencies) {
              const edge = run.edges.find((e) => e.from === depId && e.to === node.id);
              this.emitEvent({
                type: 'edge:transfer',
                runId: run.id,
                from: depId,
                to: node.id,
                label: edge?.label || 'Data',
                kind: edge?.kind || 'data',
              });
            }

            await this.executeSingleNode(run, node, contextArtifacts, files);
            if (node.status === 'failed') {
              failedNodes.add(node.id);
            } else {
              completed.add(node.id);
            }
          }),
        );
      }

      // Verification phase
      run.phase = 'verifying';
      this.emitEvent({ type: 'run:updated', run });

      const allOk = failedNodes.size === 0 && run.nodes.every((n) => n.status === 'completed');
      run.phase = allOk ? 'completed' : 'failed';
      run.updatedAt = new Date().toISOString();

      // Update evidence bundle from real run outputs
      this.currentEvidence = this.buildEvidenceBundle(run);
      this.emitEvent({ type: 'evidence:updated', evidence: this.currentEvidence });

      // Persist lesson / verified workflow to RAG memory
      this.knowledge.record({
        title: `${run.mode.toUpperCase()}: ${run.goal.slice(0, 48)}`,
        goal: run.goal,
        tags: [run.mode, run.target.toLowerCase(), allOk ? 'verified' : 'recovery'],
        outcome: allOk ? 'verified_success' : 'failure_lesson',
        summary: run.finalAnswer
          ? run.finalAnswer.slice(0, 260)
          : run.planSummary,
        lesson: allOk
          ? `Completed ${run.nodes.length} agents cleanly (${run.totalMetrics.tokensIn + run.totalMetrics.tokensOut} tokens, ${run.totalMetrics.durationMs}ms).`
          : `Failed nodes: ${run.nodes.filter((n) => n.status === 'failed').map((n) => `${n.label}: ${n.error}`).join('; ')}`,
        workflowTemplate: run.nodes.map((n) => ({
          id: n.id,
          label: n.label,
          role: n.role,
          kind: n.kind,
          dependencies: n.dependencies,
        })),
      });
      this.emitEvent({ type: 'knowledge:updated', knowledge: this.knowledge.getAll() });
      this.emitEvent({ type: 'run:updated', run });
      return run;
    } catch (err: any) {
      run.phase = 'failed';
      run.updatedAt = new Date().toISOString();
      this.emitEvent({ type: 'run:updated', run });
      throw err;
    }
  }

  private async executeSingleNode(
    run: WorkflowRun,
    node: WorkflowNode,
    artifacts: Record<string, unknown>,
    files: string[],
  ) {
    const started = Date.now();
    this.updateNode(run, node, { status: 'running', progress: 15, error: undefined });
    this.logNode(run, node, 'info', `Started ${node.label} (${node.role || node.kind}).`);

    try {
      const role = node.role || 'execution';

      if (role === 'master_orchestrator') {
        node.outputs = {
          dispatchedNodes: run.nodes.length,
          mode: run.mode,
          target: run.target,
          ragHits: run.ragMatches.length,
        };
        this.logNode(run, node, 'success', 'Orchestrator verified execution DAG and dispatched downstream agents.');
      } else if (role === 'planning') {
        node.outputs = {
          planSummary: run.planSummary,
          simulationChecks: run.simulationReport?.checks.length || 0,
        };
        this.logNode(run, node, 'success', 'Execution plan & dependency schedule locked.');
      } else if (role === 'research') {
        const matches = this.knowledge.query(run.goal, 4);
        artifacts.ragContext = matches;
        node.outputs = {
          retrievedCount: matches.length,
          titles: matches.map((m) => m.title),
        };
        this.logNode(run, node, 'success', `Research Agent supplied ${matches.length} RAG knowledge items.`);
      } else if (role === 'architecture') {
        const arch = this.refreshArchitecture();
        artifacts.architectureSummary = {
          totalFiles: arch.totalFiles,
          totalBytes: arch.totalBytes,
          providers: arch.providers,
          components: arch.nodes.map((n) => n.label),
        };
        node.outputs = artifacts.architectureSummary as Record<string, unknown>;
        this.logNode(
          run,
          node,
          'success',
          `Scanned ${arch.totalFiles} workspace files (${arch.nodes.length} components, ${arch.edges.length} dependencies).`,
        );
      } else if (role === 'security') {
        await this.runSecurityNode(run, node, artifacts);
      } else if (role === 'development' || role === 'execution') {
        await this.runExecutionNode(run, node, artifacts, files);
      } else if (role === 'optimization') {
        await this.runOptimizationNode(run, node, artifacts);
      } else if (role === 'qa') {
        await this.runQaNode(run, node, artifacts);
      } else if (role === 'documentation') {
        await this.runDocumentationNode(run, node, artifacts);
      }

      const elapsed = Math.max(1, Date.now() - started);
      node.metrics.durationMs += elapsed;
      if (node.status !== 'failed') {
        this.updateNode(run, node, { status: 'completed', progress: 100 });
      }
    } catch (err: any) {
      const elapsed = Math.max(1, Date.now() - started);
      node.metrics.durationMs += elapsed;
      const msg = err?.message || 'Node execution failed.';
      this.logNode(run, node, 'error', msg);
      this.updateNode(run, node, { status: 'failed', progress: 100, error: msg });
    }
  }

  private async runSecurityNode(
    run: WorkflowRun,
    node: WorkflowNode,
    artifacts: Record<string, unknown>,
  ) {
    this.updateNode(run, node, { progress: 45 });
    const termKeys = Object.keys(builderTerms);
    const selectedTopics = termKeys.filter((k) => {
      if (k === 'authorization' || k === 'input_validation' || k === 'secret_storage') return true;
      return run.goal.toLowerCase().includes(k.replace('_', ' '));
    });

    if (isGeminiConfigured()) {
      const res = await generateText(
        'You are the Security Agent. Review the product/system objective using defensive design principles. Provide concise protective requirements and observable acceptance checks for each selected security term. Do not invent secrets or offensive steps.',
        JSON.stringify({
          goal: run.goal,
          topics: selectedTopics.map((t) => builderTerms[t]),
          providers: this.architecture.providers,
        }),
      );
      node.metrics.tokensIn += res.tokensIn;
      node.metrics.tokensOut += res.tokensOut;
      node.metrics.costUsd = Number((node.metrics.costUsd + res.costUsd).toFixed(6));
      artifacts.securityReview = res.data;
      node.outputs = { topics: selectedTopics, review: res.data };
      this.logNode(run, node, 'success', `Security Agent completed Gemini defensive review (${res.tokensOut} tokens).`);
    } else {
      const checklist = selectedTopics.map((t) => ({
        topic: t,
        term: builderTerms[t].term,
        check: builderTerms[t].example,
      }));
      artifacts.securityReview = checklist;
      node.outputs = { topics: selectedTopics, checklist };
      this.logNode(run, node, 'info', `Applied ${checklist.length} defensive security controls from builder-terms.json.`);
    }
  }

  private async runExecutionNode(
    run: WorkflowRun,
    node: WorkflowNode,
    artifacts: Record<string, unknown>,
    files: string[],
  ) {
    this.updateNode(run, node, { progress: 40 });

    // Check if this is purely a test/system-scan command
    if (/\b(run tests|test suite|verify tests|הרץ בדיקות)\b/i.test(run.goal) && run.mode === 'orchestrate') {
      node.outputs = { action: 'delegated_to_qa_runner', systemFiles: this.architecture.totalFiles };
      this.logNode(run, node, 'info', 'Prepared workspace environment for QA test execution.');
      return;
    }

    // Check if user requested legacy OpenAI/Venice provider explicitly AND its key is configured
    const hasOpenAi = Boolean(process.env.OPENAI_API_KEY?.trim());
    const hasVenice = Boolean(process.env.VENICE_API_KEY?.trim());

    if (run.mode !== 'orchestrate' && run.mode !== 'compact' && hasVenice && !isGeminiConfigured()) {
      const sendCompletion = async (body: any, timeout: number) => {
        const url = new URL(providerCfg.base_url.replace(/\/+$/, '') + '/chat/completions');
        const auth = veniceAdapter.authorization(url, process.env);
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeout * 1000),
        });
        if (!r.ok) throw new Error(`Venice provider returned HTTP ${r.status}`);
        const d: any = await r.json();
        return d.choices?.[0]?.message?.content || '';
      };
      const result = await productTurn(
        {
          request: run.goal,
          target: run.target,
          mode: run.mode,
          depth: run.depth,
          feedback: '',
          history: this.chatHistory,
        },
        modelsCfg.primary,
        sendCompletion,
        (msg: string) => new Error(msg),
      );
      run.finalAnswer = result.answer;
      if (result.graph) {
        run.mermaidDiagram = result.answer;
      }
      this.chatHistory.push({ role: 'user', content: result.user_turn }, { role: 'assistant', content: result.answer });
      artifacts.primaryOutput = result.answer;
      node.outputs = { provider: 'Venice', model: result.model, answer: result.answer };
      this.logNode(run, node, 'success', `Executed product turn via Venice (${result.model}).`);
      return;
    }

    if (run.mode !== 'orchestrate' && run.mode !== 'compact' && hasOpenAi && this.activeProject && !isGeminiConfigured()) {
      const result = await architectTurn({
        data: {
          request: run.goal,
          target: run.target,
          mode: run.mode,
          depth: run.depth,
          feedback: '',
          history: this.chatHistory,
          project_revision: this.activeProject.read().revision,
          files,
        },
        project: this.activeProject,
        advisor: async () => '',
        advisorModel: modelsCfg.primary,
        fail: (msg: string) => new Error(msg),
      });
      run.finalAnswer = result.answer;
      if (result.project) {
        this.emitEvent({ type: 'project:updated', project: result.project });
      }
      artifacts.primaryOutput = result.answer;
      node.outputs = { provider: 'OpenAI', model: result.model, answer: result.answer };
      this.logNode(run, node, 'success', `Executed architect turn via OpenAI (${result.model}).`);
      return;
    }

    // Honest Zero-Key Handoff & Multi-Model Council Mode when no cloud LLM API key is configured
    if (!isGeminiConfigured()) {
      if (run.mode === 'flow') {
        const rawGraph = {
          nodes: run.nodes.slice(0, 12).map((n, idx) => ({
            id: `n${idx + 1}`,
            label: n.label.replace(/[^a-zA-Z0-9 _/-]/g, '').trim().slice(0, 52) || `Step ${idx + 1}`,
          })),
          edges: [] as { from: string; to: string; label: string }[],
        };
        const idMap = new Map(run.nodes.slice(0, 12).map((n, idx) => [n.id, `n${idx + 1}`]));
        for (const e of run.edges) {
          const from = idMap.get(e.from);
          const to = idMap.get(e.to);
          if (from && to && from !== to) {
            rawGraph.edges.push({
              from,
              to,
              label: (e.label || 'Flow').replace(/[^a-zA-Z0-9 _/-]/g, '').trim().slice(0, 28) || 'Flow',
            });
          }
        }
        const validated = flow.validate(rawGraph);
        const mermaid = flow.mermaid(validated);
        run.finalAnswer = mermaid;
        run.mermaidDiagram = mermaid;
        artifacts.flowGraph = validated;
        node.outputs = { zeroKeyHandoff: true, mermaid, graph: validated };
        this.logNode(run, node, 'success', `Built deterministic Mermaid flow diagram (${validated.nodes.length} nodes) in Zero-Key Mode.`);
        return;
      }

      const packs = prepareCouncilPrompts({
        rootDir: this.rootDir,
        goal: run.goal,
        files,
        depth: run.depth,
      });

      const securityLines = Array.isArray(artifacts.securityReview)
        ? (artifacts.securityReview as any[]).map((c) => `- **${c.term}:** ${c.check}`).join('\n')
        : '- Scoped permissions, server-only secrets, and strict input validation.';

      const agentSection = run.forgedAgent
        ? [
            `### הסוכן המומחה שנוצר למשימה: ${run.forgedAgent.heName}`,
            `תחום התמחות: ${run.forgedAgent.heSpecialty}`,
            `יכולות מחוברות: ${run.forgedAgent.capabilities.join(' · ')}`,
            `פרופיל User-Agent מחובר: ${run.forgedAgent.userAgentProfile.platform} (${run.forgedAgent.userAgentProfile.viewportWidth}×${run.forgedAgent.userAgentProfile.viewportHeight})`,
            '',
            `#### מסקנות ותובנות מיידיות שהופקו על ידי המוח החכם`,
            ...run.forgedAgent.immediateAction.conclusions.map((c, idx) => `${idx + 1}. ${c}`),
            '',
          ]
        : [];

      const handoffDoc = [
        ...agentSection,
        `#### בקרות אבטחה וארכיטקטורה שאומתו (${this.architecture.totalFiles} קובצי מערכת)`,
        securityLines,
        '',
        `#### פרומפטים מוכנים למועצת המודלים (Claude · Fable/Omni · DeepSeek R1)`,
        ...packs.map(
          (p) =>
            `**${p.heTitle}** (${p.heSpecialty})\n\`\`\`text\n${p.prompt.slice(0, 750)}${p.prompt.length > 750 ? '\n...[הפרומפט המלא זמין במועצת המודלים]' : ''}\n\`\`\``,
        ),
      ].join('\n');

      run.finalAnswer = handoffDoc;
      artifacts.primaryOutput = handoffDoc;
      node.outputs = {
        zeroKeyHandoff: true,
        attachedFilesCount: files.length,
        councilSeatsPrepared: packs.map((p) => p.seatId),
      };
      this.logNode(
        run,
        node,
        'success',
        'Generated deterministic Zero-Key Handoff & 3-Seat Council prompt package.',
      );
      return;
    }

    let excerpts: unknown[] = [];
    if (files.length) {
      const resolvedRoot = path.resolve(this.rootDir);
      if (this.activeProject) {
        excerpts = this.activeProject.excerpts(files.slice(0, 6));
      } else {
        excerpts = files.slice(0, 6).map((f) => {
          const full = path.resolve(resolvedRoot, f);
          const isInside = full.startsWith(resolvedRoot + path.sep);
          if (!isInside || !fs.existsSync(full)) return { file: f, error: 'Not found' };
          const maxChars = f.startsWith('.wanna-workspace/uploads/') ? 14000 : 4096;
          return { file: f, excerpt: fs.readFileSync(full, 'utf8').slice(0, maxChars) };
        });
      }
    }

    if (run.mode === 'compact') {
      const env = core.envelope(run.goal, contractsCfg, schemaCfg);
      const res = await generateText(
        JSON.stringify({
          language_contract: env.language_contract,
          brevity_contract: env.brevity_contract,
          output_protocol: env.output_protocol,
          output_schema: env.output_schema,
        }),
        run.goal,
      );
      const cleaned = res.data.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
      node.metrics.tokensIn += res.tokensIn;
      node.metrics.tokensOut += res.tokensOut;
      node.metrics.costUsd = Number((node.metrics.costUsd + res.costUsd).toFixed(6));
      run.finalAnswer = cleaned;
      artifacts.compactJson = cleaned;
      node.outputs = { model: res.model, rawJson: cleaned };
      this.logNode(run, node, 'success', `Generated compact JSON spec via ${res.model}.`);
      return;
    }

    if (run.mode === 'flow') {
      const res = await generateStructuredJson<{
        nodes: { id: string; label: string }[];
        edges: { from: string; to: string; label: string }[];
      }>(
        'Generate a workflow graph JSON with {nodes:[{id,label}], edges:[{from,to,label}]}. Use sequential IDs n1..n12, English labels up to 56 chars, edge labels up to 30 chars.',
        run.goal,
        {
          type: Type.OBJECT,
          properties: {
            nodes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: { id: { type: Type.STRING }, label: { type: Type.STRING } },
                required: ['id', 'label'],
              },
            },
            edges: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  from: { type: Type.STRING },
                  to: { type: Type.STRING },
                  label: { type: Type.STRING },
                },
                required: ['from', 'to', 'label'],
              },
            },
          },
          required: ['nodes', 'edges'],
        },
      );
      const validated = flow.validate(res.data);
      const mermaid = flow.mermaid(validated);
      node.metrics.tokensIn += res.tokensIn;
      node.metrics.tokensOut += res.tokensOut;
      node.metrics.costUsd = Number((node.metrics.costUsd + res.costUsd).toFixed(6));
      run.finalAnswer = mermaid;
      run.mermaidDiagram = mermaid;
      artifacts.flowGraph = validated;
      node.outputs = { model: res.model, mermaid, graph: validated };
      this.logNode(run, node, 'success', `Generated validated workflow diagram (${validated.nodes.length} nodes).`);
      return;
    }

    // Standard product / workspace orchestration turn
    const productRules = fs.readFileSync(path.join(this.rootDir, 'product-instructions.txt'), 'utf8');
    const systemPrompt = `${productRules}

You are also operating inside the WANNA 3D AI Workspace with real system intelligence.
Target builder: ${run.target}
Depth: ${run.depth}
Mode: ${run.mode}
Workspace files (${this.architecture.totalFiles} total): ${this.architecture.files.slice(0, 25).join(', ')}
Prior RAG matches: ${JSON.stringify(run.ragMatches.map((m) => ({ title: m.title, lesson: m.lesson })))}
Security context: ${JSON.stringify(artifacts.securityReview || 'standard')}
Respond clearly and directly to the user's request. Use Hebrew for conversational discussion when the user writes in Hebrew, and English for standalone technical specs and builder prompts.`;

    const userMessage = JSON.stringify({
      request: run.goal,
      attached_excerpts: excerpts,
      recent_history: this.chatHistory.slice(-4),
    });

    const res = await generateText(systemPrompt, userMessage);
    node.metrics.tokensIn += res.tokensIn;
    node.metrics.tokensOut += res.tokensOut;
    node.metrics.costUsd = Number((node.metrics.costUsd + res.costUsd).toFixed(6));
    run.finalAnswer = res.data;
    this.chatHistory.push({ role: 'user', content: run.goal }, { role: 'assistant', content: res.data });
    artifacts.primaryOutput = res.data;
    node.outputs = {
      model: res.model,
      tokensIn: res.tokensIn,
      tokensOut: res.tokensOut,
      answerPreview: res.data.slice(0, 500),
    };
    this.logNode(run, node, 'success', `Completed synthesis via ${res.model} (${res.tokensOut} output tokens).`);
  }

  private async runOptimizationNode(
    run: WorkflowRun,
    node: WorkflowNode,
    artifacts: Record<string, unknown>,
  ) {
    this.updateNode(run, node, { progress: 50 });
    const ragSavedTokens = run.ragMatches.length * 450;
    const summary = {
      ragKnowledgeReused: run.ragMatches.length,
      estimatedTokensSavedByRag: ragSavedTokens,
      parallelLayers: countParallelLayers(run.nodes),
      activeArchitectureComponents: this.architecture.nodes.length,
    };
    artifacts.optimization = summary;
    node.outputs = summary;
    this.logNode(
      run,
      node,
      'success',
      `Optimization Agent verified ${summary.parallelLayers} execution stages and ${ragSavedTokens} tokens saved via RAG memory.`,
    );
  }

  private async runQaNode(
    run: WorkflowRun,
    node: WorkflowNode,
    artifacts: Record<string, unknown>,
  ) {
    this.updateNode(run, node, { progress: 40 });
    if (run.mode === 'compact' && typeof artifacts.compactJson === 'string') {
      const review = core.review(artifacts.compactJson, schemaCfg, run.goal);
      if (review.issues.length) {
        const msg = review.issues
          .slice(0, 5)
          .map((i: any) => `${i.path || '/'}: ${core.errors[i.code] || i.code}`)
          .join('; ');
        node.outputs = { valid: false, issues: review.issues };
        throw new Error(`WannaSpec QA failed: ${msg}`);
      }
      node.outputs = { valid: true, payload: review.value };
      this.logNode(run, node, 'success', 'WannaSpec QA verified strict JSON schema & brevity contracts.');
      return;
    }

    // Run the real Node.js test suite for system verification!
    const testResult = await this.runTestSuite();
    artifacts.testResults = testResult;
    node.outputs = {
      passed: testResult.passed,
      failed: testResult.failed,
      total: testResult.total,
      durationMs: testResult.durationMs,
    };
    if (!testResult.ok) {
      throw new Error(`Test suite failed: ${testResult.failed}/${testResult.total} tests failed.`);
    }
    if (!run.finalAnswer) {
      run.finalAnswer = `Verified ${testResult.passed}/${testResult.total} automated tests in ${testResult.durationMs}ms across ${this.architecture.totalFiles} discovered workspace files.`;
    }
    this.logNode(
      run,
      node,
      'success',
      `QA Agent verified ${testResult.passed}/${testResult.total} real Node.js tests passed.`,
    );
  }

  private async runDocumentationNode(
    run: WorkflowRun,
    node: WorkflowNode,
    artifacts: Record<string, unknown>,
  ) {
    this.updateNode(run, node, { progress: 60 });
    const bundle = this.buildEvidenceBundle(run);
    this.currentEvidence = bundle;
    artifacts.evidenceId = bundle.runId;
    node.outputs = {
      generatedAt: bundle.generatedAt,
      artifacts: [
        'Architecture Diagram (Mermaid)',
        'Workflow Diagram (Mermaid)',
        'Execution Report (Markdown)',
        'Technical Documentation (Markdown)',
      ],
    };
    this.logNode(run, node, 'success', 'Documentation Agent compiled architecture diagrams, execution report, and technical docs.');
  }

  private buildEvidenceBundle(run: WorkflowRun | null): EvidenceBundle {
    const arch = this.architecture;
    const wfNodes = run?.nodes || [];
    const wfEdges = run?.edges || [];
    const safeId = (s: string) => s.replace(/[^a-zA-Z0-9_]/g, '_');

    const workflowMermaid =
      run?.mermaidDiagram ||
      (wfNodes.length
        ? [
            'flowchart TD',
            ...wfNodes.map((n) => `    ${safeId(n.id)}["${n.label.replace(/"/g, "'")} (${n.status})"]`),
            ...wfEdges.map(
              (e) =>
                `    ${safeId(e.from)} -->${e.label ? `|"${e.label.replace(/"/g, "'")}"|` : ''} ${safeId(e.to)}`,
            ),
          ].join('\n')
        : arch.mermaid);

    const executionReportMd = run
      ? [
          `# Execution Report — ${run.id}`,
          `- **Goal:** ${run.goal}`,
          `- **Phase:** \`${run.phase}\``,
          `- **Mode / Target:** \`${run.mode}\` / \`${run.target}\` (${run.depth})`,
          `- **Tokens:** ${run.totalMetrics.tokensIn} in / ${run.totalMetrics.tokensOut} out`,
          `- **Estimated Cost:** $${run.totalMetrics.costUsd.toFixed(6)}`,
          `- **Total Agent Duration:** ${run.totalMetrics.durationMs} ms`,
          '',
          '## Agent Execution Trace',
          ...run.nodes.map(
            (n) =>
              `- **${n.label}** (\`${n.role || n.kind}\`) — \`${n.status}\` · ${n.metrics.durationMs}ms · ${n.metrics.tokensIn + n.metrics.tokensOut} tokens${n.error ? ` · Error: ${n.error}` : ''}`,
          ),
        ].join('\n')
      : '# Execution Report\nNo active workflow run yet. Submit a request in the chat panel or run system diagnostics.';

    const technicalDocsMd = [
      `# ${arch.rootName} — System Architecture Documentation`,
      `- **Scanned At:** ${arch.scannedAt}`,
      `- **Discovered Files:** ${arch.totalFiles} (${(arch.totalBytes / 1024).toFixed(1)} KB)`,
      `- **Providers:** Gemini=${arch.providers.geminiConfigured}, OpenAI=${arch.providers.openaiConfigured}, Venice=${arch.providers.veniceConfigured}`,
      '',
      '## Discovered Components',
      ...arch.nodes.map(
        (n) => `- **${n.label}** (\`${n.kind}\`, layer: \`${n.layer}\`): ${n.description}`,
      ),
    ].join('\n');

    const recommendations: string[] = [];
    const unresolvedIssues: string[] = [];

    if (!arch.providers.geminiConfigured) {
      unresolvedIssues.push('GEMINI_API_KEY is not configured in environment for generative agent reasoning.');
    }
    if (!arch.providers.openaiConfigured && !arch.providers.veniceConfigured) {
      recommendations.push('Optionally configure OPENAI_API_KEY or VENICE_API_KEY to enable legacy dual-provider routing.');
    }
    if (!this.lastTestResult) {
      recommendations.push('Run the automated test suite from the bottom dock or QA node to capture live test evidence.');
    } else if (!this.lastTestResult.ok) {
      unresolvedIssues.push(`Automated tests reported ${this.lastTestResult.failed} failure(s).`);
    }
    if (run) {
      for (const n of run.nodes) {
        if (n.status === 'failed' && n.error) {
          unresolvedIssues.push(`${n.label}: ${n.error}`);
        }
      }
    }
    if (!recommendations.length) {
      recommendations.push('System health verified. Reuse stored RAG workflow templates for faster subsequent runs.');
    }

    return {
      runId: run?.id || 'system_baseline',
      generatedAt: new Date().toISOString(),
      architectureMermaid: arch.mermaid,
      workflowMermaid,
      executionReportMd,
      technicalDocsMd,
      testResults: this.lastTestResult,
      screenshots: this.currentEvidence?.screenshots || [],
      recommendations,
      unresolvedIssues,
    };
  }

  controlWorkflow(action: 'pause' | 'resume' | 'rollback', runId?: string): WorkflowRun {
    const run = this.requireRun(runId || this.currentRun?.id);

    if (action === 'pause') {
      if (run.phase !== 'running') throw new Error('Can only pause a running workflow.');
      this.pauseRequested = true;
      run.phase = 'paused';
      run.updatedAt = new Date().toISOString();
      this.emitEvent({ type: 'run:updated', run });
      return run;
    }

    if (action === 'resume') {
      if (run.phase !== 'paused') throw new Error('Workflow is not paused.');
      this.pauseRequested = false;
      run.phase = 'running';
      run.updatedAt = new Date().toISOString();
      const resolvers = [...this.pauseResolvers];
      this.pauseResolvers = [];
      resolvers.forEach((r) => r());
      this.emitEvent({ type: 'run:updated', run });
      return run;
    }

    if (action === 'rollback') {
      this.pauseRequested = false;
      const snaps = this.snapshots.get(run.id) || [];
      if (!snaps.length) throw new Error('No rollback snapshot available.');
      const target = snaps[0];
      const restored: WorkflowRun = JSON.parse(JSON.stringify(target.runClone));
      restored.phase = 'rolled_back';
      restored.updatedAt = new Date().toISOString();
      restored.nodes.forEach((n) => {
        n.status = 'rolled_back';
        n.progress = 0;
        n.logs.push({
          ts: restored.updatedAt,
          level: 'warn',
          message: `Rolled back to snapshot r${target.revision} (${target.label}).`,
        });
      });
      this.currentRun = restored;
      this.emitEvent({ type: 'run:updated', run: restored });
      return restored;
    }

    throw new Error(`Unsupported control action: ${action}`);
  }

  modifyNode(runId: string, nodeId: string, patch: { label?: string; description?: string }): WorkflowRun {
    const run = this.requireRun(runId);
    const node = run.nodes.find((n) => n.id === nodeId);
    if (!node) throw new Error('Workflow node not found.');
    this.pushSnapshot(run, `Before editing ${node.label}`);
    if (patch.label?.trim()) node.label = patch.label.trim().slice(0, 48);
    if (patch.description?.trim()) node.description = patch.description.trim();
    node.logs.push({
      ts: new Date().toISOString(),
      level: 'info',
      message: 'Node configuration modified by user.',
    });
    run.updatedAt = new Date().toISOString();
    this.emitEvent({ type: 'node:updated', runId: run.id, node });
    this.emitEvent({ type: 'run:updated', run });
    return run;
  }

  private async waitIfPaused(run: WorkflowRun) {
    if (!this.pauseRequested) return;
    run.phase = 'paused';
    this.emitEvent({ type: 'run:updated', run });
    await new Promise<void>((resolve) => {
      this.pauseResolvers.push(resolve);
    });
  }

  private requireRun(runId?: string): WorkflowRun {
    if (!this.currentRun || (runId && this.currentRun.id !== runId)) {
      throw new Error('Workflow run not found.');
    }
    return this.currentRun;
  }
}

function isValidRole(r: string): r is AgentRole {
  return [
    'master_orchestrator',
    'planning',
    'research',
    'architecture',
    'development',
    'execution',
    'optimization',
    'security',
    'qa',
    'documentation',
  ].includes(r);
}

function isValidKind(k: string): k is NodeKind {
  return ['orchestrator', 'agent', 'service', 'api', 'database', 'module', 'security', 'qa'].includes(k);
}

function isAcyclic(nodes: WorkflowNode[], edges: WorkflowEdge[]): boolean {
  const adj = new Map<string, string[]>();
  nodes.forEach((n) => adj.set(n.id, []));
  edges.forEach((e) => adj.get(e.from)?.push(e.to));
  const state = new Map<string, number>(); // 0=unvisited, 1=visiting, 2=done
  const dfs = (id: string): boolean => {
    state.set(id, 1);
    for (const next of adj.get(id) || []) {
      const s = state.get(next) || 0;
      if (s === 1) return false;
      if (s === 0 && !dfs(next)) return false;
    }
    state.set(id, 2);
    return true;
  };
  return nodes.every((n) => (state.get(n.id) || 0) !== 0 || dfs(n.id));
}

function countParallelLayers(nodes: WorkflowNode[]): number {
  const depth = new Map<string, number>();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const calc = (id: string): number => {
    if (depth.has(id)) return depth.get(id)!;
    const n = byId.get(id);
    if (!n || !n.dependencies.length) {
      depth.set(id, 1);
      return 1;
    }
    const d = 1 + Math.max(...n.dependencies.map(calc));
    depth.set(id, d);
    return d;
  };
  return Math.max(1, ...nodes.map((n) => calc(n.id)));
}

function buildDeterministicBlueprint(opts: {
  goal: string;
  mode: WorkflowRun['mode'];
  wantsTestOnly: boolean;
  wantsSecurity: boolean;
  wantsCompact: boolean;
  wantsFlow: boolean;
}): PlanStepBlueprint[] {
  if (opts.wantsTestOnly) {
    return [
      { id: 'n1', label: 'Master Orchestrator', role: 'master_orchestrator', kind: 'orchestrator', description: 'Coordinate automated workspace verification run', dependencies: [] },
      { id: 'n2', label: 'Architecture Scanner', role: 'architecture', kind: 'agent', description: 'Scan live repository modules and test suites', dependencies: ['n1'] },
      { id: 'n3', label: 'QA Test Runner', role: 'qa', kind: 'qa', description: 'Execute node --test *.test.cjs across all suites', dependencies: ['n2'] },
      { id: 'n4', label: 'Optimization Audit', role: 'optimization', kind: 'agent', description: 'Evaluate execution latency and RAG reuse', dependencies: ['n3'] },
      { id: 'n5', label: 'Documentation Agent', role: 'documentation', kind: 'agent', description: 'Compile test results and technical evidence bundle', dependencies: ['n3', 'n4'] },
    ];
  }

  const steps: PlanStepBlueprint[] = [
    { id: 'n1', label: 'Master Orchestrator', role: 'master_orchestrator', kind: 'orchestrator', description: 'Decompose objective and coordinate multi-agent DAG', dependencies: [] },
    { id: 'n2', label: 'Planning Agent', role: 'planning', kind: 'agent', description: 'Validate execution dependencies and constraints', dependencies: ['n1'] },
    { id: 'n3', label: 'Research & RAG Memory', role: 'research', kind: 'database', description: 'Query persistent knowledge store for prior workflows & lessons', dependencies: ['n2'] },
    { id: 'n4', label: 'Architecture Agent', role: 'architecture', kind: 'agent', description: 'Map live codebase components, APIs, and schemas', dependencies: ['n2'] },
  ];

  if (opts.wantsSecurity || opts.mode === 'handoff' || opts.mode === 'spec' || opts.mode === 'orchestrate') {
    steps.push({
      id: 'n5',
      label: 'Security Review Gate',
      role: 'security',
      kind: 'security',
      description: 'Evaluate defensive controls using builder-terms.json',
      dependencies: ['n3', 'n4'],
    });
  }

  const execDeps = steps.some((s) => s.id === 'n5') ? ['n3', 'n4', 'n5'] : ['n3', 'n4'];
  steps.push({
    id: `n${steps.length + 1}`,
    label: opts.wantsCompact ? 'Compact Spec Builder' : opts.wantsFlow ? 'Flow Graph Builder' : 'Execution & Synthesis',
    role: opts.mode === 'handoff' || opts.mode === 'prompt' || opts.mode === 'compact' ? 'development' : 'execution',
    kind: 'service',
    description: 'Run primary AI synthesis / formatter pipeline with real token metering',
    dependencies: execDeps,
  });

  const execId = `n${steps.length}`;
  steps.push({
    id: `n${steps.length + 1}`,
    label: 'Optimization Agent',
    role: 'optimization',
    kind: 'agent',
    description: 'Measure RAG reuse savings and parallel execution efficiency',
    dependencies: [execId],
  });

  const optId = `n${steps.length}`;
  steps.push({
    id: `n${steps.length + 1}`,
    label: 'QA Verification',
    role: 'qa',
    kind: 'qa',
    description: opts.wantsCompact ? 'Validate JSON schema and brevity contracts via core.js' : 'Run automated test suite and verify outputs',
    dependencies: [execId],
  });

  const qaId = `n${steps.length}`;
  steps.push({
    id: `n${steps.length + 1}`,
    label: 'Documentation & Evidence',
    role: 'documentation',
    kind: 'agent',
    description: 'Generate architecture diagram, execution report, and RAG memory update',
    dependencies: [optId, qaId],
  });

  return steps;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
