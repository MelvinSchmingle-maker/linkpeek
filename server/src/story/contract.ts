/**
 * Story Search: what the extension may send, and what it gets back.
 * Validated strictly: anything unexpected is a 400, never passed on to a
 * search provider or the AI.
 *
 * The extension sends what the page said about one link (its headline, the
 * card's teaser, nearby text, the address's origin and path, a date), the
 * user's selection if they made one, and a random install ID for rate limits.
 * Never cookies or anything about the person. The current page's address and
 * article text only when the reader asked about that page itself
 * ("Summarise with LinkPeek" on the page, mode "page"), and the text they
 * selected only when they asked about it (mode "selection").
 */

export const MAX_STORY_BODY_BYTES = 48 * 1024;

/**
 * What the reader asked about (D80): a link they haven't opened (the default), the page they're reading, or text
 * they selected (a social media post, say).
 */
export type StoryMode = 'link' | 'page' | 'selection';
export const STORY_MODES: readonly StoryMode[] = ['link', 'page', 'selection'];

/**
 * Which summary the reader gets, named so they know what it rests on (D80). Link Jist: what a linked article
 * appears to say, from the link and other reports, without opening it. Full article summary: the article itself,
 * read on the page, checked against other reports. Partial article summary: only part of it could be read (the
 * part before a paywall, say). Post Jist: a social media post, as shown on the page. Selection Jist: other text the
 * reader selected.
 */
export type SummaryKind = 'link-jist' | 'full-article' | 'partial-article' | 'post-jist' | 'selection-jist';

/** The article the reader is on, as their browser showed it (mode "page"). */
export interface SentArticle {
  /** Its text, paragraphs separated by blank lines, at most 12,000 characters. */
  text: string;
  /** LinkPeek read the whole article: not cut short, not behind a paywall. */
  complete: boolean;
  words: number;
  /** As the page gives them: "2025-04-21", or a time with its zone ("2025-04-21T09:30:00+01:00"). */
  published?: string;
  modified?: string;
}

/** Text the reader selected, or a social media post (mode "selection"). */
export interface SentPost {
  text: string;
  /** It's on a social media site: a post, not an article. */
  social: boolean;
}

export const CLUE_SOURCES = [
  'link-text',
  'link-title',
  'image-alt',
  'card-heading',
  'heading-above',
  'card-teaser',
  'surrounding-text',
  'card-label',
  'caption',
  'linked-metadata',
  'page-metadata',
  'url-slug',
  'url-date',
  'page-title',
  'selection',
] as const;
export type ClueSource = (typeof CLUE_SOURCES)[number];
export type Confidence = 'high' | 'medium' | 'low';

export interface SentClue {
  text: string;
  from: ClueSource;
  confidence: Confidence;
}

export interface StoryRequest {
  installId: string;
  /** Origin and path of the link (no query string). */
  url: string;
  shortened?: boolean;
  headline?: SentClue;
  altHeadlines?: SentClue[];
  description?: SentClue;
  context?: SentClue;
  slug?: string;
  /** "2026-11-26" or "2026-11". */
  date?: string;
  dateFrom?: ClueSource;
  publisher?: string;
  author?: string;
  section?: string;
  keywords?: string[];
  language?: string;
  selection?: string;
  /** What the reader asked about (D80). Absent: a link. */
  mode?: StoryMode;
  /** Mode "page" only. */
  article?: SentArticle;
  /** Mode "selection" only. */
  post?: SentPost;
}

const LIMITS = {
  url: 500,
  headline: 300,
  description: 500,
  context: 700,
  slug: 200,
  publisher: 100,
  author: 100,
  section: 60,
  keyword: 40,
  selection: 1000,
  article: 12_000,
  post: 2000,
};

// ---------- Response ----------

export type MatchStatus = 'strong' | 'possible' | 'none';
export type InvestigationConfidence = 'strong' | 'partial' | 'conflicting' | 'insufficient';
export type SourceKind = 'primary' | 'agency' | 'news' | 'opinion' | 'social' | 'other';
export type DetailLabel = 'who' | 'what' | 'where' | 'when' | 'why';
export type ReportStatus = 'report' | 'no-results' | 'no-match' | 'report-failed';
/**
 * How much of an article LinkPeek had for a source (D75): only its headline; a short excerpt the search service
 * chose; a long part of its text; or all of its text, as the search service extracted it.
 */
