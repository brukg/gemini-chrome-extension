import { formatMemoriesPrompt } from '../shared/attachments';
import type { AgentMode, GeminiFunctionDeclaration, MemoryFact, TabInfo } from '../shared/types';

export const ALL_TOOL_DECLARATIONS: GeminiFunctionDeclaration[] = [
  {
    name: 'read_page',
    description:
      'Inspect the active webpage and return a compact interactive accessibility tree with short element refs ([e1], [e2], ...), viewport scroll state, and page hazard signals (CAPTCHAs / password inputs). Always call this before clicking or typing when you do not yet know the refs.',
    parameters: {
      type: 'OBJECT',
      properties: {
        includeAll: {
          type: 'BOOLEAN',
          description: 'Include additional container/text landmarks beyond interactive elements.',
        },
        maxElements: {
          type: 'INTEGER',
          description: 'Maximum number of interactive elements to list (default 150).',
        },
      },
    },
  },
  {
    name: 'get_page_text',
    description:
      'Extract clean readable text from the active page or from a specific CSS selector, with pagination support for long articles.',
    parameters: {
      type: 'OBJECT',
      properties: {
        selector: {
          type: 'STRING',
          description: 'Optional CSS selector to scope extraction.',
        },
        offset: {
          type: 'INTEGER',
          description: 'Character offset to start reading from (default 0).',
        },
        limit: {
          type: 'INTEGER',
          description: 'Maximum characters to return (default 12000).',
        },
      },
    },
  },
  {
    name: 'take_screenshot',
    description:
      'Capture a visual screenshot of the current visible tab. Set annotate=true to overlay numbered [e1], [e2] Set-of-Mark element badges during capture.',
    parameters: {
      type: 'OBJECT',
      properties: {
        annotate: {
          type: 'BOOLEAN',
          description: 'Draw numbered [e1] element badges onto the screenshot for visual grounding.',
        },
      },
    },
  },
  {
    name: 'get_selected_text',
    description: 'Return whatever text the user currently has highlighted on the active webpage.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'find_in_page',
    description: 'Search for a text string on the active webpage and return match count and surrounding snippets.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: {
          type: 'STRING',
          description: 'Text string to search for (case-insensitive).',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_console_logs',
    description: 'Retrieve recent console warnings, errors, and page exceptions from the active tab.',
    parameters: {
      type: 'OBJECT',
      properties: {
        level: {
          type: 'STRING',
          enum: ['all', 'error', 'warn'],
          description: 'Filter log severity.',
        },
      },
    },
  },
  {
    name: 'get_accessibility_tree',
    description:
      'Capture the browser Chrome DevTools Protocol (CDP) accessibility tree when Enhanced CDP mode is enabled, or fall back to the structured DOM tree.',
    parameters: {
      type: 'OBJECT',
      properties: {
        maxNodes: {
          type: 'INTEGER',
          description: 'Maximum nodes to return (default 200).',
        },
      },
    },
  },
  {
    name: 'get_youtube_transcript',
    description:
      'Extract timestamped captions/transcript and video metadata when the active tab is a YouTube watch page.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'click_element',
    description:
      'Click an element on the active page by ref (e.g. "e3"), CSS selector, or viewport coordinates (x, y).',
    parameters: {
      type: 'OBJECT',
      properties: {
        ref: {
          type: 'STRING',
          description: 'Element ref returned by read_page, such as "e1".',
        },
        selector: {
          type: 'STRING',
          description: 'Fallback CSS selector if ref is unavailable.',
        },
        x: {
          type: 'NUMBER',
          description: 'Viewport X coordinate in CSS pixels.',
        },
        y: {
          type: 'NUMBER',
          description: 'Viewport Y coordinate in CSS pixels.',
        },
        button: {
          type: 'STRING',
          enum: ['left', 'right', 'middle'],
          description: 'Mouse button to click (default left).',
        },
        doubleClick: {
          type: 'BOOLEAN',
          description: 'Whether to perform a double click.',
        },
      },
    },
  },
  {
    name: 'type_text',
    description:
      'Focus an input, textarea, or contenteditable element and type text into it (works with React/Vue controlled inputs).',
    parameters: {
      type: 'OBJECT',
      properties: {
        ref: {
          type: 'STRING',
          description: 'Element ref returned by read_page, such as "e2".',
        },
        selector: {
          type: 'STRING',
          description: 'Fallback CSS selector if ref is unavailable.',
        },
        text: {
          type: 'STRING',
          description: 'Text to type into the field.',
        },
        clearFirst: {
          type: 'BOOLEAN',
          description: 'Clear existing text before typing (default true).',
        },
        pressEnter: {
          type: 'BOOLEAN',
          description: 'Press Enter after typing (default false).',
        },
      },
      required: ['text'],
    },
  },
  {
    name: 'press_key',
    description: 'Press a keyboard key or shortcut on the active page (e.g. "Enter", "Escape", "Tab", "ArrowDown").',
    parameters: {
      type: 'OBJECT',
      properties: {
        key: {
          type: 'STRING',
          description: 'Key name such as Enter, Escape, Tab, ArrowDown, Space, Backspace.',
        },
        ctrl: { type: 'BOOLEAN' },
        alt: { type: 'BOOLEAN' },
        shift: { type: 'BOOLEAN' },
        meta: { type: 'BOOLEAN' },
      },
      required: ['key'],
    },
  },
  {
    name: 'select_option',
    description: 'Choose an option in a <select> dropdown by value, visible label, or zero-based index.',
    parameters: {
      type: 'OBJECT',
      properties: {
        ref: { type: 'STRING', description: 'Element ref of the <select> control.' },
        selector: { type: 'STRING', description: 'Fallback CSS selector.' },
        value: { type: 'STRING', description: 'Option value attribute.' },
        label: { type: 'STRING', description: 'Visible option label.' },
        index: { type: 'INTEGER', description: 'Zero-based option index.' },
      },
    },
  },
  {
    name: 'scroll_page',
    description: 'Scroll the active page up/down/left/right/top/bottom or scroll a specific element into view.',
    parameters: {
      type: 'OBJECT',
      properties: {
        direction: {
          type: 'STRING',
          enum: ['up', 'down', 'left', 'right', 'top', 'bottom'],
          description: 'Direction or edge to scroll to.',
        },
        amount: {
          type: 'NUMBER',
          description: 'Scroll distance in pixels (default ~600px).',
        },
        ref: {
          type: 'STRING',
          description: 'Optional element ref to scroll into view.',
        },
      },
    },
  },
  {
    name: 'hover_element',
    description: 'Hover the pointer over an element to reveal tooltips or dropdown menus.',
    parameters: {
      type: 'OBJECT',
      properties: {
        ref: { type: 'STRING' },
        selector: { type: 'STRING' },
        x: { type: 'NUMBER' },
        y: { type: 'NUMBER' },
      },
    },
  },
  {
    name: 'wait',
    description: 'Wait for a short delay, for a CSS selector to appear, or for specific text to appear on the page.',
    parameters: {
      type: 'OBJECT',
      properties: {
        ms: { type: 'INTEGER', description: 'Milliseconds to wait (max 10000).' },
        selector: { type: 'STRING', description: 'CSS selector to wait for.' },
        text: { type: 'STRING', description: 'Visible text substring to wait for.' },
      },
    },
  },
  {
    name: 'navigate',
    description: 'Navigate the active tab to an HTTP/HTTPS URL or perform history back/forward/reload.',
    parameters: {
      type: 'OBJECT',
      properties: {
        url: { type: 'STRING', description: 'Full http:// or https:// URL.' },
        action: {
          type: 'STRING',
          enum: ['back', 'forward', 'reload'],
          description: 'History navigation action if url is omitted.',
        },
      },
    },
  },
  {
    name: 'list_tabs',
    description: 'List open browser tabs in the current window with their IDs, titles, URLs, and active status.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'open_tab',
    description: 'Open a new browser tab at an HTTP/HTTPS URL and optionally switch to it or place it in the Gemini tab group.',
    parameters: {
      type: 'OBJECT',
      properties: {
        url: { type: 'STRING', description: 'Target http:// or https:// URL.' },
        active: { type: 'BOOLEAN', description: 'Whether to focus the new tab (default true).' },
        groupInGemini: { type: 'BOOLEAN', description: 'Group the tab into the Gemini tab group.' },
      },
      required: ['url'],
    },
  },
  {
    name: 'switch_tab',
    description: 'Switch focus to another open browser tab by its numeric tabId (from list_tabs).',
    parameters: {
      type: 'OBJECT',
      properties: {
        tabId: { type: 'INTEGER', description: 'Numeric Chrome tab ID.' },
      },
      required: ['tabId'],
    },
  },
  {
    name: 'close_tab',
    description: 'Close a browser tab by its numeric tabId.',
    parameters: {
      type: 'OBJECT',
      properties: {
        tabId: { type: 'INTEGER', description: 'Numeric Chrome tab ID to close.' },
      },
      required: ['tabId'],
    },
  },
  {
    name: 'group_tabs',
    description: 'Organize multiple open tabs into a labeled Chrome tab group (defaults to "Gemini").',
    parameters: {
      type: 'OBJECT',
      properties: {
        tabIds: {
          type: 'ARRAY',
          items: { type: 'INTEGER' },
          description: 'Array of numeric Chrome tab IDs to group.',
        },
        title: {
          type: 'STRING',
          description: 'Group title (default "Gemini").',
        },
      },
      required: ['tabIds'],
    },
  },
  {
    name: 'evaluate_js',
    description:
      'Execute a small JavaScript snippet in the active tab to read computed DOM state or inspect values. High-risk: requires user approval unless Full Auto is active.',
    parameters: {
      type: 'OBJECT',
      properties: {
        code: {
          type: 'STRING',
          description: 'JavaScript expression or function body returning a JSON-serializable result.',
        },
      },
      required: ['code'],
    },
  },
  {
    name: 'request_human_help',
    description:
      'Pause automation and hand control back to the user whenever a CAPTCHA, 2FA/login wall, payment confirmation, or ambiguous human decision occurs.',
    parameters: {
      type: 'OBJECT',
      properties: {
        reason: {
          type: 'STRING',
          enum: ['captcha', 'login', 'user_requested'],
          description: 'Reason human intervention is needed.',
        },
        message: {
          type: 'STRING',
          description: 'Clear explanation telling the user what to do before clicking Resume.',
        },
      },
      required: ['reason', 'message'],
    },
  },
];

