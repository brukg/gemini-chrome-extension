import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const OUT_DIR = path.join(ROOT, 'store-assets');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/** Convert an opaque RGBA/RGB PNG buffer into a 24-bit RGB PNG (color type 2, no alpha channel). */
function convertPngTo24BitRgb(pngBuffer) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(pngBuffer.subarray(0, 8).equals(sig), 'Invalid PNG signature');

  let width = 0;
  let height = 0;
  let colorType = 0;
  const idatChunks = [];

  let offset = 8;
  while (offset < pngBuffer.length) {
    const len = pngBuffer.readUInt32BE(offset);
    const type = pngBuffer.subarray(offset + 4, offset + 8).toString('ascii');
    const data = pngBuffer.subarray(offset + 8, offset + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + len;
  }

  if (colorType === 2) {
    return pngBuffer;
  }
  assert.equal(colorType, 6, `Expected RGBA (6) or RGB (2), got ${colorType}`);

  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const bpp = 4;
  const inStride = width * bpp;
  const unfilt = Buffer.alloc(height * inStride);

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (inStride + 1)];
    const srcRow = y * (inStride + 1) + 1;
    const dstRow = y * inStride;
    for (let x = 0; x < inStride; x++) {
      const val = raw[srcRow + x];
      const left = x >= bpp ? unfilt[dstRow + x - bpp] : 0;
      const up = y > 0 ? unfilt[dstRow - inStride + x] : 0;
      const upLeft = y > 0 && x >= bpp ? unfilt[dstRow - inStride + x - bpp] : 0;
      let recon = val;
      if (filter === 1) recon = (val + left) & 0xff;
      else if (filter === 2) recon = (val + up) & 0xff;
      else if (filter === 3) recon = (val + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paeth(left, up, upLeft)) & 0xff;
      unfilt[dstRow + x] = recon;
    }
  }

  const outStride = width * 3 + 1;
  const rgbRaw = Buffer.alloc(height * outStride);
  for (let y = 0; y < height; y++) {
    rgbRaw[y * outStride] = 0; // None filter
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 4;
      const d = y * outStride + 1 + x * 3;
      rgbRaw[d] = unfilt[s];
      rgbRaw[d + 1] = unfilt[s + 1];
      rgbRaw[d + 2] = unfilt[s + 2];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB without alpha
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', zlib.deflateSync(rgbRaw, { level: 9 })),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function resolveChromeExecutable() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  try {
    const pw = chromium.executablePath();
    if (pw && fs.existsSync(pw)) return pw;
  } catch {
    // scan ms-playwright
  }
  const msDir = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(msDir)) {
    const dirs = fs
      .readdirSync(msDir)
      .filter((n) => n.startsWith('chromium-'))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const d of dirs) {
      for (const arch of ['chrome-linux64', 'chrome-linux']) {
        const cand = path.join(msDir, d, arch, 'chrome');
        if (fs.existsSync(cand)) return cand;
      }
    }
  }
  for (const p of ['/usr/bin/google-chrome', '/usr/bin/chromium']) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Could not locate Chrome/Chromium executable.');
}

function startShowcaseServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/fixture') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html>
  <head><title>Q4 Product Roadmap — Workspace</title></head>
  <body style="margin:0;font-family:Inter,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;padding:36px;">
    <div style="max-width:680px;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;box-shadow:0 4px 24px rgba(15,23,42,.05);">
      <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:#dbeafe;color:#1d4ed8;font-size:12px;font-weight:600;">Q4 Launch Tracker</span>
      <h1 style="margin:12px 0 8px;font-size:24px;">Customer Onboarding Portal</h1>
      <p style="color:#475569;font-size:14px;line-height:1.6;">Quarterly revenue reached $4.2M with 99.95% uptime across three global regions.</p>
      <div style="display:grid;gap:12px;margin-top:20px;">
        <label style="font-size:12px;font-weight:600;color:#334155;">Full Name</label>
        <input id="full-name" type="text" placeholder="Enter customer name" style="padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px;" />
        <label style="font-size:12px;font-weight:600;color:#334155;">Subscription Tier</label>
        <select id="tier" style="padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px;background:#fff;">
          <option value="starter">Starter</option>
          <option value="enterprise">Enterprise</option>
        </select>
        <button id="apply-btn" type="button" style="padding:11px 16px;border:0;border-radius:10px;background:#2563eb;color:#fff;font-weight:600;font-size:14px;">Apply Changes</button>
      </div>
      <div id="status-result" style="margin-top:16px;padding:10px 12px;border-radius:8px;background:#f1f5f9;font-size:13px;font-weight:600;">Pending</div>
    </div>
    <script>
      document.getElementById('apply-btn').addEventListener('click', () => {
        const name = document.getElementById('full-name').value;
        const tier = document.getElementById('tier').value;
        document.getElementById('status-result').textContent = 'Applied for ' + name + ' (' + tier + ')';
      });
    </script>
  </body>
