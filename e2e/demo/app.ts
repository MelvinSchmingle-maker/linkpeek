/**
 * "Summarise with LinkPeek" in a web page (D80): LinkPeek's real code, run in the reader's browser on four
 * made-up pages, so the prototype can be tried from a link, with nothing to install.
 *
 * Real: reading the link (extract.ts), the page (the same article reader as the extension) or the selection;
 * what would be sent and the first-time confirmation; the server's own checks of the request and its whole
 * pipeline (investigate.ts: matching, cleaning, evidence rules, the headline check, the article's claims, the
 * timeline, the timings); and the popup (story-view.ts, story-card.ts, styles.css). Scripted, as in the browser
 * tests: the search results (fixed, with a short wait) and the AI's answers (e2e/backend/). Nothing leaves the page.
 *
 * Built by scripts/build-demo.mjs. The four pages and the popup's styles are put in at build time.
 */
import { renderStoryCard } from '../../src/content/story-card';
import type { TimingMarks } from '../../src/content/story-run';
import { toStoryView, type StoryState } from '../../src/content/story-view';
import { MSG } from '../../src/core/messages';
import { parseReport, parseTimings } from '../../src/core/story/client';
import { extractStoryClues } from '../../src/core/story/extract';
import { buildPackage, packageFor, type StoryPackage } from '../../src/core/story/package';
import { isSocialHost, pageRequest, renderedPost, selectionRequest } from '../../src/core/story/page';
import { readArticle } from '../../src/core/story/read-article';
import type { StoryErrorCode, StoryMode } from '../../src/core/story/types';
import { brandCss } from '../../src/ui/theme';
import { parseStoryRequest } from '../../server/src/story/contract';
import { investigate } from '../../server/src/story/investigate';
import { FixtureSearch, ScriptedModel, sourceHit, TODAY } from '../backend/scripted';

declare const __DEMO_CSS__: string;
declare const __DEMO_PAGES__: Record<'front' | 'article' | 'post' | 'paywalled', string>;

interface DemoPage {
  id: string;
  tab: string;
  url: string;
  html: string;
}

const PAGES: DemoPage[] = [
  { id: 'front', tab: 'Coast News', url: 'http://coastnews.example:4173/journey/index.html', html: __DEMO_PAGES__.front },
  { id: 'article', tab: 'Northern Post: the article', url: 'http://northernpost.example:4173/journey/seven-injured.html', html: __DEMO_PAGES__.article },
  { id: 'post', tab: 'Chirp: a post', url: 'http://chirp.example:4173/journey/post.html', html: __DEMO_PAGES__.post },
  { id: 'paywalled', tab: 'Northern Post: paywall', url: 'http://northernpost.example:4173/journey/paywalled.html', html: __DEMO_PAGES__.paywalled },
];

// In this page LinkPeek's server code runs in the browser and the AI is scripted: the popup says so.
MSG.story.timing.notes = [
  MSG.story.timing.notes[0]!,
  "Measured, not estimated, in your browser: in this demo LinkPeek's server code runs here too. The fixed search results take about 0.35 s (3.5 s for the slow story) and the scripted AI 0.4 s, standing in for the real services.",
];
MSG.story.byAi = "In this demo, written by a scripted stand-in for the AI, then checked by LinkPeek's real rules.";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const tabs = $<HTMLDivElement>('tabs');
const address = $<HTMLSpanElement>('address');
const viewport = $<HTMLDivElement>('viewport');
const scroller = $<HTMLDivElement>('scroller');
const menu = $<HTMLDivElement>('menu');
const toast = $<HTMLDivElement>('toast');
const action = $<HTMLButtonElement>('summarise');

const popupHost = $<HTMLDivElement>('popup');
const popupRoot = popupHost.attachShadow({ mode: 'open' });
const popupStyle = document.createElement('style');
popupStyle.textContent = `${brandCss(':host', true)}${__DEMO_CSS__}\n.card.story{width:100%;max-height:100%;pointer-events:auto}`;
popupRoot.append(popupStyle);

