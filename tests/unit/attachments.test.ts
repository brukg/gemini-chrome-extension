import { describe, expect, it } from 'vitest';
import {
  buildAttachmentsContextBlock,
  formatBytes,
  formatMemoriesPrompt,
  isBinaryGeminiMime,
  isTextFile,
} from '../../src/shared/attachments';

describe('attachments and memory helpers', () => {
  it('classifies binary and text files accurately', () => {
    expect(isBinaryGeminiMime('image/png')).toBe(true);
    expect(isBinaryGeminiMime('application/pdf')).toBe(true);
    expect(isBinaryGeminiMime('text/plain')).toBe(false);

    expect(isTextFile('notes.md', '')).toBe(true);
    expect(isTextFile('app.tsx', '')).toBe(true);
    expect(isTextFile('data.csv', 'text/csv')).toBe(true);
    expect(isTextFile('photo.jpg', 'image/jpeg')).toBe(false);

    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
  });

  it('builds context blocks for text files, selections, console logs, and transcripts', () => {
    const out = buildAttachmentsContextBlock([
      {
        id: '1',
        kind: 'selection',
        name: 'Selection',
        textContent: 'Selected clause',
        url: 'https://example.com',
      },
      {
        id: '2',
        kind: 'console',
        name: 'Console',
        textContent: '[ERROR] Uncaught TypeError',
      },
      {
        id: '3',
        kind: 'youtube',
        name: 'Demo Talk',
        textContent: '[00:15] Welcome everyone',
      },
      {
        id: '4',
        kind: 'file',
        name: 'config.json',
        textContent: '{"port":3000}',
      },
    ]);

    expect(out).toContain('[Selected Text from https://example.com]');
    expect(out).toContain('Selected clause');
    expect(out).toContain('[Browser Console & Error Logs]');
    expect(out).toContain('Uncaught TypeError');
    expect(out).toContain('[YouTube Transcript — Demo Talk]');
    expect(out).toContain('[Attached File: config.json]');
  });

  it('formats persistent memory facts concisely', () => {
    expect(formatMemoriesPrompt([])).toBe('');
    const prompt = formatMemoriesPrompt([
      { id: 'm1', text: 'Always answer in TypeScript', createdAt: 1 },
      { id: 'm2', text: 'Keep summaries under 5 bullets', createdAt: 2 },
    ]);
    expect(prompt).toContain('USER MEMORY');
    expect(prompt).toContain('- Always answer in TypeScript');
    expect(prompt).toContain('- Keep summaries under 5 bullets');
  });
});
