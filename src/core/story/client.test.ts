/**
 * The Story Search client: reading the streamed answer, mapping failures to
 * plain codes, and checking the report before anything reaches the card.
 * No network: fetch is a stand-in.
 */
import { describe, expect, it } from 'vitest';
import { parseReport, runStorySearch, type StoryEvent } from './client';
import type { StoryReport, StoryRequestBody } from './types';

const BODY: StoryRequestBody = { installId: 'abcdefghijklmnop1234', url: 'https://paper.example.org/2026/11/24/story', headline: { text: 'Ferry strike called off', from: 'link-text', confidence: 'high' } };

const REPORT: StoryReport = {
  status: 'report',
  subject: 'Ferry strike called off after talks',
  match: 'strong',
  confidence: 'partial',
  whatHappened: [{ text: 'Ferry workers called off a strike planned for 1 December 2026.', sources: [1] }],
  details: [{ label: 'who', text: 'Harbour Ferries staff.', sources: [1] }],
  confirmed: [],
  reported: [{ text: 'Talks ended late on 25 November.', sources: [1] }],
  unclear: [{ text: 'Terms of the deal were not published.', sources: [] }],
  sources: [{ n: 1, title: 'Strike off', publisher: 'Example News', url: 'https://news.example.com/a', published: '2026-11-25', kind: 'news', match: 'strong' }],
  setAside: 1,
  notes: ['single-source'],
  searchedFor: 'Ferry strike called off',
  checkedAt: '2026-11-26T10:00:00.000Z',
};

function streamResponse(lines: string[], { chunked = false } = {}): Response {
  const text = lines.join('\n') + '\n';
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      if (chunked) for (let i = 0; i < text.length; i += 7) c.enqueue(enc.encode(text.slice(i, i + 7)));
      else c.enqueue(enc.encode(text));
      c.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'application/x-ndjson' } });
}

async function collect(res: Response | (() => Promise<Response>), opts: { timeoutMs?: number } = {}) {
  const seen: StoryEvent[] = [];
  let sent: RequestInit | undefined;
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    sent = init;
    return typeof res === 'function' ? res() : res;
  }) as unknown as typeof fetch;
  const last = await runStorySearch('https://api.example/api/story', BODY, (e) => seen.push(e), { fetchImpl, ...opts });
  return { seen, last, sent };
}

