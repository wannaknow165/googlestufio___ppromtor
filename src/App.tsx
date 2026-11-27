import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { Languages } from 'lucide-react';
import { WorkflowScene } from './three/WorkflowScene.ts';
import { ChatPanel } from './components/ChatPanel.tsx';
import { NodeInspector } from './components/NodeInspector.tsx';
import { EvidenceDrawer } from './components/EvidenceDrawer.tsx';
import { BottomDock } from './components/BottomDock.tsx';
import { GoogleWorkspaceModal } from './components/GoogleWorkspaceModal.tsx';
import { BrowserAndroidModal } from './components/BrowserAndroidModal.tsx';
import { CouncilModal } from './components/CouncilModal.tsx';
import { AgentForgeModal } from './components/AgentForgeModal.tsx';
import { PWAInstallButton, OfflineIndicator } from './components/PWAInstallButton.tsx';
import { initAuth, googleSignIn, logout, getAccessToken } from './services/googleAuth.ts';
import { UI_COPY, type UILang } from './i18n.ts';
import type { User } from 'firebase/auth';
import type {
  BrowserInspectResult,
  ChatMessage,
  EvidenceBundle,
  ForgedAgent,
  KnowledgeEntry,
  SystemArchitecture,
  UploadedArchiveManifest,
  WorkflowNode,
  WorkflowRun,
  WorkspaceServerEvent,
} from './types/workspace.ts';

