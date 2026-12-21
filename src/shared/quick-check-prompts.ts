import type { QuickCheckAction, QuickCheckTarget } from './types';

export const QUICK_CHECK_ACTION_LABELS: Record<QuickCheckAction, string> = {
  fact_check: 'Fact-check',
  summarize: 'Key takeaways',
  explain: 'Explain',
  reply: 'Draft reply',
  ask: 'Ask Gemini',
};

const MAX_POST_TEXT_CHARS = 4000;

function trimForPrompt(value: string | undefined, maxChars = MAX_POST_TEXT_CHARS): string {
  if (!value) return '';
  const cleaned = value.trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars).trimEnd()}...`;
}

export function buildQuickCheckTitle(
  action: QuickCheckAction,
  target: QuickCheckTarget,
  customQuestion?: string
): string {
  const label =
    action === 'ask' && customQuestion?.trim()
      ? customQuestion.trim().slice(0, 32)
      : QUICK_CHECK_ACTION_LABELS[action];
  const who = (target.handle || target.author || '').trim();
  const snippet = (target.title || target.text || '').replace(/\s+/g, ' ').trim();
  const combined = `${label}: ${who ? `${who} - ` : ''}${snippet}`.trim();
  if (combined.length <= 68) return combined;
  return `${combined.slice(0, 65).trimEnd()}...`;
}

export function buildQuickCheckPrompt(
  action: QuickCheckAction,
  target: QuickCheckTarget,
  customQuestion?: string
): string {
  const instructionMap: Record<QuickCheckAction, string> = {
    fact_check:
      'Fact-check this post. Identify the main claims, assess what is verifiable, questionable, missing context, or misleading, and conclude with a concise verdict.',
    summarize:
      'Summarize the main point and key takeaways of this post in concise bullet points.',
    explain:
      'Explain this post clearly, including relevant background context, terminology, or nuance.',
    reply:
      'Draft 3 natural, concise reply options for this post (insightful, constructive question, and brief perspective) that sound human and authentic.',
    ask:
      customQuestion?.trim() ||
      'Analyze this post and share the most helpful insights:',
  };

  const metaLines: string[] = [`[Source: ${target.sourceLabel}]`];
  if (target.author || target.handle) {
    const authorLine = [target.author, target.handle].filter(Boolean).join(' ');
    metaLines.push(`Author: ${authorLine}`);
  }
  if (target.title) {
    metaLines.push(`Title: ${trimForPrompt(target.title, 240)}`);
  }
  if (target.timestamp) {
    metaLines.push(`Time: ${target.timestamp}`);
  }
  if (target.url) {
    metaLines.push(`URL: ${target.url}`);
  }

  const sections: string[] = [
    instructionMap[action],
    '',
    metaLines.join('\n'),
    '',
    trimForPrompt(target.text),
  ];

  const quoted = trimForPrompt(target.quotedText, 1500);
  if (quoted) {
    sections.push('', '[Quoted / Embedded post]', quoted);
  }

  return sections.join('\n');
}
