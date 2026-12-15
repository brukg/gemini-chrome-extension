import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const OUT_MP4 = path.join(ROOT, 'store-assets', 'demo-x.mp4');
const REPO_URL = 'https://github.com/brukg/gemini-chrome-extension';

function resolveChromeExecutable() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const cacheDir = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cacheDir)) {
    const dirs = fs.readdirSync(cacheDir).filter((d) => d.startsWith('chromium-')).sort().reverse();
    for (const d of dirs) {
      const bin = path.join(cacheDir, d, 'chrome-linux64', 'chrome');
      if (fs.existsSync(bin)) return bin;
      const alt = path.join(cacheDir, d, 'chrome-linux', 'chrome');
      if (fs.existsSync(alt)) return alt;
    }
  }
  for (const c of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Could not find Chrome/Chromium executable.');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function framePayload(payload) {
  const json = JSON.stringify(payload);
  return `)]}'\n\n${json.length + 1}\n${json}\n`;
}

function frameChunk(payload) {
  const json = JSON.stringify(payload);
  return `${json.length + 1}\n${json}\n`;
}

async function startDemoServer() {
  const findRef = (tree, needles) => {
    for (const needle of needles) {
      for (const line of tree.split('\n')) {
        if (line.toLowerCase().includes(needle.toLowerCase())) {
          const m = /^\[(e\d+)\]/.exec(line.trim());
          if (m) return m[1];
        }
      }
    }
    return null;
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');

    if (req.method === 'GET' && url.pathname === '/gemini-web') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html><body><script>
window.WIZ_global_data={"SNlM0e":"demo_at_token","cfb2h":"boq_demo","FdrFJe":"demo_sid","TuX5cc":"en","qKIAYe":"feeds/mcudyrk2a4khkz"};
</script></body></html>`);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/_/BardChatUi/data/batchexecute') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rpcBody = new Array(18).fill(null);
      rpcBody[14] = 1000;
      rpcBody[15] = [
        ['fbb127bbb056c959', 'Flash', null, null, null, null, null, null, null, 1, null, 'Fast', 'Answers quickly', null, null, null, null, 1],
        ['56fdd199312815e2', 'Thinking', null, null, null, null, null, null, null, 2, null, 'Thinking', 'Solves complex problems', null, null, null, null, 2],
        ['e6fa609c3fa255c0', 'Pro', null, null, null, null, null, null, null, 3, null, 'Pro', 'Advanced math and code', null, null, null, null, 3],
      ];
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(framePayload([['wrb.fr', 'otAQ7b', JSON.stringify(rpcBody), null, null, null, 'generic']]));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/_/BardChatUi/data/assistant.lamda.BardFrontendService/StreamGenerate') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const bodyParams = new URLSearchParams(rawBody);
      const fReq = JSON.parse(bodyParams.get('f.req') || '[]');
      const inner = JSON.parse(fReq[1] || '[]');
      const prompt = String(inner?.[0]?.[0] || '');

      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Transfer-Encoding': 'chunked',
        'Cache-Control': 'no-cache',
      });
      res.write(")]}'\n\n");

      const sendStep = async (text, thought = '') => {
        const cand = new Array(38).fill(null);
        cand[0] = 'rc_demo';
        cand[1] = [text];
        if (thought) cand[37] = [[thought]];
        const innerResp = new Array(26).fill(null);
        innerResp[1] = ['c_demo_1', 'r_demo_1'];
        innerResp[4] = [cand];
        res.write(frameChunk([['wrb.fr', null, JSON.stringify(innerResp)]]));
      };

      if (!prompt.includes('[Tool Result:')) {
        await sendStep('', 'Inspecting GitHub repository page...');
        await sleep(220);
        await sendStep(
          '```gemini_tool\n{"name": "read_page", "args": {}}\n```',
          'Inspecting GitHub repository page...'
        );
        res.end();
        return;
      }

      if (prompt.includes('[Tool Result: read_page]')) {
        const jsonMatch = prompt.match(/\[Tool Result: read_page\]\s*```json\s*([\s\S]*?)```/);
        const parsed = jsonMatch ? JSON.parse(jsonMatch[1]) : {};
        const tree = parsed.tree || '';
        const releaseRef = findRef(tree, ['Releases']);
        await sleep(160);
        if (releaseRef) {
          await sendStep(
            `\`\`\`gemini_tool\n${JSON.stringify({ name: 'click_element', args: { ref: releaseRef } })}\n\`\`\``
          );
        } else {
          await sendStep(
            `\`\`\`gemini_tool\n${JSON.stringify({ name: 'navigate', args: { url: `${REPO_URL}/releases` } })}\n\`\`\``
          );
        }
        res.end();
        return;
      }

      if (prompt.includes('[Tool Result: click_element]') || prompt.includes('[Tool Result: navigate]')) {
        await sleep(220);
        await sendStep(
          '```gemini_tool\n{"name": "get_page_text", "args": {}}\n```'
        );
        res.end();
        return;
      }

      if (prompt.includes('[Tool Result: get_page_text]')) {
        const parts = [
          '### `v1.0.1` — Zero-Tab Background Gemini Web\n\n',
          '- **Zero Extra Tabs:** Runs directly in Chrome\'s background via `StreamGenerate` + `SAPISIDHASH`\n',
          '- **Isolated Per-Chat Threads:** Keeps your open `gemini.google.com` tabs untouched\n',
          '- **Native Chrome Side Panel:** Works in any tab with `Ask` & `Agent` approval gates\n\n',
          '```html\n<div style="font-family:Inter,system-ui,sans-serif;padding:22px;background:linear-gradient(135deg,#0f172a,#1e293b);color:#f8fafc;border-radius:16px;border:1px solid #334155;">\n  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">\n    <span style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#60a5fa;">GitHub Release</span>\n    <span style="font-size:11px;font-weight:700;padding:3px 9px;border-radius:999px;background:#059669;color:#ecfdf5;">v1.0.1 Latest</span>\n  </div>\n  <div style="font-size:20px;font-weight:800;margin-bottom:6px;">Side Panel Agent for Gemini</div>\n  <div style="font-size:13px;color:#cbd5e1;line-height:1.5;">Zero-tab background Gemini Web client, SAPISIDHASH + multi-account <code>/u/N</code> support, and 23 browser tools.</div>\n</div>\n```',
        ];
        let acc = '';
        for (const chunk of parts) {
          acc += chunk;
          await sendStep(acc);
          await sleep(85);
        }
        res.end();
        return;
      }

      await sendStep('Done!');
      res.end();
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, port: server.address().port };
}