export const App: React.FC = () => {
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<WorkflowScene | null>(null);
  const viewModeRef = useRef<'architecture' | 'workflow'>('architecture');

  const [lang, setLang] = useState<UILang>(() => {
    try {
      const saved = localStorage.getItem('wanna_ui_lang');
      if (saved === 'en' || saved === 'he') return saved;
    } catch {
      // Ignore storage access errors
    }
    return 'he';
  });

  const [architecture, setArchitecture] = useState<SystemArchitecture | null>(null);
  const [currentRun, setCurrentRun] = useState<WorkflowRun | null>(null);
  const [evidence, setEvidence] = useState<EvidenceBundle | null>(null);
  const [knowledge, setKnowledge] = useState<KnowledgeEntry[]>([]);
  const [forgedAgents, setForgedAgents] = useState<ForgedAgent[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [uploadedArchives, setUploadedArchives] = useState<UploadedArchiveManifest[]>([]);
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const [lastRawUploadFile, setLastRawUploadFile] = useState<File | null>(null);
  const [stagedFileForDrive, setStagedFileForDrive] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const [viewMode, setViewMode] = useState<'architecture' | 'workflow'>('architecture');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [chatCollapsed, setChatCollapsed] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [labelsVisible, setLabelsVisible] = useState(true);

  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [googleOpen, setGoogleOpen] = useState(false);
  const [browserLabOpen, setBrowserLabOpen] = useState(false);
  const [councilOpen, setCouncilOpen] = useState(false);
  const [councilSeedGoal, setCouncilSeedGoal] = useState('');
  const [agentForgeOpen, setAgentForgeOpen] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(() => getAccessToken());
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [runningTests, setRunningTests] = useState(false);

  const t = UI_COPY[lang];
  const isRtl = lang === 'he';
  viewModeRef.current = viewMode;

  const handleToggleLang = useCallback(() => {
    setLang((prev) => {
      const next: UILang = prev === 'he' ? 'en' : 'he';
      try {
        localStorage.setItem('wanna_ui_lang', next);
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const unsub = initAuth(
      (u, tok) => {
        setUser(u);
        setAccessToken(tok);
        setNeedsAuth(false);
      },
      () => {
        setAccessToken(null);
        setNeedsAuth(true);
      },
    );
    return () => unsub();
  }, []);

  // Load persisted uploads & forged agents on mount
  useEffect(() => {
    fetch('/api/uploads')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.uploads && Array.isArray(data.uploads)) {
          setUploadedArchives(data.uploads);
        }
      })
      .catch(() => {});

    fetch('/api/agents')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.agents && Array.isArray(data.agents)) {
          setForgedAgents(data.agents);
        }
      })
      .catch(() => {});
  }, []);

  const handleUploadFile = useCallback(
    async (file: File) => {
      setUploading(true);
      try {
        const res = await fetch('/api/uploads/intake', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'x-file-name': encodeURIComponent(file.name),
          },
          body: file,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Upload failed.');
        const manifest = data.manifest as UploadedArchiveManifest;

        setUploadedArchives((prev) => [manifest, ...prev.filter((m) => m.id !== manifest.id)]);
        setLastRawUploadFile(file);

        const nextAttached = Array.from(new Set([...manifest.attachedFiles, ...selectedFiles])).slice(0, 6);
        setSelectedFiles(nextAttached);

        // Immediately synthesize a specialized Analyst Agent for the uploaded material!
        try {
          const forgeRes = await fetch('/api/agents/forge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              goal: `נתח את הקובץ "${manifest.originalName}" והפק מסקנות וסוכן מתמחה`,
              files: nextAttached,
            }),
          });
          if (forgeRes.ok) {
            const forgeData = await forgeRes.json();
            if (forgeData?.agent) {
              setForgedAgents((prev) => [forgeData.agent, ...prev.filter((a) => a.id !== forgeData.agent.id)]);
            }
          }
        } catch {
          // Non-fatal
        }

        const summaryText =
          manifest.isTelegramExport && manifest.telegramSummary
            ? lang === 'he'
              ? `הקובץ "${manifest.originalName}" הועלה ופוענח בהצלחה.\nזוהה ייצוא טלגרם: "${manifest.telegramSummary.chatName}" (${manifest.telegramSummary.messageCount} הודעות${
                  manifest.telegramSummary.dateRange ? ` · ${manifest.telegramSummary.dateRange}` : ''
                }).\nהמוח ייצר אוטומטית סוכן מתמחה לניתוח החומר וצירף ${manifest.attachedFiles.length} קבצים.`
              : `Uploaded "${manifest.originalName}" — detected Telegram export "${manifest.telegramSummary.chatName}" (${manifest.telegramSummary.messageCount} messages) and synthesized a dedicated Analyst Agent.`
            : lang === 'he'
              ? `הקובץ "${manifest.originalName}" הועלה (${manifest.extractedTextFiles.length} קובצי טקסט חולצו) ונוצר עבורו סוכן ניתוח ייעודי.`
              : `Uploaded "${manifest.originalName}" (${manifest.extractedTextFiles.length} text files extracted) and synthesized a dedicated Analyst Agent.`;

        setMessages((prev) => [
          ...prev,
          {
            id: `upl_msg_${Date.now()}`,
            role: 'assistant',
            content: summaryText,
            ts: new Date().toISOString(),
            model: 'Instant Brain · Archive Intake',
          },
        ]);
      } catch (err: any) {
        setMessages((prev) => [
          ...prev,
          {
            id: `upl_err_${Date.now()}`,
            role: 'assistant',
            content: err?.message || 'File upload failed.',
            ts: new Date().toISOString(),
            error: true,
          },
        ]);
      } finally {
        setUploading(false);
      }
    },
    [lang, selectedFiles],
  );

  const handleImportDriveBlobToChat = useCallback(
    async (fileName: string, blob: Blob) => {
      const file = new File([blob], fileName, { type: blob.type || 'application/octet-stream' });
      await handleUploadFile(file);
    },
    [handleUploadFile],
  );

  const handleSaveUploadToDrive = useCallback((file: File) => {
    setStagedFileForDrive(file);
    setGoogleOpen(true);
  }, []);

  const handleGoogleLogin = useCallback(async () => {
    setIsLoggingIn(true);
    try {
      const res = await googleSignIn();
      setUser(res.user);
      setAccessToken(res.accessToken);
      setNeedsAuth(false);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `auth_err_${Date.now()}`,
          role: 'assistant',
          content: err?.message || 'Google sign-in was cancelled or failed.',
          ts: new Date().toISOString(),
          error: true,
        },
      ]);
    } finally {
      setIsLoggingIn(false);
    }
  }, []);

  const handleGoogleLogout = useCallback(async () => {
    await logout();
    setUser(null);
    setAccessToken(null);
    setNeedsAuth(true);
  }, []);

  // Mount Three.js WorkflowScene once in isolated container
  useEffect(() => {
    if (!canvasMountRef.current) return;
    const engine = new WorkflowScene(canvasMountRef.current, (nodeId) => {
      setSelectedNodeId(nodeId);
    });
    sceneRef.current = engine;
    return () => {
      engine.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Keyboard shortcut 'H' for Cinema / Zen mode toggle
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() === 'h' &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)
      ) {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Sync 3D scene whenever viewMode, architecture, or currentRun topology changes
  useEffect(() => {
    const engine = sceneRef.current;
    if (!engine) return;
    if (viewMode === 'workflow' && currentRun) {
      engine.syncGraph(currentRun.nodes, currentRun.edges);
    } else if (architecture) {
      engine.syncGraph(architecture.nodes, architecture.edges);
    }
  }, [viewMode, architecture, currentRun]);

  // WebSocket real-time event stream + auto-reconnect
  useEffect(() => {
    let ws: WebSocket | null = null;
    let closed = false;
    let reconnectTimer = 0;

    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${location.host}/ws`);

      ws.onmessage = (ev) => {
        try {
          const event = JSON.parse(ev.data) as WorkspaceServerEvent;
          if (event.type === 'workspace:init') {
            setArchitecture(event.architecture);
            if (event.run) setCurrentRun(event.run);
            if (event.evidence) setEvidence(event.evidence);
            setKnowledge(event.knowledge);
            if (event.agents) setForgedAgents(event.agents);
          } else if (event.type === 'architecture:updated') {
            setArchitecture(event.architecture);
          } else if (event.type === 'agents:updated') {
            setForgedAgents(event.agents);
          } else if (event.type === 'run:updated') {
            setCurrentRun(event.run);
            if (event.run.phase === 'completed' && event.run.finalAnswer) {
              setMessages((prev) => {
                if (prev.some((m) => m.runId === event.run.id && m.role === 'assistant')) return prev;
                return [
                  ...prev,
                  {
                    id: `msg_${Date.now()}`,
                    role: 'assistant',
                    content: event.run.finalAnswer!,
                    ts: event.run.updatedAt,
                    runId: event.run.id,
                    mode: event.run.mode,
                    model: event.run.forgedAgent ? event.run.forgedAgent.heName : 'WANNA Multi-Agent Orchestrator',
                  },
                ];
              });
            } else if (event.run.phase === 'failed') {
              const failedMsgs = event.run.nodes
                .filter((n) => n.status === 'failed' && n.error)
                .map((n) => `${n.label}: ${n.error}`)
                .join('\n');
              if (failedMsgs) {
                setMessages((prev) => {
                  if (prev.some((m) => m.runId === event.run.id && m.error)) return prev;
                  return [
                    ...prev,
                    {
                      id: `err_${Date.now()}`,
                      role: 'assistant',
                      content: `Execution halted with verified error:\n${failedMsgs}`,
                      ts: event.run.updatedAt,
                      runId: event.run.id,
                      error: true,
                    },
                  ];
                });
              }
            }
          } else if (event.type === 'node:created') {
            setCurrentRun((prev) => {
              if (!prev || prev.id !== event.runId) return prev;
              if (prev.nodes.some((n) => n.id === event.node.id)) return prev;
              return { ...prev, nodes: [...prev.nodes, event.node] };
            });
            if (viewModeRef.current === 'workflow') {
              sceneRef.current?.upsertNode(event.node);
            }
          } else if (event.type === 'node:updated') {
            setCurrentRun((prev) => {
              if (!prev || prev.id !== event.runId) return prev;
              return {
                ...prev,
                nodes: prev.nodes.map((n) => (n.id === event.node.id ? event.node : n)),
              };
            });
            if (viewModeRef.current === 'workflow') {
              sceneRef.current?.upsertNode(event.node);
            }
          } else if (event.type === 'edge:created') {
            setCurrentRun((prev) => {
              if (!prev || prev.id !== event.runId) return prev;
              if (prev.edges.some((e) => e.id === event.edge.id)) return prev;
              return { ...prev, edges: [...prev.edges, event.edge] };
            });
            if (viewModeRef.current === 'workflow') {
              sceneRef.current?.addEdge(event.edge);
            }
          } else if (event.type === 'edge:transfer') {
            if (viewModeRef.current === 'workflow') {
              sceneRef.current?.spawnTransferPacket(event.from, event.to, event.kind);
            }
          } else if (event.type === 'log:entry') {
            setCurrentRun((prev) => {
              if (!prev || prev.id !== event.runId) return prev;
              return {
                ...prev,
                nodes: prev.nodes.map((n) =>
                  n.id === event.nodeId ? { ...n, logs: [...n.logs, event.entry] } : n,
                ),
              };
            });
          } else if (event.type === 'evidence:updated') {
            setEvidence(event.evidence);
          } else if (event.type === 'knowledge:updated') {
            setKnowledge(event.knowledge);
          }
        } catch {
          // Ignore malformed WS payloads
        }
      };

      ws.onclose = () => {
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 1500);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, []);

  const selectedNode: WorkflowNode | null = useMemo(() => {
    if (!selectedNodeId) return null;
    if (viewMode === 'workflow' && currentRun) {
      return currentRun.nodes.find((n) => n.id === selectedNodeId) || null;
    }
    return architecture?.nodes.find((n) => n.id === selectedNodeId) || null;
  }, [selectedNodeId, viewMode, currentRun, architecture]);

  const handleSelectNode = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
    sceneRef.current?.setSelectedNode(nodeId);
  }, []);

  const handlePlanSubmit = useCallback(
    async (params: {
      goal: string;
      mode: WorkflowRun['mode'];
      target: WorkflowRun['target'];
      depth: WorkflowRun['depth'];
      files: string[];
    }) => {
      setBusy(true);
      setViewMode('workflow');
      setSelectedNodeId(null);
      setMessages((prev) => [
        ...prev,
        {
          id: `usr_${Date.now()}`,
          role: 'user',
          content: params.goal,
          ts: new Date().toISOString(),
          mode: params.mode,
        },
      ]);

      try {
        const res = await fetch('/api/workflow/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to plan workflow');
        setCurrentRun(data.run);
        if (data.run?.forgedAgent) {
          setForgedAgents((prev) => [
            data.run.forgedAgent,
            ...prev.filter((a) => a.id !== data.run.forgedAgent.id),
          ]);
        }
        sceneRef.current?.setCameraPreset('overview');
      } catch (err: any) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: 'assistant',
            content: err?.message || 'Planning failed.',
            ts: new Date().toISOString(),
            error: true,
          },
        ]);
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const handleExecute = useCallback(async (runId: string, files: string[]) => {
    setBusy(true);
    setViewMode('workflow');
    try {
      const res = await fetch('/api/workflow/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runId, files }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Execution failed');
      setCurrentRun(data.run);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content: err?.message || 'Execution failed.',
          ts: new Date().toISOString(),
          error: true,
        },
      ]);
    } finally {
      setBusy(false);
    }
  }, []);

  const handleRunForgedAgentAction = useCallback(
    async (agent: ForgedAgent) => {
      if (agent.immediateAction.kind === 'council_deal_ranking') {
        setCouncilSeedGoal(agent.triggerSummary);
        setCouncilOpen(true);
        return;
      }

      if (agent.immediateAction.kind === 'android_apk_scaffold') {
        const res = await fetch('/api/android/bundle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            appName: agent.heName,
            packageName: agent.immediateAction.androidPackage || 'com.wannaknow.agent',
            targetUrl: agent.immediateAction.defaultTargetUrl || window.location.origin,
            userAgent: agent.userAgentProfile.userAgent,
          }),
        });
        if (res.ok) {
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${agent.id}-android-studio.zip`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(url);
        }
      }

      const res = await fetch(`/api/agents/${encodeURIComponent(agent.id)}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `agt_err_${Date.now()}`,
            role: 'assistant',
            content: data.error || 'Agent execution failed.',
            ts: new Date().toISOString(),
            error: true,
          },
        ]);
        return;
      }

      if (data.agent) {
        setForgedAgents((prev) => prev.map((a) => (a.id === data.agent.id ? data.agent : a)));
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `agt_ok_${Date.now()}`,
          role: 'assistant',
          content: data.output || 'Agent action completed.',
          ts: new Date().toISOString(),
          model: lang === 'he' ? agent.heName : agent.name,
        },
      ]);
    },
    [lang],
  );

  const handleControl = useCallback(
    async (action: 'pause' | 'resume' | 'rollback', runId: string) => {
      try {
        const res = await fetch('/api/workflow/control', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, runId }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Control failed');
        setCurrentRun(data.run);
      } catch (err: any) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: 'assistant',
            content: err?.message || 'Control action failed.',
            ts: new Date().toISOString(),
            error: true,
          },
        ]);
      }
    },
    [],
  );

  const handleSaveNodeEdit = useCallback(
    async (nodeId: string, label: string, description: string) => {
      if (!currentRun) return;
      const res = await fetch('/api/workflow/node', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runId: currentRun.id, nodeId, label, description }),
      });
      const data = await res.json();
      if (res.ok && data.run) {
        setCurrentRun(data.run);
      }
    },
    [currentRun],
  );

  const handleRescanSystem = useCallback(async () => {
    const res = await fetch('/api/system/rescan', { method: 'POST' });
    if (res.ok) {
      const arch = await res.json();
      setArchitecture(arch);
      setViewMode('architecture');
      setSelectedNodeId(null);
    }
  }, []);

  const handleRunTests = useCallback(async () => {
    setRunningTests(true);
    try {
      await fetch('/api/tests/run', { method: 'POST' });
      setEvidenceOpen(true);
    } finally {
      setRunningTests(false);
    }
  }, []);

  const handleCaptureSnapshot = useCallback(async () => {
    const dataUrl = sceneRef.current?.capturePngDataUrl();
    if (!dataUrl) return;
    const res = await fetch('/api/evidence/snapshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        label: viewMode === 'workflow' && currentRun ? `Workflow ${currentRun.id}` : 'System Architecture 3D',
        dataUrl,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setEvidence(data.evidence);
      setEvidenceOpen(true);
    }
  }, [viewMode, currentRun]);

  const handleDeleteKnowledge = useCallback(async (id: string) => {
    await fetch(`/api/knowledge/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }, []);

  const handleDeleteForgedAgent = useCallback(async (id: string) => {
    await fetch(`/api/agents/${encodeURIComponent(id)}`, { method: 'DELETE' });
    setForgedAgents((prev) => prev.filter((a) => a.id !== id));
  }, []);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#070b10] text-slate-100">
      {/* Unobstructed Full-Screen 3D WebGL Canvas */}
      <div ref={canvasMountRef} data-testid="workflow-3d-canvas" className="fixed inset-0 z-0" />

      {/* Strict 3-Zone Top Navigation Bar */}
      <header
        dir={isRtl ? 'rtl' : 'ltr'}
        className="fixed top-0 left-0 right-0 z-30 flex h-12 items-center justify-between gap-8 border-b border-slate-800/85 bg-[#070b10]/95 px-6"
      >
        {/* Zone 1: Single-Line Brand Wordmark */}
        <a
          href="#workspace"
          onClick={(e) => {
            e.preventDefault();
            setAgentForgeOpen(false);
            setBrowserLabOpen(false);
            setCouncilOpen(false);
            setEvidenceOpen(false);
          }}
          className="text-sm font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
        >
          {t.appTitle}
        </a>

        {/* Zone 2: Clean Single-Line Text Navigation Links */}
        <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-300">
          <button
            type="button"
            onClick={() => setAgentForgeOpen(true)}
            className="hover:text-white transition-colors underline-offset-4 hover:underline whitespace-nowrap shrink-0"
          >
            {t.navAgentForge}
          </button>
          <button
            type="button"
            onClick={() => setBrowserLabOpen(true)}
            className="hover:text-white transition-colors underline-offset-4 hover:underline whitespace-nowrap shrink-0"
          >
            {t.navPlaywrightAndroid}
          </button>
          <button
            type="button"
            onClick={() => {
              setCouncilSeedGoal(currentRun?.goal || '');
              setCouncilOpen(true);
            }}
            className="hover:text-white transition-colors underline-offset-4 hover:underline whitespace-nowrap shrink-0"
          >
            {t.navCouncil}
          </button>
          <button
            type="button"
            onClick={() => setGoogleOpen(true)}
            className="hover:text-white transition-colors underline-offset-4 hover:underline whitespace-nowrap shrink-0"
          >
            {accessToken ? t.googleConnected : t.workspaceBtn}
          </button>
          <button
            type="button"
            onClick={() => setEvidenceOpen(true)}
            className="hover:text-white transition-colors underline-offset-4 hover:underline whitespace-nowrap shrink-0"
          >
            {t.navEvidence}
          </button>
        </nav>

        {/* Zone 3: Language & Primary Install/Workspace Controls */}
        <div className="flex items-center gap-2.5 shrink-0">
          <PWAInstallButton lang={lang} />
          <button
            type="button"
            onClick={handleToggleLang}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700/85 bg-[#101722] px-3 py-1 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-white transition-colors whitespace-nowrap shrink-0"
            title={t.switchLangTitle}
            aria-label={t.switchLangTitle}
          >
            <Languages className="h-3.5 w-3.5 text-emerald-400" />
            <span>{t.switchLangLabel}</span>
          </button>
        </div>
      </header>

      <OfflineIndicator lang={lang} />

      {/* Conversational Instant Brain & Agent Forge Sidebar */}
      <ChatPanel
        lang={lang}
        collapsed={chatCollapsed}
        onToggleCollapse={() => setChatCollapsed((c) => !c)}
        messages={messages}
        architecture={architecture}
        currentRun={currentRun}
        latestForgedAgent={forgedAgents[0] || null}
        busy={busy}
        uploading={uploading}
        uploadedArchives={uploadedArchives}
        selectedFiles={selectedFiles}
        onChangeSelectedFiles={setSelectedFiles}
        lastRawUploadFile={lastRawUploadFile}
        onUploadFile={handleUploadFile}
        onSaveUploadToDrive={handleSaveUploadToDrive}
        onPlanSubmit={handlePlanSubmit}
        onExecute={handleExecute}
        onControl={handleControl}
        onOpenEvidence={() => setEvidenceOpen(true)}
        onOpenAgentForge={() => setAgentForgeOpen(true)}
        onRunForgedAgentAction={handleRunForgedAgentAction}
        onSelectNode={(id) => {
          setViewMode('workflow');
          handleSelectNode(id);
        }}
      />

      {/* Real-Time Node Operational Inspector */}
      <NodeInspector
        lang={lang}
        node={selectedNode}
        editable={
          viewMode === 'workflow' &&
          Boolean(currentRun && ['awaiting_approval', 'simulated', 'paused'].includes(currentRun.phase))
        }
        onClose={() => {
          setSelectedNodeId(null);
          sceneRef.current?.setSelectedNode(null);
        }}
        onSelectNode={handleSelectNode}
        onSaveEdit={handleSaveNodeEdit}
      />

      {/* Collapsible Bottom 3D Viewport Control Dock */}
      <BottomDock
        lang={lang}
        collapsed={dockCollapsed}
        onToggleCollapse={() => setDockCollapsed((d) => !d)}
        viewMode={viewMode}
        hasWorkflow={Boolean(currentRun)}
        onChangeViewMode={(m) => {
          setSelectedNodeId(null);
          setViewMode(m);
        }}
        onCameraPreset={(p) => sceneRef.current?.setCameraPreset(p)}
        labelsVisible={labelsVisible}
        onToggleLabels={() => {
          const next = !labelsVisible;
          setLabelsVisible(next);
          sceneRef.current?.setLabelsVisible(next);
        }}
        onRescanSystem={handleRescanSystem}
        onRunTests={handleRunTests}
        onCaptureSnapshot={handleCaptureSnapshot}
        onOpenEvidence={() => setEvidenceOpen(true)}
        onOpenGoogle={() => setGoogleOpen(true)}
        googleConnected={Boolean(accessToken)}
        runningTests={runningTests}
      />

      {/* Agent & Action Forge Modal */}
      <AgentForgeModal
        lang={lang}
        open={agentForgeOpen}
        agents={forgedAgents}
        selectedFiles={selectedFiles}
        onClose={() => setAgentForgeOpen(false)}
        onAgentForged={(agent) => {
          setForgedAgents((prev) => [agent, ...prev.filter((a) => a.id !== agent.id)]);
        }}
        onAgentExecuted={(agent, output, _browserResult?: BrowserInspectResult) => {
          setForgedAgents((prev) => prev.map((a) => (a.id === agent.id ? agent : a)));
          setMessages((prev) => [
            ...prev,
            {
              id: `agt_run_${Date.now()}`,
              role: 'assistant',
              content: output,
              ts: new Date().toISOString(),
              model: lang === 'he' ? agent.heName : agent.name,
            },
          ]);
        }}
        onDeleteAgent={handleDeleteForgedAgent}
        onOpenCouncilWithGoal={(g) => {
          setCouncilSeedGoal(g);
          setCouncilOpen(true);
        }}
      />

      {/* Playwright Browser, Android Emulation & User-Agent Control Lab */}
      <BrowserAndroidModal
        lang={lang}
        open={browserLabOpen}
        onClose={() => setBrowserLabOpen(false)}
        onSendToOrchestrator={(goal) =>
          void handlePlanSubmit({
            goal,
            mode: 'orchestrate',
            target: 'Auto',
            depth: 'long',
            files: selectedFiles,
          })
        }
      />

      {/* Deep-Thinking Multi-Model Council & Leaderboard */}
      <CouncilModal
        lang={lang}
        open={councilOpen}
        initialGoal={councilSeedGoal || currentRun?.goal || ''}
        attachedFiles={selectedFiles}
        onClose={() => setCouncilOpen(false)}
        onSendSynthesisToChat={(title, text) => {
          setMessages((prev) => [
            ...prev,
            {
              id: `cncl_${Date.now()}`,
              role: 'assistant',
              content: `${title}\n\n${text}`,
              ts: new Date().toISOString(),
              model: 'Deep-Thinking Council',
            },
          ]);
        }}
      />

      {/* Documentation, Evidence, Tests & RAG Knowledge Drawer */}
      <EvidenceDrawer
        lang={lang}
        open={evidenceOpen}
        evidence={evidence}
        knowledge={knowledge}
        runningTests={runningTests}
        onClose={() => setEvidenceOpen(false)}
        onRunTests={handleRunTests}
        onCaptureSnapshot={handleCaptureSnapshot}
        onDeleteKnowledge={handleDeleteKnowledge}
      />

      {/* Google Workspace Modal (Drive, Sheets, Forms, Gmail) */}
      <GoogleWorkspaceModal
        lang={lang}
        open={googleOpen}
        user={user}
        accessToken={accessToken}
        needsAuth={needsAuth}
        isLoggingIn={isLoggingIn}
        currentRun={currentRun}
        evidence={evidence}
        stagedFileForDrive={stagedFileForDrive}
        onClearStagedFile={() => setStagedFileForDrive(null)}
        onImportDriveBlobToChat={handleImportDriveBlobToChat}
        onClose={() => setGoogleOpen(false)}
        onLogin={handleGoogleLogin}
        onLogout={handleGoogleLogout}
        onSendToOrchestrator={(goal) =>
          handlePlanSubmit({
            goal,
            mode: 'orchestrate',
            target: 'Auto',
            depth: 'long',
            files: selectedFiles,
          })
        }
      />
    </div>
  );
};

export default App;
