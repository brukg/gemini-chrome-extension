import { describe, expect, it } from 'vitest';
import {
  formatSecondsToTimestamp,
  isYouTubeWatchUrl,
  parseTimestampToSeconds,
  parseYouTubeTranscriptJson3,
  parseYouTubeTranscriptXml,
} from '../../src/shared/youtube';

describe('youtube helpers', () => {
  it('detects YouTube watch and shorts URLs', () => {
    expect(isYouTubeWatchUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(true);
    expect(isYouTubeWatchUrl('https://youtu.be/dQw4w9WgXcQ')).toBe(true);
    expect(isYouTubeWatchUrl('https://www.youtube.com/shorts/abc123')).toBe(true);
    expect(isYouTubeWatchUrl('https://www.youtube.com/')).toBe(false);
    expect(isYouTubeWatchUrl('https://example.com/watch?v=1')).toBe(false);
  });

  it('parses and formats timestamps cleanly', () => {
    expect(formatSecondsToTimestamp(65)).toBe('1:05');
    expect(formatSecondsToTimestamp(3665)).toBe('1:01:05');
    expect(parseTimestampToSeconds('01:05')).toBe(65);
    expect(parseTimestampToSeconds('1:05')).toBe(65);
    expect(parseTimestampToSeconds('[1:01:05]')).toBe(3665);
    expect(parseTimestampToSeconds('invalid')).toBeNull();
  });

  it('parses YouTube XML and JSON3 caption tracks', () => {
    const xml = `<transcript><text start="12.4" dur="3.1">Hello &amp; welcome</text><text start="75.0" dur="2.0">Let&apos;s begin</text></transcript>`;
    const parsedXml = parseYouTubeTranscriptXml(xml);
    expect(parsedXml).toContain('[0:12] Hello & welcome');
    expect(parsedXml).toContain("[1:15] Let's begin");

    const json3 = {
      events: [
        { tStartMs: 5000, segs: [{ utf8: 'First ' }, { utf8: 'line' }] },
        { tStartMs: 125000, segs: [{ utf8: 'Second line' }] },
      ],
    };
    const parsedJson = parseYouTubeTranscriptJson3(json3);
    expect(parsedJson).toContain('[0:05] First line');
    expect(parsedJson).toContain('[2:05] Second line');
  });
});
