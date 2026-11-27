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
  forgedAgent?: ForgedAgent;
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
  | { type: 'workspace:init'; architecture: SystemArchitecture; run: WorkflowRun | null; evidence: EvidenceBundle | null; knowledge: KnowledgeEntry[]; project: ProjectSummary | null; agents?: ForgedAgent[] }
  | { type: 'architecture:updated'; architecture: SystemArchitecture }
  | { type: 'run:updated'; run: WorkflowRun }
  | { type: 'node:created'; runId: string; node: WorkflowNode }
  | { type: 'node:updated'; runId: string; node: WorkflowNode }
  | { type: 'edge:created'; runId: string; edge: WorkflowEdge }
  | { type: 'edge:transfer'; runId: string; from: string; to: string; label: string; kind: WorkflowEdge['kind'] }
  | { type: 'log:entry'; runId: string; nodeId: string; entry: NodeLogEntry }
  | { type: 'evidence:updated'; evidence: EvidenceBundle }
  | { type: 'knowledge:updated'; knowledge: KnowledgeEntry[] }
  | { type: 'project:updated'; project: ProjectSummary | null }
  | { type: 'agents:updated'; agents: ForgedAgent[] };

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

export type CouncilSeatId = 'claude' | 'fable' | 'deepseek';

export interface CouncilPromptPack {
  seatId: CouncilSeatId;
  seatName: string;
  heTitle: string;
  heSpecialty: string;
  externalUrl: string;
  prompt: string;
}

export interface CouncilEntryInput {
  seatId: CouncilSeatId;
  seatName: string;
  source: 'server_api' | 'user_pasted';
  response: string;
  latencyMs?: number;
  tokensUsed?: number;
}

export interface CouncilScoredEntry {
  seatId: CouncilSeatId;
  seatName: string;
  source: 'server_api' | 'user_pasted';
  response: string;
  totalScore: number;
  rank: number;
  breakdown: {
    requirementCoverage: number;
    reasoningDepth: number;
    safetyAndControls: number;
    actionabilityAndTests: number;
    dealOptimization: number;
  };
  strengths: string[];
  gaps: string[];
  latencyMs?: number;
  tokensUsed?: number;
}

export interface CouncilLeaderboardResult {
  goal: string;
  evaluatedAt: string;
  winnerSeatId: CouncilSeatId;
  leaderboard: CouncilScoredEntry[];
  bestDealSynthesis: string;
}

export type BrowserDevicePresetId =
  | 'android_pixel8'
  | 'android_galaxy_s24'
  | 'android_webview'
  | 'desktop_chrome'
  | 'ios_safari'
  | 'custom';

export interface UserAgentProfile {
  presetId: BrowserDevicePresetId;
  label: string;
  heLabel: string;
  userAgent: string;
  viewportWidth: number;
  viewportHeight: number;
  isMobile: boolean;
  hasTouch: boolean;
  deviceScaleFactor: number;
  platform: 'Android' | 'Desktop' | 'iOS';
}

export interface BrowserInspectResult {
  id: string;
  requestedUrl: string;
  finalUrl: string;
  httpStatus: number;
  title: string;
  metaDescription: string;
  appliedProfile: UserAgentProfile;
  verifiedNavigatorUA: string;
  verifiedViewport: { width: number; height: number; maxTouchPoints: number };
  headings: string[];
  linksCount: number;
  buttonsCount: number;
  textExcerpt: string;
  screenshotDataUrl: string;
  playwrightSpecCode: string;
  durationMs: number;
  inspectedAt: string;
}

export type AgentArchetype = 'android' | 'playwright_ua' | 'boss' | 'analyst' | 'architect';

export type AgentCapabilityId =
  | 'playwright_live_scan'
  | 'user_agent_control'
  | 'android_apk_scaffold'
  | 'archive_deep_analysis'
  | 'council_deal_ranking'
  | 'workspace_qa_runner';

export interface ForgedAgent {
  id: string;
  name: string;
  heName: string;
  archetype: AgentArchetype;
  specialty: string;
  heSpecialty: string;
  triggerSummary: string;
  capabilities: AgentCapabilityId[];
  userAgentProfile: UserAgentProfile;
  systemDirective: string;
  executableArtifactName: string;
  executableCode: string;
  immediateAction: {
    kind: AgentCapabilityId;
    title: string;
    heTitle: string;
    conclusions: string[];
    defaultTargetUrl?: string;
    androidPackage?: string;
  };
  lastExecutionOutput?: string;
  runCount: number;
  createdAt: string;
}




