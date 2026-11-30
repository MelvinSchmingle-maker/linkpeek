/**
 * Try "Summarise with LinkPeek" by hand, in a real Chrome window, with nothing
 * deployed and no keys: npm run demo
 *
 * 1. Builds the test version of the extension (dist-e2e).
 * 2. Starts the local test server (scripts/serve-test-pages.mjs). Its Story
 *    Search endpoint runs LinkPeek's real backend code with fixed search
 *    results and a scripted AI (e2e/backend/): the stories are made up, and
 *    nothing searches the web, calls an AI or costs money.
 * 3. Opens Playwright's Chromium with the extension loaded, on four test
 *    pages. The made-up news sites (*.example) are served by the test server.
 *
 * Right-click and choose "Summarise with LinkPeek" yourself. Close the browser
 * window, or press Ctrl+C, to stop. LINKPEEK_DEMO_HEADLESS=1 runs it without a
 * window (checks only).
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = fileURLToPath(new URL('..', import.meta.url));
const SERVER = 'http://127.0.0.1:4173';
const headless = process.env.LINKPEEK_DEMO_HEADLESS === '1';

const PAGES = [
  ['A news front page: right-click a headline', 'http://coastnews.example:4173/journey/index.html'],
  ['An article: right-click anywhere on it, or select a sentence and right-click', 'http://northernpost.example:4173/journey/seven-injured.html'],
  ['A social media post: right-click anywhere on the page', 'http://chirp.example:4173/journey/post.html'],
  ['An article behind a paywall: right-click anywhere on it', 'http://northernpost.example:4173/journey/paywalled.html'],
];

const up = async () => {
  try {
    return (await fetch(`${SERVER}/index.html`)).ok;
  } catch {
    return false;
  }
};

console.log('Building the test version of the extension...');
const built = spawnSync(process.execPath, ['scripts/build.mjs', '--e2e'], { cwd: root, stdio: 'inherit' });
if (built.status !== 0) process.exit(built.status ?? 1);

let server;
if (await up()) console.log('The test server is already running.');
else {
  console.log('Starting the test server...');
  server = spawn(process.execPath, ['scripts/serve-test-pages.mjs'], { cwd: root, stdio: 'inherit' });
  for (let i = 0; i < 100 && !(await up()); i++) await new Promise((r) => setTimeout(r, 200));
  if (!(await up())) {
    console.error('The test server did not start. Is something else using port 4173?');
    server.kill();
    process.exit(1);
  }
}

const extension = join(root, 'dist-e2e');
const profile = await mkdtemp(join(tmpdir(), 'linkpeek-demo-'));
let context;
try {
  context = await chromium.launchPersistentContext(profile, {
    headless,
    viewport: null,
    ...(process.env.LINKPEEK_CHROMIUM_PATH ? { executablePath: process.env.LINKPEEK_CHROMIUM_PATH } : {}),
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--host-resolver-rules=MAP demo.test 127.0.0.1, MAP *.example 127.0.0.1', '--window-size=1400,950'],
  });
} catch (e) {
  console.error(String(e).split('\n')[0]);
  console.error("\nChromium didn't start. If it isn't installed, run this once, then try again:\n  npx playwright install chromium");
  server?.kill();
  process.exit(1);
}

const stop = async () => {
  server?.kill();
  await rm(profile, { recursive: true, force: true }).catch(() => undefined);
};
context.on('close', () => void stop().then(() => process.exit(0)));
// Ctrl+C in the terminal stops it too (on a Mac, closing the window can leave Chromium running).
process.on('SIGINT', () => void context.close().catch(() => undefined).then(stop).then(() => process.exit(0)));

const [first] = context.pages();
for (const [i, [, url]] of PAGES.entries()) {
  const page = i === 0 && first ? first : await context.newPage();
  await page.goto(url);
}
await context.pages()[0]?.bringToFront();

console.log(`
LinkPeek test build is open in a Chromium window, on ${PAGES.length} tabs:
${PAGES.map(([what, url], i) => `  ${i + 1}. ${what}\n     ${url}`).join('\n')}

On each tab, right-click and choose "Summarise with LinkPeek" (on a link it may
be inside a "LinkPeek (test build)" submenu). The first time, LinkPeek shows
what it would send: press Search.

The stories are made up, the search results are fixed and the AI is scripted,
so it's free and works offline. Everything else is LinkPeek's real code.

To stop: close the browser window, or press Ctrl+C here.`);

if (headless) {
  // A check without a window: one summary of the article, through the same path as the right-click.
  const [worker] = context.serviceWorkers().length ? context.serviceWorkers() : [await context.waitForEvent('serviceworker')];
  const article = context.pages()[1];
  await worker.evaluate(() => chrome.storage.local.set({ storySearchConsent: true }));
  await worker.evaluate(async (url) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
    await globalThis.__linkpeekMenuClick({ menuItemId: 'linkpeek-summarise-page', frameId: 0, editable: false, pageUrl: url }, tab);
  }, article.url());
  const type = article.locator('[data-linkpeek="card"] .card.story .story-type');
  await type.waitFor({ timeout: 20_000 });
  console.log(`\nCheck: the article's popup says "${await type.textContent()}".`);
  await context.close();
}
