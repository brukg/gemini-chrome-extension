import type { ConsoleLogEntry } from '../shared/types';

const MAX_LOGS = 50;
const logs: ConsoleLogEntry[] = [];
let installed = false;

function formatArg(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

function pushLog(entry: ConsoleLogEntry): void {
  logs.push(entry);
  if (logs.length > MAX_LOGS) {
    logs.splice(0, logs.length - MAX_LOGS);
  }
}

export function installConsoleCapture(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  const origWarn = console.warn.bind(console);
  const origError = console.error.bind(console);

  console.warn = (...args: unknown[]) => {
    pushLog({
      level: 'warn',
      source: 'content',
      text: args.map(formatArg).join(' ').slice(0, 600),
      timestamp: Date.now(),
      url: location.href,
    });
    origWarn(...args);
  };

  console.error = (...args: unknown[]) => {
    pushLog({
      level: 'error',
      source: 'content',
      text: args.map(formatArg).join(' ').slice(0, 600),
      timestamp: Date.now(),
      url: location.href,
    });
    origError(...args);
  };

  window.addEventListener('error', (event) => {
    pushLog({
      level: 'error',
      source: 'content',
      text: `${event.message || 'Uncaught error'} (${event.filename || 'inline'}:${event.lineno})`,
      timestamp: Date.now(),
      url: location.href,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    pushLog({
      level: 'error',
      source: 'content',
      text: `Unhandled Promise Rejection: ${formatArg(event.reason)}`.slice(0, 600),
      timestamp: Date.now(),
      url: location.href,
    });
  });
}

export function getCapturedConsoleLogs(levelFilter?: string): ConsoleLogEntry[] {
  if (!levelFilter || levelFilter === 'all') {
    return [...logs];
  }
  return logs.filter((entry) => entry.level === levelFilter);
}
