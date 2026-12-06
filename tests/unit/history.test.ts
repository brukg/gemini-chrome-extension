import { describe, expect, it } from 'vitest';
import {
  appendModelTurn,
  appendToolResultsTurn,
  appendUserTurn,
  pruneOldInlineImages,
} from '../../src/gemini/history';
import type { GeminiContent } from '../../src/shared/types';

describe('history', () => {
  it('preserves thoughtSignature and functionCall parts verbatim', () => {
    let contents: GeminiContent[] = [];
    contents = appendUserTurn(contents, [{ text: 'Inspect page' }]);
    contents = appendModelTurn(contents, [
      { thought: true, text: 'Need to read page' },
      {
        functionCall: { id: 'fc_1', name: 'read_page', args: {} },
        thoughtSignature: 'OPAQUE_SIGNATURE_TOKEN_XYZ',
      },
    ]);
    contents = appendToolResultsTurn(contents, [
      {
        id: 'fc_1',
        name: 'read_page',
        response: { ok: true, tree: '[e1] button "Submit"' },
      },
    ]);

    expect(contents).toHaveLength(3);
    expect(contents[1].parts[1].thoughtSignature).toBe('OPAQUE_SIGNATURE_TOKEN_XYZ');
    expect(contents[1].parts[1].functionCall?.id).toBe('fc_1');
    expect(contents[2].parts[0].functionResponse).toEqual({
      id: 'fc_1',
      name: 'read_page',
      response: { ok: true, tree: '[e1] button "Submit"' },
    });
  });

  it('prunes old inline images beyond keepLastN without mutating original or signatures', () => {
    let contents: GeminiContent[] = [];
    contents = appendUserTurn(contents, [
      { text: 'shot 1' },
      { inlineData: { mimeType: 'image/jpeg', data: 'IMG_1' } },
    ]);
    contents = appendModelTurn(contents, [
      {
        functionCall: { id: 'fc_2', name: 'take_screenshot', args: {} },
        thoughtSignature: 'KEEP_ME',
      },
    ]);
    contents = appendToolResultsTurn(contents, [
      {
        id: 'fc_2',
        name: 'take_screenshot',
        response: { ok: true },
        inlineImages: [{ mimeType: 'image/jpeg', data: 'IMG_2' }],
      },
    ]);
    contents = appendToolResultsTurn(contents, [
      {
        id: 'fc_3',
        name: 'take_screenshot',
        response: { ok: true },
        inlineImages: [{ mimeType: 'image/jpeg', data: 'IMG_3' }],
      },
    ]);

    const pruned = pruneOldInlineImages(contents, 2);

    // Original remains unmutated
    expect(contents[0].parts[1].inlineData?.data).toBe('IMG_1');
    // Oldest image in pruned copy is replaced with text placeholder
    expect(pruned[0].parts[1].inlineData).toBeUndefined();
    expect(pruned[0].parts[1].text).toContain('omitted');
    // Last 2 images remain intact
    expect(pruned[2].parts[1].inlineData?.data).toBe('IMG_2');
    expect(pruned[3].parts[1].inlineData?.data).toBe('IMG_3');
    // thoughtSignature remains intact
    expect(pruned[1].parts[0].thoughtSignature).toBe('KEEP_ME');
  });
});