export function buildSystemPrompt(opts: {
  mode: AgentMode;
  activeTab: TabInfo | null;
  attachedTabs: TabInfo[];
  customInstructions?: string;
  memories?: MemoryFact[];
}): string {
  const lines: string[] = [
    'You are Gemini in Chrome, an expert browser assistant and web automation agent running in the user\'s Chrome Side Panel.',
    'Always be concise, accurate, and transparent about what you observe on the page.',
  ];

  if (opts.mode === 'agent') {
    lines.push(
      '',
      'BROWSER AGENT GUIDELINES:',
      '1. Inspect before acting: call `read_page` to get `[e1]`, `[e2]` element refs before calling `click_element`, `type_text`, or `select_option`. Never invent refs.',
      '2. Use `take_screenshot(annotate=true)` whenever visual layout, icons, charts, or unlabelled controls are ambiguous.',
      '3. Re-read the page after navigating, submitting forms, or triggering major DOM updates because old refs become stale.',
      '4. Prefer minimal, reversible actions. Never attempt to solve or click CAPTCHAs, anti-bot gates, or bypass login/2FA walls — immediately call `request_human_help`.',
      '5. If an action is denied by the user, acknowledge it and ask how they want to proceed rather than retrying the exact denied action.'
    );
  } else {
    lines.push(
      '',
      'ASK MODE:',
      'You are answering questions using the attached page context, screenshots, and conversation history. Do not claim to have clicked or modified anything on the page.'
    );
  }

  if (opts.activeTab) {
    lines.push(
      '',
      `ACTIVE TAB: "${opts.activeTab.title}" (${opts.activeTab.url}) [tabId=${opts.activeTab.id}]`
    );
  }

  if (opts.attachedTabs.length > 0) {
    lines.push(
      '',
      'ADDITIONAL ATTACHED TABS:',
      ...opts.attachedTabs.map((t) => `- [tabId=${t.id}] "${t.title}" (${t.url})`)
    );
  }

  const memBlock = formatMemoriesPrompt(opts.memories ?? []);
  if (memBlock) {
    lines.push('', memBlock);
  }

  if (opts.customInstructions?.trim()) {
    lines.push('', 'USER CUSTOM INSTRUCTIONS:', opts.customInstructions.trim());
  }

  return lines.join('\n');
}

