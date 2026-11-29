/**
 * Saves a screenshot of every card state, light and dark, into
 * docs/screenshots/part-02/. Skipped in normal test runs.
 * Run with: npm run screenshots
 */
import { expect, test, TEST_SERVER } from './fixtures';

const KEYS = ['full', 'clickbait', 'partial', 'insufficient', 'headline-only', 'inaccessible', 'summary-failed', 'link-warning', 'unsupported', 'loading'];

test.skip(!process.env.SCREENSHOTS, 'Set SCREENSHOTS=1 to capture screenshots');

for (const scheme of ['light', 'dark'] as const) {
  test(`screenshots (${scheme})`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.goto(`${TEST_SERVER}/news-front.html`);
    const dir = 'docs/screenshots/part-02';

    await page.locator('a[data-linkpeek-demo="full"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${dir}/idle-${scheme}.png`, clip: { x: 0, y: 0, width: 1100, height: 330 } });

    for (const key of KEYS) {
      const link = page.locator(`a[data-linkpeek-demo="${key}"]`);
      await link.evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await page.evaluate(() => window.scrollBy(0, -60));
      await page.locator(`a[data-linkpeek-demo="${key}"] + [data-linkpeek="icon"]`).getByRole('button').click();
      const card = page.locator('[data-linkpeek="card"] .card');
      await expect(card).toBeVisible();
      const l = (await link.boundingBox())!;
      const c = (await card.boundingBox())!;
      const x = Math.max(0, Math.min(l.x, c.x) - 16);
      const y = Math.max(0, Math.min(l.y, c.y) - 16);
      await page.screenshot({
        path: `${dir}/${key}-${scheme}.png`,
        clip: { x, y, width: Math.max(l.x + l.width, c.x + c.width) - x + 16, height: Math.max(l.y + l.height, c.y + c.height) - y + 16 },
      });
      await page.keyboard.press('Escape');
    }

    // Feedback received.
    await page.locator('a[data-linkpeek-demo="full"] + [data-linkpeek="icon"]').getByRole('button').click();
    await page.locator('[data-linkpeek="card"]').getByRole('button', { name: 'Yes, useful' }).click();
    const card = page.locator('[data-linkpeek="card"] .card');
    await expect(card).toContainText('Thanks');
    const c = (await card.boundingBox())!;
    await page.screenshot({ path: `${dir}/feedback-received-${scheme}.png`, clip: { x: c.x - 16, y: c.y - 16, width: c.width + 32, height: c.height + 32 } });
  });
}

test('screenshots: popup and settings (Part 03)', async ({ page, context, extensionId }) => {
  const dir = 'docs/screenshots/part-03';
  await page.goto(`${TEST_SERVER}/news-front.html`);
  const [worker] = context.serviceWorkers();
  const tabId = await worker!.evaluate(async () => (await chrome.tabs.query({ url: 'http://127.0.0.1/*' }))[0]!.id);
  for (const scheme of ['light', 'dark'] as const) {
    const popup = await context.newPage();
    await popup.emulateMedia({ colorScheme: scheme });
    await popup.setViewportSize({ width: 340, height: 600 });
    await popup.goto(`chrome-extension://${extensionId}/popup/index.html?tab=${tabId}`);
    await expect(popup.locator('#site-name')).toHaveText('127.0.0.1');
    await popup.getByRole('button', { name: 'Scan this page' }).click();
    await expect(popup.getByText(/Found/)).toBeVisible();
    await popup.screenshot({ path: `${dir}/popup-${scheme}.png`, fullPage: true });
    await popup.close();
  }
  const options = await context.newPage();
  await options.setViewportSize({ width: 900, height: 900 });
  await options.goto(`chrome-extension://${extensionId}/options/index.html`);
  await expect(options.getByText('Sites you turned on')).toBeVisible();
  await options.screenshot({ path: `${dir}/settings-light.png`, fullPage: true });
});

