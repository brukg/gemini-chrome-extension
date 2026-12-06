import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runBuild } from './build.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const RELEASE_DIR = path.join(ROOT, 'release');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
await runBuild();

fs.mkdirSync(RELEASE_DIR, { recursive: true });
const outZip = path.join(RELEASE_DIR, `side-panel-agent-for-gemini-v${pkg.version}.zip`);
if (fs.existsSync(outZip)) {
  fs.unlinkSync(outZip);
}

try {
  execFileSync('zip', ['-r', '-q', outZip, '.'], { cwd: DIST, stdio: 'inherit' });
} catch {
  execFileSync(
    'python3',
    [
      '-c',
      `import os, sys, zipfile
dist_dir, out_zip = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out_zip, 'w', zipfile.ZIP_DEFLATED) as zf:
    for root, _, files in os.walk(dist_dir):
        for name in files:
            full = os.path.join(root, name)
            zf.write(full, os.path.relpath(full, dist_dir))`,
      DIST,
      outZip,
    ],
    { stdio: 'inherit' }
  );
}

console.log(`Packaged extension archive: ${outZip}`);