export type EvidenceDepth = 'headline' | 'excerpt' | 'extended' | 'full';
export type ReportNote =
  | 'single-source'
  | 'developing'
  /** Every source came with its headline only. */
  | 'headlines-only'
  /** No source came with more than a short excerpt chosen by the search service: no article was read further. */
  | 'excerpts-only'
  | 'older-story'
  | 'syndicated'
  | 'vague-link'
  /** None of the sources is a news agency, a recognised news organisation or an official body. */
  | 'no-established-sources'
  /** A result was left out because its publisher withdrew or retracted it. */
  | 'withdrawn';

/** A passage copied word for word from a source, shown as the reason for a claim. */
export interface Evidence {
  source: number;
  quote: string;
}

export interface Claim {
  text: string;
  sources: number[];
  /** The passages that support it, each from the source it cites (evidence.ts). */
  evidence?: Evidence[];
  /** Its own passages share few of its words or don't show its specifics: never counted as confirmed. */
  weak?: boolean;
}

export type HeadlineVerdict = 'accurate' | 'partly-accurate' | 'misleading' | 'unverified';

/**
 * What a headline verdict rests on, as the rules found it (headline.ts, D76). supported: everything the headline
 * states is in the reports. contradicted: the reports say otherwise (a different outcome, a denial, a different
 * number). alleged: stated as fact, only alleged in the reports. unsupported: a detail the articles, read in
 * full, don't have. disputed: the reports disagree. insufficient: too little to judge (no matching reports from
 * established sources, no real passage, or only excerpts, where a detail could be further down the article).
 */
export interface HeadlineBasis {
  kind: 'supported' | 'contradicted' | 'alleged' | 'unsupported' | 'disputed' | 'insufficient';
  /** The headline's words concerned, when there are any. */
  terms?: string[];
}

/** Does the link's headline say what the reporting establishes (headline.ts)? */
export interface HeadlineCheck {
  headline: string;
  verdict: HeadlineVerdict;
  reason: string;
  evidence: Evidence[];
  basis: HeadlineBasis;
}

export interface ReportSource {
  n: number;
  title: string;
  publisher: string;
  url: string;
  published?: string;
  kind: SourceKind;
  match: Exclude<MatchStatus, 'none'>;
  copyOf?: number;
  via?: string;
  /** This is the linked article itself, found by the search. */
  original?: boolean;
  /** "YYYY-MM-DD": when the article says it was last updated. Never taken as the date of the event. */
  updated?: string;
  /** The article carries a correction notice; what it now says was used. */
  corrected?: boolean;
  /** How much of the article LinkPeek had (D75). */
  depth: EvidenceDepth;
}

export interface StoryReport {
  status: ReportStatus;
  subject?: string;
  match: MatchStatus;
  confidence: InvestigationConfidence;
  whatHappened: Claim[];
  details: (Claim & { label: DetailLabel })[];
  confirmed: Claim[];
  reported: Claim[];
  unclear: Claim[];
  sources: ReportSource[];
  /** Independent reports among the sources: copies of one report, or one agency's story, count once. */
  independent?: number;
  setAside: number;
  notes: ReportNote[];
  /** Headline accuracy, when the link had a headline and a report was written. */
  headline?: HeadlineCheck;
  searchedFor: string;
  checkedAt: string;
  /** Which summary this is (D80). Absent in reports from before D80: a Link Jist. */
  kind?: SummaryKind;
  /**
   * Mode "page" or "selection": what the article (or post) itself says, in two or three plain sentences, with no
   * name or number it doesn't have. `gistFrom` says whether the AI wrote it or it's the article's own opening.
   */
  gist?: string;
  gistFrom?: 'summary' | 'opening';
  /** The article's (or post's) main claims, each checked against the reports (D80). */
  articleClaims?: ArticleClaim[];
  /** Dates: the article's or link's, the event's as the reports establish it, the reports', and anything odd (D80). */
  timeline?: Timeline;
}

/**
 * One of the article's own claims, checked against the reports. established: two or more independent reports from
 * established sources support it, with passages. single-source: one does (or the support is weak). disputed: some
 * support it and others say otherwise. contradicted: reports say otherwise (the opposite, or a different number)
 * and none supports it. unsupported: no report found says it.
 */
export type ArticleClaimStatus = 'established' | 'single-source' | 'disputed' | 'contradicted' | 'unsupported';
export interface ArticleClaim {
  text: string;
  status: ArticleClaimStatus;
  /** The article's own words that make the claim. */
  articleQuote: string;
  sources: number[];
  evidence: Evidence[];
  /** Contradicted by a different number: the reports' number. */
  theirs?: string;
}

