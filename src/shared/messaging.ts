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
