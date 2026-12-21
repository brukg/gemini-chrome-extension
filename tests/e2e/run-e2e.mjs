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
  const renamedChats = [];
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
    <article style="padding: 16px; border: 1px solid #e2e8f0; border-radius: 8px;">
      <h2>Quarterly Summary</h2>
      <p id="revenue-p">Quarterly revenue reached $4.2M with 99.95% uptime across three regions.</p>
      <p>Customer adoption expanded steadily across enterprise accounts while support response times stayed below target SLA thresholds throughout the entire quarter.</p>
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

    // 1b. Social post fixtures for Quick-Check adapters
    if (req.method === 'GET' && url.pathname === '/fixture-x') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html data-gemini-test-platform="x">
  <head><title>X Post Fixture</title></head>
  <body style="font-family: sans-serif; max-width: 600px; margin: 40px auto; padding: 16px;">
    <article data-testid="tweet" style="border: 1px solid #cbd5e1; border-radius: 12px; padding: 16px;">
      <div data-testid="User-Name"><strong>Ada</strong> <span>@ada</span></div>
      <a href="/ada/status/12345"><time datetime="2026-12-20T10:00:00Z">5m</time></a>
      <div data-testid="tweetText" style="margin: 12px 0;">New grid battery deployments cut peak electricity prices by 35% in Q4.</div>
      <div role="group" style="display: flex; gap: 12px; align-items: center; justify-content: space-between;">
        <div style="display: flex; gap: 12px; align-items: center;">
          <button data-testid="reply" type="button">Reply</button>
          <button data-testid="retweet" type="button">Repost</button>
          <button data-testid="like" type="button">Like</button>
        </div>
        <div id="x-right-cluster" style="display: flex; gap: 6px; align-items: center;">
          <button aria-label="Grok actions" type="button" style="border: 1px solid #cbd5e1; border-radius: 9999px; width: 28px; height: 28px; background: #fff; cursor: pointer;">G</button>
          <button data-testid="bookmark" aria-label="Bookmark" type="button" style="border: 1px solid #cbd5e1; border-radius: 9999px; width: 28px; height: 28px; background: #fff; cursor: pointer;">B</button>
          <button aria-label="Share post" type="button" style="border: 1px solid #cbd5e1; border-radius: 9999px; width: 28px; height: 28px; background: #fff; cursor: pointer;">S</button>
        </div>
      </div>
    </article>
  </body>
