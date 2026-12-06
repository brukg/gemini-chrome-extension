export function isYouTubeWatchUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host === 'youtu.be') return parsed.pathname.length > 1;
    if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
      return parsed.pathname === '/watch' || parsed.pathname.startsWith('/shorts/');
    }
    return false;
  } catch {
    return false;
  }
}

export function formatSecondsToTimestamp(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(mins)}:${pad(secs)}`;
  }
  return `${mins}:${pad(secs)}`;
}

export function parseTimestampToSeconds(ts: string): number | null {
  const clean = ts.trim().replace(/^\[|\]$/g, '');
  const parts = clean.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return null;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseYouTubeTranscriptXml(xml: string): string {
  if (!xml) return '';
  const lines: string[] = [];
  const regex = /<text\b[^>]*\bstart="([\d.]+)"[^>]*>([\s\S]*?)<\/text>/gi;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(xml)) !== null) {
    const startSec = Number(match[1]);
    const text = decodeXmlEntities(match[2].replace(/<[^>]+>/g, ' '));
    if (!text) continue;
    lines.push(`[${formatSecondsToTimestamp(startSec)}] ${text}`);
  }

  return lines.join('\n');
}

export function parseYouTubeTranscriptJson3(json: unknown): string {
  if (!json || typeof json !== 'object') return '';
  const events = (json as { events?: Array<{ tStartMs?: number; segs?: Array<{ utf8?: string }> }> })
    .events;
  if (!Array.isArray(events)) return '';

  const lines: string[] = [];
  for (const ev of events) {
    if (!Array.isArray(ev.segs)) continue;
    const text = ev.segs
      .map((s) => s.utf8 || '')
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;
    const startSec = (ev.tStartMs ?? 0) / 1000;
    lines.push(`[${formatSecondsToTimestamp(startSec)}] ${text}`);
  }

  return lines.join('\n');
}
