import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  X,
  HardDrive,
  Table2,
  ClipboardList,
  Mail,
  Search,
  Trash2,
  Upload,
  Send,
  LogOut,
  AlertTriangle,
  Sparkles,
  ExternalLink,
  Plus,
  FolderPlus,
  FolderOpen,
  Download,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  appendSheetRows,
  createDriveFolder,
  createDriveTextFile,
  deleteDriveFile,
  downloadDriveFileBlob,
  DRIVE_INBOX_FOLDER_NAME,
  findDriveFolder,
  getGoogleForm,
  getGoogleFormResponses,
  getSpreadsheetMetadata,
  listDriveFiles,
  listGmailMessages,
  readSheetRange,
  sendGmailMessage,
  uploadBinaryFileToDrive,
  type DriveFileItem,
  type FormDetails,
  type FormResponseItem,
  type GmailMessageSummary,
  type SheetMetadata,
} from '../services/googleWorkspace.ts';
import type { EvidenceBundle, WorkflowRun } from '../types/workspace.ts';
import { UI_COPY, type UILang } from '../i18n.ts';

interface GoogleWorkspaceModalProps {
  lang: UILang;
  open: boolean;
  user: User | null;
  accessToken: string | null;
  needsAuth: boolean;
  isLoggingIn: boolean;
  currentRun: WorkflowRun | null;
  evidence: EvidenceBundle | null;
  stagedFileForDrive: File | null;
  onClearStagedFile: () => void;
  onImportDriveBlobToChat: (fileName: string, blob: Blob) => Promise<void>;
  onClose: () => void;
  onLogin: () => Promise<void>;
  onLogout: () => Promise<void>;
  onSendToOrchestrator: (goal: string) => Promise<void>;
}

type ServiceTab = 'drive' | 'sheets' | 'forms' | 'gmail';

interface PendingConfirmation {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  execute: () => Promise<void>;
}