let current: DemoPage = PAGES[0]!;
let currentRoot: ShadowRoot | undefined;
let sourcePage: DemoPage | undefined;
let consented = false;
let runId = 0;
let confirmWaiting: ((go: boolean) => void) | undefined;

const display = (url: string) => url.replace(/:4173/, '');

function say(text: string) {
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(Number(toast.dataset.t));
  toast.dataset.t = String(setTimeout(() => (toast.hidden = true), 4000));
}

/** A page in its own shadow root: its styles stay in, the demo's stay out. */
function mount(page: DemoPage): ShadowRoot {
  scroller.querySelector('.site')?.remove();
  const host = document.createElement('div');
  host.className = 'site';
  const root = host.attachShadow({ mode: 'open' });
  const doc = new DOMParser().parseFromString(page.html, 'text/html');
  const style = document.createElement('style');
  const own = [...doc.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
  style.textContent = `${own.replace(/(^|[}\s,])body(?=\s*[{,])/g, '$1.page')}\n.page{min-height:100%;box-sizing:border-box;background:#fff;color:#1f2328}`;
  const wrap = document.createElement('div');
  wrap.className = 'page';
  for (const n of [...doc.body.childNodes]) wrap.append(document.importNode(n, true));
  for (const a of wrap.querySelectorAll('a[href]')) a.setAttribute('href', new URL(a.getAttribute('href')!, page.url).href);
  root.append(style, wrap);
  scroller.append(host);
  scroller.scrollTop = 0;
  return root;
}

function renderTabs() {
  const list = sourcePage ? [...PAGES, sourcePage] : PAGES;
  tabs.replaceChildren(
    ...list.map((p) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tab';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(p === current));
      b.textContent = p.tab;
      b.addEventListener('click', () => open(p));
      return b;
    }),
  );
}

function open(page: DemoPage) {
  closePopup();
  current = page;
  currentRoot = mount(page);
  address.textContent = display(page.url);
  renderTabs();
  updateAction();
}

// ---------- The popup ----------

function closePopup() {
  runId++;
  confirmWaiting?.(false);
  confirmWaiting = undefined;
  popupHost.hidden = true;
  popupRoot.querySelector('.card')?.remove();
}

function show(state: StoryState, href: string, retry: () => void) {
  popupRoot.querySelector('.card')?.remove();
  const card = renderStoryCard(toStoryView(state), href, {
    onClose: closePopup,
    onConfirm: () => confirmWaiting?.(true),
    onCancel: closePopup,
    onRetry: retry,
  });
  card.classList.add('panel');
  popupRoot.append(card);
  popupHost.hidden = false;
}

// Links in the popup: a source opens in its own tab here; nothing leaves the page.
popupRoot.addEventListener('click', (e) => {
  const a = (e.composedPath() as Element[]).find((x) => x instanceof HTMLAnchorElement) as HTMLAnchorElement | undefined;
  if (!a) return;
  e.preventDefault();
  const hit = sourceHit(a.href);
  if (!hit) return say("That made-up link has no page here: in this demo, links aren't opened.");
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  sourcePage = {
    id: 'source',
    tab: `Source: ${new URL(hit.url).hostname.replace('.example', '')}`,
    url: hit.url,
    html: `<style>body{font:18px/1.6 Georgia,serif;max-width:720px;margin:0 auto;padding:32px 24px;color:#1f2328;background:#fff}</style><article><h1>${esc(hit.title)}</h1><p>${esc(hit.published ?? '')}</p>${hit.passages.map((p) => `<p>${esc(p)}</p>`).join('')}</article>`,
  };
  open(sourcePage);
});

// ---------- One summary, as the extension does it ----------

type Target = { kind: 'link'; link: HTMLAnchorElement } | { kind: 'page' } | { kind: 'selection'; text: string };

