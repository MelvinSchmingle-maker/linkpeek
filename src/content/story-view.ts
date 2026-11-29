/**
 * What the Story Search card shows, for every state. Pure: no DOM and no
 * chrome APIs, so each state is easy to test.
 *
 * Rules it keeps:
 * - A failed, empty or inconclusive search never looks like a finished
 *   report: no "What happened?" section, and it says why.
 * - A report built on possible matches says so, above everything else.
 * - Every factual line carries its source numbers.
 * - The original link is never opened by the card; it's only a link.
 */
import { MSG } from '../core/messages';
import type { PreviewLine } from '../core/story/package';
import type { ArticleClaim, StageTimings, StoryErrorCode, StoryMode, StoryReport, StoryStage, SummaryKind } from '../core/story/types';
import type { TimingMarks } from './story-run';

const S = MSG.story;

export type StoryState =
  | { kind: 'confirm'; preview: PreviewLine[]; subject?: string; mode?: StoryMode }
  | { kind: 'progress'; stage: StoryStage; subject?: string }
  | { kind: 'insufficient'; mode?: StoryMode }
  | { kind: 'not-a-web-link'; mode?: StoryMode }
  | { kind: 'error'; code: StoryErrorCode; subject?: string }
  | { kind: 'report'; report: StoryReport; timing?: TimingMarks; unreadable?: boolean };

export type Tone = 'strong' | 'possible' | 'none' | 'conflicting' | 'neutral';

export interface ViewItem {
  label?: string;
  text: string;
  refs: number[];
  /** The passages behind it, shown on request: "[2] BBC News" and the quote. */
  evidence?: { ref: string; quote: string }[];
  /** Its passages don't fully carry it. */
  weak?: boolean;
  /** A short status shown with it ("One report", "Reports say otherwise"), D80. */
  tag?: { text: string; tone: Tone };
}

/** Headline accuracy, as shown. */
export interface ViewHeadline {
  heading: string;
  headline: string;
  verdict: string;
  tone: Tone;
  reason: string;
  evidence: { ref: string; quote: string }[];
}

export interface ViewSection {
  /** what-happened: the Summary; confirmed: What is established; caution: What needs caution (D80). */
  id: 'what-happened' | 'details' | 'confirmed' | 'reported' | 'unclear' | 'caution';
  heading: string;
  note?: string;
  kind: 'paragraph' | 'list' | 'details';
  items: ViewItem[];
  /** Shown when there are no items. */
  empty?: string;
  /** A second part under the items, with its own lead-in ("What other reports say happened:"). */
  more?: { lead: string; items: ViewItem[] };
}

export interface ViewSource {
  n: number;
  title: string;
  url: string;
  /** "BBC News · 24 November 2026 · News" */
  meta: string;
  tags: string[];
  /** What it establishes (D80): the points above it supports, or says otherwise about. */
  establishes: { label: string; text: string }[];
}

/** Which summary this is, and what it rests on (D80). */
export interface ViewSummaryType {
  kind: SummaryKind;
  label: string;
  basis: string;
}

export interface ViewTimeline {
  rows: { label: string; value: string; from?: string; refs?: number[] }[];
  flags: string[];
}

export interface ViewTiming {
  /** "Took 6.4 s", or what's known so far. */
  total: string;
  rows: { label: string; value: string }[];
  notes: string[];
}

export interface StoryView {
  title: string;
  brand: string;
  summaryType?: ViewSummaryType;
  timeline?: ViewTimeline;
  timing?: ViewTiming;
  subject?: string;
  subjectLabel?: string;
  tags: { text: string; tone: Tone }[];
  stages?: { label: string; state: 'done' | 'active' | 'todo' }[];
  /** A plain explanation: why there's no report, or what went wrong. */
  message?: string;
  /** A caution shown above the report. */
  caution?: string;
  confirm?: { intro: string; lines: { label: string; text: string; from?: string }[]; notSent: string; go: string; cancel: string };
  sections: ViewSection[];
  notes: string[];
  headline?: ViewHeadline;
  sourcesHeading?: string;
  /** Under the sources heading: how many, how independent, what kinds; what LinkPeek read; whether the linked article was found. */
  sourcesSummary?: string[];
  sources: ViewSource[];
  searchedFor?: string;
  setAside?: string;
  retry?: string;
  footnote?: string;
  openLabel: string;
  busy: boolean;
}

