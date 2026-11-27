export type AgentRole =
  | 'master_orchestrator'
  | 'planning'
  | 'research'
  | 'architecture'
  | 'development'
  | 'execution'
  | 'optimization'
  | 'security'
  | 'qa'
  | 'documentation';

export type NodeStatus =
  | 'idle'
  | 'pending'
  | 'queued'
  | 'running'
  | 'verifying'
  | 'completed'
  | 'failed'
  | 'paused'
  | 'rolled_back';

export type NodeKind =
  | 'orchestrator'
  | 'agent'
  | 'service'
  | 'api'
  | 'database'
  | 'module'
  | 'security'
  | 'qa';

export type WorkflowPhase =
  | 'idle'
  | 'planning'
  | 'simulated'
  | 'awaiting_approval'
  | 'running'
  | 'paused'
  | 'verifying'
  | 'completed'
  | 'failed'
  | 'rolled_back';

export interface NodeLogEntry {
  ts: string;
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
}

export interface NodeMetrics {
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  durationMs: number;
}

export interface WorkflowNode {
  id: string;
  label: string;
  role?: AgentRole;
  kind: NodeKind;
  status: NodeStatus;
  layer: 'control' | 'agents' | 'services' | 'data';
  position: { x: number; y: number; z: number };
  description: string;
  inputs?: Record<string, unknown>;
  outputs?: Record<string, unknown>;
  dependencies: string[];
  logs: NodeLogEntry[];
  progress: number;
  error?: string;
  metrics: NodeMetrics;
  meta?: Record<string, unknown>;
}

export interface WorkflowEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  kind: 'control' | 'data' | 'dependency' | 'security' | 'verification';
  active?: boolean;
}

export interface SimulationCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface SimulationReport {
  valid: boolean;
  checks: SimulationCheck[];
  estimatedTokens: number;
  estimatedCostUsd: number;
  requiresApproval: boolean;
  permissions: string[];
}

export interface KnowledgeEntry {
  id: string;
  title: string;
  goal: string;
  tags: string[];
  outcome: 'verified_success' | 'failure_lesson' | 'architecture_pattern';
  summary: string;
  lesson: string;
  workflowTemplate?: {
    id: string;
    label: string;
    role?: AgentRole;
    kind: NodeKind;
    dependencies: string[];
  }[];
  score?: number;
  createdAt: string;
  reuseCount: number;
}

export interface WorkflowRun {
  id: string;
  goal: string;
  mode: 'orchestrate' | 'discuss' | 'handoff' | 'spec' | 'prompt' | 'flow' | 'brief' | 'compact';
  target: 'Auto' | 'Claude' | 'Claude Code' | 'Lovable';
  depth: 'short' | 'long';
  phase: WorkflowPhase;
  createdAt: string;
  updatedAt: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  planSummary: string;
  simulationReport?: SimulationReport;
  totalMetrics: NodeMetrics;
  ragMatches: KnowledgeEntry[];
  canRollback: boolean;
  rollbackSnapshots: { revision: number; ts: string; label: string }[];
  finalAnswer?: string;
  mermaidDiagram?: string;
}

export interface SystemArchitecture {
  scannedAt: string;
  rootName: string;
  rootPath: string;
  totalFiles: number;
  totalBytes: number;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  mermaid: string;
  providers: {
    geminiConfigured: boolean;
    openaiConfigured: boolean;
    veniceConfigured: boolean;
    customBaseUrl: string;
  };
  files: string[];
}

export interface TestRunResult {
  passed: number;
  failed: number;
  total: number;
  durationMs: number;
  output: string;
  ranAt: string;
  ok: boolean;
}

export interface EvidenceBundle {
  runId: string;
  generatedAt: string;
  architectureMermaid: string;
  workflowMermaid: string;
  executionReportMd: string;
  technicalDocsMd: string;
  testResults?: TestRunResult;
  screenshots: { id: string; ts: string; label: string; dataUrl: string }[];
  recommendations: string[];
  unresolvedIssues: string[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  ts: string;
  runId?: string;
  mode?: WorkflowRun['mode'];
  model?: string;
  error?: boolean;
  mermaid?: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  folder: string;
  revision: number;
  files: string[];
  steps: {
    id: string;
    label: string;
    acceptance: string;
    depends_on: string[];
    status: 'pending' | 'active' | 'blocked' | 'done';
    evidence: string;
  }[];
}

export type WorkspaceServerEvent =
  | { type: 'workspace:init'; architecture: SystemArchitecture; run: WorkflowRun | null; evidence: EvidenceBundle | null; knowledge: KnowledgeEntry[]; project: ProjectSummary | null }
  | { type: 'architecture:updated'; architecture: SystemArchitecture }
  | { type: 'run:updated'; run: WorkflowRun }
  | { type: 'node:created'; runId: string; node: WorkflowNode }
  | { type: 'node:updated'; runId: string; node: WorkflowNode }
  | { type: 'edge:created'; runId: string; edge: WorkflowEdge }
  | { type: 'edge:transfer'; runId: string; from: string; to: string; label: string; kind: WorkflowEdge['kind'] }
  | { type: 'log:entry'; runId: string; nodeId: string; entry: NodeLogEntry }
  | { type: 'evidence:updated'; evidence: EvidenceBundle }
  | { type: 'knowledge:updated'; knowledge: KnowledgeEntry[] }
  | { type: 'project:updated'; project: ProjectSummary | null };

export interface TelegramExportSummary {
  chatName: string;
  chatType: string;
  messageCount: number;
  dateRange?: string;
  topSenders: { name: string; count: number }[];
  sampleMessages: string[];
}

export interface UploadedArchiveManifest {
  id: string;
  originalName: string;
  isZip: boolean;
  isTelegramExport: boolean;
  telegramSummary?: TelegramExportSummary;
  totalEntries: number;
  extractedTextFiles: string[];
  mediaCount: number;
  attachedFiles: string[];
  createdAt: string;
}

