export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
}

export interface SheetMetadata {
  spreadsheetId: string;
  title: string;
  sheets: { sheetId: number; title: string; rowCount?: number; columnCount?: number }[];
}

export interface FormDetails {
  formId: string;
  info: { title: string; description?: string; documentTitle?: string };
  items: { itemId?: string; title?: string; description?: string }[];
}

export interface FormResponseItem {
  responseId: string;
  createTime?: string;
  lastSubmittedTime?: string;
  answers?: Record<string, { textAnswers?: { answers?: { value?: string }[] } }>;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  snippet: string;
  subject: string;
  from: string;
  date: string;
}

async function apiJson<T>(url: string, token: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    let message = `Google API error (${res.status})`;
    try {
      const parsed = JSON.parse(text);
      if (parsed?.error?.message) message = parsed.error.message;
    } catch {
      if (text) message = text.slice(0, 200);
    }
    throw new Error(message);
  }
  if (res.status === 204) return {} as T;
  return res.json() as Promise<T>;
}

// --- Google Drive ---
export const DRIVE_INBOX_FOLDER_NAME = 'WANNA Prompt Studio - Inbox';

export async function listDriveFiles(
  token: string,
  query = '',
  folderId?: string,
): Promise<DriveFileItem[]> {
  const params = new URLSearchParams({
    pageSize: '30',
    fields: 'files(id,name,mimeType,modifiedTime,size,webViewLink)',
    orderBy: 'modifiedTime desc',
  });
  const qParts = ['trashed = false'];
  if (folderId) {
    const escapedFolder = folderId.replace(/'/g, "\\'");
    qParts.push(`'${escapedFolder}' in parents`);
  }
  if (query.trim()) {
    const escaped = query.trim().replace(/'/g, "\\'");
    qParts.push(`name contains '${escaped}'`);
  }
  params.set('q', qParts.join(' and '));

  const data = await apiJson<{ files?: DriveFileItem[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    token,
  );
  return data.files || [];
}

export async function findDriveFolder(
  token: string,
  folderName = DRIVE_INBOX_FOLDER_NAME,
): Promise<DriveFileItem | null> {
  const escaped = folderName.replace(/'/g, "\\'");
  const params = new URLSearchParams({
    pageSize: '5',
    fields: 'files(id,name,mimeType,webViewLink)',
    q: `trashed = false and mimeType = 'application/vnd.google-apps.folder' and name = '${escaped}'`,
  });
  const data = await apiJson<{ files?: DriveFileItem[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    token,
  );
  return data.files?.[0] || null;
}

export async function createDriveFolder(
  token: string,
  folderName = DRIVE_INBOX_FOLDER_NAME,
): Promise<DriveFileItem> {
  return apiJson<DriveFileItem>(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,webViewLink',
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    },
  );
}

export async function createDriveTextFile(
  token: string,
  name: string,
  content: string,
  mimeType = 'text/markdown',
  folderId?: string,
): Promise<DriveFileItem> {
  const boundary = `wanna_boundary_${Date.now()}`;
  const metaObj: Record<string, unknown> = { name, mimeType };
  if (folderId) metaObj.parents = [folderId];
  const metadata = JSON.stringify(metaObj);
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    `Content-Type: ${mimeType}; charset=UTF-8`,
    '',
    content,
    `--${boundary}--`,
  ].join('\r\n');

  return apiJson<DriveFileItem>(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink',
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    },
  );
}

export async function uploadBinaryFileToDrive(
  token: string,
  file: File,
  folderId?: string,
): Promise<DriveFileItem> {
  const metadata: Record<string, unknown> = {
    name: file.name,
    mimeType: file.type || (file.name.toLowerCase().endsWith('.zip') ? 'application/zip' : 'application/octet-stream'),
  };
  if (folderId) metadata.parents = [folderId];

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', file);

  return apiJson<DriveFileItem>(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink',
    token,
    {
      method: 'POST',
      body: form,
    },
  );
}

export async function downloadDriveFileBlob(token: string, fileId: string): Promise<Blob> {
  const safeId = encodeURIComponent(fileId.trim());
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${safeId}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Failed to download Drive file (${res.status}).`);
  }
  return res.blob();
}

export async function deleteDriveFile(token: string, fileId: string): Promise<void> {
  const safeId = encodeURIComponent(fileId.trim());
  await apiJson(`https://www.googleapis.com/drive/v3/files/${safeId}`, token, {
    method: 'DELETE',
  });
}

