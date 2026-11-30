/**
 * The stand-ins for the two outside services, for the browser tests and the browser demo (D80): fixed search results
 * from world.ts, and a scripted model that answers from the prompt LinkPeek's real code built, quoting its sources
 * word for word. Everything between them is LinkPeek's real backend code.
 */
import type { AnalysisResult, StoryModel } from '../../server/src/story/analyse';
import type { StoryMode } from '../../server/src/story/contract';
import type { SearchHit, SearchOptions, SearchOutcome, SearchProvider } from '../../server/src/story/providers/types';
import type { SearchQuery } from '../../server/src/story/queries';
import { WORLD, type Prompt, type Scenario } from './world';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lower = (s: string) => s.toLowerCase();

export function scenarioFor(text: string): Scenario | undefined {
  const t = lower(text);
  return WORLD.find((s) => s.keys.some((group) => group.every((k) => t.includes(k))));
}

export class FixtureSearch implements SearchProvider {
  readonly name = 'exa' as const;
  readonly exactPhrases = true;
  async search(q: SearchQuery, _opts: SearchOptions): Promise<SearchOutcome> {
    const s = scenarioFor(q.text);
    if (s?.searchMs) await wait(s.searchMs);
    if (s?.fail) return { ok: false, code: 'upstream', provider: 'exa' } as SearchOutcome;
    const hits: SearchHit[] = (s?.hits ?? []).map((h) => ({ ...h, passages: [...h.passages] }));
    return { ok: true, provider: 'exa', costUsd: 0, hits } as SearchOutcome;
  }
}

/** The sources, article and post in a prompt, as the AI would read them. */
function readPrompt(msg: string, mode: StoryMode): Prompt {
  const sources = [...msg.matchAll(/<source id="(\d+)" site="([^"]*)"[^>]*>\n([\s\S]*?)\n<\/source>/g)].map((m) => ({ id: Number(m[1]), site: m[2]!, text: m[3]!.replace(/<\/?(title|description|passage)>/g, ' ') }));
  const article = msg.match(/<article[^>]*>\n([\s\S]*?)\n<\/article>/)?.[1];
  const post = msg.match(/<post[^>]*>([\s\S]*?)<\/post>/)?.[1];
  const headline = msg.match(/<headline[^>]*>([\s\S]*?)<\/headline>/)?.[1];
  return { sources, mode, ...(article ? { article } : {}), ...(post ? { post } : {}), ...(headline ? { headline } : {}) };
}

export class ScriptedModel implements StoryModel {
  readonly name = 'claude-haiku-5-5';
  async analyse(msg: string, opts: { mode?: StoryMode } = {}): Promise<AnalysisResult> {
    const p = readPrompt(msg, opts.mode ?? 'link');
    const s = scenarioFor(`${p.headline ?? ''} ${p.article ?? ''} ${p.post ?? ''} ${p.sources.map((x) => x.text).join(' ')}`);
    if (!s?.ai) return { ok: false, code: 'upstream' };
    // A quote must really be in the source it names: a mistake in a scenario fails loudly, never quietly.
    const q = (site: string, phrase: string) => {
      const source = p.sources.find((x) => x.site === site);
      if (!source || !source.text.includes(phrase)) throw new Error(`scenario ${s.id}: "${phrase}" isn't in ${site}`);
      return { source: source.id, quote: phrase };
    };
    // The model takes a moment, like the real one (measured, not assumed).
    await wait(400);
    return { ok: true, report: s.ai(p, q), model: this.name, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 } };
  }
}

/** Today, for the stories' dates: fixed, so the timeline reads the same on any day. */
export const TODAY = new Date('2026-11-25T12:00:00Z');

/** A source's own page, so its link in the card opens something real: its title and text. */
export function sourcePage(url: string): string | undefined {
  for (const s of WORLD) {
    const h = s.hits.find((x) => x.url === url);
    if (h) {
      const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
      return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(h.title)}</title></head><body><article><h1>${esc(h.title)}</h1><p><time datetime="${h.published ?? ''}">${h.published ?? ''}</time></p>${h.passages.map((p) => `<p>${esc(p)}</p>`).join('')}</article></body></html>`;
    }
  }
  return undefined;
}

/** A source's title and text, for the browser demo's own tab. */
export function sourceHit(url: string): SearchHit | undefined {
  for (const s of WORLD) {
    const h = s.hits.find((x) => x.url === url);
    if (h) return h;
  }
  return undefined;
}
