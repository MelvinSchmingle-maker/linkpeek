/**
 * The "Summarise with LinkPeek" popup (D80): which summary it is, the sections, what each report establishes,
 * the timeline and the measured timings.
 */
import { describe, expect, it } from 'vitest';
import type { StoryReport } from '../core/story/types';
import { renderStoryCard } from './story-card';
import { formatStamp, timingView, toStoryView } from './story-view';

const handlers = { onClose: () => undefined, onConfirm: () => undefined, onCancel: () => undefined, onRetry: () => undefined };

const page = (patch: Partial<StoryReport> = {}): StoryReport => ({
  status: 'report',
  kind: 'full-article',
  subject: 'Fire destroys Port Elsworth warehouse',
  match: 'strong',
  confidence: 'partial',
  gist: 'The article says a fire destroyed a warehouse at the Port Elsworth docks overnight and seven people were injured.',
  gistFrom: 'summary',
  whatHappened: [{ text: 'A fire destroyed a warehouse at the Port Elsworth docks overnight.', sources: [1, 2] }],
  details: [],
  confirmed: [{ text: 'A warehouse at the docks was destroyed by fire.', sources: [1, 2], evidence: [{ source: 1, quote: 'A fire destroyed a warehouse' }, { source: 2, quote: 'A warehouse was destroyed by fire' }] }],
  reported: [],
  unclear: [{ text: 'The cause of the fire has not been established.', sources: [] }],
  articleClaims: [
    { text: 'Seven people were injured in the fire.', status: 'contradicted', articleQuote: 'Seven people were injured, the fire service said.', sources: [1], evidence: [{ source: 1, quote: 'Three people were injured.' }], theirs: '3' },
    { text: 'Firefighters from three stations attended.', status: 'single-source', articleQuote: 'Firefighters from three stations attended.', sources: [3], evidence: [{ source: 3, quote: 'Firefighters from three stations attended the blaze' }] },
    { text: 'A fire destroyed a warehouse at the Port Elsworth docks overnight.', status: 'established', articleQuote: 'A fire destroyed a warehouse at the Port Elsworth docks overnight.', sources: [1, 2], evidence: [{ source: 1, quote: 'A fire destroyed a warehouse' }, { source: 2, quote: 'A warehouse was destroyed by fire' }] },
    { text: 'The owner said the building was empty.', status: 'unsupported', articleQuote: 'The owner said the building was empty at the time.', sources: [], evidence: [] },
  ],
  sources: [
    { n: 1, title: 'Port Elsworth warehouse destroyed by fire', publisher: 'BBC News', url: 'https://www.bbc.co.uk/news/1', kind: 'news', match: 'strong', depth: 'excerpt', published: '2026-11-24' },
    { n: 2, title: 'Warehouse fire at Port Elsworth docks', publisher: 'The Guardian', url: 'https://www.theguardian.com/uk-news/1', kind: 'news', match: 'strong', depth: 'full', published: '2026-11-24' },
    { n: 3, title: 'Fire destroys UK dock warehouse', publisher: 'Reuters', url: 'https://www.reuters.com/world/1', kind: 'agency', match: 'strong', depth: 'excerpt', published: '2026-11-25' },
    { n: 4, title: 'Dock fire', publisher: 'Coast Courier', url: 'https://courier.example/1', kind: 'news', match: 'strong', depth: 'headline', published: '2026-11-25', copyOf: 3 },
  ],
  independent: 3,
  setAside: 0,
  notes: [],
  headline: { headline: 'Seven injured as fire destroys Port Elsworth warehouse', verdict: 'partly-accurate', reason: 'The reports give a different number: 3, not 7.', evidence: [{ source: 1, quote: 'Three people were injured.' }], basis: { kind: 'contradicted', terms: ['7'] } },
  timeline: { published: '2026-11-24T08:30:00+00:00', publishedFrom: 'article', updated: '2026-11-24T10:00:00+00:00', reports: [{ n: 1, published: '2026-11-24' }, { n: 3, published: '2026-11-25' }], flags: [] },
  searchedFor: 'Seven injured as fire destroys Port Elsworth warehouse',
  checkedAt: '2026-11-25T10:00:00.000Z',
  ...patch,
});