function read(target: Target): { pkg: StoryPackage; unreadable: boolean } {
  if (target.kind === 'link') return { pkg: buildPackage(extractStoryClues(target.link)), unreadable: false };
  const social = isSocialHost(new URL(current.url).hostname);
  if (target.kind === 'selection') {
    const req = selectionRequest(target.text, current.url, social);
    return { pkg: req ? packageFor(req) : { ok: false, reason: 'insufficient' }, unreadable: false };
  }
  if (social && currentRoot) {
    const text = renderedPost(currentRoot as unknown as Document);
    const req = text ? selectionRequest(text, current.url, true) : undefined;
    if (req) return { pkg: packageFor(req), unreadable: false };
  }
  const built = pageRequest(readArticle(current.html, current.url), current.url);
  return built ? { pkg: packageFor(built.request), unreadable: !built.readable } : { pkg: { ok: false, reason: 'insufficient' }, unreadable: false };
}

const ERRORS: Record<string, StoryErrorCode> = { 'search-failed': 'search-failed', 'search-timeout': 'search-timeout', 'out-of-credit': 'out-of-credit', 'not-configured': 'not-configured' };

async function summarise(target: Target, clickedAt = Date.now()) {
  closePopup();
  const id = ++runId;
  const live = () => id === runId;
  const href = target.kind === 'link' ? target.link.href : '';
  const again = () => void summarise(target);
  const marks: TimingMarks = { clickedAt, startedAt: Date.now() };
  show({ kind: 'progress', stage: 'extracting' }, href, again);
  let pkg: StoryPackage;
  let unreadable = false;
  try {
    ({ pkg, unreadable } = read(target));
  } catch {
    pkg = { ok: false, reason: 'insufficient' };
  }
  marks.readyAt = Date.now();
  const mode: StoryMode = target.kind === 'link' ? 'link' : target.kind;
  if (!pkg.ok) return show({ kind: pkg.reason === 'insufficient' ? 'insufficient' : 'not-a-web-link', mode }, href, again);
  const r = pkg.request;
  const subject = r.headline?.text ?? r.description?.text ?? r.post?.text.slice(0, 140) ?? r.slug;
  const about = subject ? { subject } : {};
  if (!consented) {
    show({ kind: 'confirm', preview: pkg.preview, mode: r.mode ?? 'link', ...about }, href, again);
    const go = await new Promise<boolean>((resolve) => (confirmWaiting = resolve));
    confirmWaiting = undefined;
    if (!go || !live()) return;
    consented = true;
    marks.confirmedAt = Date.now();
  }
  show({ kind: 'progress', stage: 'searching', ...about }, href, again);
  marks.sentAt = Date.now();
  // The server's own checks of what was sent, then its whole pipeline.
  const req = parseStoryRequest(JSON.parse(JSON.stringify({ ...r, installId: 'browser-demo-install-01' })));
  if (!req) return show({ kind: 'error', code: 'bad-response', ...about }, href, again);
  const out = await investigate(req, { provider: new FixtureSearch(), model: new ScriptedModel(), now: () => TODAY }, (s) => {
    if (live()) show({ kind: 'progress', stage: s.stage, ...about }, href, again);
  });
  if (!live()) return;
  marks.reportAt = Date.now();
  if (!out.ok) return show({ kind: 'error', code: ERRORS[out.code] ?? 'unavailable', ...about }, href, again);
  // As the extension receives it: as JSON, through its own checks.
  const report = parseReport(JSON.parse(JSON.stringify(out.report)));
  if (!report) return show({ kind: 'error', code: 'bad-response', ...about }, href, again);
  const timings = parseTimings(JSON.parse(JSON.stringify(out.timings)));
  if (timings) marks.server = timings;
  const state: StoryState = { kind: 'report', report, timing: { ...marks }, ...(unreadable ? { unreadable: true } : {}) };
  show(state, href, again);
  // On screen once the browser has drawn it: that's when the total is taken.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (!live()) return;
      marks.displayedAt = Date.now();
      show({ ...state, timing: { ...marks } }, href, again);
    }),
  );
}

// ---------- The right-click menu, and the button for phones ----------

let menuTarget: Target | undefined;
let menuAt = 0;

function selectedText(): string {
  const t = document.getSelection()?.toString().trim() ?? '';
  return t.split(/\s+/).length >= 3 ? t : '';
}

