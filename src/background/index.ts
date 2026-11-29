/**
 * Service worker. Chrome can stop and restart it at any time, so it keeps no
 * state in memory that matters: everything lives in chrome.storage or in
 * Chrome's own permission and script registries. All listeners are added at
 * the top level, as Manifest V3 requires.
 */
import { hostFromPattern, originPattern, syncSiteScripts } from '../core/sites';
import { DEFAULT_SETTINGS, getSettings, updateSettings } from '../core/storage/settings';
import { isWorkerMessage, type ContentMessage, type ContentResponse, type SiteStatus } from '../content/messages';
import type { LinkResult } from '../core/types';
import { clearCached } from '../core/retrieve/cache';
import { readPage, retrieve, type RetrieveResponse } from './retrieve';
import { checkSiteCorrections } from './corrections';
import type { CorrectionsResult } from '../core/source/corrections';
import { registerStoryPort } from './story';
import { clearStoryReports } from '../core/story/cache';
import { STORY_INSTALL_KEY } from '../core/storage/install-id';
import { MSG } from '../core/messages';

const MENU_ID = 'linkpeek-peek';
/** Story Search: "Summarise with LinkPeek" on a link (the peek item above is unchanged). */
const STORY_MENU_ID = 'linkpeek-story';
/** "Summarise with LinkPeek" on the page itself, and on selected text (D80). */
const PAGE_MENU_ID = 'linkpeek-summarise-page';
const SELECTION_MENU_ID = 'linkpeek-summarise-selection';
const STORY_MENUS = [STORY_MENU_ID, PAGE_MENU_ID, SELECTION_MENU_ID];
const PEEK_COMMAND = 'peek-link';
/** How long a "Turn on" press stays pending while Chrome shows its prompt. */
const PENDING_TURN_ON_MS = 2 * 60 * 1000;

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') {
    await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
  }
  // Chrome keeps menus across restarts and fires onInstalled on Chrome
  // updates too, so clear before creating to avoid a duplicate-id error.
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({
    id: MENU_ID,
    title: 'Peek at this link with LinkPeek',
    contexts: ['link'],
  });
  const storyOn = (await getSettings()).storySearch;
  chrome.contextMenus.create({ id: STORY_MENU_ID, title: MSG.story.menu, contexts: ['link'], visible: storyOn });
  // Chrome shows "page" only where no other context applies (not on a link, a selection or an image).
  chrome.contextMenus.create({ id: PAGE_MENU_ID, title: MSG.story.menuPage, contexts: ['page'], visible: storyOn });
  chrome.contextMenus.create({ id: SELECTION_MENU_ID, title: MSG.story.menuSelection, contexts: ['selection'], visible: storyOn });
  await syncSiteScripts();
});

// Story Search's port (see story.ts). Registered at the top level, like every listener.
registerStoryPort();

chrome.runtime.onStartup.addListener(() => void syncSiteScripts());

// Messages from LinkPeek's own content script and pages. Web pages can't
// message the extension (no externally_connectable), and every handler checks
// where a message came from anyway.
chrome.runtime.onMessage.addListener((msg: unknown, sender, sendResponse: (r: unknown) => void) => {
  if (!isWorkerMessage(msg) || sender.id !== chrome.runtime.id) return false;
  const fromContentScript = sender.tab?.id !== undefined && !sender.url?.startsWith(chrome.runtime.getURL(''));
  switch (msg.type) {
    case 'site-status':
      // The content script asks whether it may run by itself on this site.
      siteAllowed(sender.url ?? sender.tab?.url).then(
        (allowed) => sendResponse({ allowed } satisfies SiteStatus),
        () => sendResponse({ allowed: false } satisfies SiteStatus),
      );
      return true;
    case 'retrieve':
      if (!fromContentScript) return false;
      retrieve(msg, sender.url ?? sender.tab?.url).then(sendResponse, () =>
        sendResponse({
          kind: 'result',
          result: errorResult(msg.url, msg.headline),
        } satisfies RetrieveResponse),
      );
      return true;
    case 'corrections':
      if (!fromContentScript) return false;
      checkSiteCorrections(msg.url).then(sendResponse, () => sendResponse({ kind: 'error' } satisfies CorrectionsResult));
      return true;
    case 'read-page': {
      // The page's own address, as Chrome reports the sender: never one the message claims.
      const url = sender.url ?? sender.tab?.url;
      if (!fromContentScript || !url || typeof msg.html !== 'string') return false;
      readPage(msg.html, url).then(sendResponse, () => sendResponse(undefined));
      return true;
    }
    case 'open-permission':
      if (!fromContentScript || !sender.tab?.id) return false;
      void openPermissionWindow(msg.url, sender.tab.id);
      return false;
    case 'permission-granted':
      // From LinkPeek's own permission window: try the open card again.
      if (!sender.url?.startsWith(chrome.runtime.getURL('permission/'))) return false;
      void chrome.tabs.sendMessage(msg.tabId, { type: 'retry' } satisfies ContentMessage).catch(() => undefined);
      return false;
  }
});

