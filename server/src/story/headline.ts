/**
 * Headline accuracy: does the link's headline say what the matched reporting
 * establishes? Four verdicts (D74, tightened in D76):
 *
 * - accurate: the reporting establishes what the headline claims;
 * - partly accurate: its main event is supported, but a specific secondary
 *   detail is shown to be wrong (the reports give a different number, or
 *   deny it), or isn't in an article LinkPeek read in full;
 * - misleading: the reporting positively shows a material discrepancy: the
 *   reports deny it, describe a different outcome ("dies" when they say
 *   hospital, "arrested" when they say questioned, "collapses" when they say
 *   financial difficulty, "cures" when they say an early trial), give a
 *   different number, or only allege what the headline states as fact;
 * - unverified: not enough to judge.
 *
 * Claude proposes the verdict with a reason and quoted passages. The rules
 * here can only make it more cautious, and each verdict needs an
 * identifiable basis (HeadlineBasis) the rules found themselves:
 *
 * - No headline, a vague link, or no strong match from a source that can
 *   corroborate (a news agency, a news organisation or an official source):
 *   unverified. A headline is never judged against social media or opinion,
 *   nor against headlines: only the reports' own text counts (another
 *   outlet's headline, or the linked article's own, proves nothing).
 * - Every verdict but unverified needs a real quoted passage from that text.
 * - Accurate needs every event, name and number in the headline found in the
 *   reports, with none they deny, dispute or only allege.
 * - Misleading needs positive evidence, as above. Something simply missing
 *   from the reports is never enough: a short search excerpt leaves most of
 *   an article out. Dramatic wording is never enough either.
 * - Partly accurate needs the main event supported and an identified detail:
 *   contradicted, or missing from every report when at least one was read in
 *   full. Missing only from excerpts, it's unverified. A supporting passage
 *   alone is not enough.
 * - Reports that disagree about what the headline says rule out accurate and
 *   misleading alike: unverified.
 *
 * This complements the clickbait check (src/core/headline), which judges
 * wording; this judges what the headline claims against the evidence.
 */
import type { EvidenceDepth, HeadlineBasis, HeadlineCheck, HeadlineVerdict } from './contract.js';
import { eventsIn, isAllegation, onlyAlleged, polarity, quoteFound, unsupportedEvents, unsupportedSpecifics, type Quote } from './evidence.js';
import type { SearchHit } from './providers/types.js';
import { clip, terms, words } from './text.js';

export interface AiHeadline {
  verdict: HeadlineVerdict;
  reason: string;
  evidence: Quote[];
}

export interface HeadlineInput {
  /** The headline as the link gave it, if it gave one. */
  headline?: string;
  ai?: AiHeadline;
  vague: boolean;
  hits: SearchHit[];
  /** Indexes of strong matches from sources that can corroborate (agency, news organisation, official). */
  eligible: number[];
  /** Prompt id (index + 1) to report number. */
  number: Map<number, number>;
  extras: string[][];
  /** Cleans AI text the way report.ts does (links, markup, relative dates). */
  clean: (s: string) => string | undefined;
  /** How much of each article LinkPeek has, by index (D75). Without it, everything counts as an excerpt. */
  depths?: EvidenceDepth[];
}

export const RULE_REASON = {
  noEvidence: "There isn't enough matching reporting to judge the headline.",
  noPassage: "There isn't a passage from the reports' own text to judge the headline against.",
  notShown: "The reports found don't clearly support everything the headline says.",
  noDiscrepancy: "The reports found don't show what's wrong with the headline.",
  excerptsOnly: 'The search extracts are too short to check every detail of the headline: it may be further down the articles.',
  disputed: 'The reports disagree about what the headline says.',
  mainNotShown: "The reports found don't establish the headline's main claim.",
  differs: 'Some of the reports say something different from the headline.',
  alleged: 'The reports only allege what the headline states as fact.',
};

