import { describe, expect, it } from 'vitest';
import { renderMarkdownToSafeHtml } from '../../src/shared/markdown';

describe('markdown sanitization', () => {
  it('renders headings, external links safely, and code blocks with copy button', () => {
    const html = renderMarkdownToSafeHtml(
      '## Summary\n\nVisit [Docs](https://ai.google.dev) for info.\n\n```ts\nconst x = 1;\n```'
    );
    expect(html).toContain('<h2>Summary</h2>');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('data-code-copy=');
    expect(html).toContain('const x = 1;');
  });

  it('strips dangerous scripts, event handlers, and javascript: URIs', () => {
    const dirty =
      '<script>alert(1)</script><img src="x" onerror="alert(2)" /><a href="javascript:alert(3)">bad</a>';
    const clean = renderMarkdownToSafeHtml(dirty);
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onerror');
    expect(clean).not.toContain('javascript:');
  });
});