export const GoogleWorkspaceModal: React.FC<GoogleWorkspaceModalProps> = ({
  lang,
  open,
  user,
  accessToken,
  needsAuth,
  isLoggingIn,
  currentRun,
  evidence,
  stagedFileForDrive,
  onClearStagedFile,
  onImportDriveBlobToChat,
  onClose,
  onLogin,
  onLogout,
  onSendToOrchestrator,
}) => {
  const t = UI_COPY[lang];
  const isRtl = lang === 'he';

  const [tab, setTab] = useState<ServiceTab>('drive');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);

  // Drive state
  const [driveQuery, setDriveQuery] = useState('');
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [inboxFolder, setInboxFolder] = useState<DriveFileItem | null>(null);
  const [filterByInbox, setFilterByInbox] = useState(false);
  const driveUploadInputRef = useRef<HTMLInputElement>(null);

  // Sheets state
  const [sheetId, setSheetId] = useState('');
  const [sheetMeta, setSheetMeta] = useState<SheetMetadata | null>(null);
  const [selectedTabTitle, setSelectedTabTitle] = useState('');
  const [sheetValues, setSheetValues] = useState<string[][]>([]);

  // Forms state
  const [formId, setFormId] = useState('');
  const [formDetails, setFormDetails] = useState<FormDetails | null>(null);
  const [formResponses, setFormResponses] = useState<FormResponseItem[]>([]);

  // Gmail state
  const [gmailQuery, setGmailQuery] = useState('');
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [mailTo, setMailTo] = useState('');
  const [mailSubject, setMailSubject] = useState('');
  const [mailBody, setMailBody] = useState('');

  const refreshDrive = useCallback(
    async (folderOverride?: string | null) => {
      if (!accessToken) return;
      setBusy(true);
      setErrorMsg(null);
      try {
        const folderId =
          folderOverride === null
            ? undefined
            : folderOverride || (filterByInbox ? inboxFolder?.id : undefined);
        const [files, existingInbox] = await Promise.all([
          listDriveFiles(accessToken, driveQuery, folderId),
          inboxFolder ? Promise.resolve(inboxFolder) : findDriveFolder(accessToken, DRIVE_INBOX_FOLDER_NAME),
        ]);
        if (existingInbox) setInboxFolder(existingInbox);
        setDriveFiles(files);
      } catch (e: any) {
        setErrorMsg(e?.message || 'Failed to load Drive files.');
      } finally {
        setBusy(false);
      }
    },
    [accessToken, driveQuery, filterByInbox, inboxFolder],
  );

  const refreshGmail = useCallback(async () => {
    if (!accessToken) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const msgs = await listGmailMessages(accessToken, gmailQuery);
      setMessages(msgs);
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to load Gmail messages.');
    } finally {
      setBusy(false);
    }
  }, [accessToken, gmailQuery]);

  useEffect(() => {
    if (!open || !accessToken) return;
    if (tab === 'drive' && driveFiles.length === 0) void refreshDrive();
    if (tab === 'gmail' && messages.length === 0) void refreshGmail();
  }, [open, accessToken, tab]);

  // If the user clicked "Save to Drive Folder" from Chat with an already-uploaded file, open confirmation modal automatically once signed in
  useEffect(() => {
    if (!open || !accessToken || !stagedFileForDrive) return;
    const f = stagedFileForDrive;
    setTab('drive');
    setPendingConfirm({
      title:
        lang === 'he'
          ? `להעלות את "${f.name}" לתיקיית Google Drive?`
          : `Upload "${f.name}" to Google Drive Inbox?`,
      description:
        lang === 'he'
          ? `הקובץ (${(f.size / 1024).toFixed(1)} KB) יועלה לתיקייה "${DRIVE_INBOX_FOLDER_NAME}" ב־Google Drive שלך. אם התיקייה עדיין לא קיימת, היא תיווצר כעת.`
          : `This will upload "${f.name}" (${(f.size / 1024).toFixed(1)} KB) into folder "${DRIVE_INBOX_FOLDER_NAME}" in your Google Drive (creating the folder if needed).`,
      confirmLabel: lang === 'he' ? 'העלה ל־Google Drive' : 'Upload to Drive',
      execute: async () => {
        let folder = inboxFolder || (await findDriveFolder(accessToken, DRIVE_INBOX_FOLDER_NAME));
        if (!folder) {
          folder = await createDriveFolder(accessToken, DRIVE_INBOX_FOLDER_NAME);
        }
        setInboxFolder(folder);
        setFilterByInbox(true);
        const uploaded = await uploadBinaryFileToDrive(accessToken, f, folder.id);
        onClearStagedFile();
        setStatusMsg(
          lang === 'he'
            ? `הקובץ "${uploaded.name}" נשמר בתוך התיקייה "${DRIVE_INBOX_FOLDER_NAME}".`
            : `Uploaded "${uploaded.name}" into "${DRIVE_INBOX_FOLDER_NAME}".`,
        );
        await refreshDrive(folder.id);
      },
    });
  }, [open, accessToken, stagedFileForDrive]);

  if (!open) return null;

  const handleOpenOrCreateInboxFolder = async () => {
    if (!accessToken) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const existing = await findDriveFolder(accessToken, DRIVE_INBOX_FOLDER_NAME);
      if (existing) {
        setInboxFolder(existing);
        setFilterByInbox(true);
        setStatusMsg(
          lang === 'he'
            ? `תיקיית "${DRIVE_INBOX_FOLDER_NAME}" נפתחה.`
            : `Opened folder "${DRIVE_INBOX_FOLDER_NAME}".`,
        );
        await refreshDrive(existing.id);
      } else {
        setPendingConfirm({
          title:
            lang === 'he'
              ? `ליצור תיקייה חדשה בשם "${DRIVE_INBOX_FOLDER_NAME}"?`
              : `Create folder "${DRIVE_INBOX_FOLDER_NAME}" in Google Drive?`,
          description:
            lang === 'he'
              ? 'התיקייה תשמש כמקום קבוע ומסודר להעלאת קובצי ZIP של טלגרם, יצוא צ׳אטים וארכיוני עבודה.'
              : 'This folder will be created in your Google Drive root for uploading Telegram ZIP exports and project archives.',
          confirmLabel: lang === 'he' ? 'צור תיקייה' : 'Create Folder',
          execute: async () => {
            const created = await createDriveFolder(accessToken, DRIVE_INBOX_FOLDER_NAME);
            setInboxFolder(created);
            setFilterByInbox(true);
            setStatusMsg(
              lang === 'he'
                ? `התיקייה "${created.name}" נוצרה בהצלחה ב־Google Drive.`
                : `Created folder "${created.name}" in Google Drive.`,
            );
            await refreshDrive(created.id);
          },
        });
      }
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to check Drive folder.');
    } finally {
      setBusy(false);
    }
  };

  const handleStageLocalFileUpload = (file: File | undefined) => {
    if (!file || !accessToken) return;
    setPendingConfirm({
      title:
        lang === 'he'
          ? `להעלות את "${file.name}" לתיקיית "${DRIVE_INBOX_FOLDER_NAME}"?`
          : `Upload "${file.name}" to "${DRIVE_INBOX_FOLDER_NAME}"?`,
      description:
        lang === 'he'
          ? `גודל הקובץ: ${(file.size / 1024).toFixed(1)} KB. הקובץ יועלה ישירות לחשבון ה־Google Drive שלך.`
          : `File size: ${(file.size / 1024).toFixed(1)} KB. This will upload the file directly into your Google Drive Inbox folder.`,
      confirmLabel: lang === 'he' ? 'אשר והעלה' : 'Upload File',
      execute: async () => {
        let folder = inboxFolder || (await findDriveFolder(accessToken, DRIVE_INBOX_FOLDER_NAME));
        if (!folder) {
          folder = await createDriveFolder(accessToken, DRIVE_INBOX_FOLDER_NAME);
        }
        setInboxFolder(folder);
        setFilterByInbox(true);
        const created = await uploadBinaryFileToDrive(accessToken, file, folder.id);
        setStatusMsg(
          lang === 'he'
            ? `הקובץ "${created.name}" הועלה לתיקיית "${DRIVE_INBOX_FOLDER_NAME}".`
            : `Uploaded "${created.name}" to "${DRIVE_INBOX_FOLDER_NAME}".`,
        );
        await refreshDrive(folder.id);
      },
    });
  };

  const handleImportDriveFileToChat = async (f: DriveFileItem) => {
    if (!accessToken) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const blob = await downloadDriveFileBlob(accessToken, f.id);
      await onImportDriveBlobToChat(f.name, blob);
      onClose();
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to import file from Google Drive.');
    } finally {
      setBusy(false);
    }
  };

  const loadSpreadsheet = async () => {
    if (!accessToken || !sheetId.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const meta = await getSpreadsheetMetadata(accessToken, sheetId.trim());
      setSheetMeta(meta);
      const firstTitle = meta.sheets[0]?.title || '';
      setSelectedTabTitle(firstTitle);
      if (firstTitle) {
        const rows = await readSheetRange(accessToken, meta.spreadsheetId, firstTitle);
        setSheetValues(rows);
      } else {
        setSheetValues([]);
      }
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to load spreadsheet.');
    } finally {
      setBusy(false);
    }
  };

  const switchSheetTab = async (tabTitle: string) => {
    if (!accessToken || !sheetMeta) return;
    setSelectedTabTitle(tabTitle);
    setBusy(true);
    setErrorMsg(null);
    try {
      const rows = await readSheetRange(accessToken, sheetMeta.spreadsheetId, tabTitle);
      setSheetValues(rows);
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to read sheet tab.');
    } finally {
      setBusy(false);
    }
  };

  const loadForm = async () => {
    if (!accessToken || !formId.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const [details, responses] = await Promise.all([
        getGoogleForm(accessToken, formId.trim()),
        getGoogleFormResponses(accessToken, formId.trim()),
      ]);
      setFormDetails(details);
      setFormResponses(responses);
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to load Google Form.');
    } finally {
      setBusy(false);
    }
  };

  const runConfirmed = async () => {
    if (!pendingConfirm) return;
    const action = pendingConfirm;
    setPendingConfirm(null);
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await action.execute();
    } catch (e: any) {
      setErrorMsg(e?.message || 'Operation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4">
      <div className="relative flex h-[min(86vh,760px)] w-[min(980px,96vw)] flex-col rounded-2xl border border-slate-700 bg-[#0d131b] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold text-slate-100">{t.gwTitle}</h2>
            <p className="text-xs text-slate-400">
              {user && accessToken
                ? t.gwConnectedAs(user.email || user.displayName || 'User')
                : t.gwDisconnected}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {user && accessToken && (
              <button
                type="button"
                onClick={onLogout}
                className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{t.gwSignOut}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onClearStagedFile();
                onClose();
              }}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="Close Google Workspace modal"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Auth Gate */}
        {(needsAuth || !accessToken) ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center space-y-4">
            <p className="max-w-md text-sm text-slate-300">{t.gwSignInPrompt}</p>
            <button
              type="button"
              disabled={isLoggingIn}
              onClick={onLogin}
              className="gsi-material-button inline-flex items-center gap-3 rounded-full border border-[#747775] bg-white px-5 py-2.5 text-sm font-medium text-[#1f1f1f] shadow hover:bg-slate-100 disabled:opacity-60"
            >
              <svg className="h-5 w-5" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              <span>{isLoggingIn ? t.gwSigningIn : t.gwSignInBtn}</span>
            </button>
          </div>
        ) : (
          <>
            {/* Service Tabs */}
            <div className="flex gap-1 border-b border-slate-800 bg-[#0a0f15] px-5 pt-2">
              {(
                [
                  ['drive', t.tabDrive, HardDrive],
                  ['sheets', t.tabSheets, Table2],
                  ['forms', t.tabForms, ClipboardList],
                  ['gmail', t.tabGmail, Mail],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setTab(id);
                    setErrorMsg(null);
                    setStatusMsg(null);
                  }}
                  className={`flex items-center gap-1.5 border-b-2 px-3.5 py-2 text-xs font-medium transition-colors ${
                    tab === id
                      ? 'border-emerald-400 text-emerald-300'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {(statusMsg || errorMsg) && (
              <div
                className={`mx-5 mt-3 rounded-xl border px-3.5 py-2 text-xs ${
                  errorMsg
                    ? 'border-rose-700 bg-rose-950/50 text-rose-200'
                    : 'border-emerald-700 bg-emerald-950/40 text-emerald-200'
                }`}
              >
                {errorMsg || statusMsg}
              </div>
            )}

            {/* Tab Content */}
            <div className="flex-1 overflow-y-auto p-5 text-xs space-y-4">
              {tab === 'drive' && (
                <div className="space-y-3">
                  {/* Dedicated Intake Folder Banner */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/30 bg-sky-950/20 p-3.5">
                    <div>
                      <div className="flex items-center gap-1.5 font-semibold text-sky-200">
                        <FolderOpen className="h-4 w-4 text-sky-400" />
                        <span>{t.driveInboxTitle}: {DRIVE_INBOX_FOLDER_NAME}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-300">{t.driveInboxSub}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={driveUploadInputRef}
                        type="file"
                        accept=".zip,.json,.txt,.md,.html,.csv"
                        className="hidden"
                        onChange={(e) => {
                          handleStageLocalFileUpload(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleOpenOrCreateInboxFolder}
                        className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-900/40 px-3 py-1.5 font-medium text-sky-100 hover:bg-sky-800/50"
                      >
                        <FolderPlus className="h-3.5 w-3.5" />
                        <span>{t.driveCreateOpenInbox}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => driveUploadInputRef.current?.click()}
                        className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>{t.driveUploadZipToInbox}</span>
                      </button>
                      {filterByInbox && (
                        <button
                          type="button"
                          onClick={() => {
                            setFilterByInbox(false);
                            void refreshDrive(null);
                          }}
                          className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-300 hover:text-white"
                        >
                          {t.driveShowAll}
                        </button>
                      )}
                    </div>
                  </div>

                  {filterByInbox && (
                    <div className="text-[11px] text-sky-300">{t.driveFilteringInbox}</div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
                      <input
                        value={driveQuery}
                        onChange={(e) => setDriveQuery(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && void refreshDrive()}
                        placeholder={t.driveSearchPlaceholder}
                        className="w-full rounded-lg border border-slate-700 bg-[#111822] pl-8 pr-3 py-2 text-slate-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void refreshDrive()}
                      className="rounded-lg bg-slate-800 px-3 py-2 font-medium text-slate-200 hover:bg-slate-700"
                    >
                      {t.driveSearchBtn}
                    </button>
                    {evidence && (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingConfirm({
                            title: lang === 'he' ? 'לשמור דוח הרצה ל־Google Drive?' : 'Save Execution Report to Google Drive?',
                            description: `WANNA-Report-${evidence.runId}.md`,
                            confirmLabel: lang === 'he' ? 'שמור ב־Drive' : 'Save to Drive',
                            execute: async () => {
                              const created = await createDriveTextFile(
                                accessToken,
                                `WANNA-Report-${evidence.runId}.md`,
                                `${evidence.executionReportMd}\n\n${evidence.technicalDocsMd}`,
                                'text/markdown',
                                inboxFolder?.id,
                              );
                              setStatusMsg(`Saved "${created.name}" to Google Drive.`);
                              await refreshDrive();
                            },
                          })
                        }
                        className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white hover:bg-emerald-500"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>{t.driveExportReport}</span>
                      </button>
                    )}
                  </div>

                  <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-[#111822]">
                    {driveFiles.length === 0 ? (
                      <div className="p-4 text-slate-400">
                        {busy ? t.driveLoading : t.driveNoFiles}
                      </div>
                    ) : (
                      driveFiles.map((f) => {
                        const isFolder = f.mimeType === 'application/vnd.google-apps.folder';
                        const isImportable =
                          !isFolder &&
                          (/\.(zip|json|txt|md|html|csv)$/i.test(f.name) || f.mimeType.includes('zip') || f.mimeType.includes('text'));
                        return (
                          <div key={f.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                            <div className="min-w-0">
                              <div className="truncate font-medium text-slate-100">{f.name}</div>
                              <div className="truncate font-mono text-[10px] text-slate-500" dir="ltr">
                                {f.mimeType} · ID: {f.id}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {isImportable && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleImportDriveFileToChat(f)}
                                  className="flex items-center gap-1 rounded border border-sky-500/40 bg-sky-950/40 px-2 py-1 text-[11px] text-sky-200 hover:bg-sky-900/50"
                                >
                                  <Download className="h-3 w-3" />
                                  <span>{t.driveImportToChat}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={async () => {
                                  onClose();
                                  await onSendToOrchestrator(
                                    `Analyze Google Drive file "${f.name}" (id: ${f.id}, type: ${f.mimeType}) and plan a workflow for it`,
                                  );
                                }}
                                className="flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-950/40 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-900/50"
                              >
                                <Sparkles className="h-3 w-3" />
                                <span>{t.driveOrchestrate}</span>
                              </button>
                              {f.webViewLink && (
                                <a
                                  href={f.webViewLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="rounded border border-slate-700 p-1 text-slate-400 hover:text-white"
                                  title="Open in Drive"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingConfirm({
                                    title: lang === 'he' ? `למחוק את "${f.name}" מ־Google Drive?` : `Delete "${f.name}" from Google Drive?`,
                                    description:
                                      lang === 'he'
                                        ? `האם אתה בטוח שברצונך למחוק לצמיתות את "${f.name}" (${f.id})? לא ניתן לשחזר פעולה זו.`
                                        : `Are you sure you want to permanently delete "${f.name}" (${f.id}) from Google Drive? This action cannot be undone.`,
                                    confirmLabel: lang === 'he' ? 'מחק קובץ' : 'Delete File',
                                    destructive: true,
                                    execute: async () => {
                                      await deleteDriveFile(accessToken, f.id);
                                      setStatusMsg(`Deleted "${f.name}" from Google Drive.`);
                                      await refreshDrive();
                                    },
                                  })
                                }
                                className="rounded border border-slate-700 p-1 text-slate-400 hover:border-rose-600 hover:text-rose-400"
                                title="Delete File"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {tab === 'sheets' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <input
                      value={sheetId}
                      onChange={(e) => setSheetId(e.target.value)}
                      placeholder="Paste Google Spreadsheet ID (from URL /d/<ID>/edit)..."
                      dir="ltr"
                      className="flex-1 min-w-[240px] rounded-lg border border-slate-700 bg-[#111822] px-3 py-2 font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={busy || !sheetId.trim()}
                      onClick={loadSpreadsheet}
                      className="rounded-lg bg-emerald-600 px-3.5 py-2 font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
                    >
                      {lang === 'he' ? 'טען גיליון' : 'Load Sheet'}
                    </button>
                    {sheetMeta && selectedTabTitle && currentRun && (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingConfirm({
                            title: `Append Workflow Metrics to "${sheetMeta.title}"?`,
                            description: `This will append 1 row with run ${currentRun.id} to tab "${selectedTabTitle}".`,
                            confirmLabel: 'Append Row',
                            execute: async () => {
                              await appendSheetRows(accessToken, sheetMeta.spreadsheetId, selectedTabTitle, [
                                [
                                  new Date().toISOString(),
                                  currentRun.id,
                                  currentRun.goal,
                                  currentRun.phase,
                                  currentRun.totalMetrics.tokensIn + currentRun.totalMetrics.tokensOut,
                                  currentRun.totalMetrics.costUsd,
                                ],
                              ]);
                              setStatusMsg(`Appended workflow run ${currentRun.id} to "${selectedTabTitle}".`);
                              await switchSheetTab(selectedTabTitle);
                            },
                          })
                        }
                        className="flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3 py-2 font-medium text-emerald-300 hover:bg-emerald-900/50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{lang === 'he' ? 'תעד שורת הרצה' : 'Log Run Row'}</span>
                      </button>
                    )}
                  </div>

                  {sheetMeta && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-200 mr-2">{sheetMeta.title}:</span>
                        {sheetMeta.sheets.map((s) => (
                          <button
                            key={s.sheetId}
                            type="button"
                            onClick={() => switchSheetTab(s.title)}
                            className={`rounded-lg px-2.5 py-1 font-medium border ${
                              selectedTabTitle === s.title
                                ? 'border-emerald-500 bg-emerald-950/60 text-emerald-300'
                                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
                            }`}
                          >
                            {s.title}
                          </button>
                        ))}
                      </div>

                      <div className="max-h-72 overflow-auto rounded-xl border border-slate-800 bg-[#080c11]" dir="ltr">
                        <table className="w-full border-collapse text-left font-mono text-[11px]">
                          <tbody>
                            {sheetValues.length === 0 ? (
                              <tr>
                                <td className="p-4 text-slate-500">Tab is empty in range A1:Z30.</td>
                              </tr>
                            ) : (
                              sheetValues.map((row, ri) => (
                                <tr key={ri} className="border-b border-slate-800/80">
                                  {row.map((cell, ci) => (
                                    <td key={ci} className="border-r border-slate-800/60 px-2.5 py-1.5 text-slate-200">
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === 'forms' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <input
                      value={formId}
                      onChange={(e) => setFormId(e.target.value)}
                      placeholder="Paste Google Form ID..."
                      dir="ltr"
                      className="flex-1 min-w-[240px] rounded-lg border border-slate-700 bg-[#111822] px-3 py-2 font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={busy || !formId.trim()}
                      onClick={loadForm}
                      className="rounded-lg bg-emerald-600 px-3.5 py-2 font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
                    >
                      {lang === 'he' ? 'טען טופס ותגובות' : 'Load Form & Responses'}
                    </button>
                  </div>

                  {formDetails && (
                    <div className="space-y-3 rounded-xl border border-slate-800 bg-[#111822] p-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="text-sm font-semibold text-slate-100">{formDetails.info.title}</h3>
                          <p className="text-slate-400">{formDetails.info.description || 'No description'}</p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            onClose();
                            await onSendToOrchestrator(
                              `Design a 3D automation workflow for Google Form "${formDetails.info.title}" (${formDetails.items?.length || 0} questions, ${formResponses.length} responses)`,
                            );
                          }}
                          className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>{lang === 'he' ? 'תכנן תהליך' : 'Plan Workflow'}</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                        <div className="rounded-lg border border-slate-800 bg-[#080c11] p-3">
                          <div className="mb-1.5 font-semibold text-slate-300">
                            Questions ({formDetails.items?.length || 0})
                          </div>
                          <ul className="space-y-1 text-slate-400">
                            {(formDetails.items || []).map((it, idx) => (
                              <li key={it.itemId || idx}>
                                {idx + 1}. {it.title || 'Untitled item'}
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-[#080c11] p-3">
                          <div className="mb-1.5 font-semibold text-slate-300">
                            Responses ({formResponses.length})
                          </div>
                          <div className="max-h-48 overflow-auto space-y-2">
                            {formResponses.length === 0 ? (
                              <p className="text-slate-500">No responses recorded yet.</p>
                            ) : (
                              formResponses.slice(0, 10).map((r) => (
                                <div key={r.responseId} className="rounded border border-slate-800 p-2 font-mono text-[10px] text-slate-300">
                                  <div>ID: {r.responseId}</div>
                                  <div>Submitted: {r.lastSubmittedTime || r.createTime}</div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === 'gmail' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2.5">
                    <div className="flex gap-2">
                      <input
                        value={gmailQuery}
                        onChange={(e) => setGmailQuery(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && void refreshGmail()}
                        placeholder={lang === 'he' ? 'חפש ב־Gmail...' : 'Search Gmail (e.g. from:boss is:unread)...'}
                        className="flex-1 rounded-lg border border-slate-700 bg-[#111822] px-3 py-1.5 text-slate-100 focus:border-emerald-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={refreshGmail}
                        className="rounded-lg bg-slate-800 px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-700"
                      >
                        {lang === 'he' ? 'רענן' : 'Refresh'}
                      </button>
                    </div>

                    <div className="max-h-96 overflow-y-auto divide-y divide-slate-800 rounded-xl border border-slate-800 bg-[#111822]">
                      {messages.length === 0 ? (
                        <div className="p-4 text-slate-400">
                          {busy ? 'Loading Gmail messages...' : 'No messages found.'}
                        </div>
                      ) : (
                        messages.map((m) => (
                          <div key={m.id} className="p-3 space-y-1">
                            <div className="font-semibold text-slate-100 truncate">{m.subject}</div>
                            <div className="text-[11px] text-slate-400 truncate">{m.from}</div>
                            <div className="text-[11px] text-slate-500 line-clamp-2">{m.snippet}</div>
                            <button
                              type="button"
                              onClick={async () => {
                                onClose();
                                await onSendToOrchestrator(
                                  `Create a workflow from Gmail thread "${m.subject}" from ${m.from}: ${m.snippet}`,
                                );
                              }}
                              className="mt-1 inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-950/40 px-2 py-0.5 text-[10px] text-emerald-300 hover:bg-emerald-900/50"
                            >
                              <Sparkles className="h-3 w-3" />
                              <span>{lang === 'he' ? 'הפוך לתהליך 3D' : 'Turn into 3D Workflow'}</span>
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-[#111822] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-slate-200">
                        {lang === 'he' ? 'כתיבת אימייל דרך Gmail' : 'Compose Email via Gmail'}
                      </h3>
                      {evidence && (
                        <button
                          type="button"
                          onClick={() => {
                            setMailSubject(`WANNA 3D Execution Report · ${evidence.runId}`);
                            setMailBody(evidence.executionReportMd);
                          }}
                          className="text-[11px] text-emerald-400 hover:underline"
                        >
                          {lang === 'he' ? 'מלא מדוח ההרצה' : 'Fill with Execution Report'}
                        </button>
                      )}
                    </div>

                    <input
                      value={mailTo}
                      onChange={(e) => setMailTo(e.target.value)}
                      placeholder={lang === 'he' ? 'כתובת מייל נמען...' : 'Recipient email address...'}
                      dir="ltr"
                      className="w-full rounded-lg border border-slate-700 bg-[#080c11] px-3 py-2 text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                    <input
                      value={mailSubject}
                      onChange={(e) => setMailSubject(e.target.value)}
                      placeholder={lang === 'he' ? 'נושא...' : 'Subject...'}
                      className="w-full rounded-lg border border-slate-700 bg-[#080c11] px-3 py-2 text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                    <textarea
                      value={mailBody}
                      onChange={(e) => setMailBody(e.target.value)}
                      rows={8}
                      placeholder={lang === 'he' ? 'תוכן ההודעה...' : 'Email message body...'}
                      className="w-full rounded-lg border border-slate-700 bg-[#080c11] px-3 py-2 text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={busy || !mailTo.trim() || !mailSubject.trim() || !mailBody.trim()}
                      onClick={() =>
                        setPendingConfirm({
                          title: lang === 'he' ? `לשלוח מייל דרך Gmail אל ${mailTo.trim()}?` : `Send Email via Gmail to ${mailTo.trim()}?`,
                          description: `Subject: "${mailSubject.trim()}". Please confirm before sending this email from your Gmail account.`,
                          confirmLabel: lang === 'he' ? 'אשר ושלח מייל' : 'Confirm & Send Email',
                          execute: async () => {
                            await sendGmailMessage(accessToken, mailTo, mailSubject, mailBody);
                            setStatusMsg(`Email sent to ${mailTo.trim()}.`);
                            setMailTo('');
                            setMailSubject('');
                            setMailBody('');
                          },
                        })
                      }
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{lang === 'he' ? 'סקור ושלח מייל' : 'Review & Send Email'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* Mandatory User Confirmation Dialog for All Mutating / Destructive Operations */}
        {pendingConfirm && (
          <div className="absolute inset-0 z-50 flex items-center justify-center rounded-2xl bg-black/80 p-4">
            <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#10161e] p-5 shadow-2xl space-y-4">
              <div className="flex items-start gap-3">
                <AlertTriangle
                  className={`h-5 w-5 shrink-0 mt-0.5 ${
                    pendingConfirm.destructive ? 'text-rose-400' : 'text-amber-400'
                  }`}
                />
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">{pendingConfirm.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">
                    {pendingConfirm.description}
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onClearStagedFile();
                    setPendingConfirm(null);
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  onClick={runConfirmed}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white ${
                    pendingConfirm.destructive
                      ? 'bg-rose-600 hover:bg-rose-500'
                      : 'bg-emerald-600 hover:bg-emerald-500'
                  }`}
                >
                  {pendingConfirm.confirmLabel}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
