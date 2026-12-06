import { describe, expect, it } from 'vitest';
import {
  extractGeneratedImages,
  findModelMenuItems,
  findToolMenuOption,
  getCurrentWebModelName,
  matchModelOption,
} from '../../src/content/gemini-web-dom';

describe('gemini-web-dom helpers', () => {
  it('reads current bard-mode-switcher model and matches menu items', () => {
    document.body.innerHTML = `
      <bard-mode-switcher>
        <button aria-label="Select model">Fast keyboard_arrow_down</button>
      </bard-mode-switcher>
      <div class="cdk-overlay-pane">
        <button role="menuitemradio" aria-checked="true">
          <span>Fast</span>
          <span>Answers quickly</span>
        </button>
        <button role="menuitemradio" aria-checked="false">
          <span>Thinking</span>
          <span>Solves complex problems</span>
        </button>
        <button role="menuitemradio" aria-checked="false">
          <span>Pro</span>
          <span>Advanced math and code</span>
        </button>
      </div>
    `;

    expect(getCurrentWebModelName(document)).toBe('Fast');
    const items = findModelMenuItems(document);
    expect(items.map((i) => i.name)).toEqual(['Fast', 'Thinking', 'Pro']);
    expect(items[0].active).toBe(true);

    const matched = matchModelOption(items, 'thinking');
    expect(matched?.name).toBe('Thinking');
  });

  it('finds Gemini Web tool menu options and extracts generated images', () => {
    document.body.innerHTML = `
      <div class="cdk-overlay-pane">
        <button role="menuitem">Deep Research</button>
        <button role="menuitem">Canvas</button>
        <button role="menuitem">Create image</button>
      </div>
      <model-response>
        <img src="https://example.com/avatar.png" alt="User avatar" width="24" height="24" />
        <img src="https://example.com/generated-art.png" alt="Futuristic city skyline" width="512" height="512" />
      </model-response>
    `;

    expect(findToolMenuOption(document, 'canvas')?.textContent).toBe('Canvas');
    expect(findToolMenuOption(document, 'deep_research')?.textContent).toBe('Deep Research');
    expect(findToolMenuOption(document, 'create_image')?.textContent).toBe('Create image');

    const respEl = document.querySelector('model-response')!;
    const images = extractGeneratedImages(respEl);
    expect(images).toEqual([
      { url: 'https://example.com/generated-art.png', alt: 'Futuristic city skyline' },
    ]);
  });
});