describe('which summary it is (D80)', () => {
  it.each([
    ['link-jist', 'Link Jist', /didn't open the link/],
    ['full-article', 'Full article summary', /read this article on the page/],
    ['partial-article', 'Partial article summary', /not a summary of the whole article/],
    ['post-jist', 'Post Jist', /weren't followed/],
    ['selection-jist', 'Selection Jist', /text you selected/],
  ] as const)('%s is labelled "%s", with what it rests on', (kind, label, basis) => {
    const v = toStoryView({ kind: 'report', report: page({ kind }) });
    expect(v.summaryType).toMatchObject({ kind, label });
    expect(v.summaryType!.basis).toMatch(basis);
    const card = renderStoryCard(v, '', handlers);
    expect(card.querySelector('.story-brand')!.textContent).toBe('LinkPeek');
    expect(card.querySelector('.story-type')!.textContent).toBe(label);
  });

  it("a page whose article couldn't be read says so, and is never called a full summary", () => {
    const v = toStoryView({ kind: 'report', report: page({ kind: 'link-jist', gist: undefined, articleClaims: undefined }), unreadable: true });
    expect(v.summaryType!.label).toBe('Link Jist');
    expect(v.summaryType!.basis).toMatch(/couldn't read this article's text/);
  });
});

describe('the sections (D80)', () => {
  it("Summary, What is established, What needs caution, then the headline assessment, the coverage and the timeline", () => {
    const v = toStoryView({ kind: 'report', report: page() });
    expect(v.sections.map((s) => s.heading)).toEqual(['Summary', 'What is established', 'What needs caution']);
    // The summary is what the article says; what other reports say happened comes under it.
    expect(v.sections[0]!.items[0]!.text).toMatch(/^The article says/);
    // The reports' account of what happened, and their confirmed fact, rest on the same passages as the article's
    // first claim: each point is shown once, as the claim (with the article's own words and its status).
    expect(v.sections[0]!.more).toBeUndefined();
    const established = v.sections[1]!.items.map((i) => i.text);
    expect(established).toEqual(['A fire destroyed a warehouse at the Port Elsworth docks overnight.']);
    const caution = v.sections[2]!.items.map((i) => [i.text, i.tag?.text]);
    expect(caution).toEqual([
      ['Seven people were injured in the fire.', 'Reports say otherwise: they give 3'],
      ['Firefighters from three stations attended.', 'One report'],
      ['The owner said the building was empty.', 'Not found in reports'],
      ['The cause of the fire has not been established.', 'Unclear'],
    ]);
    // Each article claim shows the article's own words, then the reports'.
    expect(v.sections[2]!.items[0]!.evidence).toEqual([{ ref: 'The article says:', quote: 'Seven people were injured, the fire service said.' }, { ref: '[1] BBC News', quote: 'Three people were injured.' }]);
    expect(v.headline).toMatchObject({ heading: 'Headline assessment', verdict: 'Partly accurate' });
    expect(v.sourcesHeading).toBe('Independent coverage');
    const card = renderStoryCard(v, '', handlers);
    const order = [...card.querySelectorAll('section h3')].map((h) => h.textContent);
    expect(order).toEqual(['Summary', 'What is established', 'What needs caution', 'Headline assessment', 'Independent coverage', 'Timeline']);
    // A panel over the page has nothing to open: no "Open link".
    expect(card.querySelector('.footer .open')).toBeNull();
  });

  it('each report says what it establishes, or that it only covers the story', () => {
    const v = toStoryView({ kind: 'report', report: page() });
    const by = (n: number) => v.sources.find((s) => s.n === n)!.establishes;
    expect(by(1)).toEqual([{ label: 'Says otherwise:', text: 'Seven people were injured in the fire.' }, { label: 'Supports:', text: 'A fire destroyed a warehouse at the Port Elsworth docks overnight.' }]);
    expect(by(3)).toEqual([{ label: 'Supports:', text: 'Firefighters from three stations attended.' }]);
    expect(by(4)).toEqual([{ label: '', text: 'Covers the story; no passage from it was needed for the points above.' }]);
    const card = renderStoryCard(v, '', handlers);
    const links = [...card.querySelectorAll<HTMLAnchorElement>('a.story-source-link')];
    expect(links.map((a) => a.href)).toEqual(page().sources.map((s) => s.url));
    expect(links.every((a) => a.target === '_blank' && a.rel.includes('noopener'))).toBe(true);
  });

  it("with nothing established, it says so rather than leave the section out", () => {
    const one = page({ confirmed: [], articleClaims: [], whatHappened: [{ text: 'A warehouse burned down.', sources: [1] }] });
    const v = toStoryView({ kind: 'report', report: one });
    const established = v.sections.find((s) => s.heading === 'What is established')!;
    expect(established.items).toEqual([]);
    expect(renderStoryCard(v, '', handlers).querySelector('.story-empty')!.textContent).toBe('Nothing here is established by two independent reports yet.');
  });

  it("what other reports say happened is marked established when two independent reports carry it, and only then", () => {
    const two = page({ confirmed: [], articleClaims: [], whatHappened: [{ text: 'A warehouse burned down.', sources: [1, 2] }] });
    const v = toStoryView({ kind: 'report', report: two });
    expect(v.sections[0]!.more!.items[0]).toMatchObject({ text: 'A warehouse burned down.', tag: { text: 'Established', tone: 'strong' } });
    expect(v.sections.find((s) => s.heading === 'What is established')!.empty).toBe('The summary above is established by two independent reports. Nothing else here is yet.');
    // A copy of a report, or a second report crediting the same agency, is no second report.
    const copy = page({ confirmed: [], articleClaims: [], whatHappened: [{ text: 'A warehouse burned down.', sources: [3, 4] }] });
    expect(toStoryView({ kind: 'report', report: copy }).sections[0]!.more!.items[0]!.tag).toBeUndefined();
  });

  it("the article's own opening, when no checked summary could be kept, is labelled as such", () => {
    const v = toStoryView({ kind: 'report', report: page({ gistFrom: 'opening', gist: 'A fire destroyed a warehouse at the Port Elsworth docks overnight.' }) });
    expect(v.sections[0]!.note).toMatch(/^The article's own opening/);
  });

  it('no reports found: the article still says what it says, and nothing is shown as established', () => {
    const v = toStoryView({ kind: 'report', report: page({ status: 'no-results', match: 'none', confidence: 'insufficient', whatHappened: [], confirmed: [], unclear: [], articleClaims: undefined, sources: [], headline: undefined }) });
    expect(v.message).toBe('No reports about this story were found.');
    expect(v.sections.map((s) => s.heading)).toEqual(['Summary']);
  });
});

describe('the timeline (D80)', () => {
  it('shows publication, update, the event only as established, and the reports; flags in plain words', () => {
    const v = toStoryView({ kind: 'report', report: page({ timeline: { ...page().timeline!, flags: ['updated-before-published', 'reports-spread'] } }) });
    expect(v.timeline!.rows).toEqual([
      { label: 'Published', value: '24 November 2026, 08:30 (UTC+00:00)', from: "from the article's page" },
      { label: 'Updated', value: '24 November 2026, 10:00 (UTC+00:00)' },
      { label: 'When it happened', value: "Not established by the reports found. Publication dates aren't the event's date." },
      { label: 'Independent reports', value: '24 November 2026 to 25 November 2026 (2 reports)' },
    ]);
    expect(v.timeline!.flags).toEqual(["The page says it was updated before it was published: its dates don't add up.", 'The reports found were published weeks apart: the story may have developed, or they may be about different events.']);
    expect(formatStamp('2026-11-24')).toBe('24 November 2026');
    expect(formatStamp('2026-11-24T23:30:00-0500')).toBe('24 November 2026, 23:30 (UTC-05:00)');
  });
});

describe('the timings (D80)', () => {
  const marks = { clickedAt: 1_000, startedAt: 1_050, readyAt: 1_120, sentAt: 1_200, reportAt: 7_600, displayedAt: 7_640, server: { identifyMs: 3, searchMs: 1900, searches: 2, evidenceMs: 60, aiMs: 4100, verifyMs: 40, totalMs: 6150 } };
  it('the total runs from the right-click to the popup on screen; every stage is a measured one', () => {
    const t = timingView(marks, '2026-11-25T10:00:00Z');
    expect(t.total).toBe('Took 6.6 s');
    expect(t.rows).toEqual([
      { label: 'Opening the popup', value: '50 ms' },
      { label: 'Reading the link or page (on this computer)', value: '70 ms' },
      { label: 'Preparing the request', value: '80 ms' },
      { label: 'Identifying the article (server)', value: '3 ms' },
      { label: 'Searching (2 searches)', value: '1.9 s' },
      { label: 'Checking and sorting the evidence', value: '60 ms' },
      { label: 'AI summary (Claude)', value: '4.1 s' },
      { label: 'Checking the claims', value: '40 ms' },
      { label: 'Network and server start-up', value: '250 ms' },
      { label: 'Showing the card', value: '40 ms' },
    ]);
    expect(t.notes.join(' ')).toMatch(/overlap/);
  });

  it('not yet on screen: says it is measuring, not a guess', () => {
    expect(timingView({ ...marks, displayedAt: undefined }, '2026-11-25T10:00:00Z').total).toBe('Measuring…');
  });

  it("a remembered report shows no search stages, and says no new search ran", () => {
    const t = timingView({ clickedAt: 1_000, startedAt: 1_010, readyAt: 1_030, sentAt: 1_040, reportAt: 1_090, displayedAt: 1_120, remembered: true }, '2026-11-25T10:00:00Z');
    expect(t.rows.map((r) => r.label)).not.toContain('AI summary (Claude)');
    expect(t.notes[0]).toMatch(/^From LinkPeek's memory of a check at .*: no new search ran\.$/);
  });

  it("a fresh report without the server's own times (an older server) is never called remembered", () => {
    const t = timingView({ clickedAt: 1_000, startedAt: 1_010, readyAt: 1_030, sentAt: 1_040, reportAt: 4_090, displayedAt: 4_120 }, '2026-11-25T10:00:00Z');
    expect(t.total).toBe('Took 3.1 s');
    expect(t.notes).toEqual(["LinkPeek's server didn't say how long its own steps took, so only the steps on this computer are listed."]);
    expect(t.rows.map((r) => r.label)).not.toContain('AI summary (Claude)');
  });

  it("after the first-time confirmation, the time runs from Search, not from the click", () => {
    const t = timingView({ ...marks, confirmedAt: 5_000, sentAt: 5_010, reportAt: 9_000, displayedAt: 9_030 }, '2026-11-25T10:00:00Z');
    expect(t.total).toBe('Took 4.0 s from when you pressed Search');
  });

  it('the card shows the total, and the stages under Technical details, closed', () => {
    const v = toStoryView({ kind: 'report', report: page(), timing: marks });
    const card = renderStoryCard(v, '', handlers);
    expect(card.querySelector('.story-took')!.textContent).toBe('Took 6.6 s');
    const tech = card.querySelector<HTMLDetailsElement>('details.story-tech')!;
    expect(tech.open).toBe(false);
    expect(tech.querySelector('summary')!.textContent).toBe('Technical details');
    expect(tech.querySelectorAll('tr')).toHaveLength(10);
    expect(tech.textContent).toContain('Searched for:');
  });
});

describe("when there's nothing to summarise (D80)", () => {
  it('says why in terms of a page or a selection, not a link', () => {
    expect(toStoryView({ kind: 'insufficient', mode: 'page' }).message).toMatch(/^LinkPeek can't summarise this page/);
    expect(toStoryView({ kind: 'insufficient', mode: 'selection' }).message).toMatch(/^Select a little more text/);
    expect(toStoryView({ kind: 'not-a-web-link', mode: 'page' }).message).toMatch(/public web pages/);
    expect(toStoryView({ kind: 'insufficient' }).message).toMatch(/^There isn't enough information about this link/);
  });
});
