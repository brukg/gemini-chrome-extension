import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as viteBuild } from 'vite';
import * as esbuild from 'esbuild';
import { ensureIcons } from './generate-icons.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PUBLIC_DIR = path.join(ROOT, 'public');

const REQUIRED_OUTPUTS = [
  'manifest.json',
  'background.js',
  'content.js',
  'gemini-web-bridge.js',
  'sidepanel.html',
  'options.html',
  'icons/icon-16.png',
  'icons/icon-32.png',
  'icons/icon-48.png',
  'icons/icon-128.png',
];

function cleanDist() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });
}

function copyPublicAssets() {
  const manifestSrc = path.join(PUBLIC_DIR, 'manifest.json');
  fs.copyFileSync(manifestSrc, path.join(DIST, 'manifest.json'));

  const iconsSrcDir = path.join(PUBLIC_DIR, 'icons');
  const iconsDistDir = path.join(DIST, 'icons');
  fs.mkdirSync(iconsDistDir, { recursive: true });
  for (const file of fs.readdirSync(iconsSrcDir)) {
    if (file.endsWith('.png')) {
      fs.copyFileSync(path.join(iconsSrcDir, file), path.join(iconsDistDir, file));
    }
  }
}

async function bundleExtensionScripts() {
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'src', 'background', 'index.ts')],
    outfile: path.join(DIST, 'background.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'chrome120',
    sourcemap: false,
    minify: false,
  });

  // Content scripts injected into host pages must be classic IIFE scripts with zero ES module syntax.
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'src', 'content', 'index.ts')],
    outfile: path.join(DIST, 'content.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'chrome120',
    sourcemap: false,
    minify: false,
  });

  await esbuild.build({
    entryPoints: [path.join(ROOT, 'src', 'content', 'gemini-web-bridge.ts')],
    outfile: path.join(DIST, 'gemini-web-bridge.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'chrome120',
    sourcemap: false,
    minify: false,
  });
}

function verifyBuildOutputs() {
  for (const rel of REQUIRED_OUTPUTS) {
    const full = path.join(DIST, rel);
    if (!fs.existsSync(full)) {
      throw new Error(`Missing required build output: ${full}`);
    }
  }
}

export async function runBuild() {
  ensureIcons();
  cleanDist();
  await viteBuild({ configFile: path.join(ROOT, 'vite.config.ts') });
  await bundleExtensionScripts();
  copyPublicAssets();
  verifyBuildOutputs();
  console.log('Built Gemini in Chrome extension to dist/');
}

const isWatch = process.argv.includes('--watch');

if (isWatch) {
  await runBuild();
  console.log('Watching src/ and public/ for changes...');
  let timer = null;
  const trigger = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        await runBuild();
      } catch (err) {
        console.error('Rebuild failed:', err);
      }
    }, 150);
  };
  fs.watch(path.join(ROOT, 'src'), { recursive: true }, trigger);
  fs.watch(PUBLIC_DIR, { recursive: true }, trigger);
} else {
  await runBuild();
}