async function siteAllowed(pageUrl: string | undefined): Promise<boolean> {
  if (__E2E__) {
    // Test builds have access to the test server baked in, so tests set this
    // to play "a site you haven't turned on". Not present in the real build.
    const { e2eSiteAllowed } = await chrome.storage.local.get('e2eSiteAllowed');
    if (typeof e2eSiteAllowed === 'boolean') return e2eSiteAllowed;
  }
  const pattern = originPattern(pageUrl);
  return pattern ? chrome.permissions.contains({ origins: [pattern] }) : false;
}

// Site access changed (granted in the popup, or removed in Chrome's settings).
chrome.permissions.onAdded.addListener(async (perms) => {
  await syncSiteScripts();
  // The user pressed "Turn on" for a site (the popup may have closed while
  // Chrome asked): undo their earlier "turn off" for exactly that site.
  // Access granted for any other reason (e.g. LinkPeek restoring sites after
  // "all websites" is unticked) leaves their "off" marks alone.
  const { pendingTurnOn } = await chrome.storage.local.get('pendingTurnOn');
  const pending = pendingTurnOn as { host: string; at: number } | undefined;
  const hosts = (perms.origins ?? []).map(hostFromPattern);
  if (pending && Date.now() - pending.at >= PENDING_TURN_ON_MS) await chrome.storage.local.remove('pendingTurnOn');
  else if (pending && hosts.includes(pending.host)) {
    await chrome.storage.local.remove('pendingTurnOn');
    const settings = await getSettings();
    if (settings.disabledSites.includes(pending.host)) {
      await updateSettings({ disabledSites: settings.disabledSites.filter((h) => h !== pending.host) });
    }
  }
  // Start right away on open tabs of the newly allowed sites.
  if (perms.origins?.length) {
    const tabs = await chrome.tabs.query({ url: perms.origins });
    await Promise.all(
      tabs.map(async (t) => {
        if (!t.id) return;
        try {
          await inject(t.id, 0);
          await chrome.tabs.sendMessage(t.id, { type: 'refresh' } satisfies ContentMessage, { frameId: 0 });
        } catch {
          // Tab can't be scripted (e.g. still loading a browser page). It will pick up the change on reload.
        }
      }),
    );
  }
});
chrome.permissions.onRemoved.addListener(() => void syncSiteScripts());

// Right-click a link > "Peek at this link". The click grants activeTab.
// The link may be inside a frame, so talk to that frame.
chrome.contextMenus.onClicked.addListener((info, tab) => void onMenuClick(info, tab));

async function onMenuClick(info: chrome.contextMenus.OnClickData, tab: chrome.tabs.Tab | undefined): Promise<void> {
  if (!tab?.id) return;
  // When the reader clicked, for the timings shown in the card (D80): the same clock as the page's.
  const clickedAt = Date.now();
  const frameId = info.frameId ?? 0;
  let msg: ContentMessage | undefined;
  if (info.menuItemId === PAGE_MENU_ID) msg = { type: 'story-page', clickedAt };
  else if (info.menuItemId === SELECTION_MENU_ID && info.selectionText) msg = { type: 'story-selection', selection: info.selectionText.slice(0, 2000), clickedAt };
  else if ((info.menuItemId === MENU_ID || info.menuItemId === STORY_MENU_ID) && info.linkUrl) {
    // Story Search uses text the user selected only when they had selected some as they right-clicked.
    msg =
      info.menuItemId === STORY_MENU_ID
        ? { type: 'story', url: info.linkUrl, clickedAt, ...(info.selectionText ? { selection: info.selectionText.slice(0, 2000) } : {}) }
        : { type: 'peek', url: info.linkUrl };
  }
  if (!msg) return;
  await closeCardsInTab(tab.id);
  const res = await send(tab.id, frameId, msg);
  if (!res?.ok) await showProblem(tab.id);
}