function openMenu(x: number, y: number, target: Target) {
  menuTarget = target;
  menuAt = Date.now();
  const label = menu.querySelector('.label') as HTMLElement;
  label.textContent = target.kind === 'selection' ? MSG.story.menuSelection : MSG.story.menu;
  menu.hidden = false;
  const w = menu.offsetWidth;
  const h = menu.offsetHeight;
  menu.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - h - 8))}px`;
  (menu.querySelector('button') as HTMLButtonElement).focus();
}

function targetFrom(e: Event): Target {
  const link = (e.composedPath() as Element[]).find((x) => x instanceof HTMLAnchorElement && x.href) as HTMLAnchorElement | undefined;
  const text = selectedText();
  if (text && !link) return { kind: 'selection', text };
  return link ? { kind: 'link', link } : { kind: 'page' };
}

viewport.addEventListener('contextmenu', (e) => {
  if ((e.composedPath() as Element[]).includes(popupHost)) return;
  e.preventDefault();
  openMenu(e.clientX, e.clientY, targetFrom(e));
});

// Links on the demo pages are never followed: a click offers the same menu, as a tap would on a phone.
viewport.addEventListener('click', (e) => {
  if ((e.composedPath() as Element[]).includes(popupHost)) return;
  const link = (e.composedPath() as Element[]).find((x) => x instanceof HTMLAnchorElement && x.href) as HTMLAnchorElement | undefined;
  if (!link) return;
  e.preventDefault();
  const page = PAGES.find((p) => p.url.split('#')[0] === link.href.split('#')[0]);
  if (page) return open(page);
  openMenu(e.clientX, e.clientY, { kind: 'link', link });
});

menu.querySelector('button')!.addEventListener('click', () => {
  menu.hidden = true;
  if (menuTarget) void summarise(menuTarget, menuAt);
});
document.addEventListener('pointerdown', (e) => {
  if (!menu.hidden && !(e.composedPath() as Element[]).includes(menu)) menu.hidden = true;
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  menu.hidden = true;
  if (!popupHost.hidden) closePopup();
});

function updateAction() {
  action.textContent = selectedText() ? MSG.story.menuSelection : MSG.story.menu;
}
document.addEventListener('selectionchange', updateAction);
action.addEventListener('click', () => {
  const text = selectedText();
  void summarise(text ? { kind: 'selection', text } : { kind: 'page' });
});

// ---------- "Show me" ----------

function linkOnFront(id: string): HTMLAnchorElement | undefined {
  return (currentRoot?.getElementById(id) as HTMLAnchorElement | null) ?? undefined;
}

const DEMOS: Record<string, () => void> = {
  misleading: () => {
    open(PAGES[0]!);
    const a = linkOnFront('kovac');
    if (a) void summarise({ kind: 'link', link: a });
  },
  article: () => {
    open(PAGES[1]!);
    void summarise({ kind: 'page' });
  },
  selection: () => {
    open(PAGES[1]!);
    const p = [...(currentRoot?.querySelectorAll('article p') ?? [])].find((x) => x.textContent?.startsWith('A fire destroyed'));
    if (!p) return;
    const range = document.createRange();
    range.selectNodeContents(p);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);
    void summarise({ kind: 'selection', text: p.textContent ?? '' });
  },
  post: () => {
    open(PAGES[2]!);
    void summarise({ kind: 'page' });
  },
  paywall: () => {
    open(PAGES[3]!);
    void summarise({ kind: 'page' });
  },
  slow: () => {
    open(PAGES[0]!);
    const a = linkOnFront('lighthouse');
    if (a) void summarise({ kind: 'link', link: a });
  },
  failure: () => {
    open(PAGES[0]!);
    const a = linkOnFront('ferry');
    if (a) void summarise({ kind: 'link', link: a });
  },
};
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-demo]')) {
  b.addEventListener('click', () => {
    DEMOS[b.dataset.demo!]?.();
    viewport.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
}

open(PAGES[0]!);
