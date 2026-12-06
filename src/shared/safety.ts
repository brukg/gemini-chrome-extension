import type { ActionRisk, ExtensionSettings, HazardReport } from './types';

const RESTRICTED_PREFIXES = [
  'chrome://',
  'chrome-extension://',
  'edge://',
  'brave://',
  'opera://',
  'vivaldi://',
  'about:',
  'javascript:',
  'data:',
  'file://',
  'view-source:',
];

const RESTRICTED_HOSTS = ['chromewebstore.google.com', 'chrome.google.com'];

const READ_ONLY_TOOLS = new Set([
  'read_page',
  'get_page_text',
  'take_screenshot',
  'get_selected_text',
  'find_in_page',
  'get_console_logs',
  'get_accessibility_tree',
  'get_youtube_transcript',
  'list_tabs',
  'wait',
  'request_human_help',
]);

const DESTRUCTIVE_ACTION_PATTERN =
  /\b(delete|remove|destroy|erase|purge|buy|purchase|pay|checkout|place order|submit order|confirm order|send money|transfer|wire|submit payment|unsubscribe|revoke|publish|permanently|terminate|cancel subscription|close account|drop table)\b/i;

const SENSITIVE_INPUT_PATTERN =
  /(password|passcode|pin|credit[-_ ]?card|card[-_ ]?number|cc[-_ ]?(number|csc|exp)|cvv|cvc|ssn|social[-_ ]?security|secret[-_ ]?key|api[-_ ]?key)/i;

export function isRestrictedUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return true;
  const trimmed = url.trim();
  if (!trimmed) return true;

  const lower = trimmed.toLowerCase();
  if (RESTRICTED_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return true;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return true;
    }
    if (
      RESTRICTED_HOSTS.includes(parsed.hostname.toLowerCase()) &&
      parsed.pathname.startsWith('/webstore')
    ) {
      return true;
    }
    if (parsed.hostname.toLowerCase() === 'chromewebstore.google.com') {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

export function extractHostname(url?: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.hostname ? parsed.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

export function isSafeNavigationUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isDomainBlocked(url: string | undefined, settings: ExtensionSettings): boolean {
  const host = extractHostname(url);
  if (!host) return false;

  if (settings.sitePermissions[host] === 'blocked') {
    return true;
  }

  return settings.blockedDomains.some((entry) => {
    const normalized = entry.trim().toLowerCase().replace(/^\*\./, '');
    if (!normalized) return false;
    return host === normalized || host.endsWith(`.${normalized}`);
  });
}

export interface ActionRiskContext {
  url?: string;
  elementText?: string;
  elementRole?: string;
  inputType?: string;
  isInsideCaptcha?: boolean;
}

export function classifyActionRisk(
  toolName: string,
  args: Record<string, unknown>,
  context: ActionRiskContext = {}
): { risk: ActionRisk; reason: string } {
  if (READ_ONLY_TOOLS.has(toolName)) {
    return { risk: 'read', reason: 'Read-only browser inspection' };
  }

  if (toolName === 'evaluate_js') {
    return {
      risk: 'high',
      reason: 'Executes arbitrary JavaScript inside the page',
    };
  }

  if (toolName === 'close_tab') {
    return {
      risk: 'high',
      reason: 'Closes an open browser tab',
    };
  }

  if (toolName === 'navigate' || toolName === 'open_tab') {
    const targetUrl = typeof args.url === 'string' ? args.url : '';
    const action = typeof args.action === 'string' ? args.action : '';
    if (targetUrl && !isSafeNavigationUrl(targetUrl) && !action) {
      return {
        risk: 'high',
        reason: `Navigation to non-HTTP(S) URL "${targetUrl}" is restricted`,
      };
    }
    return {
      risk: 'write',
      reason: targetUrl ? `Navigate to ${targetUrl}` : `Browser navigation (${action || 'url'})`,
    };
  }

  if (toolName === 'click_element') {
    const label = context.elementText ?? '';
    if (DESTRUCTIVE_ACTION_PATTERN.test(label)) {
      return {
        risk: 'high',
        reason: `Clicking potentially destructive or transactional control "${label.slice(0, 60)}"`,
      };
    }
    return {
      risk: 'write',
      reason: label ? `Click "${label.slice(0, 60)}"` : 'Click element on page',
    };
  }

  if (toolName === 'type_text') {
    const inputType = (context.inputType ?? '').toLowerCase();
    const label = context.elementText ?? '';
    if (inputType === 'password' || SENSITIVE_INPUT_PATTERN.test(label)) {
      return {
        risk: 'high',
        reason: `Typing into sensitive field "${label || inputType || 'password'}"`,
      };
    }
    return {
      risk: 'write',
      reason: label ? `Type text into "${label.slice(0, 60)}"` : 'Type text into input',
    };
  }

  if (
    toolName === 'press_key' ||
    toolName === 'select_option' ||
    toolName === 'scroll_page' ||
    toolName === 'hover_element' ||
    toolName === 'switch_tab' ||
    toolName === 'group_tabs'
  ) {
    return {
      risk: 'write',
      reason: `Interactive browser action (${toolName})`,
    };
  }

  return { risk: 'high', reason: `Unknown or uncategorized tool (${toolName})` };
}

export function shouldRequireApproval(
  risk: ActionRisk,
  url: string | undefined,
  settings: ExtensionSettings
): { decision: 'allow' | 'ask' | 'block'; reason: string } {
  if (url && isRestrictedUrl(url) && risk !== 'read') {
    return {
      decision: 'block',
      reason: 'Chrome internal and restricted pages cannot be modified by extensions.',
    };
  }

  if (url && isDomainBlocked(url, settings)) {
    return {
      decision: 'block',
      reason: `Domain "${extractHostname(url)}" is blocked in your Gemini in Chrome settings.`,
    };
  }

  if (risk === 'read') {
    return { decision: 'allow', reason: 'Read-only action allowed automatically.' };
  }

  const host = extractHostname(url);
  const siteOverride = host ? settings.sitePermissions[host] : undefined;

  if (settings.permissionMode === 'auto') {
    return { decision: 'allow', reason: 'Full Auto permission mode active.' };
  }

  if (settings.permissionMode === 'auto-safe') {
    if (risk === 'write') {
      return { decision: 'allow', reason: 'Safe interaction allowed in Auto-safe mode.' };
    }
    return { decision: 'ask', reason: 'High-risk action always requires confirmation in Auto-safe mode.' };
  }

  // settings.permissionMode === 'ask'
  if (siteOverride === 'auto-safe' && risk === 'write') {
    return {
      decision: 'allow',
      reason: `Site "${host}" is allowed for safe interactions.`,
    };
  }

  return {
    decision: 'ask',
    reason:
      risk === 'high'
        ? 'High-risk action requires your explicit approval.'
        : 'Confirm before modifying the webpage.',
  };
}

export function describeCaptchaHazard(hazards?: HazardReport): string | null {
  if (!hazards?.hasCaptcha) return null;
  const label = hazards.captchaType || 'CAPTCHA / human verification challenge';
  return `Detected ${label}. Gemini never solves or bypasses anti-bot challenges. Please complete verification in the page and click Resume.`;
}