// Keyboard shortcut on a focused link. The shortcut grants activeTab. The
// focused link may be in a frame: add LinkPeek to every frame it may run in,
// then ask them all; only the frame that has focus answers.
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== PEEK_COMMAND || !tab?.id) return;
  const tabId = tab.id;
  await closeCardsInTab(tabId);
  let res: ContentResponse | undefined;
  try {
    try {
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['content.js'] });
    } catch {
      await inject(tabId, 0); // some frames can't be scripted; the top one may still work
    }
    res = (await chrome.tabs.sendMessage(tabId, { type: 'peek-focused' } satisfies ContentMessage)) as ContentResponse;
  } catch {
    res = undefined;
  }
  if (!res?.ok) await showProblem(tabId);
});

async function inject(tabId: number, frameId: number): Promise<void> {
  await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files: ['content.js'] });
}

/** Make sure the content script is in the frame, then message it. */
async function send(tabId: number, frameId: number, msg: ContentMessage): Promise<ContentResponse | undefined> {
  try {
    await inject(tabId, frameId); // does nothing if it's already running (guarded)
    return (await chrome.tabs.sendMessage(tabId, msg, { frameId })) as ContentResponse;
  } catch {
    // Chrome's own pages, the Web Store, PDFs and frames from other sites can't be scripted.
    return undefined;
  }
}

/** One card at a time per tab: close any card open in any frame before a new peek. */
async function closeCardsInTab(tabId: number): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'close-card' } satisfies ContentMessage);
  } catch {
    // No LinkPeek in this tab yet. Nothing to close.
  }
}

/**
 * A peek didn't work (nothing focused, a page LinkPeek can't run on, a frame
 * from another site). Say so on the toolbar button for a few seconds rather
 * than failing silently.
 */
async function showProblem(tabId: number): Promise<void> {
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#6b7280' });
    await chrome.action.setBadgeText({ tabId, text: '?' });
    await chrome.action.setTitle({ tabId, title: "LinkPeek couldn't peek at that link here." });
    setTimeout(() => {
      void chrome.action.setBadgeText({ tabId, text: '' }).catch(() => undefined);
      void chrome.action.setTitle({ tabId, title: '' }).catch(() => undefined);
    }, 4000);
  } catch {
    // Tab closed meanwhile.
  }
}

/**
 * Ask the user for access to a link's site, in a small LinkPeek window.
 * (Chrome only shows its permission prompt from an extension page after a
 * click there; a click in the web page doesn't count.)
 */
async function openPermissionWindow(url: string, tabId: number): Promise<void> {
  const params = new URLSearchParams({ url, tab: String(tabId) });
  await chrome.windows.create({
    url: chrome.runtime.getURL(`permission/index.html?${params}`),
    type: 'popup',
    width: 460,
    height: 380,
    focused: true,
  });
}

function errorResult(url: string, headline: string): LinkResult {
  return {
    id: 'error',
    url,
    headline,
    evidence: 'unavailable',
    failure: 'extraction-failed',
    headlineCheck: { verdict: 'unknown' },
    linkRisk: { level: 'not-checked' },
    isDemo: false,
  };
}

// Remembered results carry a summary from the engine that wrote it. When the
// user switches engine, forget them so the next card uses the new one.
chrome.storage.onChanged.addListener((changes, area) => {
  const change = area === 'local' ? changes.settings : undefined;
  if (!change) return;
  const before = (change.oldValue as { summaryEngine?: string } | undefined)?.summaryEngine;
  const after = (change.newValue as { summaryEngine?: string } | undefined)?.summaryEngine;
  if (before !== after) void clearCached();
  // The install ID only exists for AI summaries: switching them off deletes it.
  if (before === 'remote' && after !== 'remote') void chrome.storage.local.remove('installId');
  // Story Search on or off: show or hide its menu item. Off also deletes its install ID and remembered reports.
  const storyBefore = (change.oldValue as { storySearch?: boolean } | undefined)?.storySearch ?? true;
  const storyAfter = (change.newValue as { storySearch?: boolean } | undefined)?.storySearch ?? true;
  if (storyBefore !== storyAfter) {
    for (const id of STORY_MENUS) void chrome.contextMenus.update(id, { visible: storyAfter }).catch(() => undefined);
    if (!storyAfter) {
      void chrome.storage.local.remove(STORY_INSTALL_KEY);
      void clearStoryReports();
    }
  }
});

// Test builds only: lets scripts/live-check.mjs run the real reading pipeline
// on a list of addresses, and the browser tests click a menu item the way
// Chrome does (Playwright can't open the right-click menu). Not present in
// the real build.
if (__E2E__) {
  (globalThis as unknown as { __linkpeekMenuClick: unknown }).__linkpeekMenuClick = onMenuClick;
  (globalThis as unknown as { __linkpeekRetrieve: unknown }).__linkpeekRetrieve = (url: string) =>
    retrieve({ type: 'retrieve', url, headline: '' }, undefined);
}