function createSidePanelCdpDriver(cdp) {
  let sessionId = null;
  let nextId = 1;
  const pending = new Map();

  cdp.on('Target.receivedMessageFromTarget', ({ sessionId: sid, message }) => {
    if (sid !== sessionId) return;
    try {
      const msg = JSON.parse(message);
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else entry.resolve(msg.result);
    } catch {
      // ignore
    }
  });

  async function attach() {
    for (let i = 0; i < 60; i++) {
      const { targetInfos } = await cdp.send('Target.getTargets');
      const spTarget = targetInfos.find((t) => t.url.includes('sidepanel.html'));
      if (spTarget) {
        const res = await cdp.send('Target.attachToTarget', {
          targetId: spTarget.targetId,
          flatten: false,
        });
        sessionId = res.sessionId;
        return;
      }
      await sleep(100);
    }
    throw new Error('Timed out waiting for Chrome Side Panel target');
  }

  function sendCommand(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      cdp
        .send('Target.sendMessageToTarget', {
          sessionId,
          message: JSON.stringify({ id, method, params }),
        })
        .catch((err) => {
          pending.delete(id);
          reject(err);
        });
    });
  }

  async function evalExpr(expression) {
    const res = await sendCommand('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || 'Runtime.evaluate exception');
    }
    return res?.result?.value;
  }

  async function waitFor(expression, timeoutMs = 15000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const val = await evalExpr(expression).catch(() => false);
      if (val) return val;
      await sleep(90);
    }
    throw new Error(`Timed out waiting for condition in Side Panel: ${expression}`);
  }

  async function click(selector) {
    const ok = await evalExpr(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`Element not found in Side Panel: ${selector}`);
  }

  async function clickButtonByText(text) {
    const ok = await evalExpr(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const btn = btns.find((b) => (b.textContent || '').includes(${JSON.stringify(text)}));
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    if (!ok) throw new Error(`Button containing "${text}" not found in Side Panel`);
  }

  async function typeTextarea(text, delayMs = 20) {
    await evalExpr(`(() => {
      const ta = document.querySelector('textarea');
      if (ta) ta.focus();
    })()`);
    for (let i = 1; i <= text.length; i++) {
      const slice = text.slice(0, i);
      await evalExpr(`(() => {
        const ta = document.querySelector('textarea');
        if (!ta) return false;
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        if (setter) setter.call(ta, ${JSON.stringify(slice)});
        else ta.value = ${JSON.stringify(slice)};
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      if (delayMs > 0) await sleep(delayMs);
    }
  }

  return { attach, evalExpr, waitFor, click, clickButtonByText, typeTextarea };
}

async function run() {
  if (!fs.existsSync(DIST)) {
    throw new Error('dist/ not found. Run npm run build first.');
  }
  fs.mkdirSync(path.dirname(OUT_MP4), { recursive: true });
  if (fs.existsSync(OUT_MP4)) fs.unlinkSync(OUT_MP4);

  const { server, port } = await startDemoServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gemini-demo-vid-'));
  let context = null;
  let ffmpegProc = null;

  try {
    const executablePath = resolveChromeExecutable();
    context = await chromium.launchPersistentContext(userDataDir, {
      executablePath,
      headless: false,
      args: [
        '--ozone-platform=x11',
        `--disable-extensions-except=${DIST}`,
        `--load-extension=${DIST}`,
        '--window-position=0,0',
        '--window-size=1440,810',
        '--no-sandbox',
        '--disable-dev-shm-usage',
      ],
    });

    let sw = context.serviceWorkers()[0];
    if (!sw) {
      sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
    }

    const pages = context.pages();
    const demoPage = pages[0] || (await context.newPage());
    await demoPage.goto(REPO_URL, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await demoPage.waitForSelector('strong a, .BorderGrid', { timeout: 15000 }).catch(() => {});

    // Configure extension settings & fit single 1440x810 Chrome window
    await sw.evaluate(async (webUrl) => {
      const current = await chrome.storage.local.get('gemini_chrome_settings');
      const prev = current.gemini_chrome_settings || {};
      await chrome.storage.local.set({
        gemini_chrome_settings: {
          ...prev,
          authProvider: 'web',
          geminiWebUrl: webUrl,
          webModel: 'Fast',
          permissionMode: 'ask',
          defaultMode: 'agent',
          autoAttachPageContext: true,
        },
      });
      const allWins = await chrome.windows.getAll();
      if (allWins[0]?.id) {
        await chrome.windows.update(allWins[0].id, {
          left: 0,
          top: 0,
          width: 1440,
          height: 810,
          state: 'normal',
          focused: true,
        });
      }
    }, `${baseUrl}/gemini-web`);

    await demoPage.bringToFront();
    execFileSync('xdotool', ['mousemove', '14', '14']);
    await sleep(700);

    // Start ffmpeg X11 screen capture at 1440x810
    const display = process.env.DISPLAY || ':99';
    ffmpegProc = spawn(
      'ffmpeg',
      [
        '-y',
        '-f',
        'x11grab',
        '-framerate',
        '30',
        '-video_size',
        '1440x810',
        '-i',
        display,
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '18',
        '-preset',
        'fast',
        '-movflags',
        '+faststart',
        OUT_MP4,
      ],
      { stdio: ['pipe', 'ignore', 'pipe'] }
    );

    let ffmpegStderr = '';
    ffmpegProc.stderr.on('data', (d) => {
      ffmpegStderr += d.toString();
    });

    // Scene 1: Show real GitHub repo page, then press Alt+G to slide open Chrome's native Side Panel
    await sleep(900);
    execFileSync('xdotool', ['key', 'alt+g']);

    const cdp = await context.newCDPSession(demoPage);
    const panel = createSidePanelCdpDriver(cdp);
    await panel.attach();
    await panel.waitFor(`Boolean(document.querySelector('[data-testid="send-btn"]'))`);
    await panel.waitFor(`Boolean(document.querySelector('[data-testid="model-switcher-btn"]'))`);
    await sleep(600);

    // Scene 2: Open Model Switcher, sync models, hold, and switch Fast -> Thinking
    await panel.click('[data-testid="model-switcher-btn"]');
    await panel.click('[data-testid="refresh-web-models-btn"]');
    await panel.waitFor(
      `Array.from(document.querySelectorAll('[data-testid="model-switcher-popover"] button')).some(b => (b.textContent || '').includes('Thinking'))`
    );
    await sleep(1000);
    await panel.clickButtonByText('Thinking');
    await sleep(500);

    // Scene 3: Open + Menu, hold, and toggle Canvas
    await panel.click('[data-testid="plus-menu-btn"]');
    await panel.waitFor(`Boolean(document.querySelector('[data-testid="plus-menu-popover"]'))`);
    await sleep(1000);
    await panel.click('[data-testid="plus-tool-canvas"]');
    await sleep(500);

    // Scene 4: Type prompt smoothly & click Send
    await panel.typeTextarea(
      "Open the latest release on this repo and summarize what's new in Canvas.",
      20
    );
    await sleep(400);
    await panel.click('[data-testid="send-btn"]');

    // Scene 5: Wait for Safety Approval Banner on real github.com, hold, then approve
    await panel.waitFor(`Boolean(document.querySelector('[data-testid="approval-banner"]'))`, 20000);
    await sleep(1300);
    await panel.click('[data-testid="approve-btn"]');

    // Scene 6: Wait for real GitHub release page load + streamed final summary
    await demoPage.waitForURL(/\/releases/, { timeout: 20000 });
    await panel.waitFor(
      `Array.from(document.querySelectorAll('button')).some(b => (b.textContent || '').includes('Preview in Canvas'))`,
      20000
    );
    await sleep(1100);

    // Scene 7: Open Canvas Preview modal briefly, then close
    await panel.clickButtonByText('Preview in Canvas');
    await panel.waitFor(`Boolean(document.querySelector('[data-testid="canvas-preview-modal"]'))`, 5000);
    await sleep(2200);
    await panel.click('button[aria-label="Close Canvas preview"]');
    await sleep(2000);

    // Finalize ffmpeg cleanly
    ffmpegProc.stdin.write('q');
    await new Promise((resolve, reject) => {
      ffmpegProc.on('close', (code) => {
        if (code === 0 || code === 255) resolve();
        else reject(new Error(`ffmpeg exited ${code}: ${ffmpegStderr.slice(-400)}`));
      });
    });

    const probe = execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration,size', '-of', 'json', OUT_MP4],
      { encoding: 'utf8' }
    );
    console.log('Recorded demo video:', OUT_MP4, probe.trim());
  } finally {
    if (ffmpegProc && !ffmpegProc.killed) {
      ffmpegProc.kill('SIGINT');
    }
    if (context) await context.close().catch(() => {});
    server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('Demo recording failed:', err);
  process.exit(1);
});
