/**
 * One Story Search ("Summarise with LinkPeek"), as the card sees it:
 *
 *  1. Reading what was asked about (D80): a link (extract.ts, from the link
 *     and its surroundings), the page itself (its article, read in LinkPeek's
 *     offscreen document), or the text the reader selected. Nothing leaves
 *     the device. Not enough to go on: say so and stop.
 *  2. First time only: show exactly what would be sent, and wait for
 *     "Search" or "Not now".
 *  3. Searching, analysing, preparing: the stages the server reports, as it
 *     reaches them, over a port to the service worker.
 *  4. The report, or a plain message about what went wrong.
 *
 * Closing the card stops the search (the port closes, the worker aborts).
 *
 * Timings (D80) are taken as things happen, with Date.now(): the same clock as
 * the service worker's, which noted when the reader clicked the menu. The
 * server's own stages come with its report. Nothing is estimated.
 */
import { extractStoryClues } from '../core/story/extract';
import { buildPackage, packageFor, type StoryPackage } from '../core/story/package';
import { isPrivateAddress, isSocialHost, pageRequest, renderedPost, selectionRequest, type PageArticle } from '../core/story/page';
import { giveStoryConsent, hasStoryConsent } from '../core/story/consent';
import type { StoryEvent } from '../core/story/client';
import type { StageTimings, StoryMode } from '../core/story/types';
import type { WorkerMessage } from './messages';
import type { StoryState } from './story-view';

/** The most page markup read for "Summarise with LinkPeek" on a page: the same limit as fetching a link. */
const MAX_PAGE_HTML = 4 * 1024 * 1024;

/** Same as STORY_PORT in background/story.ts (not imported, so the content script stays free of worker code). */
const PORT_NAME = 'linkpeek-story';

/** What the reader asked about. */
export type StoryTarget =
  | { kind: 'link'; link: HTMLAnchorElement; selection?: string }
  | { kind: 'page' }
  | { kind: 'selection'; text: string };

/** When each step happened (Date.now()), and the server's own stage times. */
export interface TimingMarks {
  /** The reader clicked the menu (from the service worker). Absent when opened another way. */
  clickedAt?: number;
  /** The card opened. */
  startedAt: number;
  /** The link, page or selection was read. */
  readyAt?: number;
  /** "Search" was pressed on the first-time confirmation: the wait before it isn't LinkPeek's. */
  confirmedAt?: number;
  /** The request left for the server. */
  sentAt?: number;
  /** The report arrived. */
  reportAt?: number;
  /** The report was on screen. */
  displayedAt?: number;
  server?: StageTimings;
  /** The report came from memory (LinkPeek's or its server's), not a new search. */
  remembered?: boolean;
}

export class StoryRun {
  private port?: chrome.runtime.Port;
  private pkg?: StoryPackage;
  private finished = false;
  private cancelled = false;
  private subject?: string;
  private mode: StoryMode = 'link';
  /** Page mode found no article to read: the report rests on the page's headline instead. */
  private unreadable = false;
  private marks: TimingMarks;
  private last?: Extract<StoryState, { kind: 'report' }>;

  constructor(
    private readonly target: StoryTarget,
    private readonly show: (state: StoryState) => void,
    clickedAt?: number,
    private readonly doc: Document = document,
  ) {
    // A click time from the worker is used only if it's plausible (before now, within a minute).
    const now = Date.now();
    this.marks = { startedAt: now, ...(clickedAt && clickedAt <= now && now - clickedAt < 60_000 ? { clickedAt } : {}) };
  }

  /** Step 1, then 2 or 3. */
  async begin(): Promise<void> {
    this.show({ kind: 'progress', stage: 'extracting' });
    try {
      this.pkg = await this.read();
    } catch {
      // A page built in a way the extractor can't read: treat it as nothing to go on, never as a hang.
      this.pkg = { ok: false, reason: 'insufficient' };
    }
    this.marks.readyAt = Date.now();
    if (this.cancelled) return;
    if (!this.pkg.ok) {
      const mode: StoryMode = this.target.kind === 'link' ? 'link' : this.target.kind;
      this.end({ kind: this.pkg.reason === 'insufficient' ? 'insufficient' : 'not-a-web-link', mode });
      return;
    }
    const r = this.pkg.request;
    this.mode = r.mode ?? 'link';
    this.subject = r.headline?.text ?? r.altHeadlines?.[0]?.text ?? r.description?.text ?? r.post?.text.slice(0, 140) ?? r.slug ?? r.context?.text;
    let consented = false;
    try {
      consented = await hasStoryConsent();
    } catch {
      // Storage unreadable: ask, which is the safe default.
    }
    if (this.cancelled) return;
    if (consented) this.search();
    else this.show({ kind: 'confirm', preview: this.pkg.preview, mode: this.mode, ...(this.subject ? { subject: this.subject } : {}) });
  }

