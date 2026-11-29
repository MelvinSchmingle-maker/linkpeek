/**
 * "Summarise with LinkPeek" on a page or a selection (D80): what is sent, and what never is.
 */
import { describe, expect, it } from 'vitest';
import { articleText, isPrivateAddress, isSocialHost, MAX_ARTICLE_CHARS, pageAddress, pageRequest, renderedPost, selectionRequest, stamp, type PageArticle } from './page';
import { parseReport, parseTimings } from './client';

const para = (n: number) => `Paragraph ${n} of the article says something about the Port Elsworth warehouse fire and what the fire service found there.`;
const article = (patch: Partial<PageArticle> = {}): PageArticle => ({
  title: 'Seven injured as fire destroys Port Elsworth warehouse',
  siteName: 'Coast News',
  canonical: 'https://news.example.com/2026/11/24/port-elsworth-fire',
  description: 'A fire destroyed a warehouse overnight.',
  published: '2026-11-24T08:30:00+00:00',
  modified: '2026-11-24T10:00:00+00:00',
  paragraphs: [1, 2, 3, 4, 5, 6].map(para),
  words: 120,
  whole: true,
  ...patch,
});

describe('the page as sent (D80)', () => {
  it("sends the article's text and dates, and the page's address without its query or fragment", () => {
    const r = pageRequest(article({ canonical: undefined }), 'https://news.example.com/2026/11/24/port-elsworth-fire?utm_source=x&session=abc#comments')!;
    expect(r.readable).toBe(true);
    expect(r.request).toMatchObject({
      url: 'https://news.example.com/2026/11/24/port-elsworth-fire',
      mode: 'page',
      headline: { text: 'Seven injured as fire destroys Port Elsworth warehouse', from: 'page-title' },
      date: '2026-11-24',
      dateFrom: 'page-metadata',
      publisher: 'Coast News',
      article: { complete: true, words: 120, published: '2026-11-24T08:30:00+00:00', modified: '2026-11-24T10:00:00+00:00' },
    });
    expect(JSON.stringify(r.request)).not.toMatch(/session=abc|utm_source|comments/);
    expect(r.request.article!.text.split('\n\n')).toHaveLength(6);
  });

  it('uses the canonical address only when it is on the same site', () => {
    expect(pageAddress('https://www.news.example.com/a?x=1', 'https://news.example.com/b')).toBe('https://news.example.com/b');
    expect(pageAddress('https://news.example.com/a', 'https://evil.example/b')).toBe('https://news.example.com/a');
    expect(pageAddress('file:///home/me/notes.html')).toBeUndefined();
  });

  it('a paywalled or cut-short article is never sent as complete', () => {
    expect(pageRequest(article({ problem: 'paywall' }), 'https://news.example.com/a')!.request.article!.complete).toBe(false);
    expect(pageRequest(article({ whole: false }), 'https://news.example.com/a')!.request.article!.complete).toBe(false);
    const long = article({ paragraphs: Array.from({ length: 200 }, (_, i) => para(i)) });
    const sent = pageRequest(long, 'https://news.example.com/a')!.request.article!;
    expect(sent.text.length).toBeLessThanOrEqual(MAX_ARTICLE_CHARS);
    expect(sent.complete).toBe(false);
  });

  it('no article to read (a home page, a login page): only the headline goes, as a Link Jist would', () => {
    const r = pageRequest(article({ paragraphs: [], words: 12, problem: 'not-article' }), 'https://news.example.com/')!;
    expect(r.readable).toBe(false);
    expect(r.request.mode).toBeUndefined();
    expect(r.request.article).toBeUndefined();
    expect(pageRequest(article({ title: undefined, description: undefined, paragraphs: [], words: 0, problem: 'not-article' }), 'https://news.example.com/')).toBeUndefined();
  });

  it('email addresses and phone numbers are never sent, from the article or a selection', () => {
    const r = pageRequest(article({ paragraphs: [...article().paragraphs, 'Contact the reporter at ana.ruiz@northernpost.example or on +44 20 7946 0958.'] }), 'https://news.example.com/a')!;
    expect(r.request.article!.text).not.toMatch(/ana\.ruiz@|7946/);
    expect(r.request.article!.text).toContain('[email]');
    const sel = selectionRequest('Witnesses can call 020 7946 0958 or write to tips@coastnews.example about the fire', 'https://news.example.com/a', false)!;
    expect(JSON.stringify(sel)).not.toMatch(/7946|tips@/);
  });

  it('whole paragraphs only, up to the limit', () => {
    expect(articleText(['a'.repeat(10), 'b'.repeat(10)], 15)).toEqual({ text: 'a'.repeat(10), cut: true });
    expect(articleText(['one', 'two'])).toEqual({ text: 'one\n\ntwo', cut: false });
  });

  it('dates are sent as the page gave them, or as a day; never made up', () => {
    expect(stamp('2026-11-24T08:30:00+01:00')).toBe('2026-11-24T08:30:00+01:00');
    expect(stamp('Tue, 24 Nov 2026 08:30:00 GMT')).toBe('2026-11-24');
    expect(stamp('last week')).toBeUndefined();
    expect(stamp(undefined)).toBeUndefined();
  });
});