export type TimelineFlag =
  /** The page says it was updated before it was published. */
  | 'updated-before-published'
  /** Its date is after today. */
  | 'dated-in-future'
  /** Published more than OLD_STORY_DAYS ago: an old story may be shared as new. */
  | 'old-story'
  /** Every report found is much older than the article or link: it may repeat an older story. */
  | 'reports-older'
  /** The article or link is dated before the event the reports establish. */
  | 'before-event'
  /** The reports found were published over a long period: the story developed, or they're about different events. */
  | 'reports-spread';

export interface Timeline {
  /** As given: "2025-04-21", or with a time and zone. */
  published?: string;
  /** Where it came from: the article's own page (mode "page"), or the link (its address or card). */
  publishedFrom?: 'article' | 'link';
  updated?: string;
  /** When it happened, only as the reports establish it (their "when" detail), with its sources. */
  event?: { text: string; sources: number[] };
  /** The independent reports' dates, earliest first (copies of one report count once). */
  reports: { n: number; published: string }[];
  flags: TimelineFlag[];
}

/**
 * How long each stage took on the server, in milliseconds, measured there (D80). The articles' text comes back
 * with the search results, in the same requests, so reading them is part of `searchMs`; `evidenceMs` is the
 * checking and sorting after. Not kept with a remembered report.
 */
export interface StageTimings {
  identifyMs: number;
  searchMs: number;
  searches: number;
  evidenceMs: number;
  aiMs: number;
  verifyMs: number;
  totalMs: number;
}

/** Stages streamed to the extension while it waits, one JSON object per line. */
export type StoryEvent =
  | { stage: 'searching' }
  | { stage: 'analysing'; found: number }
  | { stage: 'writing' }
  | { report: StoryReport; timings?: StageTimings }
  | { error: StoryErrorCode };

export type StoryErrorCode =
  | 'bad-request'
  | 'too-large'
  | 'method-not-allowed'
  | 'rate-limited'
  | 'disabled'
  | 'not-configured'
  | 'search-failed'
  | 'search-timeout'
  /** The search service's free credit for this month is used up. */
  | 'out-of-credit'
  | 'misconfigured';

// ---------- Validation ----------

const ALLOWED = new Set([
  'installId', 'url', 'shortened', 'headline', 'altHeadlines', 'description', 'context', 'slug', 'date', 'dateFrom',
  'publisher', 'author', 'section', 'keywords', 'language', 'selection', 'mode', 'article', 'post',
]);

/** "2025-04-21", or a time with its zone, as a page's metadata gives it. */
const STAMP = /^(19|20)\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

/** Longer text (an article, a post): whitespace kept to paragraph breaks. */
function body(v: unknown, max: number): string | undefined | null {
  if (v === undefined) return undefined;
  if (typeof v !== 'string') return null;
  const t = v.replace(/[ \t\f\v\r]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!t || t.length > max) return null;
  return t;
}

function article(v: unknown): SentArticle | undefined | null {
  if (v === undefined) return undefined;
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (Object.keys(o).some((k) => !['text', 'complete', 'words', 'published', 'modified'].includes(k))) return null;
  const text = body(o.text, LIMITS.article);
  if (!text || typeof o.complete !== 'boolean' || typeof o.words !== 'number' || !Number.isInteger(o.words) || o.words < 0 || o.words > 1_000_000) return null;
  for (const k of ['published', 'modified'] as const) if (o[k] !== undefined && (typeof o[k] !== 'string' || !STAMP.test(o[k] as string))) return null;
  return { text, complete: o.complete, words: o.words, ...(typeof o.published === 'string' ? { published: o.published } : {}), ...(typeof o.modified === 'string' ? { modified: o.modified } : {}) };
}

function post(v: unknown): SentPost | undefined | null {
  if (v === undefined) return undefined;
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (Object.keys(o).some((k) => k !== 'text' && k !== 'social')) return null;
  const text = body(o.text, LIMITS.post);
  if (!text || typeof o.social !== 'boolean') return null;
  return { text, social: o.social };
}

function text(v: unknown, max: number): string | undefined | null {
  if (v === undefined) return undefined;
  if (typeof v !== 'string') return null;
  const t = v.replace(/\s+/g, ' ').trim();
  if (!t || t.length > max) return null;
  return t;
}