describe('runStorySearch', () => {
  it('passes each stage on as it arrives, then the report, even when lines arrive in pieces', async () => {
    const { seen, last, sent } = await collect(
      streamResponse([JSON.stringify({ stage: 'searching' }), JSON.stringify({ stage: 'analysing', found: 3 }), JSON.stringify({ stage: 'writing' }), JSON.stringify({ report: REPORT })], { chunked: true }),
    );
    expect(seen.map((e) => (e.kind === 'stage' ? e.stage : e.kind))).toEqual(['searching', 'analysing', 'writing', 'report']);
    expect(last).toEqual({ kind: 'report', report: REPORT });
    expect(sent).toMatchObject({ method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer' });
  });

  it('reads a cached report sent as plain JSON, and says it was remembered', async () => {
    const { last } = await collect(Response.json({ report: REPORT }));
    expect(last).toEqual({ kind: 'report', report: REPORT, remembered: true });
  });

  it.each([
    [429, { error: 'rate-limited' }, 'rate-limited'],
    [503, { error: 'disabled' }, 'not-configured'],
    [503, { error: 'not-configured' }, 'not-configured'],
    [404, {}, 'not-configured'],
    [503, { error: 'out-of-credit' }, 'out-of-credit'],
    [500, { error: 'misconfigured' }, 'unavailable'],
    [400, { error: 'bad-request' }, 'unavailable'],
  ])('HTTP %i %j is "%s"', async (status, body, code) => {
    expect((await collect(Response.json(body, { status }))).last).toEqual({ kind: 'error', code });
  });

  it('an error line from the server ends the search with that error', async () => {
    const { last } = await collect(streamResponse([JSON.stringify({ stage: 'searching' }), JSON.stringify({ error: 'search-timeout' })]));
    expect(last).toEqual({ kind: 'error', code: 'search-timeout' });
  });

  it('a garbled line, a stream that stops early, or no connection is never a report', async () => {
    expect((await collect(streamResponse(['{"stage":"searching"}', '<html>oops']))).last).toEqual({ kind: 'error', code: 'bad-response' });
    expect((await collect(streamResponse([JSON.stringify({ stage: 'searching' })]))).last).toEqual({ kind: 'error', code: 'unavailable' });
    expect((await collect(() => Promise.reject(new TypeError('Failed to fetch')))).last).toEqual({ kind: 'error', code: 'unavailable' });
  });

  it('gives up after its time limit', async () => {
    const hang = () => new Promise<Response>(() => undefined);
    const fetchImpl = ((_u: string, init: RequestInit) =>
      new Promise((_r, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        void hang();
      })) as unknown as typeof fetch;
    const last = await runStorySearch('https://api.example/api/story', BODY, () => undefined, { fetchImpl, timeoutMs: 20 });
    expect(last).toEqual({ kind: 'error', code: 'search-timeout' });
  });

  it('without a server address, says Story Search is not set up', async () => {
    expect(await runStorySearch('', BODY, () => undefined)).toEqual({ kind: 'error', code: 'not-configured' });
  });
});

describe('parseReport', () => {
  it('keeps a valid report as it is', () => {
    expect(parseReport(REPORT)).toEqual(REPORT);
  });

  it('drops unknown fields and caps long text', () => {
    const r = parseReport({ ...REPORT, html: '<script>x</script>', subject: 'x'.repeat(500) })!;
    expect(r).not.toHaveProperty('html');
    expect(r.subject!.length).toBe(160);
  });

  it('refuses a report with a source that is not a web link', () => {
    expect(parseReport({ ...REPORT, sources: [{ ...REPORT.sources[0], url: 'javascript:alert(1)' }] })).toBeUndefined();
  });

  it('drops factual claims whose sources are not in the list, keeps unclear ones without', () => {
    const r = parseReport({ ...REPORT, whatHappened: [{ text: 'Unsourced.', sources: [] }, { text: 'Cites a missing source.', sources: [7] }, REPORT.whatHappened[0]] })!;
    expect(r.whatHappened).toEqual(REPORT.whatHappened);
    expect(r.unclear).toEqual(REPORT.unclear);
  });

  it('refuses anything that is not a report', () => {
    for (const bad of [null, 'report', [], { ...REPORT, status: 'great' }, { ...REPORT, confidence: '97%' }, { ...REPORT, sources: 'x' }]) {
      expect(parseReport(bad)).toBeUndefined();
    }
  });

  it('keeps evidence quotes, the headline check and source marks; drops the ones that do not fit', () => {
    const n = REPORT.sources[0]!.n;
    const r = parseReport({
      ...REPORT,
      whatHappened: [{ ...REPORT.whatHappened[0], evidence: [{ source: n, quote: 'A passage from the source.' }, { source: 99, quote: 'From a source not in the list.' }, { source: n, quote: 42 }], weak: true }],
      headline: { headline: 'The headline', verdict: 'misleading', reason: 'The reports say otherwise.', evidence: [{ source: n, quote: 'What the reports say.' }], extra: '<b>x</b>' },
      sources: [{ ...REPORT.sources[0], updated: '2026-11-25', corrected: true }, ...REPORT.sources.slice(1)],
    })!;
    expect(r.whatHappened[0]).toMatchObject({ evidence: [{ source: n, quote: 'A passage from the source.' }], weak: true });
    expect(r.headline).toEqual({ headline: 'The headline', verdict: 'misleading', reason: 'The reports say otherwise.', evidence: [{ source: n, quote: 'What the reports say.' }] });
    expect(r.sources[0]).toMatchObject({ updated: '2026-11-25', corrected: true });
    // A verdict that isn't one of the four, or no headline text: no headline check at all.
    expect(parseReport({ ...REPORT, headline: { headline: 'x', verdict: 'fake news', reason: '', evidence: [] } })!.headline).toBeUndefined();
    expect(parseReport({ ...REPORT, headline: { verdict: 'accurate', reason: '', evidence: [] } })!.headline).toBeUndefined();
    expect(parseReport({ ...REPORT, sources: [{ ...REPORT.sources[0], updated: 'yesterday' }] })!.sources[0]).not.toHaveProperty('updated');
  });

  it('keeps each source’s depth, the independent count and the verdict’s basis; drops values that aren’t valid', () => {
    const n = REPORT.sources[0]!.n;
    const r = parseReport({
      ...REPORT,
      independent: 1,
      sources: [{ ...REPORT.sources[0], depth: 'full' }, ...REPORT.sources.slice(1).map((s) => ({ ...s, depth: 'all of it' }))],
      headline: { headline: 'The headline', verdict: 'partly-accurate', reason: 'One number is wrong.', evidence: [{ source: n, quote: 'What the reports say.' }], basis: { kind: 'contradicted', terms: ['7', 42] } },
    })!;
    expect(r.sources[0]!.depth).toBe('full');
    expect(r.sources.slice(1).every((s) => s.depth === undefined)).toBe(true);
    expect(r.independent).toBe(1);
    expect(r.headline!.basis).toEqual({ kind: 'contradicted', terms: ['7'] });
    expect(parseReport({ ...REPORT, independent: 99 })!.independent).toBeUndefined();
    expect(parseReport({ ...REPORT, headline: { ...r.headline, basis: { kind: 'vibes' } } })!.headline).not.toHaveProperty('basis');
  });
});
