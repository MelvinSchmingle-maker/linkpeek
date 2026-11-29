/**
 * "Summarise with LinkPeek" (D80), the whole journey in a real Chromium with the test build: the menu click,
 * reading the link, page or selection, the request, LinkPeek's real backend (server/src/story, run by the test
 * server with fixed search results and a scripted AI: e2e/backend/), the popup, its sources and its timings.
 *
 * Playwright can't open Chrome's right-click menu, so each test runs the worker's own menu handler with the
 * details Chrome would give it (__linkpeekMenuClick, test builds only): everything after the click is real.
 * Nothing here searches the web or calls an AI, and no test costs money.
 */
import type { BrowserContext, Page } from '@playwright/test';
import { expect, inWorker, test, TEST_SERVER } from './fixtures';

const FRONT = 'http://coastnews.example:4173/journey/index.html';
const ARTICLE = 'http://northernpost.example:4173/journey/seven-injured.html?utm_source=social&session=abc#comments';
const PAYWALLED = 'http://northernpost.example:4173/journey/paywalled.html';
const POST = 'http://chirp.example:4173/journey/post.html';
const popup = (page: Page) => page.locator('[data-linkpeek="card"] .card.story');
const sent = async (page: Page) => (await (await page.request.get(`${TEST_SERVER}/api/story/sent`)).json()) as Record<string, unknown>[];

type Click = { item: 'linkpeek-story' | 'linkpeek-summarise-page' | 'linkpeek-summarise-selection'; link?: string; selection?: string };

/** Clicks a "Summarise with LinkPeek" menu item, as Chrome would. Returns when the click happened (worker clock). */
function menuClick(context: BrowserContext, page: Page, click: Click): Promise<number> {
  return inWorker(
    context,
    async ({ c, url }) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
      if (!tab) throw new Error(`no tab at ${url}`);
      const at = Date.now();
      const info = { menuItemId: c.item, frameId: 0, editable: false, pageUrl: url, ...(c.link ? { linkUrl: c.link } : {}), ...(c.selection ? { selectionText: c.selection } : {}) };
      await (globalThis as unknown as { __linkpeekMenuClick: (i: unknown, t: unknown) => Promise<void> }).__linkpeekMenuClick(info, tab);
      return at;
    },
    { c: click, url: page.url() },
  );
}

