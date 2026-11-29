/**
 * What the reader asked about (D80): a link they haven't opened, the page they're reading, or text they selected.
 *
 * - Which summary they get, named for what it rests on (summaryKind).
 * - The gist: what the article or post itself says. Written by the AI from the article's own text, and kept only
 *   if every name, number and date in it is the article's. Otherwise, or with no AI report, the article's own
 *   opening sentences stand in, labelled as such: never words it doesn't have.
 * - The article's claims, each checked against the reports with the same rules as every other claim: its own
 *   words quoted from the article, and passages copied word for word from the reports. A report giving a
 *   different number next to the same word contradicts it (the headline rule, D79).
 */
import type { ArticleClaim, ArticleClaimStatus, Evidence, StoryReport, StoryRequest, SummaryKind } from './contract.js';
import type { AiReport } from './analyse.js';
import { checkClaim, quoteFound, sourceText, unsupportedSpecifics, type ClaimContext } from './evidence.js';
import { findings } from './headline.js';
import type { SearchHit } from './providers/types.js';
import { corroboratingGroups, type Grouping } from './sources.js';
import type { SourceKind } from './contract.js';
import { buildTimeline } from './timeline.js';
import { clip } from './text.js';

export const MAX_ARTICLE_CLAIMS = 4;

export function summaryKind(req: StoryRequest): SummaryKind {
  if (req.mode === 'page') return req.article?.complete ? 'full-article' : 'partial-article';
  if (req.mode === 'selection') return req.post?.social ? 'post-jist' : 'selection-jist';
  return 'link-jist';
}

/** The article's (or post's) own text, as one "source" the rules can check names, numbers and quotes against. */
export function ownText(req: StoryRequest): string | undefined {
  return req.article?.text ?? req.post?.text;
}
const asHit = (text: string): SearchHit => ({ url: 'about:own-text', title: '', passages: text.split(/\n{2,}/) });

/** The article's opening: its first two sentences, as it wrote them. */
export function opening(text: string, max = 320): string {
  const first = text.split(/\n{2,}/).find((p) => p.split(/\s+/).length >= 6) ?? text;
  const sentences = first.match(/[^.!?]+[.!?]+(?=\s|$)/g) ?? [first];
  let out = '';
  for (const s of sentences) {
    if (out && (out + s).length > max) break;
    out += s;
  }
  return clip(out.trim() || first, max);
}

/** The AI's gist, if every name, number and date in it is the article's own. */
export function checkGist(raw: string | undefined, own: string, clean: (s: string) => string | undefined): string | undefined {
  const text = raw ? clean(raw) : undefined;
  if (!text || text.length < 20) return undefined;
  return unsupportedSpecifics(text, [asHit(own)]).length ? undefined : clip(text, 600);
}

export interface ArticleClaimInput {
  claims: NonNullable<AiReport['article_claims']>;
  own: string;
  ctx: ClaimContext;
  clean: (s: string) => string | undefined;
  /** Prompt id (index + 1) to report number. */
  number: Map<number, number>;
  strongIdx: Set<number>;
  grouping: Grouping;
  kinds: SourceKind[];
  /** Strong matches from sources that can corroborate: the ones a different number counts from. */
  eligible: number[];
}

/** The article's claims, checked against the reports (D80). */
export function checkArticleClaims(input: ArticleClaimInput): { claims: ArticleClaim[]; dropped: number } {
  const { own, ctx, number } = input;
  const out: ArticleClaim[] = [];
  let dropped = 0;
  const withText = input.eligible.filter((i) => sourceText(ctx.hits[i]!));
  const texts = withText.map((i) => [ctx.hits[i]!.description ?? '', ...ctx.hits[i]!.passages, ...(ctx.hits[i]!.text ?? [])].filter(Boolean).join(' ¶ '));
  const bodies = withText.map((i) => ({ ...ctx.hits[i]!, title: '' }));
  const extras = withText.flatMap((i) => ctx.extras[i] ?? []);
  const ref = (i: number) => number.get(i + 1);
  const quoted = (list: { i: number; quote: string }[] | undefined): Evidence[] => {
    const seen = new Set<number>();
    const ev: Evidence[] = [];
    for (const q of list ?? []) {
      const n = ref(q.i);
      if (n === undefined || seen.has(n)) continue;
      seen.add(n);
      ev.push({ source: n, quote: clip(q.quote, 300) });
    }
    return ev.sort((a, b) => a.source - b.source);
  };

  for (const c of input.claims) {
    if (out.length >= MAX_ARTICLE_CLAIMS) break;
    const text = input.clean(c.text);
    const articleQuote = c.article_quote?.trim();
    // The claim must be the article's own: its words copied from the article, its names and numbers in it.
    if (!text || !articleQuote || !quoteFound(articleQuote, own) || unsupportedSpecifics(text, [asHit(own)]).length) {
      dropped++;
      continue;
    }
    const r = checkClaim(text, c.evidence ?? [], ctx);
    const figure = texts.length ? findings(text, texts, bodies, extras).figures[0] : undefined;
    const base = { text, articleQuote: clip(articleQuote, 300) };
    let status: ArticleClaimStatus;
    let evidence: Evidence[];
    let theirs: string | undefined;
    if (figure && ref(withText[figure.text]!) !== undefined) {
      status = 'contradicted';
      evidence = [{ source: ref(withText[figure.text]!)!, quote: clip(figure.sentence.replace(/^[#>*\s]+/, ''), 300) }];
      theirs = figure.theirs;
    } else if (r.contradicted.length) {
      status = r.cited.length ? 'disputed' : 'contradicted';
      evidence = quoted([...(r.opposing ?? []), ...r.quotes]);
    } else if (r.ok) {
      const strong = r.cited.filter((i) => input.strongIdx.has(i));
      status = !r.weak && corroboratingGroups(strong, input.grouping, input.kinds) >= 2 ? 'established' : 'single-source';
      evidence = quoted(r.quotes);
    } else {
      status = 'unsupported';
      evidence = [];
    }
    out.push({ ...base, status, sources: [...new Set(evidence.map((e) => e.source))].sort((a, b) => a - b), evidence, ...(theirs ? { theirs } : {}) });
  }
  return { claims: out, dropped };
}

/**
 * What every report gets, however it ended (D80): which summary it is, the gist (the article's opening when the AI
 * wrote none that checks out), and the timeline.
 */
export function decorate(report: StoryReport, req: StoryRequest, today: string): StoryReport {
  const own = ownText(req);
  const out: StoryReport = { ...report, kind: summaryKind(req) };
  if (own && !out.gist) {
    out.gist = req.mode === 'selection' ? clip(own, 320) : opening(own);
    out.gistFrom = 'opening';
  }
  out.timeline = buildTimeline(out, req, today);
  return out;
}