</html>`);
      return;
    }

    if (url.pathname === '/gemini-web') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html>
  <head><title>Gemini</title></head>
  <body>
    <button type="button" aria-label="New chat">New chat</button>
    <bard-mode-switcher><button type="button" id="mode-btn">Fast</button></bard-mode-switcher>
    <div class="cdk-overlay-pane" id="model-menu" style="display:none">
      <button role="menuitemradio" aria-checked="true" data-model="Fast">Fast<span>Answers quickly</span></button>
      <button role="menuitemradio" aria-checked="false" data-model="Thinking">Thinking<span>Complex reasoning</span></button>
      <button role="menuitemradio" aria-checked="false" data-model="Pro">Pro<span>Advanced code & analysis</span></button>
    </div>
    <main id="chat-feed"></main>
    <rich-textarea><div class="ql-editor" contenteditable="true"></div></rich-textarea>
    <button type="button" class="send-button">Send</button>
    <script>
      const feed = document.getElementById('chat-feed');
      const editor = document.querySelector('.ql-editor');
      const sendBtn = document.querySelector('.send-button');
      const modeBtn = document.getElementById('mode-btn');
      const menu = document.getElementById('model-menu');
      let cachedApplyRef = 'e3';

      modeBtn.addEventListener('click', () => menu.style.display = 'block');
      menu.querySelectorAll('[role="menuitemradio"]').forEach((opt) => {
        opt.addEventListener('click', () => {
          modeBtn.textContent = opt.getAttribute('data-model');
          menu.style.display = 'none';
        });
      });

      function reply(html) {
        const mr = document.createElement('model-response');
        mr.innerHTML = '<message-content>' + html + '</message-content>';
        feed.appendChild(mr);
      }
      function findRef(tree, needle) {
        for (const l of tree.split('\\n')) {
          if (l.toLowerCase().includes(needle.toLowerCase())) {
            const m = /^\\[(e\\d+)\\]/.exec(l.trim());
            if (m) return m[1];
          }
        }
        return null;
      }

      sendBtn.addEventListener('click', () => {
        const p = editor.textContent || '';
        editor.textContent = '';
        if (p.includes('Build a quick launch card')) {
          reply('<p>Here is an interactive launch card you can preview in Canvas:</p><pre><code class="language-html">&lt;div style="padding:20px;font-family:sans-serif"&gt;&lt;h2&gt;Q4 Launch&lt;/h2&gt;&lt;p&gt;$4.2M ARR · 99.95% Uptime&lt;/p&gt;&lt;/div&gt;</code></pre>');
          return;
        }
        if (p.includes('Fill Full Name') && !p.includes('[Tool Result:')) {
          reply('<pre><code class="language-gemini_tool">{"name": "read_page", "args": {}}</code></pre>');
          return;
        }
        if (p.includes('[Tool Result: read_page]')) {
          const m = p.match(/\\[Tool Result: read_page\\]\\s*\`\`\`json\\s*([\\s\\S]*?)\`\`\`/);
          const tree = m ? JSON.parse(m[1]).tree || '' : '';
          const nameRef = findRef(tree, 'Full Name') || 'e1';
          cachedApplyRef = findRef(tree, 'Apply Changes') || 'e3';
          reply('<pre><code class="language-gemini_tool">' + JSON.stringify({ name: 'type_text', args: { ref: nameRef, text: 'Alice' } }) + '</code></pre>');
          return;
        }
        if (p.includes('[Tool Result: type_text]')) {
          reply('<pre><code class="language-gemini_tool">' + JSON.stringify({ name: 'click_element', args: { ref: cachedApplyRef } }) + '</code></pre>');
          return;
        }
        reply('<p>Done! Updated customer record.</p>');
      });
    </script>
  </body>
</html>`);
      return;
    }

    res.writeHead(404);
    res.end();
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function composeMarketingFrame(browser, { title, subtitle, leftImgB64, rightImgB64, outPath }) {
  const page = await browser.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  const html = `<!doctype html>
  <html>
    <body style="margin:0;width:1280px;height:800px;background:linear-gradient(135deg,#eef2ff 0%,#f8fafc 45%,#f3e8ff 100%);font-family:Inter,-apple-system,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:28px 36px;box-sizing:border-box;">
      <div style="text-align:center;margin-bottom:18px;">
        <div style="font-size:28px;font-weight:800;color:#0f172a;letter-spacing:-0.02em;">${title}</div>
        <div style="font-size:15px;color:#475569;margin-top:4px;">${subtitle}</div>
      </div>
      <div style="width:1180px;height:660px;background:#ffffff;border-radius:18px;border:1px solid #cbd5e1;box-shadow:0 24px 60px rgba(15,23,42,0.14);overflow:hidden;display:flex;flex-direction:column;">
        <div style="height:36px;background:#f1f5f9;border-bottom:1px solid #e2e8f0;display:flex;align-items:center;padding:0 14px;gap:8px;">
          <span style="width:11px;height:11px;border-radius:99px;background:#f87171;"></span>
          <span style="width:11px;height:11px;border-radius:99px;background:#fbbf24;"></span>
          <span style="width:11px;height:11px;border-radius:99px;background:#34d399;"></span>
          <div style="margin-left:16px;flex:1;max-width:520px;height:22px;background:#ffffff;border:1px solid #e2e8f0;border-radius:999px;display:flex;align-items:center;padding:0 12px;font-size:11px;color:#64748b;">
            https://portal.example.com/onboarding
          </div>
          <div style="margin-left:auto;font-size:11px;font-weight:700;color:#4f46e5;">Side Panel Agent for Gemini</div>
        </div>
        <div style="flex:1;display:flex;min-height:0;">
          <div style="flex:1;border-right:1px solid #e2e8f0;overflow:hidden;background:#f8fafc;">
            <img src="data:image/png;base64,${leftImgB64}" style="width:100%;height:100%;object-fit:cover;object-position:top left;" />
          </div>
          <div style="width:390px;shrink:0;overflow:hidden;background:#ffffff;">
            <img src="data:image/png;base64,${rightImgB64}" style="width:100%;height:100%;object-fit:contain;object-position:top;" />
          </div>
        </div>
      </div>
    </body>
  </html>`;
  await page.setContent(html);
  const rawPng = await page.screenshot({ type: 'png' });
  fs.writeFileSync(outPath, convertPngTo24BitRgb(rawPng));
  await page.close();
}