</html>`);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/fixture-linkedin') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html data-gemini-test-platform="linkedin">
  <head><title>LinkedIn Post Fixture</title></head>
  <body style="font-family: sans-serif; max-width: 600px; margin: 40px auto; padding: 16px;">
    <div class="feed-shared-update-v2" style="border: 1px solid #cbd5e1; border-radius: 12px; padding: 16px;">
      <div class="update-components-actor__name" style="font-weight: 600;">Grace Hopper</div>
      <div class="feed-shared-update-v2__description" style="margin: 12px 0;">
        Launched our latest compiler verification milestone with 40% fewer regressions in production.
      </div>
      <div class="feed-shared-social-action-bar" style="display: flex; gap: 12px; align-items: center;">
        <button type="button">Like</button>
        <button type="button">Comment</button>
      </div>
    </div>
  </body>
</html>`);
      return;
    }

    // 2. Signed-in gemini.google.com web session HTML + HTTP RPC endpoints (ZERO tab creation!)
    const framePayload = (payload) => {
      const json = JSON.stringify(payload);
      return `)]}'\n\n${json.length + 1}\n${json}\n`;
    };

    if (req.method === 'GET' && url.pathname === '/gemini-web') {
      const initialThread = url.searchParams.get('thread') || '';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html>
  <head><title>Gemini (Signed-in Web Session Mock)</title></head>
  <body>
    <main id="chat-feed">${
      initialThread === 'personal'
        ? '<model-response><message-content><p>User personal chat — DO NOT TOUCH</p></message-content></model-response>'
        : ''
    }</main>
    <script>
      window.WIZ_global_data = {
        "SNlM0e": "e2e_snlm0e_token",
        "cfb2h": "boq_assistant-bard-web-server_e2e",
        "FdrFJe": "e2e_fsid_123",
        "TuX5cc": "en",
        "qKIAYe": "feeds/mcudyrk2a4khkz"
      };
    </script>
  </body>
</html>`);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/upload') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('/contrib_service/e2e_uploaded_notes');
      return;
    }

    if (req.method === 'POST' && url.pathname === '/_/BardChatUi/data/batchexecute') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const rpcId = url.searchParams.get('rpcids');
      if (rpcId === 'MUAZcd') {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        const params = new URLSearchParams(rawBody);
        const fReq = JSON.parse(params.get('f.req') || '[]');
        const args = JSON.parse(fReq?.[0]?.[0]?.[1] || '[]');
        const cid = String(args?.[2]?.[0] || '');
        const title = String(args?.[2]?.[1] || '');
        renamedChats.push({ cid, title });
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(
          framePayload([
            [
              'wrb.fr',
              'MUAZcd',
              JSON.stringify([null, [cid, title, null, null, null, [1790769743, 0], null, null, null, 2]]),
              null,
              null,
              null,
              'generic',
            ],
          ])
        );
        return;
      }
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

    if (
      req.method === 'POST' &&
      url.pathname === '/_/BardChatUi/data/assistant.lamda.BardFrontendService/StreamGenerate'
    ) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const bodyParams = new URLSearchParams(rawBody);
      const fReq = JSON.parse(bodyParams.get('f.req') || '[]');
      const inner = JSON.parse(fReq[1] || '[]');
      const prompt = String(inner?.[0]?.[0] || '');
      const meta = inner?.[2] || [];
      const existingCid = typeof meta[0] === 'string' && meta[0] ? meta[0] : '';

      const modelHeader = String(req.headers['x-goog-ext-525001261-jspb'] || '');
      const currentModel = modelHeader.includes('56fdd199312815e2')
        ? 'Thinking'
        : modelHeader.includes('e6fa609c3fa255c0')
          ? 'Pro'
          : 'Fast';

      server._e2eThreadCounter = (server._e2eThreadCounter || 0) + 1;
      const cid = existingCid || `c_ext-${server._e2eThreadCounter}`;
      const rid = `r_${server._e2eThreadCounter}`;
      const rcid = `rc_${server._e2eThreadCounter}`;

      const findRef = (tree, needle) => {
        for (const line of tree.split('\n')) {
          if (line.toLowerCase().includes(needle.toLowerCase())) {
            const m = /^\[(e\d+)\]/.exec(line.trim());
            if (m) return m[1];
          }
        }
        return null;
      };

      let replyText = `Echo (${currentModel} | ${cid}): ${prompt.slice(0, 60)}`;
      let thoughtText = '';

      if (prompt.includes('Fact-check this post.')) {
        replyText = '**Fact-check verdict:** Claim verified with context.\n- Grid battery costs fell.\n- Peak prices dropped 35%.\n\n```js\nconst savings = 0.35;\n```';
      } else if (prompt.includes('Give me one key takeaway')) {
        replyText = '**Follow-up:** Storage lowers evening price spikes.';
      } else if (prompt.includes('Explain this post clearly')) {
        replyText = '**Explanation:** Lower battery costs make evening discharge profitable.';
      } else if (prompt.includes('Draft 3 natural, concise reply options')) {
        replyText = '1. Great data point on Q4 grid storage.\n2. Which region saw the biggest drop?\n3. Curious how this scales into winter.';
      } else if (prompt.includes('Is this sustainable?')) {
        replyText = '**Answer:** Yes, manufacturing scale continues to lower costs.';
      } else if (prompt.includes('[Source: LinkedIn post]')) {
        replyText = 'LinkedIn takeaways: Key product milestone.';
      } else if (prompt.includes('Explain this clearly:')) {
        replyText = 'Selection Explain OK ($4.2M)';
      } else if (prompt.includes('Summarize this concisely:')) {
        replyText = 'Selection Summarize OK ($4.2M)';
      } else if (prompt.includes('Translate this into clear natural English')) {
        replyText = 'Selection Translate OK ($4.2M)';
      } else if (prompt.includes('Rewrite this to be clearer, sharper')) {
        replyText = 'Selection Rewrite OK ($4.2M)';
      } else if (prompt.includes('What is the uptime?')) {
        replyText = 'Selection Ask OK (99.95% uptime)';
      } else if (prompt.includes('Summarize the revenue')) {
        thoughtText = 'Checking active page revenue figures...';
        replyText = `[${currentModel} | ${cid}] Quarterly revenue reached **\$4.2M** with **99.95%** uptime.`;
      } else if (prompt.includes('Follow-up in canvas chat')) {
        replyText = `Resumed thread ${cid} cleanly!`;
      } else if (prompt.includes('Inspect attached notes')) {
        replyText = `[${currentModel} | ${cid}] Canvas note received.\n\n\`\`\`html\n<h1>Canvas Preview OK</h1>\n\`\`\``;
      } else if (prompt.includes('Fill Full Name with Alice') && !prompt.startsWith('[Tool Result:')) {
        replyText = '```gemini_tool\n{"name": "read_page", "args": {}}\n```';
      } else if (prompt.includes('[Tool Result: read_page]')) {
        const jsonMatch = prompt.match(/\[Tool Result: read_page\]\s*```json\s*([\s\S]*?)```/);
        const parsed = jsonMatch ? JSON.parse(jsonMatch[1]) : {};
        const tree = parsed.tree || '';
        const nameRef = findRef(tree, 'Full Name') || 'e1';
        server._cachedApplyRef = findRef(tree, 'Apply Changes') || 'e3';
        const call = JSON.stringify({ name: 'type_text', args: { ref: nameRef, text: 'Alice' } });
        replyText = `\`\`\`gemini_tool\n${call}\n\`\`\``;
      } else if (prompt.includes('[Tool Result: type_text]')) {
        const call = JSON.stringify({
          name: 'click_element',
          args: { ref: server._cachedApplyRef || 'e3' },
        });
        replyText = `\`\`\`gemini_tool\n${call}\n\`\`\``;
      } else if (prompt.includes('[Tool Result: click_element]')) {
        replyText = `Completed via Gemini Web (${currentModel})! Filled Full Name with **Alice** and clicked **Apply Changes**.`;
      }

      const cand = new Array(38).fill(null);
      cand[0] = rcid;
      cand[1] = [replyText];
      if (thoughtText) cand[37] = [[thoughtText]];

      const innerResp = new Array(26).fill(null);
      innerResp[1] = [cid, rid];
      innerResp[4] = [cand];

      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(framePayload([['wrb.fr', null, JSON.stringify(innerResp)]]));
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
      resolve({ server, port: addr.port, renamedChats });
    });
  });
}

