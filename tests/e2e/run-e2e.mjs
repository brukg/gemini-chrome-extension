import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const DIST = path.join(ROOT, 'dist');
const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR || '';

function resolveChromeExecutable() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }

  try {
    const pwDefault = chromium.executablePath();
    if (pwDefault && fs.existsSync(pwDefault)) {
      return pwDefault;
    }
  } catch {
    // scan ms-playwright cache below
  }

  const msPlaywrightDir = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(msPlaywrightDir)) {
    const chromiumDirs = fs
      .readdirSync(msPlaywrightDir)
      .filter((name) => name.startsWith('chromium-'))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));

    for (const dir of chromiumDirs) {
      for (const archDir of ['chrome-linux64', 'chrome-linux']) {
        const candidate = path.join(msPlaywrightDir, dir, archDir, 'chrome');
        if (fs.existsSync(candidate)) {
          return candidate;
        }
      }
    }
  }

  for (const sysPath of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (fs.existsSync(sysPath)) {
      return sysPath;
    }
  }

  throw new Error(
    'Could not locate a Chromium/Chrome binary. Set CHROME_PATH or install Playwright Chromium.'
  );
}

function saveShot(page, filename) {
  if (!SCREENSHOT_DIR) return Promise.resolve();
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  return page.screenshot({ path: path.join(SCREENSHOT_DIR, filename), fullPage: false });
}

function writeSseChunk(res, obj) {
  res.write(`data: ${JSON.stringify(obj)}\n\n`);
}