async function generatePromoTile(browser, iconB64, outPath) {
  const page = await browser.newPage();
  await page.setViewportSize({ width: 440, height: 280 });
  const html = `<!doctype html>
  <html>
    <body style="margin:0;width:440px;height:280px;background:linear-gradient(135deg,#1e3a8a 0%,#4f46e5 52%,#9333ea 100%);font-family:Inter,-apple-system,sans-serif;color:#ffffff;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;padding:28px;box-sizing:border-box;">
      <img src="data:image/png;base64,${iconB64}" style="width:68px;height:68px;border-radius:16px;box-shadow:0 12px 28px rgba(0,0,0,0.28);margin-bottom:14px;" />
      <div style="font-size:23px;font-weight:800;letter-spacing:-0.02em;line-height:1.2;">Side Panel Agent for Gemini</div>
      <div style="font-size:13px;color:rgba(255,255,255,0.9);margin-top:8px;max-width:340px;line-height:1.45;">
        Chat, read pages, switch models, and automate any Chrome tab — no API key required.
      </div>
      <div style="margin-top:14px;display:flex;gap:8px;font-size:11px;font-weight:600;">
        <span style="padding:4px 10px;border-radius:999px;background:rgba(255,255,255,0.18);">Fast / Thinking / Pro</span>
        <span style="padding:4px 10px;border-radius:999px;background:rgba(255,255,255,0.18);">23 Browser Tools</span>
      </div>
    </body>
  </html>`;
  await page.setContent(html);
  const rawPng = await page.screenshot({ type: 'png' });
  fs.writeFileSync(outPath, convertPngTo24BitRgb(rawPng));
  await page.close();
}

function assert24BitRgbPng(filePath, expectedW, expectedH) {
  const buf = fs.readFileSync(filePath);
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  const colorType = buf[25];
  assert.equal(w, expectedW, `${filePath} width`);
  assert.equal(h, expectedH, `${filePath} height`);
  assert.equal(colorType, 2, `${filePath} must be 24-bit RGB (colorType=2), got ${colorType}`);
}

