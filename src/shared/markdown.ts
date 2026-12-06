import { Marked, Renderer } from 'marked';
import DOMPurify from 'dompurify';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createMarkdownParser(): Marked {
  const renderer = new Renderer();

  renderer.link = function ({ href, title, tokens }) {
    const label = this.parser.parseInline(tokens);
    const safeHref = href && /^https?:|^mailto:/i.test(href) ? escapeHtml(href) : '#';
    const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
    return `<a href="${safeHref}"${titleAttr} target="_blank" rel="noopener noreferrer">${label}</a>`;
  };

  renderer.code = ({ text, lang }) => {
    const language = (lang || 'text').trim().split(/\s+/)[0] || 'text';
    const escapedCode = escapeHtml(text);
    const encodedRaw = encodeURIComponent(text);
    return (
      `<div class="gemini-code-block">` +
      `<div class="gemini-code-header">` +
      `<span class="gemini-code-lang">${escapeHtml(language)}</span>` +
      `<button type="button" class="gemini-code-copy" data-code-copy="${encodedRaw}">Copy</button>` +
      `</div>` +
      `<pre><code class="language-${escapeHtml(language)}">${escapedCode}</code></pre>` +
      `</div>`
    );
  };

  return new Marked({
    gfm: true,
    breaks: true,
    renderer,
  });
}

const markdownParser = createMarkdownParser();

export function renderMarkdownToSafeHtml(markdown: string): string {
  if (!markdown) return '';
  const rawHtml = markdownParser.parse(markdown, { async: false });
  return DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    ADD_ATTR: ['target', 'rel', 'data-code-copy'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'style', 'form', 'input', 'textarea'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus'],
  });
}