test('screenshots: Story Search', async ({ page, context }) => {
  const dir = 'docs/screenshots/story-search';
  const story = (url: string) =>
    context.serviceWorkers()[0]!.evaluate(async (u) => {
      const [tab] = await chrome.tabs.query({ url: ['http://127.0.0.1/*'] });
      await chrome.scripting.executeScript({ target: { tabId: tab!.id!, frameIds: [0] }, files: ['content.js'] });
      return chrome.tabs.sendMessage(tab!.id!, { type: 'story', url: u }, { frameId: 0 });
    }, url);
  const card = page.locator('[data-linkpeek="card"] .card.story');
  const shoot = async (name: string) => {
    const c = (await card.boundingBox())!;
    await page.screenshot({ path: `${dir}/${name}.png`, clip: { x: Math.max(0, c.x - 16), y: Math.max(0, c.y - 16), width: c.width + 32, height: c.height + 32 } });
  };
  const headline = `${TEST_SERVER}/2026/11/25/ferry-strike-called-off-after-late-night-talks?utm_source=home&session=abc123`;
  for (const scheme of ['light', 'dark'] as const) {
    await page.request.get(`${TEST_SERVER}/hits/reset`);
    await context.serviceWorkers()[0]!.evaluate(() => chrome.storage.local.remove('storySearchConsent'));
    await context.serviceWorkers()[0]!.evaluate(() => chrome.storage.session.clear());
    await page.setViewportSize({ width: 1000, height: 1000 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.goto(`${TEST_SERVER}/story.html`);
    await story(headline);
    await expect(card.getByRole('button', { name: 'Search' })).toBeVisible();
    await shoot(`confirm-${scheme}`);
    await card.getByRole('button', { name: 'Search' }).click();
    await expect(card.locator('.stage.active')).toContainText('Analysing relevant sources', { timeout: 10_000 });
    await shoot(`progress-${scheme}`);
    await expect(card.getByRole('heading', { name: 'Summary' })).toBeVisible({ timeout: 10_000 });
    await shoot(`report-${scheme}`);
    await story(`${TEST_SERVER}/p/889123`);
    await expect(card).toContainText("LinkPeek won't guess.", { timeout: 10_000 });
    await shoot(`no-match-${scheme}`);
    await story(`${TEST_SERVER}/2026/11/24/possible-bridge-closure-for-repairs`);
    await expect(card.locator('.story-caution')).toBeVisible({ timeout: 10_000 });
    await shoot(`possible-${scheme}`);
    await story(`${TEST_SERVER}/2026/11/25/search-broken-story-about-the-pier`);
    await expect(card.getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 10_000 });
    await shoot(`error-${scheme}`);
    await story('https://example.com/p/12345');
    await expect(card).toContainText("There isn't enough information");
    await shoot(`insufficient-${scheme}`);
  }
});

test('screenshots: Summarise with LinkPeek (D80)', async ({ page, context }) => {
  const dir = 'docs/screenshots/summarise';
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await worker.evaluate(() => chrome.storage.local.set({ storySearchConsent: true }));
  // Sharp images for people to look at: twice the pixels.
  const cdp = await context.newCDPSession(page);
  const click = (item: string, extra: Record<string, string> = {}) =>
    worker.evaluate(
      async ({ item, extra, url }) => {
        const tab = (await chrome.tabs.query({})).find((t) => t.url === url)!;
        await (globalThis as unknown as { __linkpeekMenuClick: (i: unknown, t: unknown) => Promise<void> }).__linkpeekMenuClick({ menuItemId: item, frameId: 0, editable: false, pageUrl: url, ...extra }, tab);
      },
      { item, extra, url: page.url() },
    );
  const card = page.locator('[data-linkpeek="card"] .card.story');
  const open = async (url: string, scheme: 'light' | 'dark' = 'light') => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 2, mobile: false });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.goto(url);
  };
  /** The whole popup, scrolled content and all, with the technical details open. */
  const whole = async (name: string) => {
    await card.locator('details.story-tech summary').click();
    await card.evaluate((c) => {
      (c as HTMLElement).style.setProperty('max-height', 'none', 'important');
      (c.querySelector('.story-body') as HTMLElement).style.setProperty('overflow', 'visible', 'important');
    });
    const box = (await card.boundingBox())!;
    await page.setViewportSize({ width: 1280, height: Math.ceil(box.y + box.height + 40) });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: Math.ceil(box.y + box.height + 40), deviceScaleFactor: 2, mobile: false });
    const c = (await card.boundingBox())!;
    await page.screenshot({ path: `${dir}/${name}.png`, clip: { x: c.x - 12, y: Math.max(0, c.y - 12), width: c.width + 24, height: c.height + 24 } });
  };

  // An open article: the panel over the page, as the reader sees it, then all of it.
  await open('http://northernpost.example:4173/journey/seven-injured.html');
  await click('linkpeek-summarise-page');
  await expect(card.locator('.story-type')).toHaveText('Full article summary', { timeout: 15_000 });
  await expect(card.locator('.story-took')).toHaveText(/^Took/);
  await page.screenshot({ path: `${dir}/full-article-in-page.png` });
  await whole('full-article');

  // A misleading link, never opened.
  await open('http://coastnews.example:4173/journey/index.html');
  await click('linkpeek-story', { linkUrl: 'http://dailyledger.example:4173/2026/11/24/mayor-kovac-resigns' });
  await expect(card.locator('.story-headline-check .story-verdict')).toHaveText('Contradicted', { timeout: 15_000 });
  await expect(card.locator('.story-took')).toHaveText(/^Took/);
  await page.screenshot({ path: `${dir}/link-jist-in-page.png` });
  await whole('link-jist-contradicted');

  // A social media post.
  await open('http://chirp.example:4173/journey/post.html');
  await click('linkpeek-summarise-page');
  await expect(card.locator('.story-type')).toHaveText('Post Jist', { timeout: 15_000 });
  await expect(card.locator('.story-took')).toHaveText(/^Took/);
  await whole('post-jist');

  // Behind a paywall: partial, and says so.
  await open('http://northernpost.example:4173/journey/paywalled.html');
  await click('linkpeek-summarise-page');
  await expect(card.locator('.story-type')).toHaveText('Partial article summary', { timeout: 15_000 });
  await expect(card.locator('.story-took')).toHaveText(/^Took/);
  await whole('partial-article');

  // Dark mode, and the slow story while it waits.
  await open('http://northernpost.example:4173/journey/seven-injured.html', 'dark');
  await click('linkpeek-summarise-page');
  await expect(card.locator('.story-type')).toHaveText('Full article summary', { timeout: 15_000 });
  await expect(card.locator('.story-took')).toHaveText(/^Took/);
  await page.screenshot({ path: `${dir}/full-article-in-page-dark.png` });
  await open('http://coastnews.example:4173/journey/index.html');
  await click('linkpeek-story', { linkUrl: 'http://northernpost.example:4173/2026/11/23/old-lighthouse-restored' });
  await expect(card.locator('.stage.active')).toContainText('Searching for matching stories');
  const c = (await card.boundingBox())!;
  await page.screenshot({ path: `${dir}/waiting.png`, clip: { x: c.x - 12, y: Math.max(0, c.y - 12), width: c.width + 24, height: c.height + 24 } });
});