  /** What to send, from what the reader asked about. */
  private async read(): Promise<StoryPackage> {
    const t = this.target;
    if (t.kind === 'link') return buildPackage(extractStoryClues(t.link, { selection: t.selection }));
    const location = this.doc.location;
    let here: URL;
    try {
      here = new URL(location.href);
    } catch {
      return { ok: false, reason: 'not-a-web-link' };
    }
    if ((here.protocol !== 'https:' && here.protocol !== 'http:') || isPrivateAddress(here)) return { ok: false, reason: 'not-a-web-link' };
    const social = isSocialHost(here.hostname);
    if (t.kind === 'selection') {
      const req = selectionRequest(t.text, here.href, social);
      return req ? packageFor(req) : { ok: false, reason: 'insufficient' };
    }
    // The page. On a social media site, the post as the page shows it: its links are never followed.
    if (social) {
      const post = renderedPost(this.doc);
      const req = post ? selectionRequest(post, here.href, true) : undefined;
      if (req) return packageFor(req);
    }
    // A login page is never read or sent.
    if (this.doc.querySelector('input[type="password"]')) return { ok: false, reason: 'insufficient' };
    let article: PageArticle | undefined;
    try {
      // eslint-disable-next-line no-restricted-properties -- a read-only copy of the markup, parsed in the offscreen document without running anything
      const markup = this.doc.documentElement.outerHTML;
      // As with links, no more than LinkPeek reads of any page: a huge page is read from its start.
      const html = markup.length > MAX_PAGE_HTML ? markup.slice(0, MAX_PAGE_HTML) : markup;
      article = (await chrome.runtime.sendMessage({ type: 'read-page', html } satisfies WorkerMessage)) as PageArticle | undefined;
    } catch {
      article = undefined;
    }
    const built = article ? pageRequest(article, here.href) : undefined;
    if (!built) return { ok: false, reason: 'insufficient' };
    this.unreadable = !built.readable;
    return packageFor(built.request);
  }

  /** "Search" pressed on the confirmation. */
  confirm(): void {
    if (this.cancelled || !this.pkg?.ok) return;
    this.marks.confirmedAt = Date.now();
    void giveStoryConsent().catch(() => undefined);
    this.search();
  }

  /** "Try again". */
  retry(): void {
    if (this.cancelled || !this.pkg?.ok) return;
    this.finished = false;
    // A new attempt is timed from the press.
    this.marks = { startedAt: Date.now(), readyAt: Date.now(), confirmedAt: Date.now() };
    this.search();
  }

  /** The card closed, or "Not now". */
  cancel(): void {
    this.cancelled = true;
    this.finished = true;
    try {
      this.port?.disconnect();
    } catch {
      // Already gone.
    }
    this.port = undefined;
  }

  /** The report is on screen: note when, and show the total (once). */
  displayed(at = Date.now()): void {
    if (this.cancelled || !this.last || this.marks.displayedAt !== undefined) return;
    this.marks.displayedAt = at;
    this.show({ ...this.last, timing: { ...this.marks } });
  }

  private search(): void {
    if (!this.pkg?.ok) return;
    const subject = this.subject ? { subject: this.subject } : {};
    this.show({ kind: 'progress', stage: 'searching', ...subject });
    let port: chrome.runtime.Port;
    try {
      port = chrome.runtime.connect({ name: PORT_NAME });
    } catch {
      this.end({ kind: 'error', code: 'unavailable', ...subject });
      return;
    }
    this.port = port;
    port.onMessage.addListener((m: StoryEvent) => {
      if (this.finished || port !== this.port) return;
      if (m.kind === 'stage') this.show({ kind: 'progress', stage: m.stage, ...subject });
      else if (m.kind === 'report') {
        this.marks.reportAt = Date.now();
        if (m.timings) this.marks.server = m.timings;
        // Only a report that says so is "remembered": an older server sends fresh ones without timings too.
        if (m.remembered) this.marks.remembered = true;
        this.end({ kind: 'report', report: m.report, timing: { ...this.marks }, ...(this.unreadable ? { unreadable: true } : {}) });
      } else if (m.kind === 'error') this.end({ kind: 'error', code: m.code, ...subject });
    });
    port.onDisconnect.addListener(() => {
      // The worker went away before answering (Chrome restarted it, or the extension updated).
      if (!this.finished && port === this.port) this.end({ kind: 'error', code: 'unavailable', ...subject });
    });
    this.marks.sentAt = Date.now();
    port.postMessage({ type: 'story-search', request: this.pkg.request });
  }

  private end(state: StoryState): void {
    this.finished = true;
    if (state.kind === 'report') this.last = state;
    if (!this.cancelled) this.show(state);
  }
}
