import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { unzipSync } from 'fflate';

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

const MAX_UPLOAD_BYTES = 45 * 1024 * 1024; // 45 MB
const MAX_ZIP_ENTRIES = 400;
const MAX_EXTRACTED_TEXT_BYTES = 24 * 1024 * 1024; // 24 MB

const TEXT_EXTENSIONS = new Set([
  '.json',
  '.txt',
  '.md',
  '.html',
  '.htm',
  '.csv',
  '.tsv',
  '.xml',
  '.yaml',
  '.yml',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.cjs',
  '.mjs',
  '.py',
  '.css',
  '.sql',
  '.env.example',
]);

export function sanitizeArchiveEntryPath(entryName: string): string | null {
  if (!entryName || entryName.includes('\0')) return null;
  const normalized = entryName.replace(/\\/g, '/').trim();
  if (!normalized || normalized.endsWith('/')) return null;
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return null;

  const segments = normalized.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  if (segments[0] === '__MACOSX') return null;

  for (const seg of segments) {
    if (seg === '.' || seg === '..') return null;
    if (/[\x00-\x1f]/.test(seg)) return null;
  }

  const base = segments[segments.length - 1];
  if (base === '.DS_Store' || base === 'Thumbs.db') return null;
  return segments.join('/');
}

export function sanitizeBaseFileName(name: string): string {
  const base = path.basename((name || 'upload.bin').replace(/\\/g, '/')).replace(/[^a-zA-Z0-9._\-\u0590-\u05FF]/g, '_');
  return base.slice(0, 80) || 'upload.bin';
}

function extractTelegramTextField(textField: unknown): string {
  if (typeof textField === 'string') return textField;
  if (Array.isArray(textField)) {
    return textField
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part) {
          return String((part as { text?: unknown }).text || '');
        }
        return '';
      })
      .join('');
  }
  return '';
}

export function summarizeTelegramJson(jsonText: string): TelegramExportSummary | null {
  try {
    const parsed = JSON.parse(jsonText) as {
      name?: unknown;
      type?: unknown;
      messages?: Array<{
        id?: unknown;
        type?: unknown;
        date?: unknown;
        from?: unknown;
        actor?: unknown;
        text?: unknown;
      }>;
    };
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.messages)) {
      return null;
    }

    const senderCounts = new Map<string, number>();
    const dates: string[] = [];
    const sampleMessages: string[] = [];

    for (const msg of parsed.messages) {
      if (!msg || typeof msg !== 'object') continue;
      const sender = String(msg.from || msg.actor || 'System').trim() || 'System';
      senderCounts.set(sender, (senderCounts.get(sender) || 0) + 1);
      if (typeof msg.date === 'string' && msg.date) {
        dates.push(msg.date);
      }
      const txt = extractTelegramTextField(msg.text).replace(/\s+/g, ' ').trim();
      if (txt && sampleMessages.length < 25) {
        sampleMessages.push(`[${String(msg.date || '').slice(0, 16)}] ${sender}: ${txt.slice(0, 220)}`);
      }
    }

    const topSenders = Array.from(senderCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, count]) => ({ name, count }));

    dates.sort();
    const dateRange =
      dates.length >= 2
        ? `${dates[0].slice(0, 10)} .. ${dates[dates.length - 1].slice(0, 10)}`
        : dates.length === 1
          ? dates[0].slice(0, 10)
          : undefined;

    return {
      chatName: typeof parsed.name === 'string' && parsed.name ? parsed.name : 'Telegram Export',
      chatType: typeof parsed.type === 'string' && parsed.type ? parsed.type : 'chat',
      messageCount: parsed.messages.length,
      dateRange,
      topSenders,
      sampleMessages,
    };
  } catch {
    return null;
  }
}

export function summarizeTelegramHtml(htmlText: string): TelegramExportSummary | null {
  if (!htmlText.includes('class="message') && !htmlText.includes('class="page_header')) {
    return null;
  }
  const titleMatch = htmlText.match(/<div class="text bold">\s*([^<]+?)\s*<\/div>/);
  const messageMatches = Array.from(htmlText.matchAll(/class="message (?:default|service)[^"]*"/g));
  const textMatches = Array.from(htmlText.matchAll(/<div class="text">\s*([\s\S]*?)\s*<\/div>/g));

  const sampleMessages = textMatches
    .slice(0, 20)
    .map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((t) => t.slice(0, 220));

  return {
    chatName: titleMatch?.[1]?.trim() || 'Telegram HTML Export',
    chatType: 'html_export',
    messageCount: messageMatches.length || textMatches.length,
    topSenders: [],
    sampleMessages,
  };
}

function isZipBuffer(fileName: string, buf: Buffer): boolean {
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05)) {
    return true;
  }
  return fileName.toLowerCase().endsWith('.zip');
}

function isTextFile(relPath: string): boolean {
  const lower = relPath.toLowerCase();
  if (lower.endsWith('.env.example')) return true;
  const ext = path.posix.extname(lower);
  return TEXT_EXTENSIONS.has(ext);
}