/** The reason given when the rules find a report giving a different number (D79). */
export const figureReason = (f: { headline: string; theirs: string }) => `The reports give a different number: ${f.theirs}, not ${f.headline}.`;

/** Outcomes reported instead of a headline's event: positive evidence that the event didn't happen as stated. */
const INSTEAD: Record<string, RegExp> = {
  death: /\b(hospital|hospitali[sz]ed|injured|critical condition|stable condition|recovering|survived|alive|treated for)\b/i,
  kill: /\b(injured|wounded|hurt|hospital|survived)\b/i,
  arrest: /\b(questioned|questioning|interviewed|helping (police|officers)|released without charge|voluntary interview)\b/i,
  charge: /\b(questioned|released without charge|released on bail|under investigation|no decision on charges)\b/i,
  convict: /\b(on trial|acquitted|cleared|awaiting trial|denies the charges)\b/i,
  jail: /\b(suspended sentence|fined|community order|acquitted|bail)\b/i,
  resign: /\b(remains in (post|office)|will stay on|refused to resign|has been suspended)\b/i,
  collapse: /\b(financial difficult(y|ies)|struggling|seeking (new )?invest(ment|ors)|rescue (deal|talks)|losses|cost[- ]cutting)\b/i,
  bankrupt: /\b(financial difficult(y|ies)|struggling|seeking (new )?invest(ment|ors)|rescue (deal|talks)|losses)\b/i,
  cure: /\b(trial|study|symptoms|early results|small group of patients)\b/i,
};

const NUMBER_WORDS: Record<string, string> = {
  one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
  eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19', twenty: '20',
};
const NUMBER = new RegExp(`(?<![\\p{L}\\p{N}])(\\d[\\d,.]*\\d|\\d|${Object.keys(NUMBER_WORDS).join('|')})(?![\\p{L}\\p{N}])`, 'giu');

/** A number in a text, as digits, with the words around it. */
interface NumberInText {
  n: string;
  /** The meaningful word just before and just after it ("aged 41", "seven injured"). */
  next: string[];
  /** Up to three meaningful words either side, within its sentence. */
  around: string[];
  /** The sentence it's in. */
  sentence: string;
}

const SENTENCE_END = /[.!?¶;](?:\s|$)/;
const notNumber = (t: string) => !/^\d/.test(t);

/** Where a clause ends: a number's context words come from its own clause. */
const CLAUSE_END = /[,.;:!?¶()]/;
const MONTH_WORD = /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i;
const YEAR = /^(19|20)\d{2}$/;

/**
 * Each number in a text with the words around it (D79). A day of the month ("21 April") or a year is part of a
 * date, not a count: dates have their own rules, so they're left out here.
 */
