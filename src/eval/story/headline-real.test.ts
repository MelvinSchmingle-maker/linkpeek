// @vitest-environment node
/**
 * Headline checks on real search results (D79): the recorded answers for the
 * Pope Francis story, judged against a headline with the wrong age. However
 * sure the AI is, a wrong number is never accurate, and the passage with the
 * right one is shown.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assessHeadline } from '../../../server/src/story/headline';
import { ExaProvider } from '../../../server/src/story/providers/exa';
import { sourceKind } from '../../../server/src/story/sources';
import type { SearchHit } from '../../../server/src/story/providers/types';

async function recorded(name: string): Promise<SearchHit[]> {
  const rec = JSON.parse(readFileSync(new URL(`./recordings/${name}.json`, import.meta.url), 'utf8')) as { exchanges: { provider: string; response: unknown }[] };
  const exa = rec.exchanges.find((e) => e.provider === 'exa')!;
  const provider = new ExaProvider('test-key', (async () => Response.json(exa.response)) as unknown as typeof fetch);
  const r = await provider.search({ text: 'Pope Francis', purpose: 'best', news: true }, { limit: 8 });
  if (!r.ok) throw new Error('the recording should replay');
  return r.hits;
}

describe('headline numbers on real recorded results (D79)', () => {
  it('"Pope Francis dies aged 98" is not accurate, even when the AI says it is', async () => {
    const hits = await recorded('pope');
    const eligible = hits.map((h, i) => (['news', 'agency', 'primary'].includes(sourceKind(h.url)) ? i : -1)).filter((i) => i >= 0);
    const first = hits[eligible[0]!]!;
    const judge = (headline: string) =>
      assessHeadline({
        headline,
        ai: { verdict: 'accurate', reason: 'The reports say so.', evidence: [{ source: eligible[0]! + 1, quote: first.passages[0]!.replace(/^#\s*/, '').split(' ').slice(0, 8).join(' ') }] },
        vague: false,
        hits,
        eligible,
        number: new Map(hits.map((_, i) => [i + 1, i + 1])),
        extras: hits.map(() => []),
        clean: (s) => s,
      });
    const wrong = judge('Pope Francis dies aged 98');
    expect(wrong?.verdict).not.toBe('accurate');
    expect(wrong).toMatchObject({ verdict: 'partly-accurate', basis: { kind: 'contradicted', terms: ['98'] } });
    expect(wrong!.evidence[0]!.quote).toMatch(/\b88\b/);
    // The true headline, on the same results, still is.
    expect(judge('Pope Francis dies aged 88')?.verdict).toBe('accurate');
  });
});
