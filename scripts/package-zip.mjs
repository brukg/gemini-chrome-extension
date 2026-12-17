import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runBuild } from './build.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const RELEASE_DIR = path.join(ROOT, 'release');
const isCws = process.argv.includes('--cws');

await runBuild();

fs.mkdirSync(RELEASE_DIR, { recursive: true });
const outZip = path.join(
  RELEASE_DIR,
  isCws ? 'side-panel-agent-for-gemini-cws.zip' : 'side-panel-agent-for-gemini.zip'
);
if (fs.existsSync(outZip)) {
  fs.unlinkSync(outZip);
}

let sourceDir = DIST;
let tempStageDir = null;

if (isCws) {
  tempStageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gemini-cws-'));
  fs.cpSync(DIST, tempStageDir, { recursive: true });
  const manifestPath = path.join(tempStageDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  delete manifest.key;
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  sourceDir = tempStageDir;
}

try {
  try {
    execFileSync('zip', ['-r', '-q', outZip, '.'], { cwd: sourceDir, stdio: 'inherit' });
  } catch {
    execFileSync(
      'python3',
      [
        '-c',
        `import os, sys, zipfile
src_dir, out_zip = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out_zip, 'w', zipfile.ZIP_DEFLATED) as zf:
    for root, _, files in os.walk(src_dir):
        for name in files:
            full = os.path.join(root, name)
            zf.write(full, os.path.relpath(full, src_dir))`,
        sourceDir,
        outZip,
      ],
      { stdio: 'inherit' }
    );
  }
} finally {
  if (tempStageDir) {
    fs.rmSync(tempStageDir, { recursive: true, force: true });
  }
}

console.log(`Packaged extension archive: ${outZip}`);