describe('selections and social media posts (D80)', () => {
  it('sends the selected text, marked as a post on social media sites', () => {
    expect(selectionRequest('Huge fire at Port Elsworth docks tonight https://t.co/abc123', 'https://x.com/someone/status/1?s=20', true)).toMatchObject({
      url: 'https://x.com/someone/status/1',
      mode: 'selection',
      post: { text: 'Huge fire at Port Elsworth docks tonight https://t.co/abc123', social: true },
    });
    expect(selectionRequest('Too short', 'https://news.example.com/a', false)).toBeUndefined();
  });

  it('knows social media sites, and never treats private addresses as public pages', () => {
    for (const h of ['x.com', 'mobile.twitter.com', 'www.facebook.com', 'bsky.app', 'old.reddit.com']) expect(isSocialHost(h), h).toBe(true);
    for (const h of ['bbc.co.uk', 'news.example.com', 'xcom.example']) expect(isSocialHost(h), h).toBe(false);
    for (const u of ['http://localhost:3000/a', 'http://192.168.1.1/', 'http://10.0.0.5/x', 'http://printer.local/', 'http://172.20.1.1/']) expect(isPrivateAddress(new URL(u)), u).toBe(true);
    for (const u of ['https://www.bbc.co.uk/news', 'http://172.15.0.1/', 'https://8.8.8.8/']) expect(isPrivateAddress(new URL(u)), u).toBe(false);
  });

  it("reads a post as the page shows it, its links as text, never followed", () => {
    const post = document.createElement('article');
    post.dataset.testid = 'tweet';
    for (const [tag, text] of [['div', 'Harbour Watch @harbourwatch · 3h'], ['div', 'Huge fire at Port Elsworth docks tonight'], ['a', 't.co/abc123']] as const) {
      const el = document.createElement(tag);
      el.textContent = text;
      if (tag === 'a') el.setAttribute('href', 'https://t.co/abc123');
      post.append(el);
    }
    document.body.replaceChildren(post);
    expect(renderedPost(document)).toContain('Huge fire at Port Elsworth docks tonight');
    expect(renderedPost(document)).toContain('t.co/abc123');
    // The author line isn't the post: it would only add a name and a handle to the search.
    expect(renderedPost(document)).not.toContain('@harbourwatch');
    document.body.replaceChildren();
    expect(renderedPost(document)).toBeUndefined();
  });
});

describe('the parts a page adds, as received (D80)', () => {
  const base = { status: 'report', match: 'strong', confidence: 'partial', whatHappened: [], details: [], confirmed: [], reported: [], unclear: [], setAside: 0, notes: [], searchedFor: 'x', checkedAt: '2026-11-25T10:00:00Z', sources: [{ n: 1, title: 'A report', publisher: 'BBC News', url: 'https://www.bbc.co.uk/news/1', kind: 'news', match: 'strong', depth: 'excerpt', published: '2026-11-24' }] };
  it('keeps what checks out, drops what does not', () => {
    const r = parseReport({
      ...base,
      kind: 'full-article',
      gist: 'The article says a fire destroyed a warehouse.',
      gistFrom: 'summary',
      articleClaims: [
        { text: 'Seven people were injured.', status: 'contradicted', articleQuote: 'Seven people were injured, the fire service said.', evidence: [{ source: 1, quote: 'Three people were injured.' }, { source: 9, quote: 'not a source' }], theirs: '3' },
        { text: 'No status.', articleQuote: 'x y z' },
      ],
      timeline: { published: '2026-11-24T08:30:00+00:00', publishedFrom: 'article', reports: [{ n: 1, published: '2026-11-24' }, { n: 7, published: '2026-11-24' }], flags: ['old-story', 'made-up-flag'], event: { text: 'Monday 23 November', sources: [1, 9] } },
    })!;
    expect(r.kind).toBe('full-article');
    expect(r.articleClaims).toEqual([{ text: 'Seven people were injured.', status: 'contradicted', articleQuote: 'Seven people were injured, the fire service said.', sources: [1], evidence: [{ source: 1, quote: 'Three people were injured.' }], theirs: '3' }]);
    expect(r.timeline).toEqual({ published: '2026-11-24T08:30:00+00:00', publishedFrom: 'article', event: { text: 'Monday 23 November', sources: [1] }, reports: [{ n: 1, published: '2026-11-24' }], flags: ['old-story'] });
    // An unknown kind is no kind (shown as a Link Jist, the most cautious).
    expect(parseReport({ ...base, kind: 'full-truth' })!.kind).toBeUndefined();
  });

  it('timings must be whole, plausible numbers', () => {
    const t = { identifyMs: 2, searchMs: 1800, searches: 1, evidenceMs: 40, aiMs: 4200, verifyMs: 30, totalMs: 6100 };
    expect(parseTimings(t)).toEqual(t);
    expect(parseTimings({ ...t, aiMs: -1 })).toBeUndefined();
    expect(parseTimings({ ...t, aiMs: 1.5 })).toBeUndefined();
    expect(parseTimings({ ...t, totalMs: undefined })).toBeUndefined();
  });
});
