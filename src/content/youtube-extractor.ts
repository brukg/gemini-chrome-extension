import {
  formatSecondsToTimestamp,
  isYouTubeWatchUrl,
  parseYouTubeTranscriptJson3,
  parseYouTubeTranscriptXml,
} from '../shared/youtube';

interface CaptionTrack {
  baseUrl?: string;
  languageCode?: string;
  kind?: string;
}

function findCaptionTracksInScripts(): CaptionTrack[] {
  const scripts = Array.from(document.querySelectorAll('script'));
  for (const script of scripts) {
    const content = script.textContent || '';
    const idx = content.indexOf('"captionTracks":');
    if (idx === -1) continue;

    const arrayStart = content.indexOf('[', idx);
    if (arrayStart === -1) continue;

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = arrayStart; i < content.length; i++) {
      const ch = content[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;
      if (ch === '[') depth++;
      else if (ch === ']') {
        depth--;
        if (depth === 0) {
          try {
            const parsed = JSON.parse(content.slice(arrayStart, i + 1)) as CaptionTrack[];
            if (Array.isArray(parsed)) return parsed;
          } catch {
            // Try next script tag
          }
          break;
        }
      }
    }
  }
  return [];
}

function readRenderedTranscriptSegments(): string {
  const segments = Array.from(document.querySelectorAll('ytd-transcript-segment-renderer'));
  if (segments.length === 0) return '';

  const lines: string[] = [];
  for (const seg of segments) {
    const time = seg.querySelector('.segment-timestamp')?.textContent?.trim() || '0:00';
    const text = seg.querySelector('.segment-text')?.textContent?.replace(/\s+/g, ' ').trim() || '';
    if (text) lines.push(`[${time}] ${text}`);
  }
  return lines.join('\n');
}

export async function extractYouTubeTranscript(): Promise<{
  isYouTube: boolean;
  title: string;
  channel: string;
  url: string;
  transcript: string;
  source: 'captions' | 'dom' | 'description';
}> {
  const url = location.href;
  const title =
    document.querySelector('h1.ytd-watch-metadata yt-formatted-string, h1.ytd-watch-metadata')?.textContent?.trim() ||
    document.title.replace(/ - YouTube$/, '').trim();
  const channel =
    document.querySelector('ytd-channel-name a, #channel-name a')?.textContent?.trim() || '';

  if (!isYouTubeWatchUrl(url)) {
    throw new Error('The active tab is not a YouTube video page.');
  }

  const domTranscript = readRenderedTranscriptSegments();
  if (domTranscript) {
    return { isYouTube: true, title, channel, url, transcript: domTranscript, source: 'dom' };
  }

  const tracks = findCaptionTracksInScripts();
  const preferred =
    tracks.find((t) => t.languageCode?.startsWith('en') && t.kind !== 'asr') ??
    tracks.find((t) => t.languageCode?.startsWith('en')) ??
    tracks[0];

  if (preferred?.baseUrl) {
    try {
      const jsonUrl = `${preferred.baseUrl}&fmt=json3`;
      const res = await fetch(jsonUrl);
      if (res.ok) {
        const json = await res.json();
        const parsed = parseYouTubeTranscriptJson3(json);
        if (parsed) {
          return { isYouTube: true, title, channel, url, transcript: parsed, source: 'captions' };
        }
      }
    } catch {
      // Fallback to XML timedtext
    }

    try {
      const res = await fetch(preferred.baseUrl);
      if (res.ok) {
        const xml = await res.text();
        const parsed = parseYouTubeTranscriptXml(xml);
        if (parsed) {
          return { isYouTube: true, title, channel, url, transcript: parsed, source: 'captions' };
        }
      }
    } catch {
      // Fall through to description fallback
    }
  }

  const video = document.querySelector<HTMLVideoElement>('video');
  const durationLabel = video?.duration ? ` (Duration ${formatSecondsToTimestamp(video.duration)})` : '';
  const description =
    document
      .querySelector('#description-inner, ytd-text-inline-expander')
      ?.textContent?.replace(/\s+/g, ' ')
      .trim() || '';

  return {
    isYouTube: true,
    title,
    channel,
    url,
    transcript: `Title: ${title}${durationLabel}\nChannel: ${channel}\n\nNo captions track was directly accessible; page description:\n${description.slice(0, 6000)}`,
    source: 'description',
  };
}

export function seekYouTubeVideo(seconds: number): { seeked: boolean; currentTime: number } {
  const video = document.querySelector<HTMLVideoElement>('video');
  if (!video) {
    throw new Error('No video player found on the page.');
  }
  const target = Math.max(0, Number(seconds) || 0);
  video.currentTime = target;
  void video.play().catch(() => {});
  return { seeked: true, currentTime: video.currentTime };
}
