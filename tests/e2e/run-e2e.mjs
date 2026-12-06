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

function findRefFromTree(tree, needle) {
  const lines = String(tree || '').split('\n');
  for (const line of lines) {
    if (line.toLowerCase().includes(needle.toLowerCase())) {
      const m = /^\[(e\d+)\]/.exec(line.trim());
      if (m) return m[1];
    }
  }
  return null;
}

function startMockServer() {
  const requests = [];
  let cachedApplyRef = null;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');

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
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      requests.push(body);

      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
      });

      const contents = body.contents || [];
      const lastTurn = contents[contents.length - 1] || { parts: [] };
      const lastPart = lastTurn.parts?.[lastTurn.parts.length - 1] || {};
      const userText = lastTurn.parts?.map((p) => p.text || '').join('\n') || '';

      if (!lastPart.functionResponse && userText.includes('Summarize the revenue')) {
        assert.ok(
          userText.includes('$4.2M'),
          'Expected active page text ($4.2M) to be attached in Ask Mode prompt'
        );
        writeSseChunk(res, {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [{ thought: true, text: 'Reading attached Acme Portal page context.' }],
              },
            },
          ],
        });
        writeSseChunk(res, {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [{ text: 'Quarterly revenue reached **$4.2M** with **99.95%** uptime.' }],
              },
              finishReason: 'STOP',
            },
          ],
          usageMetadata: { totalTokenCount: 120 },
        });
        res.end();
        return;
      }

      if (!lastPart.functionResponse && userText.includes('Fill Full Name with Alice')) {
        writeSseChunk(res, {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  { thought: true, text: 'First read the page to locate element refs.' },
                  {
                    functionCall: { id: 'call_read', name: 'read_page', args: {} },
                    thoughtSignature: 'E2E_SIG_1',
                  },
                ],
              },
            },
          ],
        });
        res.end();
        return;
      }

      if (lastPart.functionResponse?.name === 'read_page') {
        const prevModelTurn = contents[contents.length - 2];
        assert.equal(
          prevModelTurn?.parts?.find((p) => p.functionCall)?.thoughtSignature,
          'E2E_SIG_1',
          'Expected thoughtSignature E2E_SIG_1 to be echoed back verbatim'
        );
        const tree = lastPart.functionResponse.response?.tree || '';
        const nameRef = findRefFromTree(tree, 'Full Name') || 'e1';
        cachedApplyRef = findRefFromTree(tree, 'Apply Changes') || 'e3';

        writeSseChunk(res, {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    functionCall: {
                      id: 'call_type',
                      name: 'type_text',
                      args: { ref: nameRef, text: 'Alice' },
                    },
                    thoughtSignature: 'E2E_SIG_2',
                  },
                ],
              },
            },
          ],
        });
        res.end();
        return;
      }

      if (lastPart.functionResponse?.name === 'type_text') {
        const allSigs = contents
          .flatMap((c) => c.parts || [])
          .map((p) => p.thoughtSignature)
          .filter(Boolean);
        assert.ok(allSigs.includes('E2E_SIG_1') && allSigs.includes('E2E_SIG_2'));

        writeSseChunk(res, {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    functionCall: {
                      id: 'call_click',
                      name: 'click_element',
                      args: { ref: cachedApplyRef || 'e3' },
                    },
                    thoughtSignature: 'E2E_SIG_3',
                  },
                ],
              },
            },
          ],
        });
        res.end();
        return;
      }

      if (lastPart.functionResponse?.name === 'click_element') {
        writeSseChunk(res, {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    text: 'Completed! Filled Full Name with **Alice** and clicked **Apply Changes**.',
                  },
                ],
              },
              finishReason: 'STOP',
            },
          ],
        });
        res.end();
        return;
      }

      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Unexpected mock prompt' } }));
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port, requests });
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

    // 1. Onboarding flow
    await sidepanelPage.waitForSelector('#onboarding-api-key', { timeout: 10000 });
    await saveShot(sidepanelPage, '01-onboarding.png');
    await sidepanelPage.fill('#onboarding-api-key', 'e2e-mock-key-123');
    await sidepanelPage.click('button:has-text("Advanced: Custom Base URL")');
    await sidepanelPage.fill('#onboarding-base-url', baseUrl);
    await sidepanelPage.click('button:has-text("Verify & Connect")');

    // 2. Main workspace + ActiveTabBar shows fixture page
    await sidepanelPage.waitForSelector('[data-testid="send-btn"]', { timeout: 10000 });
    await sidepanelPage.waitForFunction(
      () => document.body.innerText.includes('Acme Portal Demo'),
      null,
      { timeout: 10000 }
    );
    await saveShot(sidepanelPage, '02-workspace.png');

    // 3. Ask Mode test
    await sidepanelPage.click('button:has-text("Ask")');
    await sidepanelPage.fill('textarea', 'Summarize the revenue numbers on this page');
    await sidepanelPage.click('[data-testid="send-btn"]');
    await sidepanelPage.waitForFunction(
      () => document.body.innerText.includes('$4.2M') && document.body.innerText.includes('Thought process'),
      null,
      { timeout: 15000 }
    );
    await saveShot(sidepanelPage, '03-ask-mode.png');

    // 4. Agent Mode + Approval Flow + Real DOM execution test
    await sidepanelPage.click('button[aria-label="New Chat"]');
    await sidepanelPage.click('button:has-text("Agent")');
    await sidepanelPage.fill('textarea', 'Fill Full Name with Alice and click Apply Changes');
    await sidepanelPage.click('[data-testid="send-btn"]');

    // Approval #1: type_text
    await sidepanelPage.waitForSelector('[data-testid="approval-banner"]', { timeout: 15000 });
    await saveShot(sidepanelPage, '04-approval-banner.png');
    await sidepanelPage.click('[data-testid="approve-btn"]');

    // Approval #2: click_element
    await sidepanelPage.waitForSelector('[data-testid="approval-banner"]', { timeout: 15000 });
    await sidepanelPage.click('[data-testid="approve-btn"]');

    // Wait for completion message
    await sidepanelPage.waitForFunction(
      () =>
        document.body.innerText.includes('Completed! Filled Full Name with Alice and clicked Apply Changes.'),
      null,
      { timeout: 15000 }
    );
    await saveShot(sidepanelPage, '05-agent-complete.png');

    // Verify actual fixture page DOM updated!
    const fixtureStatus = await fixturePage.textContent('#status-result');
    assert.equal(fixtureStatus, 'Applied for Alice (starter)');

    // 5. Options page check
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

    console.log('E2E PASS: Onboarding, Ask Mode, Agent Mode approvals, real DOM mutation, thoughtSignature preservation, and Options UI verified!');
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
