/**
 * The article the reader is on (D80), read from a copy of the page's markup with the same reader as link previews
 * (parsed, never run). Whole: the reader found the full article and nothing says it's cut short. Needs a DOM: runs
 * in the offscreen document (and in the browser demo, docs/demo).
 */
import { assessHtml } from '../extract/assess';
import { extractHtml } from '../extract/html';
import type { PageArticle } from './page';

export function readArticle(html: string, url: string): PageArticle {
  const ex = extractHtml(html, url);
  const a = assessHtml({ requestedUrl: url, finalUrl: url, status: 200 }, html, ex);
  const m = ex.metadata;
  // The reader keeps the opening paragraphs only (40): a longer article isn't all there.
  const kept = ex.paragraphs.join(' ').split(/\s+/).filter(Boolean).length;
  const problem: PageArticle['problem'] =
    a.failure === 'paywall' ? 'paywall' : a.failure === 'login-wall' ? 'login' : a.evidence === 'unavailable' || a.evidence === 'headline-only' ? (ex.articleWords ? 'unreadable' : 'not-article') : undefined;
  return {
    ...(m.title || ex.title ? { title: (m.title || ex.title).trim() } : {}),
    ...(m.siteName ? { siteName: m.siteName } : {}),
    ...(m.canonical ? { canonical: m.canonical } : {}),
    ...(m.description ? { description: m.description } : {}),
    ...(m.published ? { published: m.published } : {}),
    ...(m.modified ? { modified: m.modified } : {}),
    ...(ex.language ? { language: ex.language } : {}),
    paragraphs: ex.paragraphs,
    words: ex.articleWords,
    whole: a.evidence === 'full' && !a.extract?.truncated && kept >= ex.articleWords * 0.9 && m.isAccessibleForFree !== false && !ex.signals.hasPaywallElement,
    ...(problem ? { problem } : {}),
  };
}
