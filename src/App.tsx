import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { WorkflowScene } from './three/WorkflowScene.ts';
import { ChatPanel } from './components/ChatPanel.tsx';
import { NodeInspector } from './components/NodeInspector.tsx';
import { EvidenceDrawer } from './components/EvidenceDrawer.tsx';
import { BottomDock } from './components/BottomDock.tsx';
import { GoogleWorkspaceModal } from './components/GoogleWorkspaceModal.tsx';
import { initAuth, googleSignIn, logout, getAccessToken } from './services/googleAuth.ts';
import { UI_COPY, type UILang } from './i18n.ts';
import type { User } from 'firebase/auth';
import type {
  ChatMessage,
  EvidenceBundle,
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
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(() => getAccessToken());
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [runningTests, setRunningTests] = useState(false);

  const t = UI_COPY[lang];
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

  // Load previously uploaded ZIP archives on mount
  useEffect(() => {
    fetch('/api/uploads')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.uploads && Array.isArray(data.uploads)) {
          setUploadedArchives(data.uploads);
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

        // Auto-attach the top extracted files / telegram summary to the active prompt
        setSelectedFiles((prev) => {
          const merged = [...manifest.attachedFiles, ...prev];
          return Array.from(new Set(merged)).slice(0, 6);
        });

        const summaryText =
          manifest.isTelegramExport && manifest.telegramSummary
            ? lang === 'he'
              ? `הקובץ "${manifest.originalName}" הועלה ופוענח בהצלחה!\nזוהה ייצוא טלגרם: "${manifest.telegramSummary.chatName}" (${manifest.telegramSummary.messageCount} הודעות${
                  manifest.telegramSummary.dateRange ? ` · ${manifest.telegramSummary.dateRange}` : ''
                }).\nצורפו אוטומטית ${manifest.attachedFiles.length} קובצי הקשר לצ׳אט. אפשר לשאול עליו כל שאלה או ללחוץ "שמור בתיקיית Drive".`
              : `Uploaded "${manifest.originalName}"!\nDetected Telegram export: "${manifest.telegramSummary.chatName}" (${manifest.telegramSummary.messageCount} messages).\nAttached ${manifest.attachedFiles.length} extracted context file(s) to chat.`
            : lang === 'he'
              ? `הקובץ "${manifest.originalName}" הועלה בהצלחה (${manifest.extractedTextFiles.length} קובצי טקסט חולצו, ${manifest.mediaCount} קובצי מדיה). צורפו אוטומטית לצ׳אט.`
              : `Uploaded "${manifest.originalName}" (${manifest.extractedTextFiles.length} text files extracted, ${manifest.mediaCount} media files). Attached to chat.`;

        setMessages((prev) => [
          ...prev,
          {
            id: `upl_msg_${Date.now()}`,
            role: 'assistant',
            content: summaryText,
            ts: new Date().toISOString(),
            model: 'ZIP & File Intake',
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
    [lang],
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
          } else if (event.type === 'architecture:updated') {
            setArchitecture(event.architecture);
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
                    model: 'WANNA Multi-Agent Orchestrator',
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

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#090d11] text-slate-100">
      {/* Unobstructed Full-Screen 3D WebGL Canvas */}
      <div ref={canvasMountRef} data-testid="workflow-3d-canvas" className="fixed inset-0 z-0" />

      {/* Minimal Top-Center Title / Phase Badge */}
      <div
        dir={lang === 'he' ? 'rtl' : 'ltr'}
        className="pointer-events-none fixed top-3 left-1/2 z-10 -translate-x-1/2 hidden md:flex items-center gap-3 rounded-xl border border-slate-800/90 bg-[#0d131b]/90 px-3.5 py-1.5 text-xs shadow-lg"
      >
        <span className="font-semibold text-slate-200">
          {viewMode === 'workflow' && currentRun ? t.topCenterWorkflow(currentRun.id) : t.topCenterArch}
        </span>
        {currentRun && viewMode === 'workflow' && (
          <>
            <span className="text-slate-600">|</span>
            <span className="font-mono text-[11px] uppercase text-emerald-300">
              {currentRun.phase.replace('_', ' ')}
            </span>
            <span className="text-slate-600">|</span>
            <span className="font-mono text-[11px] text-slate-400" dir="ltr">
              {currentRun.totalMetrics.tokensIn + currentRun.totalMetrics.tokensOut} tok · $
              {currentRun.totalMetrics.costUsd.toFixed(5)}
            </span>
          </>
        )}
      </div>

      {/* ChatGPT-Style Conversational Workspace Sidebar */}
      <ChatPanel
        lang={lang}
        onToggleLang={handleToggleLang}
        collapsed={chatCollapsed}
        onToggleCollapse={() => setChatCollapsed((c) => !c)}
        messages={messages}
        architecture={architecture}
        currentRun={currentRun}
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
        onSelectNode={(id) => {
          setViewMode('workflow');
          handleSelectNode(id);
        }}
        googleConnected={Boolean(accessToken)}
        onOpenGoogle={() => setGoogleOpen(true)}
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

      {/* Collapsible Bottom Control Dock */}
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
