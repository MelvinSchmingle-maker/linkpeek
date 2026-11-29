/**
 * "Summarise with LinkPeek" on the page itself, or on selected text (D80).
 *
 * - The page: read where LinkPeek reads every page, in its offscreen document (never in the page, which could
 *   watch), with the same article reader as link previews. Only the article's text and dates go to the server,
 *   with the page's address (origin and path: no query string, no fragment), never the page's markup.
 * - A social media post: its text as the page shows it (the rendered post), never by following its links.
 *   Shortened links (t.co and the like) stay as they are.
 * - Selected text: as selected.
 *
 * Email addresses and phone numbers are taken out of everything sent, as for links (words.ts).
 *
 * Nothing here runs unless the reader asked, on this page, by right-clicking.
 */
import type { SentClue, StoryRequestClues } from './types';
import { redact } from './words';

/** At most this much article text is sent (the server's limit). */
export const MAX_ARTICLE_CHARS = 12_000;
export const MAX_POST_CHARS = 2000;
/** Fewer words than this isn't an article LinkPeek can summarise: the page is treated like a link. */
export const MIN_ARTICLE_WORDS = 80;

/** What LinkPeek read of the page (offscreen document). */
export interface PageArticle {
  title?: string;
  siteName?: string;
  /** The page's own canonical address, if it gives one. */
  canonical?: string;
  description?: string;
  published?: string;
  modified?: string;
  /** Paragraphs, in reading order. */
  paragraphs: string[];
  words: number;
  /** LinkPeek read all of it: the reader found the whole article and nothing says it's cut short. */
  whole: boolean;
  /** Why not, in a word, when it couldn't. */
  problem?: 'paywall' | 'not-article' | 'login' | 'unreadable';
  language?: string;
}

const SOCIAL = [
  'x.com', 'twitter.com', 'facebook.com', 'instagram.com', 'threads.net', 'threads.com', 'bsky.app', 'linkedin.com',
  'reddit.com', 'tiktok.com', 'mastodon.social', 'youtube.com', 'truthsocial.com', 'tumblr.com', 'pinterest.com',
];

export function isSocialHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^(www|m|mobile|old|new)\./, '');
  // Test builds only: the browser tests' synthetic social site.
  if (__E2E__ && h === 'chirp.example') return true;
  return SOCIAL.some((s) => h === s || h.endsWith(`.${s}`));
}

/** Addresses on this computer or a private network are never summarised as pages: they aren't public. */
export function isPrivateAddress(url: URL): boolean {
  const h = url.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan') || h.endsWith('.home.arpa')) return true;
  if (/^\[?(::1|fe80:|fc|fd)/i.test(h)) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

/** The page's address as sent: origin and path only. Its canonical address when that's on the same site. */
export function pageAddress(location: string, canonical?: string): string | undefined {
  try {
    const here = new URL(location);
    if (here.protocol !== 'https:' && here.protocol !== 'http:') return undefined;
    let use = here;
    if (canonical) {
      try {
        const c = new URL(canonical, here);
        if ((c.protocol === 'https:' || c.protocol === 'http:') && c.hostname.replace(/^www\./, '') === here.hostname.replace(/^www\./, '')) use = c;
      } catch {
        // Not an address: the page's own will do.
      }
    }
    return `${use.origin}${use.pathname}`.slice(0, 500);
  } catch {
    return undefined;
  }
}

/** The article's text as sent: whole paragraphs, up to the limit. `cut`: some were left out. */
export function articleText(paragraphs: string[], max = MAX_ARTICLE_CHARS): { text: string; cut: boolean } {
  const out: string[] = [];
  let used = 0;
  for (const p of paragraphs.map((x) => redact(x.replace(/\s+/g, ' ').trim())).filter(Boolean)) {
    if (used + p.length + 2 > max) {
      if (!out.length) out.push(p.slice(0, max));
      return { text: out.join('\n\n'), cut: true };
    }
    out.push(p);
    used += p.length + 2;
  }
  return { text: out.join('\n\n'), cut: false };
}

/** "2025-04-21T09:30:00+01:00" as the page gave it, or its day, when it's a date the server accepts. */
export function stamp(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const t = v.trim();
  if (/^(19|20)\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(t)) return t;
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString().slice(0, 10);
}

const clue = (text: string | undefined, from: SentClue['from'], max: number): SentClue | undefined => {
  const t = text ? redact(text).replace(/\s+/g, ' ').trim() : undefined;
  return t ? { text: t.slice(0, max), from, confidence: 'high' } : undefined;
};

/**
 * The request for the page: its article when there's one to read; otherwise only what a link would send (its
 * title and description), so the reader gets a Link Jist that says the article couldn't be read.
 */
export function pageRequest(article: PageArticle, location: string): { request: StoryRequestClues; readable: boolean } | undefined {
  const url = pageAddress(location, article.canonical);
  if (!url) return undefined;
  const published = stamp(article.published);
  const modified = stamp(article.modified);
  const headline = clue(article.title, 'page-title', 300);
  const description = clue(article.description, 'page-metadata', 500);
  const base: StoryRequestClues = {
    url,
    ...(headline ? { headline } : {}),
    ...(description ? { description } : {}),
    ...(published ? { date: published.slice(0, 10), dateFrom: 'page-metadata' as const } : {}),
    ...(article.siteName ? { publisher: article.siteName.slice(0, 100) } : {}),
    ...(article.language && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,3}$/.test(article.language) ? { language: article.language } : {}),
  };
  const readable = article.words >= MIN_ARTICLE_WORDS && article.paragraphs.length > 0 && article.problem !== 'not-article' && article.problem !== 'login';
  if (!readable) return headline || description ? { request: base, readable: false } : undefined;
  const { text, cut } = articleText(article.paragraphs);
  return {
    request: {
      ...base,
      mode: 'page',
      article: { text, complete: article.whole && !cut && article.problem !== 'paywall', words: article.words, ...(published ? { published } : {}), ...(modified ? { modified } : {}) },
    },
    readable: true,
  };
}

/** The request for selected text, or a social media post. */
export function selectionRequest(text: string, location: string, social: boolean): StoryRequestClues | undefined {
  const url = pageAddress(location);
  const t = redact(text).replace(/[ \t\f\v\r]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!url || t.split(/\s+/).length < 3) return undefined;
  return { url, mode: 'selection', selection: t.replace(/\s+/g, ' ').slice(0, 1000), post: { text: t.slice(0, MAX_POST_CHARS), social } };
}

/** Where social media sites put the post a page is about: its rendered text, links as shown. */
const POST_SELECTORS = ['article[data-testid="tweet"]', 'shreddit-post', '[data-testid="post-container"]', '[data-ad-preview="message"]', 'article', '[role="article"]'];

export function renderedPost(doc: Document): string | undefined {
  for (const sel of POST_SELECTORS) {
    const el = doc.querySelector<HTMLElement>(sel);
    const lines = (el?.innerText ?? el?.textContent ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
    // The post's own words: not the author line above them ("Harbour Watch @harbourwatch · 3h"), which would
    // only add a name and a handle to the search.
    while (lines.length > 1 && lines[0]!.length < 80 && (/(^|\s)@\w/.test(lines[0]!) || /·/.test(lines[0]!) || /^\d+\s?[smhd]$/.test(lines[0]!))) lines.shift();
    const text = lines.join('\n');
    if (text && text.split(/\s+/).length >= 3) return text.slice(0, MAX_POST_CHARS);
  }
  return undefined;
}