export function ingestUploadedArchive(
  rootDir: string,
  originalFileName: string,
  rawBytes: Buffer,
): UploadedArchiveManifest {
  if (!rawBytes || rawBytes.length === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (rawBytes.length > MAX_UPLOAD_BYTES) {
    throw new Error(`File exceeds maximum supported upload size (${MAX_UPLOAD_BYTES / (1024 * 1024)} MB).`);
  }

  const safeName = sanitizeBaseFileName(originalFileName);
  const archiveId = `upl_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`;
  const uploadsRoot = path.resolve(rootDir, '.wanna-workspace', 'uploads');
  const archiveDir = path.resolve(uploadsRoot, archiveId);
  fs.mkdirSync(archiveDir, { recursive: true });

  const extractedTextFiles: string[] = [];
  let mediaCount = 0;
  let totalEntries = 0;
  let telegramSummary: TelegramExportSummary | null = null;
  const isZip = isZipBuffer(safeName, rawBytes);

  if (isZip) {
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(new Uint8Array(rawBytes));
    } catch {
      throw new Error('Invalid or corrupted ZIP archive.');
    }

    const entryNames = Object.keys(entries);
    if (entryNames.length > MAX_ZIP_ENTRIES) {
      throw new Error(`ZIP archive has too many entries (${entryNames.length} > ${MAX_ZIP_ENTRIES}).`);
    }

    let extractedBytes = 0;
    for (const rawEntryName of entryNames) {
      const safeRel = sanitizeArchiveEntryPath(rawEntryName);
      if (!safeRel) continue;
      totalEntries += 1;

      const bytes = entries[rawEntryName];
      if (!bytes || bytes.length === 0) continue;

      if (!isTextFile(safeRel)) {
        mediaCount += 1;
        continue;
      }

      if (extractedBytes + bytes.length > MAX_EXTRACTED_TEXT_BYTES) {
        continue;
      }
      extractedBytes += bytes.length;

      const destPath = path.resolve(archiveDir, safeRel);
      if (!destPath.startsWith(archiveDir + path.sep)) {
        throw new Error(`Blocked unsafe path in archive: ${rawEntryName}`);
      }

      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.writeFileSync(destPath, bytes);
      const workspaceRel = path.posix.join('.wanna-workspace', 'uploads', archiveId, safeRel);
      extractedTextFiles.push(workspaceRel);

      if (!telegramSummary && path.posix.basename(safeRel).toLowerCase() === 'result.json') {
        telegramSummary = summarizeTelegramJson(Buffer.from(bytes).toString('utf8'));
      } else if (!telegramSummary && /^messages\d*\.html$/i.test(path.posix.basename(safeRel))) {
        telegramSummary = summarizeTelegramHtml(Buffer.from(bytes).toString('utf8'));
      }
    }
  } else {
    totalEntries = 1;
    const destPath = path.resolve(archiveDir, safeName);
    if (!destPath.startsWith(archiveDir + path.sep)) {
      throw new Error('Unsafe upload filename.');
    }
    fs.writeFileSync(destPath, rawBytes);
    const workspaceRel = path.posix.join('.wanna-workspace', 'uploads', archiveId, safeName);
    if (isTextFile(safeName)) {
      extractedTextFiles.push(workspaceRel);
      const text = rawBytes.toString('utf8');
      if (safeName.toLowerCase().endsWith('.json')) {
        telegramSummary = summarizeTelegramJson(text);
      } else if (safeName.toLowerCase().endsWith('.html')) {
        telegramSummary = summarizeTelegramHtml(text);
      }
    } else {
      mediaCount = 1;
    }
  }

  const attachedFiles: string[] = [];
  if (telegramSummary) {
    const summaryRel = path.posix.join('.wanna-workspace', 'uploads', archiveId, 'telegram-summary.json');
    const summaryAbs = path.resolve(rootDir, summaryRel);
    fs.writeFileSync(summaryAbs, JSON.stringify(telegramSummary, null, 2), 'utf8');
    attachedFiles.push(summaryRel);
  }

  for (const rel of extractedTextFiles) {
    if (attachedFiles.length >= 6) break;
    if (!attachedFiles.includes(rel)) {
      attachedFiles.push(rel);
    }
  }

  const manifest: UploadedArchiveManifest = {
    id: archiveId,
    originalName: safeName,
    isZip,
    isTelegramExport: Boolean(telegramSummary),
    telegramSummary: telegramSummary || undefined,
    totalEntries,
    extractedTextFiles: extractedTextFiles.slice(0, 60),
    mediaCount,
    attachedFiles,
    createdAt: new Date().toISOString(),
  };

  fs.writeFileSync(path.join(archiveDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  return manifest;
}

export function listUploadedArchives(rootDir: string): UploadedArchiveManifest[] {
  const uploadsRoot = path.resolve(rootDir, '.wanna-workspace', 'uploads');
  if (!fs.existsSync(uploadsRoot)) return [];
  const manifests: UploadedArchiveManifest[] = [];
  for (const dir of fs.readdirSync(uploadsRoot, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const manifestPath = path.join(uploadsRoot, dir.name, 'manifest.json');
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as UploadedArchiveManifest;
      manifests.push(parsed);
    } catch {
      // Ignore corrupt manifest
    }
  }
  return manifests.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20);
}