async function run() {
  if (!fs.existsSync(DIST)) {
    throw new Error('dist/ not found. Run npm run build first.');
  }

  const { server, port, renamedChats } = await startMockServer();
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
    const baselinePageCount = context.pages().length;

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
    await sidepanelPage.waitForSelector('[data-testid="model-switcher-popover"] button:has-text("Thinking")', { timeout: 10000 });
    await saveShot(sidepanelPage, '01-model-switcher.png');
    await sidepanelPage.click('[data-testid="model-switcher-popover"] button:has-text("Thinking")');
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
      () => document.body.innerText.includes('Resumed thread c_ext-'),
      null,
      { timeout: 15000 }
    );
    await sidepanelPage.waitForSelector('[data-testid="send-btn"]', { timeout: 10000 });

    // Verify Gemini Web chat titles were auto-prefixed with [Panel] via MUAZcd RPC
    const renameDeadline = Date.now() + 5000;
    while (
      Date.now() < renameDeadline &&
      !renamedChats.some((entry) => entry.title.startsWith('[Panel] '))
    ) {
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.ok(
      renamedChats.some((entry) => entry.title.startsWith('[Panel] ')),
      `Expected MUAZcd rename with [Panel] prefix, got: ${JSON.stringify(renamedChats)}`
    );

    // Verify reloading Side Panel restores the active conversation automatically
    await sidepanelPage.reload({ waitUntil: 'domcontentloaded' });
    await sidepanelPage.waitForSelector('[data-testid="send-btn"]', { timeout: 10000 });
    await sidepanelPage.waitForFunction(
      () => document.body.innerText.includes('Follow-up in canvas chat'),
      null,
      { timeout: 10000 }
    );

    // Verify clicking New Chat persists null so reload stays on blank New Chat screen
    await sidepanelPage.click('button[aria-label="New Chat"]');
    await sidepanelPage.waitForFunction(
      () => !document.body.innerText.includes('Follow-up in canvas chat'),
      null,
      { timeout: 5000 }
    );
    await sidepanelPage.reload({ waitUntil: 'domcontentloaded' });
    await sidepanelPage.waitForSelector('[data-testid="send-btn"]', { timeout: 10000 });
    await sidepanelPage.waitForTimeout(300);
    const bodyAfterNewChatReload = await sidepanelPage.evaluate(() => document.body.innerText);
    assert.ok(
      !bodyAfterNewChatReload.includes('Follow-up in canvas chat'),
      'Expected reload after New Chat to stay on blank New Chat screen'
    );

    // Verify ZERO extra Gemini tabs were created anywhere during session check, model switch, chats, or history resume
    assert.equal(
      context.pages().length,
      baselinePageCount,
      `Expected zero extra tabs to be created (baseline=${baselinePageCount}, actual=${context.pages().length})`
    );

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

    // 7. Exhaustive button & toolbar E2E checks (Web mode)
    await sidepanelPage.click('[data-testid="provider-web-btn"]');
    await sidepanelPage.click('button[title="Back to chat"]');
    await sidepanelPage.click('button[aria-label="New Chat"]');

    // ActiveTabBar: Page toggle, Tabs popover open + outside-click close
    await sidepanelPage.click('[data-testid="tabbar-page-btn"]');
    await sidepanelPage.click('[data-testid="tabbar-page-btn"]');
    await sidepanelPage.click('[data-testid="tabbar-tabs-btn"]');
    await sidepanelPage.waitForSelector('[data-testid="tabbar-tabs-popover"]', { timeout: 5000 });
    await sidepanelPage.click('header');
    await sidepanelPage.waitForFunction(
      () => !document.querySelector('[data-testid="tabbar-tabs-popover"]'),
      null,
      { timeout: 5000 }
    );

    // PlusMenu: Attach selected text with empty selection shows notice, then Console logs & Annotated screenshot
    await sidepanelPage.click('[data-testid="plus-menu-btn"]');
    await sidepanelPage.click('button:has-text("Attach selected text")');
    await sidepanelPage.waitForSelector('[data-testid="action-notice-banner"]', { timeout: 5000 });

    await sidepanelPage.click('[data-testid="plus-menu-btn"]');
    await sidepanelPage.click('button:has-text("Attach console warnings & errors")');
    await sidepanelPage.waitForFunction(
      () => document.body.innerText.includes('Console ('),
      null,
      { timeout: 5000 }
    );

    await sidepanelPage.click('[data-testid="plus-menu-btn"]');
    await sidepanelPage.click('button:has-text("Annotated screenshot")');
    await sidepanelPage.waitForFunction(
      () => document.body.innerText.includes('Annotated ('),
      null,
      { timeout: 10000 }
    );

    // Toggle all 4 Gemini tool chips
    for (const toolId of ['deep_research', 'canvas', 'create_image', 'guided_learning']) {
      await sidepanelPage.click('[data-testid="plus-menu-btn"]');
      await sidepanelPage.click(`[data-testid="plus-tool-${toolId}"]`);
      await sidepanelPage.waitForSelector(`[data-testid="active-tool-chip-${toolId}"]`, { timeout: 5000 });
      await sidepanelPage.click(`button[aria-label^="Disable "]`);
    }

    // All 5 Floating Selection Toolbar buttons on /fixture with REAL mouse clicks (Open-panel mode)
    await fixturePage.bringToFront();
    const selectFixtureText = async () => {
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
    };

    const realClickToolbarAction = async (action) => {
      const coords = await fixturePage.evaluate((act) => {
        const host = document.getElementById('gemini-chrome-overlay-root');
        const btn = host?.shadowRoot?.querySelector(`button[data-action="${act}"]`);
        if (!btn) return null;
        const r = btn.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
      }, action);
      assert.ok(coords && coords.w > 0 && coords.h > 0, `Toolbar button "${action}" must have visible rect`);
      await fixturePage.mouse.click(coords.x, coords.y);
    };

    // Click 'ask' -> populates Side Panel composer strictly
    await selectFixtureText();
    await realClickToolbarAction('ask');
    await sidepanelPage.waitForFunction(
      () => {
        const ta = document.querySelector('textarea');
        return (
          ta &&
          ta.value.includes('Regarding this text') &&
          ta.value.includes('Quarterly revenue reached $4.2M')
        );
      },
      null,
      { timeout: 10000 }
    );

    // Click Explain, Summarize, Translate, Rewrite -> verify exact prompt AND exact mock Gemini reply for EACH
    const expectedActions = [
      ['explain', 'Explain this clearly:', 'Selection Explain OK ($4.2M)'],
      ['summarize', 'Summarize this concisely:', 'Selection Summarize OK ($4.2M)'],
      ['translate', 'Translate this into clear natural English', 'Selection Translate OK ($4.2M)'],
      ['rewrite', 'Rewrite this to be clearer, sharper, and more polished:', 'Selection Rewrite OK ($4.2M)'],
    ];
    for (const [action, expectedPrompt, expectedReply] of expectedActions) {
      await sidepanelPage.click('button[aria-label="New Chat"]');
      await fixturePage.bringToFront();
      await selectFixtureText();
      await realClickToolbarAction(action);
      await sidepanelPage.waitForFunction(
        ([phrase, reply]) => {
          const text = document.body.innerText;
          return text.includes(phrase) && text.includes(reply) && !document.querySelector('[data-testid="stop-run-btn"]');
        },
        [expectedPrompt, expectedReply],
        { timeout: 15000 }
      );
    }

    // Mic button in sidepanel shows visible feedback (never silent no-op)
    await sidepanelPage.click('[data-testid="mic-btn"]');
    await sidepanelPage.waitForSelector('[data-testid="voice-notice"]', { timeout: 5000 });

    // Workflows & Schedules drawers render and toggle forms cleanly
    await sidepanelPage.click('button[aria-label="Workflows & Shortcuts"]');
    await sidepanelPage.click('button:has-text("New Shortcut")');
    await sidepanelPage.waitForSelector('button:has-text("Save Shortcut")', { timeout: 5000 });
    await sidepanelPage.click('button[aria-label="Scheduled Tasks"]');
    await sidepanelPage.click('button:has-text("New")');
    await sidepanelPage.waitForSelector('button:has-text("Create Schedule")', { timeout: 5000 });

    assert.deepEqual(panelErrors, [], `Unexpected sidepanel errors: ${panelErrors.join('; ')}`);

    // Docked Side Panel renders Detach button
    await sidepanelPage.waitForSelector('[data-testid="detach-panel-btn"]', { timeout: 5000 });

    // Test Closed-Panel mode: close Side Panel so connectedPorts.size === 0
    await sidepanelPage.close();
    await fixturePage.bringToFront();
    await fixturePage.waitForTimeout(500);

    // Helper to grab the real embedded Side Panel iframe inside the Shadow DOM overlay
    const waitForEmbeddedFrame = async (page) => {
      await page.waitForFunction(
        () => {
          const host = document.getElementById('gemini-chrome-overlay-root');
          const shell = host?.shadowRoot?.querySelector('[data-testid="gemini-embedded-panel"]');
          const iframe = host?.shadowRoot?.querySelector('[data-testid="gemini-embedded-iframe"]');
          return Boolean(shell && getComputedStyle(shell).display === 'flex' && iframe);
        },
        null,
        { timeout: 10000 }
      );
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline) {
        const frame = page.frames().find((f) => f.url().includes('embedded.html?embedded=1'));
        if (frame) {
          await frame.waitForSelector('[data-testid="model-switcher-btn"]', { timeout: 10000 });
          return frame;
        }
        await page.waitForTimeout(100);
      }
      throw new Error('Timed out waiting for embedded Side Panel iframe');
    };

    const clickShadowBtn = async (page, selector) => {
      const coords = await page.evaluate((sel) => {
        const host = document.getElementById('gemini-chrome-overlay-root');
        const btn = host?.shadowRoot?.querySelector(sel);
        if (!btn) return null;
        const r = btn.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, selector);
      assert.ok(coords, `Expected shadow button ${selector} to exist`);
      await page.mouse.click(coords.x, coords.y);
    };

    // Closed-panel Explain -> opens embedded Side Panel UI box (dark theme forced) and streams Gemini response
    await selectFixtureText();
    await realClickToolbarAction('explain');
    const fixtureEmbeddedFrame = await waitForEmbeddedFrame(fixturePage);
    const hasDarkTheme = await fixtureEmbeddedFrame.evaluate(() =>
      document.documentElement.classList.contains('dark')
    );
    assert.ok(hasDarkTheme, 'Expected embedded Side Panel iframe to force dark theme');
    await fixtureEmbeddedFrame.waitForFunction(
      () => document.body.innerText.includes('Selection Explain OK ($4.2M)'),
      null,
      { timeout: 15000 }
    );
    await fixtureEmbeddedFrame.waitForSelector('[data-testid="send-btn"]', { timeout: 10000 });
    await clickShadowBtn(fixturePage, '[data-testid="gemini-embedded-close"]');
    await fixturePage.waitForFunction(
      () => {
        const host = document.getElementById('gemini-chrome-overlay-root');
        return !host?.shadowRoot?.querySelector('[data-testid="gemini-embedded-iframe"]');
      },
      null,
      { timeout: 5000 }
    );

    // Closed-panel Ask -> opens embedded Side Panel UI box with pre-filled composer textarea
    await selectFixtureText();
    await realClickToolbarAction('ask');
    const fixtureAskFrame = await waitForEmbeddedFrame(fixturePage);
    await fixtureAskFrame.waitForFunction(
      () => {
        const ta = document.querySelector('textarea');
        return ta && ta.value.includes('Quarterly revenue reached $4.2M');
      },
      null,
      { timeout: 10000 }
    );
    await fixtureAskFrame.fill('textarea', 'What is the uptime?\n\n> Quarterly revenue reached $4.2M with 99.95% uptime.');
    await fixtureAskFrame.click('[data-testid="send-btn"]');
    await fixtureAskFrame.waitForFunction(
      () => document.body.innerText.includes('Selection Ask OK (99.95% uptime)'),
      null,
      { timeout: 15000 }
    );
    await clickShadowBtn(fixturePage, '[data-testid="gemini-embedded-close"]');

    // 8. Quick-Check buttons (X embedded Side Panel box -> Expand/Compact -> Follow-up -> Detach Popup -> Minimize back -> LinkedIn -> Universal Hover Pill)
    const xPage = await context.newPage();
    await xPage.goto(`${baseUrl}/fixture-x`, { waitUntil: 'domcontentloaded' });
    await xPage.evaluate(() => {
      window.__hostKeyHits = [];
      document.addEventListener('keydown', (e) => window.__hostKeyHits.push(e.key));
    });
    await xPage.waitForSelector('[data-gemini-qc-btn="x"]', { timeout: 10000 });

    // Verify X Gemini button is icon-only SVG placed inside #x-right-cluster right between Grok and Bookmark
    const xBtnInfo = await xPage.evaluate(() => {
      const btn = document.querySelector('[data-gemini-qc-btn="x"]');
      const cluster = document.getElementById('x-right-cluster');
      const children = cluster ? Array.from(cluster.children) : [];
      return {
        exists: Boolean(btn),
        hasSvg: Boolean(btn?.querySelector('svg')),
        text: btn?.textContent || '',
        inCluster: btn?.parentElement === cluster,
        prevAria: children[0]?.getAttribute('aria-label'),
        selfIsSecond: children[1] === btn,
        nextTestId: children[2]?.getAttribute('data-testid'),
      };
    });
    assert.ok(xBtnInfo.exists && xBtnInfo.hasSvg, `Expected Gemini SVG icon button on X, got: ${JSON.stringify(xBtnInfo)}`);
    assert.equal(xBtnInfo.text, '', 'Expected X Gemini button to have no text label');
    assert.ok(xBtnInfo.inCluster && xBtnInfo.selfIsSecond, `Expected X Gemini button next to Grok & Bookmark, got: ${JSON.stringify(xBtnInfo)}`);
    assert.equal(xBtnInfo.prevAria, 'Grok actions');
    assert.equal(xBtnInfo.nextTestId, 'bookmark');

    // Verify Universal Hover Pill NEVER appears on X posts
    await xPage.hover('article[data-testid="tweet"]');
    await xPage.waitForTimeout(150);
    const xHasPill = await xPage.evaluate(() => {
      const host = document.getElementById('gemini-chrome-overlay-root');
      const pill = host?.shadowRoot?.querySelector('[data-testid="gemini-universal-qc-pill"]');
      return Boolean(pill && getComputedStyle(pill).display !== 'none');
    });
    assert.equal(xHasPill, false, 'Expected Universal Hover Pill to be suppressed on X');
    await saveShot(xPage, 'x-post-gemini-icon.png');

    await xPage.click('[data-gemini-qc-btn="x"]');
    await xPage.waitForFunction(
      () => {
        const host = document.getElementById('gemini-chrome-overlay-root');
        const btn = host?.shadowRoot?.querySelector('[data-testid="qc-action-fact_check"]');
        return Boolean(btn);
      },
      null,
      { timeout: 5000 }
    );

    await clickShadowBtn(xPage, '[data-testid="qc-action-fact_check"]');
    const xEmbeddedFrame = await waitForEmbeddedFrame(xPage);

    // Verify full Side Panel UI renders inside embedded box (Model Switcher, Ask/Agent, + menu, Mic, textarea, Attach & Detach buttons)
    await xEmbeddedFrame.waitForSelector('[data-testid="model-switcher-btn"]', { timeout: 5000 });
    await xEmbeddedFrame.waitForSelector('[data-testid="plus-menu-btn"]', { timeout: 5000 });
    await xEmbeddedFrame.waitForSelector('[data-testid="mic-btn"]', { timeout: 5000 });
    await xEmbeddedFrame.waitForSelector('[data-testid="attach-panel-btn"]', { timeout: 5000 });
    await xEmbeddedFrame.waitForSelector('[data-testid="detach-panel-btn"]', { timeout: 5000 });
    const xDarkTheme = await xEmbeddedFrame.evaluate(() =>
      document.documentElement.classList.contains('dark')
    );
    assert.ok(xDarkTheme, 'Expected X embedded Side Panel to have dark theme');

    // Verify Markdown rendering inside embedded Side Panel UI
    await xEmbeddedFrame.waitForFunction(
      () => Boolean(
        document.querySelector('strong') &&
          document.body.innerText.includes('Fact-check verdict:') &&
          document.querySelectorAll('li').length >= 2 &&
          document.querySelector('.gemini-code-copy') &&
          !document.body.innerText.includes('**')
      ),
      null,
      { timeout: 15000 }
    );

    // Test Expand -> Compact (real width + height increase!) and save screenshots
    await saveShot(xPage, 'embedded-panel-compact.png');
    const compactRect = await xPage.evaluate(() => {
      const host = document.getElementById('gemini-chrome-overlay-root');
      const shell = host?.shadowRoot?.querySelector('[data-testid="gemini-embedded-panel"]');
      const r = shell.getBoundingClientRect();
      return { width: r.width, height: r.height };
    });
    await clickShadowBtn(xPage, '[data-testid="gemini-embedded-expand"]');
    await xPage.waitForTimeout(250);
    await saveShot(xPage, 'embedded-panel-expanded.png');
    const expandedInfo = await xPage.evaluate(() => {
      const host = document.getElementById('gemini-chrome-overlay-root');
      const shell = host?.shadowRoot?.querySelector('[data-testid="gemini-embedded-panel"]');
      const btn = host?.shadowRoot?.querySelector('[data-testid="gemini-embedded-expand"]');
      const r = shell.getBoundingClientRect();
      return {
        hasClass: shell?.classList.contains('is-expanded'),
        label: btn?.getAttribute('aria-label'),
        tip: btn?.getAttribute('data-tip'),
        width: r.width,
        height: r.height,
      };
    });
    assert.ok(expandedInfo.hasClass, 'Expected embedded shell to have is-expanded class');
    assert.equal(expandedInfo.label, 'Compact');
    assert.equal(expandedInfo.tip, 'Compact');
    assert.ok(
      expandedInfo.width > compactRect.width + 150,
      `Expected expanded width > compact width + 150 (compact=${compactRect.width}, expanded=${expandedInfo.width})`
    );
    assert.ok(
      expandedInfo.height > compactRect.height + 50,
      `Expected expanded height > compact height + 50 (compact=${compactRect.height}, expanded=${expandedInfo.height})`
    );
    await clickShadowBtn(xPage, '[data-testid="gemini-embedded-expand"]');
    await xPage.waitForTimeout(220);

    // Send a follow-up question directly inside the embedded Side Panel textarea (zero host hotkey leaks!)
    await xEmbeddedFrame.click('textarea');
    await xPage.keyboard.type('Give me one key takeaway');
    const hostKeysAfterFollowup = await xPage.evaluate(() => window.__hostKeyHits);
    assert.deepEqual(
      hostKeysAfterFollowup,
      [],
      `Expected zero host keydown leaks while typing in embedded iframe textarea, got: ${JSON.stringify(hostKeysAfterFollowup)}`
    );
    await xEmbeddedFrame.click('[data-testid="send-btn"]');
    await xEmbeddedFrame.waitForFunction(
      () =>
        document.body.innerText.includes('Storage lowers evening price spikes.') &&
        document.body.innerText.includes('Give me one key takeaway'),
      null,
      { timeout: 15000 }
    );

    // Detach embedded Side Panel box directly into a Detached Popup window (sidepanel.html?detached=1)
    const popupPromise = context.waitForEvent('page', { timeout: 10000 });
    await xEmbeddedFrame.click('[data-testid="detach-panel-btn"]');
    const detachedPopup = await popupPromise;
    const popupErrors = [];
    detachedPopup.on('pageerror', (err) => popupErrors.push(err.message));
    detachedPopup.on('console', (msg) => {
      if (msg.type() === 'error') popupErrors.push(msg.text());
    });
    await detachedPopup.waitForLoadState('domcontentloaded');
    await detachedPopup.waitForSelector('[data-testid="attach-panel-btn"]', { timeout: 10000 }).catch(async (err) => {
      const info = await detachedPopup.evaluate(() => ({
        url: location.href,
        html: document.body.innerHTML.slice(0, 400),
      })).catch(() => ({ url: detachedPopup.url(), html: '<eval failed>' }));
      throw new Error(`detachedPopup missing attach-panel-btn: ${JSON.stringify(info)} errors=${JSON.stringify(popupErrors)} cause=${err.message}`);
    });
    await detachedPopup.waitForSelector('[data-testid="minimize-quick-card-btn"]', { timeout: 10000 });
    await detachedPopup.waitForFunction(
      () =>
        document.body.innerText.includes('Claim verified with context.') &&
        document.body.innerText.includes('Storage lowers evening price spikes.'),
      null,
      { timeout: 10000 }
    );
    // Verify embedded box closed on X page after detaching
    await xPage.waitForFunction(
      () => {
        const host = document.getElementById('gemini-chrome-overlay-root');
        return !host?.shadowRoot?.querySelector('[data-testid="gemini-embedded-iframe"]');
      },
      null,
      { timeout: 5000 }
    );

    // Minimize back from Detached Popup -> Embedded floating Side Panel box on X tab
    await xPage.bringToFront();
    await detachedPopup.click('[data-testid="minimize-quick-card-btn"]');
    const xReopenedFrame = await waitForEmbeddedFrame(xPage);
    await xReopenedFrame.waitForFunction(
      () => document.body.innerText.includes('Storage lowers evening price spikes.'),
      null,
      { timeout: 10000 }
    );

    // Close embedded box -> test remaining Quick-Check popover buttons: Explain, Draft reply, Ask..., Popup toggle
    await clickShadowBtn(xPage, '[data-testid="gemini-embedded-close"]');
    await xPage.waitForFunction(
      () => !document.getElementById('gemini-chrome-overlay-root')?.shadowRoot?.querySelector('[data-testid="gemini-embedded-iframe"]'),
      null,
      { timeout: 5000 }
    );

    await xPage.click('[data-gemini-qc-btn="x"]');
    await clickShadowBtn(xPage, '[data-testid="qc-action-explain"]');
    const xExplainFrame = await waitForEmbeddedFrame(xPage);
    await xExplainFrame.waitForFunction(
      () => document.body.innerText.includes('Lower battery costs make evening discharge profitable.'),
      null,
      { timeout: 15000 }
    );
    await clickShadowBtn(xPage, '[data-testid="gemini-embedded-close"]');

    await xPage.click('[data-gemini-qc-btn="x"]');
    await clickShadowBtn(xPage, '[data-testid="qc-action-reply"]');
    const xReplyFrame = await waitForEmbeddedFrame(xPage);
    await xReplyFrame.waitForFunction(
      () => document.body.innerText.includes('Great data point on Q4 grid storage.'),
      null,
      { timeout: 15000 }
    );
    await clickShadowBtn(xPage, '[data-testid="gemini-embedded-close"]');

    // Toggle Popup: Off -> Popup: On and click Summarize -> opens Detached Popup directly
    const popupPromise2 = context.waitForEvent('page', { timeout: 10000 });
    await xPage.click('[data-gemini-qc-btn="x"]');
    const initialToggleText = await xPage.evaluate(() => {
      const host = document.getElementById('gemini-chrome-overlay-root');
      return host?.shadowRoot?.querySelector('[data-testid="qc-popup-toggle"]')?.textContent;
    });
    assert.equal(initialToggleText, 'Popup: Off');
    await clickShadowBtn(xPage, '[data-testid="qc-popup-toggle"]');
    const activeToggleText = await xPage.evaluate(() => {
      const host = document.getElementById('gemini-chrome-overlay-root');
      return host?.shadowRoot?.querySelector('[data-testid="qc-popup-toggle"]')?.textContent;
    });
    assert.equal(activeToggleText, 'Popup: On');
    await clickShadowBtn(xPage, '[data-testid="qc-action-summarize"]');
    const detachedPopup2 = await popupPromise2;
    await detachedPopup2.waitForLoadState('domcontentloaded');
    await detachedPopup2.waitForSelector('[data-testid="attach-panel-btn"]', { timeout: 10000 });

    // LinkedIn post Check -> streams into the open Detached Popup window
    const liPage = await context.newPage();
    await liPage.goto(`${baseUrl}/fixture-linkedin`, { waitUntil: 'domcontentloaded' });
    await liPage.waitForSelector('[data-gemini-qc-btn="linkedin"]', { timeout: 10000 });
    await liPage.click('[data-gemini-qc-btn="linkedin"]');
    await clickShadowBtn(liPage, '[data-testid="qc-action-summarize"]');
    await detachedPopup2.waitForFunction(
      () => document.body.innerText.includes('LinkedIn takeaways: Key product milestone.'),
      null,
      { timeout: 15000 }
    );

    // Click Attach to Side Panel inside Detached Popup -> opens docked Side Panel & closes popup
    const popupClosePromise = detachedPopup2
      .waitForEvent('close', { timeout: 6000 })
      .then(() => true)
      .catch(() => false);
    await detachedPopup2.click('[data-testid="attach-panel-btn"]');
    const popupClosed = await popupClosePromise;
    assert.ok(popupClosed, 'Expected clicking Attach to Side Panel to close the Detached Popup');

    // Universal hover pill on generic /fixture <article>
    await fixturePage.bringToFront();
    await fixturePage.hover('article');
    await fixturePage.waitForFunction(
      () => {
        const host = document.getElementById('gemini-chrome-overlay-root');
        const pill = host?.shadowRoot?.querySelector('[data-testid="gemini-universal-qc-pill"]');
        return Boolean(
          pill &&
            getComputedStyle(pill).display !== 'none' &&
            pill.querySelector('svg') &&
            pill.textContent === ''
        );
      },
      null,
      { timeout: 5000 }
    );
    const pillCoords = await fixturePage.evaluate(() => {
      const host = document.getElementById('gemini-chrome-overlay-root');
      const pill = host?.shadowRoot?.querySelector('[data-testid="gemini-universal-qc-pill"]');
      const r = pill.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await fixturePage.mouse.click(pillCoords.x, pillCoords.y);
    await fixturePage.waitForFunction(
      () => {
        const host = document.getElementById('gemini-chrome-overlay-root');
        const pop = host?.shadowRoot?.querySelector('[data-testid="gemini-qc-popover"]');
        return pop && getComputedStyle(pop).display !== 'none';
      },
      null,
      { timeout: 5000 }
    );

    // 9. Options page + ?requestMic=1 permission banner render cleanly
    const optionsPage = await context.newPage();
    const optionsErrors = [];
    optionsPage.on('pageerror', (err) => optionsErrors.push(err.message));
    await optionsPage.goto(`chrome-extension://${extensionId}/options.html?requestMic=1`, {
      waitUntil: 'domcontentloaded',
    });
    await optionsPage.waitForSelector('h1:has-text("Side Panel Agent for Gemini")', { timeout: 10000 });
    await optionsPage.waitForSelector('[data-testid="mic-permission-banner"]', { timeout: 5000 });
    await optionsPage.waitForSelector('[data-testid="grant-mic-btn"]', { timeout: 5000 });

    assert.deepEqual(optionsErrors, [], `Unexpected options errors: ${optionsErrors.join('; ')}`);

    console.log(
      'E2E PASS: Model Switcher (Fast -> Thinking), + Menu (Files, Page Context, Canvas, Console, Annotated), All 5 Floating Selection Toolbar Actions (Real Mouse Clicks, Open-Panel + Closed-Panel Inline Card & Ask Box), Mic Notice, Options Mic Banner, Workflows/Schedules, Ask & Agent Approvals, and API Key mode verified!'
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
