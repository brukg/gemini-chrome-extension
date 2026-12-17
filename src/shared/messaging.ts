export const SIDEPANEL_PORT_NAME = 'gemini-sidepanel';

export const CONTEXT_MENU_IDS = {
  ASK_PAGE: 'gemini-ask-page',
  ASK_SELECTION: 'gemini-ask-selection',
  SUMMARIZE_PAGE: 'gemini-summarize-page',
  EXPLAIN_SELECTION: 'gemini-explain-selection',
} as const;

export const COMMAND_IDS = {
  CAPTURE_AND_ASK: 'capture-and-ask',
} as const;

export const SCHEDULE_ALARM_PREFIX = 'gemini-schedule:';
export const QUEUED_ACTION_KEY = 'gemini_chrome_queued_action';

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Copies text using navigator.clipboard with an execCommand fallback for restricted contexts. */
export async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