const STAGES: StoryStage[] = ['extracting', 'searching', 'analysing', 'writing'];
/** Errors worth trying again for. */
const RETRYABLE = new Set<StoryErrorCode>(['search-failed', 'search-timeout', 'unavailable', 'bad-response', 'rate-limited']);

export function formatDay(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  // A month only ("2026-11", from an address like /2026/11/): never invent a day.
  if (/^\d{4}-\d{2}$/.test(iso)) {
    const t = Date.parse(`${iso}-15T12:00:00Z`);
    return Number.isNaN(t) ? undefined : new Date(t).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }
  const t = Date.parse(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(t)) return undefined;
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function toStoryView(state: StoryState): StoryView {
  const view: StoryView = { title: S.title, brand: S.brand, tags: [], sections: [], notes: [], sources: [], openLabel: S.openLink, busy: false };

  switch (state.kind) {
    case 'confirm':
      if (state.subject) {
        view.subject = state.subject;
        view.subjectLabel = S.lookingInto;
      }
      view.confirm = {
        intro: state.mode === 'page' ? S.confirmIntroPage : state.mode === 'selection' ? S.confirmIntroSelection : S.confirmIntro,
        lines: state.preview.map((l) => ({
          label: S.previewLabel[l.label],
          text: l.label === 'date' ? (formatDay(l.text) ?? l.text) : l.text,
          ...(l.from && l.label !== 'address' ? { from: S.clueFrom[l.from] } : {}),
        })),
        notSent: state.mode === 'page' || state.mode === 'selection' ? S.confirmNotSentPage : S.confirmNotSent,
        go: S.confirmGo,
        cancel: S.confirmCancel,
      };
      return view;

    case 'progress': {
      if (state.subject) {
        view.subject = state.subject;
        view.subjectLabel = S.lookingInto;
      }
      const at = STAGES.indexOf(state.stage);
      view.stages = STAGES.map((s, i) => ({ label: S.stages[s], state: i < at ? 'done' : i === at ? 'active' : 'todo' }));
      view.busy = true;
      return view;
    }

    case 'insufficient':
      view.message = state.mode === 'page' ? S.insufficientPage : state.mode === 'selection' ? S.insufficientSelection : S.insufficient;
      return view;

    case 'not-a-web-link':
      view.message = state.mode === 'page' || state.mode === 'selection' ? S.notAPublicPage : S.notAWebLink;
      return view;

    case 'error':
      if (state.subject) {
        view.subject = state.subject;
        view.subjectLabel = S.lookingInto;
      }
      view.message = S.error[state.code];
      if (RETRYABLE.has(state.code)) view.retry = S.retry;
      return view;

    case 'report': {
      const v = reportView(view, state.report, state.unreadable);
      if (state.timing) v.timing = timingView(state.timing, state.report.checkedAt);
      return v;
    }
  }
}

/**
 * Three short lines under the sources heading: how many sources, how many
 * independent reports, and of what kinds; what LinkPeek read of them (left
 * to the notes when it's only headlines or only excerpts, which say so); and
 * whether the linked article itself was among them.
 */
function sourcesSummary(r: StoryReport): string[] | undefined {
  if (!r.sources.length) return undefined;
  const count = <K extends string>(keys: K[]) => keys.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<K, number>());
  const kinds = [...count(r.sources.map((s) => s.kind))].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${S.kindCount[k][n === 1 ? 0 : 1]}`);
  const lines = [S.sourcesSummary(r.sources.length, r.independent, kinds.join(', '))];
  const depths = r.sources.map((s) => s.depth).filter((d): d is NonNullable<typeof d> => Boolean(d));
  if (depths.length && !r.notes.includes('excerpts-only') && !r.notes.includes('headlines-only')) {
    const order = ['full', 'extended', 'excerpt', 'headline'] as const;
    const byDepth = count(depths);
    const parts = order.filter((d) => byDepth.get(d)).map((d) => S.readParts[d][byDepth.get(d) === 1 ? 0 : 1].replace('{n}', String(byDepth.get(d))));
    lines.push(S.read(parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]!));
  }
  lines.push(r.sources.some((s) => s.original) ? S.originalFound : S.originalMissing);
  return lines;
}

function reportView(view: StoryView, r: StoryReport, unreadable = false): StoryView {
  // Which summary this is, and what it rests on, comes first (D80).
  const kind = r.kind ?? 'link-jist';
  view.summaryType = { kind, label: S.summaryType[kind][0], basis: unreadable ? S.unreadable : S.summaryType[kind][1] };
  view.searchedFor = r.searchedFor || undefined;
  if (r.setAside > 0) view.setAside = S.setAside(r.setAside);
  // A vague link's explanation goes at the top, as the caution, not among the notes at the end.
  view.notes = r.notes.filter((n) => n !== 'vague-link').map((n) => S.note[n]);
  const ownGist = gistSection(r);

  if (r.status === 'no-results' || r.status === 'no-match') {
    view.tags.push({ text: S.match.none, tone: 'none' });
    view.message = r.status === 'no-results' ? S.noResults : S.noMatch;
    // A page or a selection still says what it itself says, labelled as its own words (D80).
    if (ownGist) view.sections.push(ownGist);
    view.timeline = timelineView(r);
    return view;
  }

  const publisherOf = (n: number) => r.sources.find((s) => s.n === n)?.publisher ?? '';
  const quotes = (list: { source: number; quote: string }[] | undefined) => (list ?? []).map((q) => ({ ref: `[${q.source}] ${publisherOf(q.source)}`.trim(), quote: q.quote }));
  const items = (list: { text: string; sources: number[]; evidence?: { source: number; quote: string }[]; weak?: boolean }[]) =>
    list.map((c) => ({ text: c.text, refs: c.sources, ...(c.evidence?.length ? { evidence: quotes(c.evidence) } : {}), ...(c.weak ? { weak: true } : {}) }));
  const claims = r.articleClaims ?? [];

  view.sources = r.sources.map((s) => ({
    n: s.n,
    title: s.title,
    url: s.url,
    meta: [s.publisher, formatDay(s.published), s.updated && s.updated !== s.published ? S.updated(formatDay(s.updated) ?? s.updated) : undefined, S.kind[s.kind], s.depth ? S.depth[s.depth] : undefined].filter(Boolean).join(' · '),
    tags: [
      ...(s.original ? [S.original] : []),
      ...(s.corrected ? [S.corrected] : []),
      ...(s.match === 'possible' && r.status === 'report' ? [S.possibleTag] : []),
      ...(s.copyOf !== undefined ? [S.repeats(s.copyOf)] : s.via && s.kind !== 'agency' ? [S.credits(s.via)] : []),
    ],
    establishes: r.status === 'report' ? establishes(r, s.n) : [],
  }));

  view.sourcesSummary = sourcesSummary(r);

  if (r.status === 'report-failed') {
    view.tags.push({ text: S.match[r.sources.length ? 'possible' : 'none'], tone: r.sources.length ? 'possible' : 'none' });
    view.message = r.sources.length ? S.reportFailed : S.noMatch;
    view.sourcesHeading = r.sources.length ? S.possibleSources : undefined;
    view.retry = S.retry;
    if (ownGist) view.sections.push(ownGist);
    view.timeline = timelineView(r);
    return view;
  }

  view.subject = r.subject;
  view.tags.push({ text: S.match[r.match], tone: r.match });
  view.tags.push({ text: S.confidence[r.confidence], tone: r.confidence === 'strong' ? 'strong' : r.confidence === 'conflicting' ? 'conflicting' : 'neutral' });
  if (r.notes.includes('vague-link')) view.caution = S.note['vague-link'];
  else if (r.match === 'possible') view.caution = S.possibleOnly;

  // The popup's points (D80), each shown once: where an article claim and a reported fact rest on the same
  // passages, the article claim (with the article's own words and its status) stands for both.
  const keys = (c: { evidence?: { source: number; quote: string }[] }) => new Set((c.evidence ?? []).map((e) => `${e.source}|${e.quote}`));
  const covered = (c: { text: string; evidence?: { source: number; quote: string }[] }, by: { text: string; evidence?: { source: number; quote: string }[] }[]) => {
    const k = keys(c);
    return by.some((o) => o !== c && (norm(o.text) === norm(c.text) || (k.size > 0 && [...k].every((x) => keys(o).has(x)))));
  };
  const established = claims.filter((c) => c.status === 'established');
  const otherClaims = claims.filter((c) => c.status !== 'established');
  const tagged = (c: StoryReport['whatHappened'][number]): ViewItem => ({ ...items([c])[0]!, ...(corroborated(r, c) ? { tag: { text: S.claimStatus.established, tone: 'strong' as Tone } } : {}) });

  // Summary: what the article or post says, or for a link what happened, from the reports.
  const happened = r.whatHappened.filter((c) => !covered(c, claims));
  if (ownGist) {
    if (happened.length) ownGist.more = { lead: S.othersSay, items: happened.map(tagged) };
    view.sections.push(ownGist);
  } else if (r.whatHappened.length) view.sections.push({ id: 'what-happened', heading: S.summary, kind: 'paragraph', items: r.whatHappened.map(tagged) });
  if (r.details.length) {
    view.sections.push({ id: 'details', heading: S.keyDetails, kind: 'details', items: r.details.map((d) => ({ label: S.detail[d.label], ...items([d])[0]! })) });
  }

  // What is established: the article's claims two independent reports support, and confirmed facts.
  const claimItem = (c: ArticleClaim): ViewItem => ({
    text: c.text,
    refs: c.sources,
    evidence: [{ ref: S.articleSays, quote: c.articleQuote }, ...quotes(c.evidence)],
    tag: { text: c.theirs ? `${S.claimStatus[c.status]}: ${S.differentNumber(c.theirs)}` : S.claimStatus[c.status], tone: c.status === 'established' ? 'strong' : c.status === 'single-source' || c.status === 'unsupported' ? 'neutral' : 'conflicting' },
  });
  const shown = [...claims, ...r.whatHappened];
  const confirmed = r.confirmed.filter((c) => !covered(c, shown));
  const establishedItems = [...established.map(claimItem), ...items(confirmed)];
  const summaryEstablished = (ownGist ? happened : r.whatHappened).some((c) => corroborated(r, c));
  const written = view.sections.length > 0 || r.confirmed.length > 0 || r.reported.length > 0 || claims.length > 0;
  if (written) view.sections.push({ id: 'confirmed', heading: S.established, note: S.establishedNote, kind: 'list', items: establishedItems, empty: summaryEstablished ? S.establishedAbove : S.nothingEstablished });

  // What needs caution: one report only, disagreement, nothing found, and what's still unclear. The event's
  // missing date is the timeline's to say.
  const reported = r.reported.filter((c) => !covered(c, [...claims, ...r.confirmed]));
  const unclear = r.unclear.filter((c) => !(r.timeline && c.text === S.noDate));
  const caution: ViewItem[] = [
    ...otherClaims.map(claimItem),
    ...items(reported).map((i) => ({ ...i, tag: { text: S.cautionTag.reported, tone: 'neutral' as Tone } })),
    ...items(unclear).map((i) => ({ ...i, tag: { text: S.cautionTag.unclear, tone: 'neutral' as Tone } })),
  ];
  if (caution.length) view.sections.push({ id: 'caution', heading: S.caution, note: S.cautionNote, kind: 'list', items: caution });
  view.sources = view.sources.map((s) => ({ ...s, establishes: establishes({ ...r, confirmed, reported, whatHappened: ownGist ? happened : r.whatHappened }, s.n) }));

  if (r.headline) {
    const h = r.headline;
    const contradicted = h.verdict === 'misleading' && h.basis?.kind === 'contradicted';
    const tone: Record<typeof h.verdict, Tone> = { accurate: 'strong', 'partly-accurate': 'possible', misleading: 'conflicting', unverified: 'neutral' };
    view.headline = { heading: S.headlineAssessment, headline: h.headline, verdict: contradicted ? S.assessment.contradicted : S.assessment[h.verdict], tone: tone[h.verdict], reason: h.reason, evidence: quotes(h.evidence) };
  }
  view.sourcesHeading = r.match === 'possible' ? S.possibleSources : S.coverage;
  view.timeline = timelineView(r);
  const day = formatDay(r.checkedAt);
  // "Written by AI" only when something was written; a vague link's card is a list of sources.
  view.footnote = view.sections.length ? (day ? `${S.byAi} ${S.checked(day)}` : S.byAi) : day ? S.checked(day) : undefined;
  return view;
}

const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Two or more independent reports, from news organisations or agencies matched strongly, carry this point: the
 * rule LinkPeek's server uses for "confirmed" (sources.ts, corroboratingGroups). Copies of one report, and
 * reports crediting the same agency, count once.
 */
function corroborated(r: StoryReport, c: { sources: number[]; weak?: boolean }): boolean {
  if (c.weak) return false;
  const byN = (n: number) => r.sources.find((x) => x.n === n);
  const group = (n: number) => {
    const s = byN(n);
    if (!s || s.match !== 'strong' || (s.kind !== 'news' && s.kind !== 'agency')) return undefined;
    // A copy counts as the report it copies.
    let original = s;
    for (let i = 0; i < 3 && original.copyOf !== undefined; i++) original = byN(original.copyOf) ?? original;
    if (original.kind === 'agency') return `agency:${original.publisher.toLowerCase()}`;
    const via = original.via ?? s.via;
    return via ? `agency:${via.toLowerCase()}` : `report:${original.n}`;
  };
  return new Set(c.sources.map(group).filter(Boolean)).size >= 2;
}

/** A page's or a selection's Summary: what it itself says (D80). */
function gistSection(r: StoryReport): ViewSection | undefined {
  if (!r.gist) return undefined;
  const fromOwn = r.gistFrom !== 'summary';
  const post = r.kind === 'post-jist' || r.kind === 'selection-jist';
  return { id: 'what-happened', heading: S.summary, kind: 'paragraph', items: [{ text: r.gist, refs: [] }], ...(fromOwn ? { note: post ? S.fromPost : S.fromOpening } : {}) };
}

/** What a source establishes: the points it supports, or says otherwise about (D80). */
function establishes(r: StoryReport, n: number): { label: string; text: string }[] {
  const out: { label: string; text: string }[] = [];
  const add = (label: string, text: string) => {
    if (out.length < 2 && !out.some((x) => x.text === text)) out.push({ label, text });
  };
  for (const c of r.articleClaims ?? []) {
    if (!c.evidence.some((e) => e.source === n)) continue;
    add(c.status === 'contradicted' || c.status === 'disputed' ? S.saysOtherwise : S.establishes, c.text);
  }
  for (const c of [...r.confirmed, ...r.whatHappened, ...r.reported, ...r.details]) if (c.sources.includes(n)) add(S.establishes, c.text);
  return out.length ? out : [{ label: '', text: S.coversStory }];
}

/** A date, with its time and zone when it has them: "24 November 2026, 08:30 (UTC+01:00)". */
export function formatStamp(v: string): string | undefined {
  const day = formatDay(v.slice(0, 10).length === 7 ? v.slice(0, 7) : v.slice(0, 10));
  const m = v.match(/T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/);
  if (!day || !m) return day;
  const zone = !m[3] ? '' : m[3] === 'Z' ? ' (UTC)' : ` (UTC${m[3].length === 5 ? `${m[3].slice(0, 3)}:${m[3].slice(3)}` : m[3]})`;
  return `${day}, ${m[1]}:${m[2]}${zone}`;
}

function timelineView(r: StoryReport): ViewTimeline | undefined {
  const t = r.timeline;
  if (!t) return undefined;
  const rows: ViewTimeline['rows'] = [];
  if (t.published) rows.push({ label: S.timelineLabel.published, value: formatStamp(t.published) ?? t.published, ...(t.publishedFrom ? { from: S.publishedFrom[t.publishedFrom] } : {}) });
  if (t.updated) rows.push({ label: S.timelineLabel.updated, value: formatStamp(t.updated) ?? t.updated });
  if (r.status === 'report') rows.push(t.event ? { label: S.timelineLabel.event, value: t.event.text, refs: t.event.sources } : { label: S.timelineLabel.event, value: S.eventNotEstablished });
  if (t.reports.length) {
    const first = t.reports[0]!;
    const last = t.reports.at(-1)!;
    rows.push({ label: S.timelineLabel.reports, value: S.reportsRange(formatDay(first.published) ?? first.published, formatDay(last.published) ?? last.published, t.reports.length) });
  }
  if (!rows.length && !t.flags.length) return undefined;
  return { rows, flags: t.flags.map((f) => S.timelineFlag[f]) };
}

const seconds = (ms: number) => (ms < 1000 ? `${Math.max(0, Math.round(ms))} ms` : `${(ms / 1000).toFixed(1)} s`);

/**
 * The time from the right-click to the report on screen, and each stage (D80). Only what was measured is shown:
 * a remembered report has no search stages, and a stage that didn't run isn't listed.
 */
export function timingView(m: TimingMarks, checkedAt: string): ViewTiming {
  const T = S.timing;
  // The wait at the first-time confirmation is the reader's, not LinkPeek's: timed from "Search" then.
  const from = m.confirmedAt ?? m.clickedAt ?? m.startedAt;
  // One after another, so they add up to the total.
  const rows: ViewTiming['rows'] = [];
  if (m.confirmedAt === undefined) {
    if (m.clickedAt !== undefined) rows.push({ label: T.rows.open, value: seconds(m.startedAt - m.clickedAt) });
    if (m.readyAt !== undefined) rows.push({ label: T.rows.reading, value: seconds(m.readyAt - m.startedAt) });
  }
  const prepared = m.confirmedAt ?? m.readyAt;
  if (m.sentAt !== undefined && prepared !== undefined) rows.push({ label: T.rows.sending, value: seconds(m.sentAt - prepared) });
  const server: StageTimings | undefined = m.server;
  if (server) {
    rows.push(
      { label: T.rows.identify, value: seconds(server.identifyMs) },
      { label: T.rows.search(server.searches), value: seconds(server.searchMs) },
      { label: T.rows.evidence, value: seconds(server.evidenceMs) },
    );
    if (server.aiMs) rows.push({ label: T.rows.ai, value: seconds(server.aiMs) });
    rows.push({ label: T.rows.verify, value: seconds(server.verifyMs) });
    if (m.sentAt !== undefined && m.reportAt !== undefined) {
      const network = m.reportAt - m.sentAt - server.totalMs;
      if (network >= 0) rows.push({ label: T.rows.network, value: seconds(network) });
    }
  }
  if (m.reportAt !== undefined && m.displayedAt !== undefined) rows.push({ label: T.rows.display, value: seconds(m.displayedAt - m.reportAt) });
  const total = m.displayedAt !== undefined ? (m.confirmedAt !== undefined ? T.tookFromSearch(seconds(m.displayedAt - from)) : T.took(seconds(m.displayedAt - from))) : T.measuring;
  const at = new Date(checkedAt);
  const time = Number.isNaN(at.getTime()) ? checkedAt : at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return { total, rows, notes: m.remembered ? [T.remembered(time)] : server ? T.notes : [T.noServerTimes] };
}