// --- Google Sheets ---
export async function getSpreadsheetMetadata(
  token: string,
  spreadsheetId: string,
): Promise<SheetMetadata> {
  const safeId = encodeURIComponent(spreadsheetId.trim());
  const data = await apiJson<{
    spreadsheetId: string;
    properties?: { title?: string };
    sheets?: { properties?: { sheetId?: number; title?: string; gridProperties?: { rowCount?: number; columnCount?: number } } }[];
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}?fields=spreadsheetId,properties.title,sheets.properties`,
    token,
  );

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Untitled Spreadsheet',
    sheets: (data.sheets || []).map((s) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title || 'Sheet',
      rowCount: s.properties?.gridProperties?.rowCount,
      columnCount: s.properties?.gridProperties?.columnCount,
    })),
  };
}

export async function readSheetRange(
  token: string,
  spreadsheetId: string,
  sheetTitle: string,
  cellRange = 'A1:Z30',
): Promise<string[][]> {
  const safeId = encodeURIComponent(spreadsheetId.trim());
  const a1 = `'${sheetTitle.replace(/'/g, "''")}'!${cellRange}`;
  const safeRange = encodeURIComponent(a1);
  const data = await apiJson<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}/values/${safeRange}`,
    token,
  );
  return data.values || [];
}

export async function appendSheetRows(
  token: string,
  spreadsheetId: string,
  sheetTitle: string,
  rows: (string | number)[][],
): Promise<void> {
  const safeId = encodeURIComponent(spreadsheetId.trim());
  const a1 = `'${sheetTitle.replace(/'/g, "''")}'!A1`;
  const safeRange = encodeURIComponent(a1);
  await apiJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}/values/${safeRange}:append?valueInputOption=USER_ENTERED`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: rows }),
    },
  );
}

// --- Google Forms ---
export async function getGoogleForm(token: string, formId: string): Promise<FormDetails> {
  const safeFormId = encodeURIComponent(formId.trim());
  return apiJson<FormDetails>(`https://forms.googleapis.com/v1/forms/${safeFormId}`, token);
}

export async function getGoogleFormResponses(
  token: string,
  formId: string,
): Promise<FormResponseItem[]> {
  const safeFormId = encodeURIComponent(formId.trim());
  const data = await apiJson<{ responses?: FormResponseItem[] }>(
    `https://forms.googleapis.com/v1/forms/${safeFormId}/responses`,
    token,
  );
  return data.responses || [];
}

// --- Gmail ---
export async function listGmailMessages(
  token: string,
  query = '',
  maxResults = 12,
): Promise<GmailMessageSummary[]> {
  const params = new URLSearchParams({ maxResults: String(maxResults) });
  if (query.trim()) params.set('q', query.trim());

  const list = await apiJson<{ messages?: { id: string; threadId: string }[] }>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${params.toString()}`,
    token,
  );

  const items = list.messages || [];
  const details = await Promise.all(
    items.map(async (m) => {
      const safeId = encodeURIComponent(m.id);
      const msg = await apiJson<{
        id: string;
        threadId: string;
        snippet?: string;
        payload?: { headers?: { name: string; value: string }[] };
      }>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${safeId}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        token,
      );
      const headers = msg.payload?.headers || [];
      const getH = (name: string) =>
        headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
      return {
        id: msg.id,
        threadId: msg.threadId,
        snippet: msg.snippet || '',
        subject: getH('Subject') || '(No subject)',
        from: getH('From') || 'Unknown sender',
        date: getH('Date') || '',
      };
    }),
  );
  return details;
}

export async function sendGmailMessage(
  token: string,
  to: string,
  subject: string,
  bodyText: string,
): Promise<{ id: string }> {
  const utf8Subject = `=?utf-8?B?${btoa(unescape(encodeURIComponent(subject)))}?=`;
  const rawEmail = [
    `To: ${to.trim()}`,
    `Subject: ${utf8Subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    bodyText,
  ].join('\r\n');

  const encoded = btoa(unescape(encodeURIComponent(rawEmail)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  return apiJson<{ id: string }>('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: encoded }),
  });
}
