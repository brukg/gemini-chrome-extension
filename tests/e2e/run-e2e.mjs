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
      <p id="revenue-p">Quarterly revenue reached $4.2M with 99.95% uptime across three regions.</p>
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

    // 2. Signed-in gemini.google.com web UI simulation (with bard-mode-switcher, tools, & isolated threads)
    if (req.method === 'GET' && url.pathname === '/gemini-web') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html>
  <head><title>Gemini (Signed-in Web Session Mock)</title></head>
  <body>
    <header>
      <button type="button" aria-label="New chat" id="new-chat">New chat</button>
      <bard-mode-switcher>
        <button type="button" id="mode-btn" aria-label="Select model">Fast</button>
      </bard-mode-switcher>
      <div class="cdk-overlay-pane" id="model-menu" style="display:none">
        <button type="button" role="menuitemradio" aria-checked="true" data-model="Fast">Fast<span>Answers quickly</span></button>
        <button type="button" role="menuitemradio" aria-checked="false" data-model="Thinking">Thinking<span>Solves complex problems</span></button>
        <button type="button" role="menuitemradio" aria-checked="false" data-model="Pro">Pro<span>Advanced math and code</span></button>
      </div>
    </header>
    <main id="chat-feed"></main>
    <div id="tools-bar">
      <button type="button" id="tools-btn" aria-label="Tools">Tools</button>
      <div id="tools-menu" data-testid="tools-menu" style="display:none">
        <button type="button" role="menuitem" aria-pressed="false">Deep Research</button>
        <button type="button" role="menuitem" aria-pressed="false">Canvas</button>
        <button type="button" role="menuitem" aria-pressed="false">Create image</button>
      </div>
    </div>
    <input type="file" id="web-file-input" multiple />
    <rich-textarea>
      <div class="ql-editor ql-blank" contenteditable="true" role="textbox" aria-label="Enter a prompt here"></div>
    </rich-textarea>
    <button type="button" class="send-button" aria-label="Send message">Send</button>
    <script>
      let cachedApplyRef = 'e3';
      let currentModel = 'Fast';
      const feed = document.getElementById('chat-feed');
      const editor = document.querySelector('.ql-editor');
      const sendBtn = document.querySelector('.send-button');
      const newChatBtn = document.getElementById('new-chat');
      const modeBtn = document.getElementById('mode-btn');
      const modelMenu = document.getElementById('model-menu');
      const toolsBtn = document.getElementById('tools-btn');
      const toolsMenu = document.getElementById('tools-menu');

      const params = new URLSearchParams(location.search);
      const initialThread = params.get('thread') || '';
      if (initialThread === 'personal') {
        const personalMsg = document.createElement('model-response');
        personalMsg.innerHTML = '<message-content><p>User personal chat — DO NOT TOUCH</p></message-content>';
        feed.appendChild(personalMsg);
      } else if (initialThread) {
        const savedMsg = document.createElement('model-response');
        savedMsg.innerHTML = '<message-content><p>Restored thread ' + initialThread + '</p></message-content>';
        feed.appendChild(savedMsg);
      }

      modeBtn.addEventListener('click', () => {
        modelMenu.style.display = modelMenu.style.display === 'none' ? 'block' : 'none';
      });
      modelMenu.querySelectorAll('[role="menuitemradio"]').forEach((opt) => {
        opt.addEventListener('click', () => {
          currentModel = opt.getAttribute('data-model');
          modeBtn.textContent = currentModel;
          modelMenu.querySelectorAll('[role="menuitemradio"]').forEach((el) => {
            el.setAttribute('aria-checked', el === opt ? 'true' : 'false');
          });
          modelMenu.style.display = 'none';
        });
      });

      toolsBtn.addEventListener('click', () => {
        toolsMenu.style.display = toolsMenu.style.display === 'none' ? 'block' : 'none';
      });
      toolsMenu.querySelectorAll('[role="menuitem"]').forEach((opt) => {
        opt.addEventListener('click', () => {
          const pressed = opt.getAttribute('aria-pressed') === 'true';
          opt.setAttribute('aria-pressed', pressed ? 'false' : 'true');
        });
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          modelMenu.style.display = 'none';
          toolsMenu.style.display = 'none';
        }
      });

      newChatBtn.addEventListener('click', () => {
        feed.innerHTML = '';
        history.replaceState(null, '', '/gemini-web');
      });

      function ensureThreadId() {
        const cur = new URLSearchParams(location.search).get('thread');
        if (!cur) {
          const tid = 'ext-' + Math.random().toString(36).slice(2, 8);
          history.replaceState(null, '', '/gemini-web?thread=' + tid);
        }
        return new URLSearchParams(location.search).get('thread');
      }

      function appendModelReply(renderFn) {
        const threadId = ensureThreadId();
        const resp = document.createElement('model-response');
        const content = document.createElement('message-content');
        content.setAttribute('aria-busy', 'true');
        resp.appendChild(content);
        feed.appendChild(resp);
        setTimeout(() => {
          renderFn(content, threadId);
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
          appendModelReply((el, tid) => {
            el.innerHTML = '<p>[' + currentModel + ' | ' + tid + '] Quarterly revenue reached <strong>$4.2M</strong> with <strong>99.95%</strong> uptime.</p>';
          });
          return;
        }

        if (prompt.includes('Follow-up in canvas chat')) {
          appendModelReply((el, tid) => {
            el.innerHTML = '<p>Resumed thread ' + tid + ' cleanly!</p>';
          });
          return;
        }

        if (prompt.includes('Inspect attached notes')) {
          appendModelReply((el, tid) => {
            el.innerHTML = '<p>[' + currentModel + ' | ' + tid + '] Canvas note received.</p><pre><code class="language-html">&lt;h1&gt;Canvas Preview OK&lt;/h1&gt;</code></pre>';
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
            el.innerHTML = '<p>Completed via Gemini Web (' + currentModel + ')! Filled Full Name with <strong>Alice</strong> and clicked <strong>Apply Changes</strong>.</p>';
          });
          return;
        }

        appendModelReply((el, tid) => {
          el.innerHTML = '<p>Echo (' + currentModel + ' | ' + tid + '): ' + prompt.slice(0, 60) + '</p>';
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
              parts: [{ text: 'API provider response OK.' }],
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

    // Simulated user's pre-existing Gemini tab — extension must NEVER hijack or append into it!
    const userPersonalGeminiPage = await context.newPage();
    await userPersonalGeminiPage.goto(`${baseUrl}/gemini-web?thread=personal`, {
      waitUntil: 'domcontentloaded',
    });

    // Bring fixturePage into focus last so lastAccessed points to /fixture
    const fixturePage = await context.newPage();
    await fixturePage.goto(`${baseUrl}/fixture`, { waitUntil: 'domcontentloaded' });
    await fixturePage.bringToFront();

    // Verify Floating Selection Toolbar on webpage when selecting text
    await fixturePage.evaluate(() => {
      const p = document.getElementById('revenue-p');
      const range = document.createRange();
      range.selectNodeContents(p);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await fixturePage.waitForFunction(
      () => {
        const host = document.getElementById('gemini-chrome-overlay-root');
        const bar = host?.shadowRoot?.querySelector('[data-testid="gemini-selection-toolbar"]');
        return bar && getComputedStyle(bar).display !== 'none';
      },
      null,
      { timeout: 5000 }
    );
    await fixturePage.evaluate(() => window.getSelection()?.removeAllRanges());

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

    // 1. Zero-API-key workspace loads with model switcher & + button
    await sidepanelPage.waitForSelector('[data-testid="send-btn"]', { timeout: 10000 });
    await sidepanelPage.waitForSelector('[data-testid="model-switcher-btn"]', { timeout: 10000 });
    await sidepanelPage.waitForSelector('[data-testid="plus-menu-btn"]', { timeout: 10000 });

    // Point Gemini Web URL to local mock (/gemini-web)
    await sidepanelPage.click('[data-testid="model-switcher-btn"]');
    await sidepanelPage.click('button:has-text("API Key")');
    await sidepanelPage.click('[data-testid="provider-web-btn"]');
    await sidepanelPage.fill('input[type="url"]', `${baseUrl}/gemini-web`);
    await sidepanelPage.locator('input[type="url"]').blur();
    await sidepanelPage.click('button[title="Back to chat"]');

    // 2. Test Model Switcher (sync from Gemini Web DOM & switch Fast -> Thinking)
    await sidepanelPage.click('[data-testid="model-switcher-btn"]');
    await sidepanelPage.waitForSelector('[data-testid="model-switcher-popover"]', { timeout: 5000 });
    await sidepanelPage.click('[data-testid="refresh-web-models-btn"]');
    await sidepanelPage.waitForSelector('[data-testid="web-model-opt-thinking"]', { timeout: 10000 });
    await saveShot(sidepanelPage, '01-model-switcher.png');
    await sidepanelPage.click('[data-testid="web-model-opt-thinking"]');
    await sidepanelPage.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="model-switcher-btn"]')
          ?.textContent?.includes('Thinking'),
      null,
      { timeout: 10000 }
    );

    // 3. Test Rich + Menu (Tools toggle + Attach Page + Upload File + Canvas Preview)
    await sidepanelPage.click('[data-testid="plus-menu-btn"]');
    await sidepanelPage.waitForSelector('[data-testid="plus-menu-popover"]', { timeout: 5000 });
    await saveShot(sidepanelPage, '02-plus-menu.png');
    await sidepanelPage.click('[data-testid="plus-tool-canvas"]');
    await sidepanelPage.waitForSelector('[data-testid="active-tool-chip-canvas"]', { timeout: 5000 });

    await sidepanelPage.click('[data-testid="plus-menu-btn"]');
    await sidepanelPage.click('[data-testid="plus-attach-page"]');
    await sidepanelPage.waitForFunction(
      () => document.body.innerText.includes('Page: Acme Portal Demo'),
      null,
      { timeout: 10000 }
    );

    // Upload a .txt file via + menu input
    await sidepanelPage.setInputFiles('[data-testid="file-upload-input"]', {
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Hello from notes.txt'),
    });
    await sidepanelPage.waitForFunction(
      () => document.body.innerText.includes('notes.txt'),
      null,
      { timeout: 5000 }
    );

    await sidepanelPage.fill('textarea', 'Inspect attached notes');
    await sidepanelPage.click('[data-testid="send-btn"]');
    await sidepanelPage.waitForFunction(
      () =>
        document.body.innerText.includes('[Thinking') &&
        document.body.innerText.includes('Canvas note received.'),
      null,
      { timeout: 15000 }
    );
    await sidepanelPage.waitForSelector('[data-testid="send-btn"]', { timeout: 10000 });
    await saveShot(sidepanelPage, '03-canvas-and-attachments.png');

    // Verify Preview in Canvas modal opens cleanly
    await sidepanelPage.click('button:has-text("Preview in Canvas")');
    await sidepanelPage.waitForSelector('[data-testid="canvas-preview-modal"]', { timeout: 5000 });
    await sidepanelPage.click('button[aria-label="Close Canvas preview"]');

    // 4. Ask Mode with switched Thinking model (must open a NEW thread distinct from Chat 1)
    await sidepanelPage.click('button[aria-label="New Chat"]');
    await sidepanelPage.click('button:has-text("Ask")');
    await sidepanelPage.fill('textarea', 'Summarize the revenue numbers on this page');
    await sidepanelPage.click('[data-testid="send-btn"]');
    await sidepanelPage.waitForFunction(
      () => document.body.innerText.includes('[Thinking') && document.body.innerText.includes('$4.2M'),
      null,
      { timeout: 15000 }
    );
    await sidepanelPage.waitForSelector('[data-testid="send-btn"]', { timeout: 10000 });

    // Reopen Chat 1 ("Inspect attached notes") from History drawer and verify it resumes its own saved thread!
    await sidepanelPage.click('button[aria-label="Chat History"]');
    await sidepanelPage.click('button:has-text("Inspect attached notes")');
    await sidepanelPage.waitForSelector('[data-testid="send-btn"]', { timeout: 5000 });
    await sidepanelPage.fill('textarea', 'Follow-up in canvas chat');
    await sidepanelPage.click('[data-testid="send-btn"]');
    await sidepanelPage.waitForFunction(
      () => document.body.innerText.includes('Resumed thread ext-'),
      null,
      { timeout: 15000 }
    );
    await sidepanelPage.waitForSelector('[data-testid="send-btn"]', { timeout: 10000 });

    // Verify user's personal Gemini tab was completely untouched (still only 1 personal message!)
    const personalRespCount = await userPersonalGeminiPage.locator('model-response').count();
    assert.equal(personalRespCount, 1, 'Expected user personal Gemini tab to remain untouched');
    const personalText = await userPersonalGeminiPage.textContent('#chat-feed');
    assert.ok(personalText?.includes('User personal chat — DO NOT TOUCH'));

    // 5. Agent Mode + Approvals + Real DOM update
    await sidepanelPage.click('button[aria-label="New Chat"]');
    await sidepanelPage.click('button:has-text("Agent")');
    await sidepanelPage.fill('textarea', 'Fill Full Name with Alice and click Apply Changes');
    await sidepanelPage.click('[data-testid="send-btn"]');

    await sidepanelPage.waitForSelector('[data-testid="approval-banner"]', { timeout: 15000 });
    await sidepanelPage.click('[data-testid="approve-btn"]');
    await sidepanelPage.waitForSelector('[data-testid="approval-banner"]', { timeout: 15000 });
    await sidepanelPage.click('[data-testid="approve-btn"]');

    await sidepanelPage.waitForFunction(
      () => document.body.innerText.includes('Completed via Gemini Web (Thinking)!'),
      null,
      { timeout: 15000 }
    );
    await sidepanelPage.waitForSelector('[data-testid="send-btn"]', { timeout: 10000 });

    const fixtureStatus = await fixturePage.textContent('#status-result');
    assert.equal(fixtureStatus, 'Applied for Alice (starter)');

    // 6. Optional API Key mode check
    await sidepanelPage.click('[data-testid="model-switcher-btn"]');
    await sidepanelPage.click('button:has-text("API Key")');
    await sidepanelPage.fill('[data-testid="settings-api-key"]', 'e2e-mock-key-123');
    await sidepanelPage.fill('[data-testid="settings-base-url"]', baseUrl);
    await sidepanelPage.click('[data-testid="sync-models-btn"]');
    await sidepanelPage.waitForFunction(
      () => document.body.innerText.includes('Connected!'),
      null,
      { timeout: 10000 }
    );

    // 7. Options page renders cleanly
    const optionsPage = await context.newPage();
    const optionsErrors = [];
    optionsPage.on('pageerror', (err) => optionsErrors.push(err.message));
    await optionsPage.goto(`chrome-extension://${extensionId}/options.html`, {
      waitUntil: 'domcontentloaded',
    });
    await optionsPage.waitForSelector('h1:has-text("Side Panel Agent for Gemini")', { timeout: 10000 });

    assert.deepEqual(panelErrors, [], `Unexpected sidepanel errors: ${panelErrors.join('; ')}`);
    assert.deepEqual(optionsErrors, [], `Unexpected options errors: ${optionsErrors.join('; ')}`);

    console.log(
      'E2E PASS: Model Switcher (Fast -> Thinking), + Menu (Files, Page Context, Canvas), Canvas Preview, Floating Selection Toolbar, Ask & Agent Approvals, and API Key mode verified!'
    );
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