export function formatToolStepLabel(toolName: string, args: Record<string, unknown>): string {
  switch (toolName) {
    case 'read_page':
      return 'Reading page elements';
    case 'get_page_text':
      return args.selector ? `Reading text (${String(args.selector)})` : 'Extracting page text';
    case 'take_screenshot':
      return args.annotate ? 'Capturing annotated screenshot' : 'Capturing screenshot';
    case 'get_selected_text':
      return 'Reading highlighted selection';
    case 'find_in_page':
      return `Finding "${String(args.query ?? '')}" in page`;
    case 'get_console_logs':
      return 'Checking console logs';
    case 'get_accessibility_tree':
      return 'Inspecting accessibility tree';
    case 'get_youtube_transcript':
      return 'Extracting YouTube transcript';
    case 'click_element':
      return args.ref
        ? `Clicking [${String(args.ref)}]`
        : args.selector
        ? `Clicking ${String(args.selector)}`
        : `Clicking (${String(args.x ?? '?')}, ${String(args.y ?? '?')})`;
    case 'type_text':
      return args.ref
        ? `Typing into [${String(args.ref)}]`
        : args.selector
        ? `Typing into ${String(args.selector)}`
        : 'Typing text';
    case 'press_key':
      return `Pressing ${String(args.key ?? 'key')}`;
    case 'select_option':
      return `Selecting option (${String(args.label ?? args.value ?? args.index ?? '')})`;
    case 'scroll_page':
      return args.ref
        ? `Scrolling [${String(args.ref)}] into view`
        : `Scrolling ${String(args.direction ?? 'down')}`;
    case 'hover_element':
      return args.ref ? `Hovering [${String(args.ref)}]` : 'Hovering element';
    case 'wait':
      return args.selector
        ? `Waiting for ${String(args.selector)}`
        : args.text
        ? `Waiting for "${String(args.text)}"`
        : `Waiting ${String(args.ms ?? 1000)}ms`;
    case 'navigate':
      return args.url ? `Navigating to ${String(args.url)}` : `Navigating ${String(args.action ?? '')}`;
    case 'list_tabs':
      return 'Listing open tabs';
    case 'open_tab':
      return `Opening tab ${String(args.url ?? '')}`;
    case 'switch_tab':
      return `Switching to tab #${String(args.tabId ?? '')}`;
    case 'close_tab':
      return `Closing tab #${String(args.tabId ?? '')}`;
    case 'group_tabs':
      return `Grouping tabs into "${String(args.title ?? 'Gemini')}"`;
    case 'evaluate_js':
      return 'Evaluating JavaScript in page';
    case 'request_human_help':
      return 'Requesting human assistance';
    default:
      return toolName;
  }
}
