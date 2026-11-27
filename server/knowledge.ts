import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { KnowledgeEntry } from '../src/types/workspace.ts';

const WORKSPACE_DIR = '.wanna-workspace';
const KNOWLEDGE_FILE = 'knowledge.json';

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

export class KnowledgeStore {
  private filePath: string;
  private entries: KnowledgeEntry[] = [];

  constructor(rootDir: string) {
    const dir = path.join(rootDir, WORKSPACE_DIR);
    fs.mkdirSync(dir, { recursive: true });
    this.filePath = path.join(dir, KNOWLEDGE_FILE);
    this.load();
  }

  private load() {
    if (fs.existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (Array.isArray(parsed)) {
          this.entries = parsed;
          return;
        }
      } catch {
        // Fall through to seed baseline architectural patterns
      }
    }
    this.entries = [
      {
        id: 'know_arch_baseline',
        title: 'WANNA Prompt Studio Core Contracts & Validation',
        goal: 'Validate Hebrew-to-English compact build specifications against spec.schema.json',
        tags: ['spec', 'validation', 'hebrew', 'json', 'core.js'],
        outcome: 'architecture_pattern',
        summary:
          'core.js enforces 600-char Hebrew input cap, 12-word sentence brevity, imperative verbs, literal backtick preservation, and repairs invalid fields via mergeRepair.',
        lesson:
          'Always run WannaSpec.inspect before accepting compact JSON output; preserve valid sibling fields during single-pass repair.',
        workflowTemplate: [
          { id: 'n1', label: 'Master Orchestrator', role: 'master_orchestrator', kind: 'orchestrator', dependencies: [] },
          { id: 'n2', label: 'Research & RAG Context', role: 'research', kind: 'agent', dependencies: ['n1'] },
          { id: 'n3', label: 'Spec Formatter (Dev)', role: 'development', kind: 'agent', dependencies: ['n2'] },
          { id: 'n4', label: 'WannaSpec QA Validator', role: 'qa', kind: 'qa', dependencies: ['n3'] },
        ],
        createdAt: new Date().toISOString(),
        reuseCount: 0,
      },
      {
        id: 'know_security_baseline',
        title: 'Hybrid Architect + Defensive Security Review Pattern',
        goal: 'Run defensive product security review using fixed builder-terms topics without leaking private context',
        tags: ['security', 'architect', 'builder-terms', 'authorization', 'audit'],
        outcome: 'architecture_pattern',
        summary:
          'architect.cjs isolates private user text from the security advisor, passing only surface classification and curated topic IDs from builder-terms.json.',
        lesson:
          'Keep security consultation topic-scoped and treat advisor failure transparently without fabricating third-party endorsement.',
        workflowTemplate: [
          { id: 'n1', label: 'Master Orchestrator', role: 'master_orchestrator', kind: 'orchestrator', dependencies: [] },
          { id: 'n2', label: 'Architecture Analysis', role: 'architecture', kind: 'agent', dependencies: ['n1'] },
          { id: 'n3', label: 'Defensive Security Gate', role: 'security', kind: 'security', dependencies: ['n2'] },
          { id: 'n4', label: 'Documentation & Evidence', role: 'documentation', kind: 'agent', dependencies: ['n3'] },
        ],
        createdAt: new Date().toISOString(),
        reuseCount: 0,
      },
    ];
    this.save();
  }

  private save() {
    const tmp = `${this.filePath}.${randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.entries, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  getAll(): KnowledgeEntry[] {
    return [...this.entries];
  }

  query(goal: string, limit = 3): KnowledgeEntry[] {
    const qTokens = new Set(tokenize(goal));
    if (!qTokens.size) return this.entries.slice(0, limit);

    const scored = this.entries
      .map((entry) => {
        const corpus = tokenize(
          `${entry.title} ${entry.goal} ${entry.tags.join(' ')} ${entry.summary} ${entry.lesson}`,
        );
        let overlap = 0;
        for (const tok of corpus) {
          if (qTokens.has(tok)) overlap += 1;
        }
        const tagBoost = entry.tags.some((t) => qTokens.has(t.toLowerCase())) ? 2 : 0;
        const successBoost = entry.outcome === 'verified_success' ? 1.2 : 1.0;
        const score = Number((((overlap + tagBoost) / Math.max(4, qTokens.size)) * successBoost).toFixed(3));
        return { ...entry, score };
      })
      .filter((e) => (e.score ?? 0) > 0.15)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

    return scored.slice(0, limit);
  }

  record(entry: Omit<KnowledgeEntry, 'id' | 'createdAt' | 'reuseCount'>): KnowledgeEntry {
    const created: KnowledgeEntry = {
      ...entry,
      id: `know_${randomUUID().slice(0, 8)}`,
      createdAt: new Date().toISOString(),
      reuseCount: 0,
    };
    this.entries.unshift(created);
    if (this.entries.length > 50) {
      this.entries = this.entries.slice(0, 50);
    }
    this.save();
    return created;
  }

  incrementReuse(ids: string[]) {
    let changed = false;
    for (const id of ids) {
      const found = this.entries.find((e) => e.id === id);
      if (found) {
        found.reuseCount += 1;
        changed = true;
      }
    }
    if (changed) this.save();
  }

  delete(id: string): boolean {
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => e.id !== id);
    if (this.entries.length !== before) {
      this.save();
      return true;
    }
    return false;
  }
}
