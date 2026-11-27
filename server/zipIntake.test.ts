import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import {
  ingestUploadedArchive,
  listUploadedArchives,
  sanitizeArchiveEntryPath,
  summarizeTelegramJson,
} from './zipIntake.ts';

test('sanitizeArchiveEntryPath blocks Zip-Slip traversal and unsafe paths', () => {
  assert.equal(sanitizeArchiveEntryPath('../../etc/passwd'), null);
  assert.equal(sanitizeArchiveEntryPath('/etc/passwd'), null);
  assert.equal(sanitizeArchiveEntryPath('C:\\Windows\\system32\\cmd.exe'), null);
  assert.equal(sanitizeArchiveEntryPath('folder/../secret.txt'), null);
  assert.equal(sanitizeArchiveEntryPath('__MACOSX/._result.json'), null);
  assert.equal(sanitizeArchiveEntryPath('foo\0bar.txt'), null);
  assert.equal(sanitizeArchiveEntryPath('folder/'), null);

  assert.equal(sanitizeArchiveEntryPath('ChatExport/result.json'), 'ChatExport/result.json');
  assert.equal(sanitizeArchiveEntryPath('ChatExport\\messages.html'), 'ChatExport/messages.html');
});

test('summarizeTelegramJson parses Telegram export JSON and extracts stats', () => {
  const sample = JSON.stringify({
    name: 'WANNA Founders Group',
    type: 'private_supergroup',
    messages: [
      { id: 1, date: '2026-11-01T10:00:00', from: 'Alice', text: 'First message' },
      {
        id: 2,
        date: '2026-11-05T14:30:00',
        from: 'Bob',
        text: ['Check ', { type: 'link', text: 'https://example.com' }],
      },
      { id: 3, date: '2026-11-06T09:00:00', from: 'Alice', text: 'Approved' },
    ],
  });

  const summary = summarizeTelegramJson(sample);
  assert.ok(summary);
  assert.equal(summary.chatName, 'WANNA Founders Group');
  assert.equal(summary.messageCount, 3);
  assert.equal(summary.dateRange, '2026-11-01 .. 2026-11-06');
  assert.equal(summary.topSenders[0].name, 'Alice');
  assert.equal(summary.topSenders[0].count, 2);
  assert.equal(summary.sampleMessages.length, 3);
});

test('ingestUploadedArchive extracts Telegram ZIP cleanly and ignores binary media safely', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wanna-zip-test-'));
  try {
    const zipBytes = zipSync({
      'ChatExport/result.json': strToU8(
        JSON.stringify({
          name: 'Product Ops',
          type: 'private_group',
          messages: [
            { id: 10, date: '2026-11-20T08:00:00', from: 'Dana', text: 'Need ZIP upload in chat' },
          ],
        }),
      ),
      'ChatExport/photos/photo_1.jpg': new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
      '../../evil.txt': strToU8('should be ignored'),
    });

    const manifest = ingestUploadedArchive(tmpDir, 'telegram_export.zip', Buffer.from(zipBytes));
    assert.equal(manifest.isZip, true);
    assert.equal(manifest.isTelegramExport, true);
    assert.equal(manifest.telegramSummary?.chatName, 'Product Ops');
    assert.equal(manifest.mediaCount, 1);
    assert.ok(manifest.attachedFiles.some((f) => f.endsWith('telegram-summary.json')));
    assert.ok(manifest.attachedFiles.some((f) => f.endsWith('ChatExport/result.json')));
    assert.equal(fs.existsSync(path.join(tmpDir, 'evil.txt')), false);

    const listed = listUploadedArchives(tmpDir);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, manifest.id);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