function startMockServer() {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');

    // 1. Target webpage fixture
    if (req.method === 'GET' && url.pathname === '/fixture') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html>
  <head><title>Acme Portal Demo</title></head>
  <body style="font-family: sans-serif; max-width: 640px; margin: 40px auto; padding: 16px;">
    <h1>Acme Portal Demo</h1>
    <article>
      <p>Quarterly revenue reached $4.2M with 99.95% uptime across three regions.</p>
    </article>
    <form id="portal-form" style="margin-top: 20px; display: grid; gap: 10px;">
      <label for="full-name">Full Name</label>
      <input id="full-name" type="text" placeholder="Enter your name" />
      <label for="tier">Subscription Tier</label>
      <select id="tier">
        <option value="starter">Starter</option>
        <option value="enterprise">Enterprise</option>
      </select>
      <button id="apply-btn" type="button">Apply Changes</button>
    </form>
    <div id="status-result" style="margin-top: 16px; font-weight: bold;">Pending</div>
    <script>
      console.warn('Fixture diagnostic warning');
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

    // 2. Signed-in gemini.google.com web UI simulation (no API key needed)
    if (req.method === 'GET' && url.pathname === '/gemini-web') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html>
  <head><title>Gemini (Signed-in Web Session Mock)</title></head>
  <body>
    <header>
      <button type="button" aria-label="New chat" id="new-chat">New chat</button>
    </header>
    <main id="chat-feed"></main>
    <rich-textarea>
      <div class="ql-editor ql-blank" contenteditable="true" role="textbox" aria-label="Enter a prompt here"></div>
    </rich-textarea>
    <button type="button" class="send-button" aria-label="Send message">Send</button>
    <script>
      let cachedApplyRef = 'e3';
      const feed = document.getElementById('chat-feed');
      const editor = document.querySelector('.ql-editor');
      const sendBtn = document.querySelector('.send-button');
      const newChatBtn = document.getElementById('new-chat');

      newChatBtn.addEventListener('click', () => {
        feed.innerHTML = '';
      });

      function appendModelReply(renderFn) {
        const resp = document.createElement('model-response');
        const content = document.createElement('message-content');
        content.setAttribute('aria-busy', 'true');
        resp.appendChild(content);
        feed.appendChild(resp);
        setTimeout(() => {
          renderFn(content);
          content.removeAttribute('aria-busy');
        }, 50);
      }

      function findRef(tree, needle) {
        for (const line of tree.split('\\n')) {
          if (line.toLowerCase().includes(needle.toLowerCase())) {
            const m = /^\\[(e\\d+)\\]/.exec(line.trim());
            if (m) return m[1];
          }
        }
        return null;
      }

      sendBtn.addEventListener('click', () => {
        const prompt = (editor.textContent || '').trim();
        editor.textContent = '';

        if (prompt.includes('Summarize the revenue')) {
          appendModelReply((el) => {
            el.innerHTML = '<p>Quarterly revenue reached <strong>$4.2M</strong> with <strong>99.95%</strong> uptime.</p>';
          });
          return;
        }

        if (prompt.includes('Fill Full Name with Alice') && !prompt.includes('[Tool Result:')) {
          appendModelReply((el) => {
            el.innerHTML = '<pre><code class="language-gemini_tool">{"name": "read_page", "args": {}}</code></pre>';
          });
          return;
        }

        if (prompt.includes('[Tool Result: read_page]')) {
          const jsonMatch = prompt.match(/\\[Tool Result: read_page\\]\\s*\`\`\`json\\s*([\\s\\S]*?)\`\`\`/);
          const parsed = jsonMatch ? JSON.parse(jsonMatch[1]) : {};
          const tree = parsed.tree || '';
          const nameRef = findRef(tree, 'Full Name') || 'e1';
          cachedApplyRef = findRef(tree, 'Apply Changes') || 'e3';
          appendModelReply((el) => {
            const call = JSON.stringify({ name: 'type_text', args: { ref: nameRef, text: 'Alice' } });
            el.innerHTML = '<pre><code class="language-gemini_tool">' + call + '</code></pre>';
          });
          return;
        }

        if (prompt.includes('[Tool Result: type_text]')) {
          appendModelReply((el) => {
            const call = JSON.stringify({ name: 'click_element', args: { ref: cachedApplyRef } });
            el.innerHTML = '<pre><code class="language-gemini_tool">' + call + '</code></pre>';
          });
          return;
        }

        if (prompt.includes('[Tool Result: click_element]')) {
          appendModelReply((el) => {
            el.innerHTML = '<p>Completed via Gemini Web! Filled Full Name with <strong>Alice</strong> and clicked <strong>Apply Changes</strong>.</p>';
          });
          return;
        }

        appendModelReply((el) => {
          el.innerHTML = '<p>Echo: ' + prompt.slice(0, 60) + '</p>';
        });
      });
    </script>
  </body>
</html>`);
      return;
    }

    // 3. Optional API key REST endpoints
    if (req.method === 'GET' && url.pathname === '/v1beta/models') {
      if (req.headers['x-goog-api-key'] !== 'e2e-mock-key-123') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Invalid API key' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          models: [
            {
              name: 'models/gemini-3.8-flash',
              displayName: 'Gemini 3.8 Flash',
              supportedGenerationMethods: ['generateContent'],
            },
            {
              name: 'models/gemini-4-carbon',
              displayName: 'Gemini 4 Carbon',
              supportedGenerationMethods: ['generateContent'],
            },
          ],
        })
      );
      return;
    }

    if (req.method === 'POST' && url.pathname.includes(':streamGenerateContent')) {
      if (req.headers['x-goog-api-key'] !== 'e2e-mock-key-123') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Invalid API key' } }));
        return;
      }

      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      writeSseChunk(res, {
        candidates: [
          {
            content: {
              role: 'model',
              parts: [
                { thought: true, text: 'Verified API mode.' },
                { text: 'API provider response OK.' },
              ],
            },
            finishReason: 'STOP',
          },
        ],
      });
      res.end();
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function run() {
  if (!fs.existsSync(DIST)) {
    throw new Error('dist/ not found. Run npm run build first.');
  }

  const { server, port } = await startMockServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gemini-chrome-e2e-'));
  let context = null;

  try {
    const executablePath = resolveChromeExecutable();
    context = await chromium.launchPersistentContext(userDataDir, {
      executablePath,
      headless: false,
      args: [
        `--disable-extensions-except=${DIST}`,
        `--load-extension=${DIST}`,
        '--no-sandbox',
        '--disable-dev-shm-usage',
      ],
    });

    let sw = context.serviceWorkers()[0];
    if (!sw) {
      sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
    }
    const extensionId = new URL(sw.url()).host;
    console.log(`Loaded extension ID: ${extensionId}`);

    const fixturePage = await context.newPage();
    await fixturePage.goto(`${baseUrl}/fixture`, { waitUntil: 'domcontentloaded' });

    const sidepanelPage = await context.newPage();
    await sidepanelPage.setViewportSize({ width: 420, height: 760 });
    const panelErrors = [];
    sidepanelPage.on('pageerror', (err) => panelErrors.push(err.message));
    sidepanelPage.on('console', (msg) => {
      if (msg.type() === 'error') panelErrors.push(msg.text());
    });

    await sidepanelPage.goto(`chrome-extension://${extensionId}/sidepanel.html`, {
      waitUntil: 'domcontentloaded',
    });

    // 1. ZERO-API-KEY default lands straight in chat workspace (no API key gate!)
    await sidepanelPage.waitForSelector('[data-testid="send-btn"]', { timeout: 10000 });
    await sidepanelPage.waitForSelector('[data-testid="provider-pill"]', { timeout: 10000 });
    await sidepanelPage.waitForFunction(
      () => document.body.innerText.includes('Acme Portal Demo'),
      null,
      { timeout: 10000 }
    );
    await saveShot(sidepanelPage, '01-zero-key-workspace.png');

    // Point Gemini Web URL to our local signed-in mock (/gemini-web) via Settings — STILL NO API KEY!
    await sidepanelPage.click('[data-testid="provider-pill"]');
    await sidepanelPage.waitForSelector('input[type="url"]', { timeout: 5000 });
    await saveShot(sidepanelPage, '05-settings-providers.png');
    await sidepanelPage.fill('input[type="url"]', `${baseUrl}/gemini-web`);
    await sidepanelPage.locator('input[type="url"]').blur();
    await sidepanelPage.click('button[title="Back to chat"]');

    // 2. Ask Mode via Signed-in Gemini Web (zero API key)
    await sidepanelPage.click('button:has-text("Ask")');
    await sidepanelPage.fill('textarea', 'Summarize the revenue numbers on this page');
    await sidepanelPage.click('[data-testid="send-btn"]');
    await sidepanelPage.waitForFunction(
      () => document.body.innerText.includes('$4.2M'),
      null,
      { timeout: 15000 }
    );
    await sidepanelPage.waitForSelector('[data-testid="send-btn"]', { timeout: 10000 });
    await saveShot(sidepanelPage, '02-zero-key-ask.png');

    // 3. Agent Mode via Signed-in Gemini Web (zero API key) + Approvals + Real DOM update!
    await sidepanelPage.click('button[aria-label="New Chat"]');
    await sidepanelPage.click('button:has-text("Agent")');
    await sidepanelPage.fill('textarea', 'Fill Full Name with Alice and click Apply Changes');
    await sidepanelPage.click('[data-testid="send-btn"]');

    // Approval #1: type_text
    await sidepanelPage.waitForSelector('[data-testid="approval-banner"]', { timeout: 15000 });
    await saveShot(sidepanelPage, '03-zero-key-approval.png');
    await sidepanelPage.click('[data-testid="approve-btn"]');

    // Approval #2: click_element
    await sidepanelPage.waitForSelector('[data-testid="approval-banner"]', { timeout: 15000 });
    await sidepanelPage.click('[data-testid="approve-btn"]');

    await sidepanelPage.waitForFunction(
      () => document.body.innerText.includes('Completed via Gemini Web!'),
      null,
      { timeout: 15000 }
    );
    await saveShot(sidepanelPage, '04-zero-key-agent-complete.png');

    // Verify actual fixture page DOM updated!
    const fixtureStatus = await fixturePage.textContent('#status-result');
    assert.equal(fixtureStatus, 'Applied for Alice (starter)');

    // 4. Optional API Key provider still works cleanly too
    await sidepanelPage.click('[data-testid="provider-pill"]');
    await sidepanelPage.click('[data-testid="provider-api-btn"]');
    await sidepanelPage.fill('[data-testid="settings-api-key"]', 'e2e-mock-key-123');
    await sidepanelPage.fill('[data-testid="settings-base-url"]', baseUrl);
    await sidepanelPage.click('[data-testid="sync-models-btn"]');
    await sidepanelPage.waitForFunction(
      () => document.body.innerText.includes('Connected!'),
      null,
      { timeout: 10000 }
    );

    // 5. Options page renders cleanly
    const optionsPage = await context.newPage();
    const optionsErrors = [];
    optionsPage.on('pageerror', (err) => optionsErrors.push(err.message));
    await optionsPage.goto(`chrome-extension://${extensionId}/options.html`, {
      waitUntil: 'domcontentloaded',
    });
    await optionsPage.waitForSelector('h1:has-text("Gemini in Chrome")', { timeout: 10000 });
    await saveShot(optionsPage, '06-options.png');

    assert.deepEqual(panelErrors, [], `Unexpected sidepanel errors: ${panelErrors.join('; ')}`);
    assert.deepEqual(optionsErrors, [], `Unexpected options errors: ${optionsErrors.join('; ')}`);

    console.log('E2E PASS: Zero-API-key Signed-in Gemini Web (Ask + Agent + Approvals + Real DOM mutation) and Optional API Key mode verified!');
  } finally {
    if (context) await context.close().catch(() => {});
    server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