async function agreeOnce(context: BrowserContext) {
  // Right after the browser starts, the worker can still be starting: try again briefly.
  for (let attempt = 0; ; attempt++) {
    try {
      await inWorker(context, () => chrome.storage.local.set({ storySearchConsent: true }), undefined);
      return;
    } catch (e) {
      if (attempt >= 20 || !String(e).includes('chrome is not defined')) throw e;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}

/** The total the popup shows, in milliseconds. */
async function shownTotal(page: Page): Promise<number> {
  const text = (await popup(page).locator('.story-took').textContent()) ?? '';
  const m = text.match(/Took ([\d.]+) (ms|s)/);
  if (!m) throw new Error(`no total in "${text}"`);
  return Number(m[1]) * (m[2] === 's' ? 1000 : 1);
}

test.beforeEach(async ({ page, context }) => {
  await page.request.get(`${TEST_SERVER}/hits/reset`);
  await page.goto(`${TEST_SERVER}/index.html`);
  await agreeOnce(context);
});

test('1. the extension is loaded, with "Summarise with LinkPeek" for links, pages and selections', async ({ context }) => {
  const menus = await inWorker(
    context,
    async () => {
      // update() fails for a menu item that doesn't exist.
      const exists = async (id: string) => chrome.contextMenus.update(id, {}).then(() => true, () => false);
      return { link: await exists('linkpeek-story'), page: await exists('linkpeek-summarise-page'), selection: await exists('linkpeek-summarise-selection'), handler: typeof (globalThis as { __linkpeekMenuClick?: unknown }).__linkpeekMenuClick };
    },
    undefined,
  );
  expect(menus).toEqual({ link: true, page: true, selection: true, handler: 'function' });
  const manifest = await inWorker(context, () => chrome.runtime.getManifest(), undefined);
  expect(manifest.permissions).toEqual(expect.arrayContaining(['contextMenus', 'activeTab']));
});

test('2-10. an open article: read on the page, checked against independent reports, sources that open, measured timings', async ({ page, context }) => {
  // 2. Visit an article.
  await page.goto(ARTICLE);
  // 3-4. Right-click > Summarise with LinkPeek.
  const clickedAt = await menuClick(context, page, { item: 'linkpeek-summarise-page' });
  const card = popup(page);
  await expect(card).toBeVisible();
  // While it works, the stages show.
  await expect(card.locator('.story-stages')).toBeVisible();

  // 6. The right article, and which summary this is.
  await expect(card.locator('.story-type')).toHaveText('Full article summary', { timeout: 15_000 });
  const shownAt = Date.now();
  await expect(card.locator('.story-basis')).toHaveText('LinkPeek read this article on the page and checked it against other reports.');
  await expect(card.locator('.story-subject')).toContainText('Port Elsworth');

  // 5. The request reached the backend: the article's text and dates, the page's address without its query or fragment.
  const body = (await sent(page)).at(-1)!;
  expect(body).toMatchObject({ mode: 'page', url: 'http://northernpost.example:4173/2026/11/24/seven-injured-port-elsworth-warehouse-fire', headline: { text: 'Seven injured as fire destroys Port Elsworth warehouse' }, article: { complete: true, published: '2026-11-24T08:30:00+00:00', modified: '2026-11-24T10:05:00+00:00' } });
  expect((body.article as { text: string }).text).toContain('Seven people were injured, the fire service said.');
  expect(JSON.stringify(body)).not.toMatch(/session=abc|utm_source|<p>|<html/);

  // 8. The summary: what the article itself says.
  const summary = card.locator('.story-section.what-happened');
  await expect(summary.locator('.story-heading')).toHaveText('Summary');
  await expect(summary).toContainText('The article says a fire destroyed a warehouse at the Port Elsworth docks overnight');

  // What is established, and what needs caution: the article's claims, each checked.
  const established = card.locator('.story-section.confirmed');
  await expect(established).toContainText('A fire destroyed a warehouse at the Port Elsworth docks overnight.');
  const caution = card.locator('.story-section.caution');
  await expect(caution.locator('.claim', { hasText: 'Seven people were injured in the fire.' })).toContainText('Reports say otherwise: they give 3');
  await expect(caution.locator('.claim', { hasText: 'Firefighters from three stations attended.' })).toContainText('One report');
  await expect(caution.locator('.claim', { hasText: 'Elsworth Freight' })).toContainText('Not found in reports');

  // 11. A wrong number in the headline: never accurate, even though the AI said so; the passage is shown.
  const assessment = card.locator('.story-headline-check');
  await expect(assessment.locator('.story-heading')).toHaveText('Headline assessment');
  await expect(assessment.locator('.story-verdict')).toHaveText('Partly accurate');
  await expect(assessment).toContainText('The reports give a different number: 3, not 7.');

  // 7. Independent coverage: each report, what it establishes.
  const coverage = card.locator('.story-section.sources');
  await expect(coverage.locator('.story-heading')).toHaveText('Independent coverage');
  await expect(coverage.locator('.story-source')).toHaveCount(3);
  await expect(coverage).toContainText('3 sources: 2 news organisations, 1 news agency.');
  await expect(coverage.locator('.story-source', { hasText: 'Coastal Wire' })).toContainText('Supports: Firefighters from three stations attended.');

  // The timeline: publication and update as the page gives them; the event's date only if the reports establish it.
  const timeline = card.locator('.story-timeline');
  await expect(timeline).toContainText('Published24 November 2026, 08:30 (UTC+00:00)');
  await expect(timeline).toContainText('Updated24 November 2026, 10:05 (UTC+00:00)');
  await expect(timeline).toContainText("Not established by the reports found. Publication dates aren't the event's date.");

  // 10. Timings: the total runs from the click to the popup on screen, and agrees with what the test measured.
  await expect(card.locator('.story-took')).toHaveText(/^Took [\d.]+ (ms|s)$/);
  const total = await shownTotal(page);
  expect(total).toBeGreaterThan(700); // the fixed search (350 ms) and the scripted AI (400 ms) at least
  expect(total).toBeLessThanOrEqual(shownAt - clickedAt + 250);
  const tech = card.locator('details.story-tech');
  await tech.locator('summary').click();
  const rows = tech.locator('tr');
  await expect(rows.filter({ hasText: 'Searching (1 search)' })).toHaveText(/3\d\d ms|0\.[34] s/);
  await expect(rows.filter({ hasText: 'AI summary (Claude)' })).toHaveText(/4\d\d ms|0\.[45] s/);
  await expect(tech).toContainText('overlap');

  // 9. A citation opens its source, in a new tab, and it's the right page. The article itself isn't left.
  const link = coverage.locator('a.story-source-link').first();
  const href = await link.getAttribute('href');
  const [tab] = await Promise.all([context.waitForEvent('page'), link.click()]);
  await tab.waitForLoadState();
  expect(tab.url()).toBe(href);
  await expect(tab.locator('h1')).toHaveText((await link.textContent())!);
  expect(page.url()).toBe(ARTICLE);
});

test('11. a misleading headline on a link: "Contradicted", with the passage, and the link is never opened', async ({ page, context }) => {
  await page.goto(FRONT);
  const link = 'http://dailyledger.example:4173/2026/11/24/mayor-kovac-resigns';
  await menuClick(context, page, { item: 'linkpeek-story', link });
  const card = popup(page);
  await expect(card.locator('.story-type')).toHaveText('Link Jist', { timeout: 15_000 });
  await expect(card.locator('.story-basis')).toContainText("LinkPeek didn't open the link.");
  const assessment = card.locator('.story-headline-check');
  await expect(assessment.locator('.story-verdict')).toHaveText('Contradicted');
  await expect(assessment).toContainText('Headline: “Mayor Ines Kovac resigns after budget vote”');
  await assessment.locator('summary').click();
  await expect(assessment.locator('q').first()).toHaveText('Mayor Ines Kovac survived a no-confidence vote on Monday and will stay on');
  // The linked page itself was never requested.
  const hits = await (await page.request.get(`${TEST_SERVER}/hits?path=/2026/11/24/mayor-kovac-resigns`)).json();
  expect(hits.count).toBe(0);
  // A link card has its "Open link"; the link opens only if the reader presses it.
  await expect(card.locator('.footer .open')).toHaveAttribute('href', link);
});

test('12. an article behind a paywall: a partial summary, never called full', async ({ page, context }) => {
  await page.goto(PAYWALLED);
  await menuClick(context, page, { item: 'linkpeek-summarise-page' });
  const card = popup(page);
  await expect(card.locator('.story-type')).toHaveText('Partial article summary', { timeout: 15_000 });
  await expect(card.locator('.story-basis')).toContainText('This is not a summary of the whole article.');
  expect((await sent(page)).at(-1)).toMatchObject({ mode: 'page', article: { complete: false } });
  await expect(card.locator('.story-section.what-happened')).toContainText('an inquiry has been opened');
  // What only this article says, no report found: a caution, not a fact.
  await expect(card.locator('.story-section.caution')).toContainText('An inquiry has been opened into the cause of the fire.');
});

test("12. a page with no article to read: a Link Jist that says it couldn't read the page", async ({ page, context }) => {
  await page.goto(FRONT);
  await menuClick(context, page, { item: 'linkpeek-summarise-page' });
  const card = popup(page);
  await expect(card.locator('.story-type')).toHaveText('Link Jist', { timeout: 15_000 });
  await expect(card.locator('.story-basis')).toContainText("LinkPeek couldn't read this article's text on the page");
  const body = (await sent(page)).at(-1)!;
  expect(body.mode).toBeUndefined();
  expect(body.article).toBeUndefined();
});

test('13. a social media post: a Post Jist from the post as shown; its shortened link is never followed', async ({ page, context }) => {
  await page.goto(POST);
  await menuClick(context, page, { item: 'linkpeek-summarise-page' });
  const card = popup(page);
  await expect(card.locator('.story-type')).toHaveText('Post Jist', { timeout: 15_000 });
  await expect(card.locator('.story-basis')).toContainText("Links in it weren't followed.");
  const body = (await sent(page)).at(-1)!;
  expect(body).toMatchObject({ mode: 'selection', post: { social: true } });
  expect((body.post as { text: string }).text).toContain('t.co/fake123');
  await expect(card.locator('.story-section.what-happened')).toContainText('The post says a fire destroyed a warehouse at the Port Elsworth docks');
  await expect(card.locator('.story-section.caution .claim', { hasText: 'Seven people were hurt in the fire.' })).toContainText('Reports say otherwise: they give 3');
  await expect(card.locator('.story-section.confirmed')).toContainText('A warehouse at the Port Elsworth docks was destroyed by fire.');
  // No headline to judge on a post.
  await expect(card.locator('.story-headline-check')).toHaveCount(0);
});

test('13. selected text: a Selection Jist of exactly what was selected', async ({ page, context }) => {
  await page.goto(ARTICLE);
  const text = await page.evaluate(() => {
    const p = [...document.querySelectorAll('article p')].find((x) => x.textContent?.startsWith('A fire destroyed'))!;
    const range = document.createRange();
    range.selectNodeContents(p);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    return getSelection()!.toString();
  });
  await menuClick(context, page, { item: 'linkpeek-summarise-selection', selection: text });
  const card = popup(page);
  await expect(card.locator('.story-type')).toHaveText('Selection Jist', { timeout: 15_000 });
  expect((await sent(page)).at(-1)).toMatchObject({ mode: 'selection', post: { text: 'A fire destroyed a warehouse at the Port Elsworth docks overnight. Seven people were injured, the fire service said.', social: false } });
  await expect(card.locator('.story-section.caution .claim', { hasText: 'Seven people were injured in the fire.' })).toContainText('they give 3');
});

test('14. a slow answer: the stages show while it waits, and the time shown is the real one', async ({ page, context }) => {
  await page.goto(FRONT);
  const clickedAt = await menuClick(context, page, { item: 'linkpeek-story', link: 'http://northernpost.example:4173/2026/11/23/old-lighthouse-restored' });
  const card = popup(page);
  await expect(card.locator('.stage.active')).toContainText('Searching for matching stories');
  await expect(card.locator('.story-type')).toHaveText('Link Jist', { timeout: 20_000 });
  const shownAt = Date.now();
  await expect(card.locator('.story-took')).toHaveText(/^Took [\d.]+ s$/);
  const total = await shownTotal(page);
  expect(total).toBeGreaterThanOrEqual(3800); // 3.5 s of searching and 0.4 s of AI, measured
  expect(total).toBeLessThanOrEqual(shownAt - clickedAt + 250);
  await expect(card.locator('.story-headline-check .story-verdict')).toHaveText('Accurate');
});

test('15. the search service failing: a plain message and "Try again", never a made-up report', async ({ page, context }) => {
  await page.goto(FRONT);
  await menuClick(context, page, { item: 'linkpeek-story', link: 'http://harbourgazette.example:4173/2026/11/24/ferry-timetable-winter' });
  const card = popup(page);
  await expect(card.locator('.story-message')).toHaveText("The search service didn't answer. Try again in a minute.", { timeout: 15_000 });
  await expect(card.locator('.story-retry')).toHaveText('Try again');
  await expect(card.locator('.story-section')).toHaveCount(0);
  await expect(card.locator('.story-type')).toHaveCount(0);
});

test('the first time, the page summary shows exactly what will be sent, and sends nothing until Search', async ({ page, context }) => {
  await inWorker(context, () => chrome.storage.local.remove('storySearchConsent'), undefined);
  await page.goto(ARTICLE);
  await menuClick(context, page, { item: 'linkpeek-summarise-page' });
  const card = popup(page);
  await expect(card.locator('.story-intro')).toContainText('LinkPeek will summarise this article and check it against other reports.');
  await expect(card.locator('.story-preview')).toContainText("words of this article's text");
  await expect(card.locator('.story-not-sent')).toHaveText("Not sent: the page's markup, your cookies, or anything you've typed. Links in it aren't opened.");
  expect(await sent(page)).toHaveLength(0);
  await card.locator('.story-go').click();
  await expect(card.locator('.story-type')).toHaveText('Full article summary', { timeout: 15_000 });
  // Timed from the press, not from the click: the wait was the reader's.
  await expect(card.locator('.story-took')).toHaveText(/from when you pressed Search$/);
  expect(await sent(page)).toHaveLength(1);
});

test('the same page again: remembered, with no new search, and it says so', async ({ page, context }) => {
  await page.goto(ARTICLE);
  await menuClick(context, page, { item: 'linkpeek-summarise-page' });
  await expect(popup(page).locator('.story-type')).toHaveText('Full article summary', { timeout: 15_000 });
  await page.keyboard.press('Escape');
  await menuClick(context, page, { item: 'linkpeek-summarise-page' });
  const card = popup(page);
  await expect(card.locator('.story-type')).toHaveText('Full article summary', { timeout: 15_000 });
  await card.locator('details.story-tech summary').click();
  await expect(card.locator('details.story-tech')).toContainText('no new search ran');
  expect(await sent(page)).toHaveLength(1);
});

test('never read or sent: a login page, or a page on a private network address', async ({ page, context }) => {
  // A login page (it has a password box), on a public site.
  await page.goto('http://northernpost.example:4173/accounts/login');
  await menuClick(context, page, { item: 'linkpeek-summarise-page' });
  await expect(popup(page).locator('.story-message')).toHaveText("LinkPeek can't summarise this page: it found no headline or article to check, or it's a login page, which LinkPeek never reads or sends.");
  // The test server itself is on this computer (127.0.0.1): private, so never summarised as a page.
  await page.goto(`${TEST_SERVER}/journey/seven-injured.html`);
  await menuClick(context, page, { item: 'linkpeek-summarise-page' });
  await expect(popup(page).locator('.story-message')).toHaveText('Summarise with LinkPeek works on public web pages, not on pages from your own computer or private network.');
  expect(await sent(page)).toHaveLength(0);
});