function numbersWithContext(text: string): NumberInText[] {
  const out: NumberInText[] = [];
  for (const m of text.matchAll(NUMBER)) {
    const raw = m[1]!.toLowerCase();
    const n = NUMBER_WORDS[raw] ?? raw.replace(/[,.](?=\d{3}\b)/g, '');
    const start = m.index!;
    const end = start + m[0].length;
    const prevWord = words(text.slice(Math.max(0, start - 20), start)).at(-1) ?? '';
    const nextWord = words(text.slice(end, end + 20))[0] ?? '';
    if (YEAR.test(n) || MONTH_WORD.test(prevWord) || MONTH_WORD.test(nextWord) || (nextWord === 'of' && MONTH_WORD.test(words(text.slice(end, end + 30))[1] ?? ''))) continue;
    // What it counts: the meaningful word before it and the two after it, in its own clause ("aged 41",
    // "seven injured", "three people were injured").
    const clauseBefore = text.slice(Math.max(0, start - 40), start).split(CLAUSE_END).at(-1) ?? '';
    const clauseAfter = text.slice(end, end + 40).split(CLAUSE_END)[0] ?? '';
    const next = [...terms(clauseBefore).filter(notNumber).slice(-1), ...terms(clauseAfter).filter(notNumber).slice(0, 2)].map((w) => (w === 'aged' ? 'age' : w));
    // "88-year-old", "88 years old", "at the age of 88": the same as "aged 88".
    // So is "dies at 88" in a headline.
    const lead = text.slice(Math.max(0, start - 20), start);
    if (/^\s*-?\s*years?[- ]old\b/i.test(text.slice(end, end + 12)) || /\bage(?:d| of)?\s*$/i.test(lead) || /\b(dies|died|dead)\s+at\s*$/i.test(lead)) next.push('age');
    // The sentence: back to the last sentence end before the number, on to the first after it.
    const before = text.slice(Math.max(0, start - 300), start);
    const last = [...before.matchAll(new RegExp(SENTENCE_END, 'g'))].at(-1);
    const head = before.slice(last ? last.index! + last[0].length : 0);
    const tail = text.slice(end, end + 300).split(SENTENCE_END)[0] ?? '';
    const around = [...terms(head).filter(notNumber).slice(-3), ...terms(tail).filter(notNumber).slice(0, 3)];
    out.push({ n, next, around: [...new Set([...next, ...around])], sentence: `${head}${m[0]}${tail}`.trim().replace(/^[#>*\s]+/, '') });
  }
  return out;
}

const shareWord = (a: string[], b: string[]) => a.some((w) => b.includes(w));

export interface HeadlineFindings {
  /** Shown wrong by the reports themselves: a denial, a different outcome, a different number. */
  contradicted: string[];
  /** Stated as fact, only alleged in the reports. */
  alleged: string[];
  /** The reports disagree. */
  disputed: string[];
  /** The headline's events no report states (and none contradicts). */
  missingEvents: string[];
  /** Its names and numbers no report has (and none contradicts). */
  missingDetails: string[];
  /** The headline's main event, or with no event word most of its words, is in the reports. */
  mainSupported: boolean;
  /** Numbers the reports give differently (D79): the headline's, theirs, and where (index into the texts, and the sentence). */
  figures: { headline: string; theirs: string; text: number; sentence: string }[];
}

/**
 * What the reports' own text (never headlines) shows about a headline: what
 * they contradict, only allege or dispute, and what's simply missing.
 */
export function findings(headline: string, texts: string[], bodies: SearchHit[], extras: string[]): HeadlineFindings {
  const f: HeadlineFindings = { contradicted: [], alleged: [], disputed: [], missingEvents: [], missingDetails: [], mainSupported: false, figures: [] };
  const all = texts.join(' ¶ ');
  const asserted = eventsIn(headline).asserted;
  const unsupported = new Set(unsupportedEvents(headline, texts));
  const qualified = words(headline).some(isAllegation);
  for (const e of asserted) {
    if (!qualified && onlyAlleged(e, texts)) f.alleged.push(e);
    if (!unsupported.has(e)) continue;
    const denied = texts.some((t) => eventsIn(t).negated.has(e));
    if (denied || (INSTEAD[e] && INSTEAD[e]!.test(all))) f.contradicted.push(e);
    else f.missingEvents.push(e);
  }

  // Words the headline states that the reports mention only to deny, or that some deny and others state.
  const said = texts.map(polarity);
  for (const [w, signs] of polarity(headline)) {
    if (signs.size !== 1 || !signs.has('+')) continue;
    const mentions = said.map((p) => p.get(w)).filter((x): x is Set<'+' | '-'> => Boolean(x));
    const denied = mentions.filter((m) => m.size === 1 && m.has('-')).length;
    if (mentions.length && denied === mentions.length) f.contradicted.push(w);
    else if (denied) f.disputed.push(w);
  }

  // Numbers (D79), report by report. The word next to the headline's number says what it counts ("aged 98",
  // "seven injured"). A report that gives a number next to the same word states that count: it backs the
  // headline if it's the same number, and contradicts it if it isn't. A report with no such number backs the
  // headline only if it has the same number among the same words around it, never the number alone elsewhere
  // ("98 cardinals" for "aged 98"). Some reports backing and others contradicting: the reports disagree, so it's
  // disputed, never supported, however many repeat the headline's number.
  const theirs = texts.map(numbersWithContext);
  for (const { n, next, around } of numbersWithContext(headline)) {
    const needed = Math.min(2, around.length);
    const backs: boolean[] = [];
    const differs: (NumberInText | undefined)[] = [];
    for (const list of theirs) {
      const slot = list.filter((x) => shareWord(x.next, next));
      const same = slot.length ? slot.some((x) => x.n === n) : list.some((x) => x.n === n && needed > 0 && x.around.filter((w) => around.includes(w)).length >= needed);
      backs.push(same);
      differs.push(same ? undefined : slot.find((x) => x.n !== n));
    }
    const against = differs.findIndex(Boolean);
    if (against >= 0 && backs.some(Boolean)) f.disputed.push(n);
    else if (against >= 0) {
      f.contradicted.push(n);
      f.figures.push({ headline: n, theirs: differs[against]!.n, text: against, sentence: differs[against]!.sentence });
    } else if (!backs.some(Boolean)) f.missingDetails.push(n);
  }
  // Names the reports don't have.
  for (const s of unsupportedSpecifics(headline, bodies, extras, [], { allowTitleCase: false })) if (!/^\d/.test(s) && !f.missingDetails.includes(s)) f.missingDetails.push(s);

  const eventsOk = [...asserted].every((e) => !unsupported.has(e)) && !f.alleged.length;
  if (asserted.size) f.mainSupported = eventsOk && !f.contradicted.some((c) => asserted.has(c));
  else {
    const core = [...new Set(terms(headline).filter((t) => !/^\d/.test(t)))];
    const reported = new Set(terms(all));
    f.mainSupported = core.length > 0 && core.filter((t) => reported.has(t)).length / core.length >= 0.6 && !f.contradicted.some((c) => core.includes(c));
  }
  return f;
}

/** The reports' own text, without their headlines: a headline isn't evidence for a headline. */
function body(hit: SearchHit): string {
  return [hit.description ?? '', ...hit.passages, ...(hit.text ?? [])].filter(Boolean).join(' ¶ ');
}

export function assessHeadline(input: HeadlineInput): HeadlineCheck | undefined {
  const headline = input.headline?.trim();
  if (!headline) return undefined;
  const verdict = (v: HeadlineVerdict, reason: string, evidence: HeadlineCheck['evidence'], basis: HeadlineBasis): HeadlineCheck => ({ headline, verdict: v, reason, evidence, basis });
  const unverified = (reason: string, basis: HeadlineBasis = { kind: 'insufficient' }, evidence: HeadlineCheck['evidence'] = []) => verdict('unverified', reason, evidence, basis);
  if (input.vague || !input.eligible.length) return unverified(RULE_REASON.noEvidence);

  const withText = input.eligible.filter((i) => body(input.hits[i]!));
  const texts = withText.map((i) => body(input.hits[i]!));
  if (!texts.length) return unverified(RULE_REASON.noEvidence);
  const bodies = input.eligible.map((i) => ({ ...input.hits[i]!, title: '' }));
  const extras = input.eligible.flatMap((i) => input.extras[i] ?? []);
  const f = findings(headline, texts, bodies, extras);
  // Something missing means something only when an article was read in full, not from an excerpt.
  const readInFull = input.eligible.some((i) => input.depths?.[i] === 'full');

  const ai = input.ai;
  // Only real passages from the reports' own text count as the headline's evidence.
  const evidence = (ai?.evidence ?? [])
    .filter((q) => input.eligible.includes(q.source - 1) && quoteFound(q.quote, body(input.hits[q.source - 1]!)))
    .map((q) => ({ source: input.number.get(q.source)!, quote: clip(q.quote.trim(), 300) }))
    .filter((q) => q.source !== undefined)
    .slice(0, 3);
  // The reason may not add names or numbers the sources don't have either.
  const reason = ai ? input.clean(ai.reason) : undefined;
  const reasonOk = reason && !unsupportedSpecifics(reason, bodies, extras).length ? reason : undefined;

  if (!ai || ai.verdict === 'unverified') return unverified(reasonOk ?? RULE_REASON.noEvidence, { kind: 'insufficient' }, evidence);
  if (!evidence.length) return unverified(RULE_REASON.noPassage);

  const positive: HeadlineBasis | undefined = f.contradicted.length ? { kind: 'contradicted', terms: f.contradicted } : f.alleged.length ? { kind: 'alleged', terms: f.alleged } : undefined;
  const disputed: HeadlineBasis | undefined = f.disputed.length ? { kind: 'disputed', terms: f.disputed } : undefined;
  const missing = [...f.missingEvents, ...f.missingDetails];

  // A different number the rules found themselves (D79): the passage that gives it is shown first, so the
  // reader can see it, whatever the AI quoted.
  const figure = f.figures[0];
  const figureSource = figure ? input.number.get(withText[figure.text]! + 1) : undefined;
  const figureQuote = figure && figureSource !== undefined ? { source: figureSource, quote: clip(figure.sentence, 300) } : undefined;
  const withFigure = (ev: HeadlineCheck['evidence']) => (figureQuote ? [figureQuote, ...ev.filter((q) => q.quote !== figureQuote.quote)].slice(0, 3) : ev);
  const onlyFigures = f.contradicted.length > 0 && f.contradicted.every((c) => f.figures.some((x) => x.headline === c));

  if (ai.verdict === 'accurate') {
    if (positive) {
      // The AI missed it. With the main event established and only a number given differently, the headline
      // is partly accurate; anything else contradicted, and it can't be judged here.
      if (figure && figureQuote && onlyFigures && f.mainSupported) return verdict('partly-accurate', figureReason(figure), withFigure(evidence), positive);
      return unverified(figure ? figureReason(figure) : positive.kind === 'alleged' ? RULE_REASON.alleged : RULE_REASON.differs, positive, withFigure(evidence));
    }
    if (disputed) return unverified(RULE_REASON.disputed, disputed, evidence);
    if (missing.length || !f.mainSupported) return unverified(readInFull ? RULE_REASON.notShown : RULE_REASON.excerptsOnly, { kind: readInFull ? 'unsupported' : 'insufficient', terms: missing }, evidence);
    return verdict('accurate', reasonOk ?? '', evidence, { kind: 'supported' });
  }
  if (ai.verdict === 'misleading') {
    // Positive evidence only: a detail that's merely missing never makes a headline misleading.
    if (positive) return verdict('misleading', reasonOk ?? (figure ? figureReason(figure) : RULE_REASON.notShown), withFigure(evidence), positive);
    if (disputed) return unverified(RULE_REASON.disputed, disputed, evidence);
    return unverified(missing.length && !readInFull ? RULE_REASON.excerptsOnly : RULE_REASON.noDiscrepancy, { kind: 'insufficient', ...(missing.length ? { terms: missing } : {}) }, evidence);
  }
  // Partly accurate: the main event supported, and a detail identified as wrong or, read in full, unsupported.
  if (!f.mainSupported) return unverified(RULE_REASON.mainNotShown, positive ?? { kind: 'insufficient', ...(missing.length ? { terms: missing } : {}) }, evidence);
  if (positive) return verdict('partly-accurate', reasonOk ?? (figure ? figureReason(figure) : RULE_REASON.notShown), withFigure(evidence), positive);
  if (disputed) return unverified(RULE_REASON.disputed, disputed, evidence);
  if (f.missingDetails.length && readInFull) return verdict('partly-accurate', reasonOk ?? RULE_REASON.notShown, evidence, { kind: 'unsupported', terms: f.missingDetails });
  return unverified(f.missingDetails.length ? RULE_REASON.excerptsOnly : RULE_REASON.noDiscrepancy, { kind: 'insufficient', ...(f.missingDetails.length ? { terms: f.missingDetails } : {}) }, evidence);
}