function clue(v: unknown, max: number): SentClue | undefined | null {
  if (v === undefined) return undefined;
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (Object.keys(o).some((k) => k !== 'text' && k !== 'from' && k !== 'confidence')) return null;
  const t = text(o.text, max);
  if (!t) return null;
  if (!CLUE_SOURCES.includes(o.from as ClueSource)) return null;
  if (o.confidence !== 'high' && o.confidence !== 'medium' && o.confidence !== 'low') return null;
  return { text: t, from: o.from as ClueSource, confidence: o.confidence };
}

export function parseStoryRequest(body: unknown): StoryRequest | undefined {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return undefined;
  const b = body as Record<string, unknown>;
  if (Object.keys(b).some((k) => !ALLOWED.has(k))) return undefined;

  if (typeof b.installId !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(b.installId)) return undefined;

  // Only an http(s) origin and path: no query string, fragment or login details.
  if (typeof b.url !== 'string' || b.url.length > LIMITS.url) return undefined;
  let url: URL;
  try {
    url = new URL(b.url);
  } catch {
    return undefined;
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.search || url.hash || url.username || url.password) return undefined;

  if (b.shortened !== undefined && typeof b.shortened !== 'boolean') return undefined;
  const headline = clue(b.headline, LIMITS.headline);
  const description = clue(b.description, LIMITS.description);
  const context = clue(b.context, LIMITS.context);
  if (headline === null || description === null || context === null) return undefined;

  let altHeadlines: SentClue[] | undefined;
  if (b.altHeadlines !== undefined) {
    if (!Array.isArray(b.altHeadlines) || b.altHeadlines.length > 3) return undefined;
    altHeadlines = [];
    for (const a of b.altHeadlines) {
      const c = clue(a, LIMITS.headline);
      if (!c) return undefined;
      altHeadlines.push(c);
    }
  }

  const slug = text(b.slug, LIMITS.slug);
  const publisher = text(b.publisher, LIMITS.publisher);
  const author = text(b.author, LIMITS.author);
  const section = text(b.section, LIMITS.section);
  const selection = text(b.selection, LIMITS.selection);
  if ([slug, publisher, author, section, selection].includes(null)) return undefined;

  if (b.date !== undefined && (typeof b.date !== 'string' || !/^(19|20)\d{2}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/.test(b.date))) return undefined;
  if (b.dateFrom !== undefined && (b.date === undefined || !CLUE_SOURCES.includes(b.dateFrom as ClueSource))) return undefined;
  if (b.language !== undefined && (typeof b.language !== 'string' || !/^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,3}$/.test(b.language))) return undefined;

  let keywords: string[] | undefined;
  if (b.keywords !== undefined) {
    if (!Array.isArray(b.keywords) || b.keywords.length > 10) return undefined;
    keywords = [];
    for (const k of b.keywords) {
      const t = text(k, LIMITS.keyword);
      if (!t) return undefined;
      keywords.push(t);
    }
  }

  // What the reader asked about (D80): the page's article comes only with mode "page", a post only with "selection".
  if (b.mode !== undefined && !STORY_MODES.includes(b.mode as StoryMode)) return undefined;
  const mode = (b.mode as StoryMode | undefined) ?? 'link';
  const art = article(b.article);
  const pst = post(b.post);
  if (art === null || pst === null) return undefined;
  if ((art && mode !== 'page') || (pst && mode !== 'selection') || (mode === 'page' && !art) || (mode === 'selection' && !pst)) return undefined;
  // Something to search for: a headline, a description, a slug, nearby text or a selection.
  if (!headline && !description && !slug && !context && !selection && !altHeadlines?.length && !pst) return undefined;

  return {
    installId: b.installId,
    url: url.href,
    ...(b.shortened ? { shortened: true } : {}),
    ...(headline ? { headline } : {}),
    ...(altHeadlines?.length ? { altHeadlines } : {}),
    ...(description ? { description } : {}),
    ...(context ? { context } : {}),
    ...(slug ? { slug } : {}),
    ...(typeof b.date === 'string' ? { date: b.date } : {}),
    ...(typeof b.dateFrom === 'string' ? { dateFrom: b.dateFrom as ClueSource } : {}),
    ...(publisher ? { publisher } : {}),
    ...(author ? { author } : {}),
    ...(section ? { section } : {}),
    ...(keywords?.length ? { keywords } : {}),
    ...(typeof b.language === 'string' ? { language: b.language } : {}),
    ...(selection ? { selection } : {}),
    ...(mode !== 'link' ? { mode } : {}),
    ...(art ? { article: art } : {}),
    ...(pst ? { post: pst } : {}),
  };
}