async function run() {
  if (!fs.existsSync(DIST)) {
    throw new Error('dist/ not found. Run npm run build first.');
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const { server, port } = await startShowcaseServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gemini-store-assets-'));
  let context = null;

  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      executablePath: resolveChromeExecutable(),
      headless: false,
      args: [
        `--disable-extensions-except=${DIST}`,
        `--load-extension=${DIST}`,
        '--window-size=1400,1000',
        '--no-sandbox',
        '--disable-dev-shm-usage',
      ],
    });

    const sw = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
    const extensionId = new URL(sw.url()).host;

    const webPage = await context.newPage();
    await webPage.setViewportSize({ width: 790, height: 624 });
    await webPage.goto(`${baseUrl}/fixture`, { waitUntil: 'domcontentloaded' });
    const webLeftB64 = (await webPage.screenshot()).toString('base64');

    const panel = await context.newPage();
    await panel.setViewportSize({ width: 390, height: 624 });
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`, { waitUntil: 'domcontentloaded' });
    await panel.waitForSelector('[data-testid="model-switcher-btn"]');

    // Configure local /gemini-web mock for captures
    await panel.click('[data-testid="model-switcher-btn"]');
    await panel.click('button:has-text("API Key")');
    await panel.click('[data-testid="provider-web-btn"]');
    await panel.fill('input[type="url"]', `${baseUrl}/gemini-web`);
    await panel.locator('input[type="url"]').blur();
    await panel.click('button[title="Back to chat"]');

    // Capture 1: + Menu & Model Switcher
    await panel.click('[data-testid="model-switcher-btn"]');
    await panel.click('[data-testid="refresh-web-models-btn"]');
    await panel.waitForSelector('[data-testid="web-model-opt-thinking"]');
    await panel.click('[data-testid="web-model-opt-thinking"]');
    await panel.click('[data-testid="plus-menu-btn"]');
    await panel.waitForSelector('[data-testid="plus-menu-popover"]');
    const panelPlusB64 = (await panel.screenshot()).toString('base64');
    await panel.click('[data-testid="plus-tool-canvas"]');

    // Capture 2: Canvas + Attachments + Code Block
    await panel.click('[data-testid="plus-menu-btn"]');
    await panel.click('[data-testid="plus-attach-page"]');
    await panel.waitForFunction(() => document.body.innerText.includes('Q4 Product Roadmap'));
    await panel.fill('textarea', 'Build a quick launch card from this page');
    await panel.click('[data-testid="send-btn"]');
    await panel.waitForFunction(() => document.body.innerText.includes('Preview in Canvas'));
    await panel.waitForSelector('[data-testid="send-btn"]');
    const panelCanvasB64 = (await panel.screenshot()).toString('base64');

    // Capture 3: Agent Mode + Approval Banner
    await panel.click('button[aria-label="New Chat"]');
    await panel.click('button:has-text("Agent")');
    await panel.fill('textarea', 'Fill Full Name with Alice and apply');
    await panel.click('[data-testid="send-btn"]');
    await panel.waitForSelector('[data-testid="approval-banner"]');
    const panelApprovalB64 = (await panel.screenshot()).toString('base64');

    // Compose 1280x800 24-bit RGB store screenshots + 440x280 promo tile
    const s1 = path.join(OUT_DIR, 'screenshot-1-sidepanel-1280x800.png');
    const s2 = path.join(OUT_DIR, 'screenshot-2-agent-approvals-1280x800.png');
    const s3 = path.join(OUT_DIR, 'screenshot-3-canvas-and-tools-1280x800.png');
    const promo = path.join(OUT_DIR, 'promo-small-440x280.png');

    await composeMarketingFrame(context, {
      title: 'Switch Models & Attach Any Tab Context',
      subtitle: 'Use your signed-in Chrome Gemini session — no API key required',
      leftImgB64: webLeftB64,
      rightImgB64: panelPlusB64,
      outPath: s1,
    });
    await composeMarketingFrame(context, {
      title: 'Autonomous Browser Agent with Safety Approvals',
      subtitle: 'Inspect elements, fill forms, click safely, and stop anytime',
      leftImgB64: webLeftB64,
      rightImgB64: panelApprovalB64,
      outPath: s2,
    });
    await composeMarketingFrame(context, {
      title: 'Canvas Preview, File Uploads & Multi-Tab Workflows',
      subtitle: 'Upload PDFs or code, preview HTML/SVG safely, and save /slash shortcuts',
      leftImgB64: webLeftB64,
      rightImgB64: panelCanvasB64,
      outPath: s3,
    });

    const iconB64 = fs.readFileSync(path.join(ROOT, 'public', 'icons', 'icon-128.png')).toString('base64');
    await generatePromoTile(context, iconB64, promo);

    assert24BitRgbPng(s1, 1280, 800);
    assert24BitRgbPng(s2, 1280, 800);
    assert24BitRgbPng(s3, 1280, 800);
    assert24BitRgbPng(promo, 440, 280);

    console.log('Generated 24-bit RGB Chrome Web Store assets in store-assets/');
  } finally {
    if (context) await context.close().catch(() => {});
    server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('Failed to generate store assets:', err);
  process.exit(1);
});
