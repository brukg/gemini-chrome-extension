import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..', '..');

describe('Chrome Web Store manifest compliance', () => {
  it('uses MV3, keeps description <= 132 chars, and puts debugger in optional_permissions', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'public', 'manifest.json'), 'utf8')
    ) as {
      manifest_version: number;
      name: string;
      key?: string;
      description: string;
      permissions: string[];
      optional_permissions?: string[];
    };

    expect(manifest.manifest_version).toBe(3);
    expect(manifest.name).toBe('Side Panel Agent for Gemini');
    expect(typeof manifest.key).toBe('string');
    expect((manifest.key ?? '').length).toBeGreaterThan(100);
    expect(manifest.description.length).toBeLessThanOrEqual(132);
    expect(manifest.permissions).not.toContain('debugger');
    expect(manifest.optional_permissions).toContain('debugger');
  });
});
