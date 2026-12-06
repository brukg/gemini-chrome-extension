import type { Attachment, MemoryFact } from './types';

export const ACCEPTED_FILE_EXTENSIONS = [
  'image/*',
  '.pdf',
  '.txt',
  '.md',
  '.csv',
  '.json',
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.py',
  '.rs',
  '.go',
  '.java',
  '.c',
  '.cpp',
  '.h',
  '.html',
  '.css',
  '.scss',
  '.xml',
  '.yaml',
  '.yml',
  '.sql',
  '.sh',
  '.log',
];

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'csv',
  'tsv',
  'json',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'py',
  'rs',
  'go',
  'java',
  'c',
  'cc',
  'cpp',
  'h',
  'hpp',
  'html',
  'htm',
  'css',
  'scss',
  'xml',
  'yaml',
  'yml',
  'toml',
  'ini',
  'sql',
  'sh',
  'bash',
  'zsh',
  'log',
  'env',
]);

export function isBinaryGeminiMime(mimeType?: string): boolean {
  if (!mimeType) return false;
  const lower = mimeType.toLowerCase();
  return lower.startsWith('image/') || lower === 'application/pdf';
}

export function isTextFile(fileName: string, mimeType?: string): boolean {
  if (mimeType) {
    const lower = mimeType.toLowerCase();
    if (
      lower.startsWith('text/') ||
      lower === 'application/json' ||
      lower === 'application/xml' ||
      lower === 'application/javascript' ||
      lower === 'application/typescript'
    ) {
      return true;
    }
  }
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  return TEXT_EXTENSIONS.has(ext);
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildAttachmentsContextBlock(attachments: Attachment[]): string {
  const sections: string[] = [];

  for (const att of attachments) {
    if (!att.textContent) continue;

    if (att.kind === 'selection') {
      sections.push(
        `[Selected Text${att.url ? ` from ${att.url}` : ''}]\n${att.textContent.slice(0, 12000)}`
      );
    } else if (att.kind === 'console') {
      sections.push(
        `[Browser Console & Error Logs${att.url ? ` on ${att.url}` : ''}]\n${att.textContent.slice(0, 12000)}`
      );
    } else if (att.kind === 'youtube') {
      sections.push(
        `[YouTube Transcript — ${att.name}${att.url ? ` (${att.url})` : ''}]\n${att.textContent.slice(0, 24000)}`
      );
    } else if (att.kind === 'file') {
      sections.push(
        `[Attached File: ${att.name}]\n\`\`\`\n${att.textContent.slice(0, 24000)}\n\`\`\``
      );
    }
  }

  return sections.join('\n\n');
}

export function formatMemoriesPrompt(memories: MemoryFact[]): string {
  if (!memories || memories.length === 0) return '';
  const items = memories.map((m) => `- ${m.text.trim()}`).filter((s) => s.length > 2);
  if (items.length === 0) return '';
  return ['USER MEMORY (Persistent facts remembered across chats):', ...items].join('\n');
}
