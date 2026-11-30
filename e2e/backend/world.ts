/**
 * The stories the browser tests' backend knows (D80): fictional, on the synthetic news sites the real rules
 * recognise (server/src/story/sources.ts, EXAMPLE_SITES), and served by the local test server, so every
 * source link opens. Search results are fixed; the AI is scripted (it writes what a model would, quoting the
 * results word for word); everything between them is LinkPeek's real backend code.
 */
import type { AiReport } from '../../server/src/story/analyse';
import type { SearchHit } from '../../server/src/story/providers/types';

export const ORIGIN_PORT = 4173;
const at = (host: string, path: string) => `http://${host}:${ORIGIN_PORT}${path}`;

/** What the AI sees of the prompt: each source's id, site and text, and the reader's article or post. */
export interface Prompt {
  sources: { id: number; site: string; text: string }[];
  article?: string;
  post?: string;
  headline?: string;
  mode: 'link' | 'page' | 'selection';
}

export interface Scenario {
  id: string;
  /** Words that pick this story from a search query (all of one group). */
  keys: string[][];
  hits: SearchHit[];
  /** How long each search takes, in milliseconds: real waiting, measured like any other. */
  searchMs?: number;
  /** The search service fails. */
  fail?: boolean;
  ai?: (p: Prompt, q: (site: string, phrase: string) => { source: number; quote: string }) => AiReport;
}

const hit = (url: string, title: string, published: string, passages: string[]): SearchHit => ({ url, title, published, passages, depth: 'excerpt' });

const base = (patch: Partial<AiReport>): AiReport => ({
  matches: [],
  subject: '',
  what_happened: [],
  details: [],
  facts: [],
  unclear: [],
  conflicting: false,
  developing: false,
  confidence: 'partial',
  headline: { verdict: 'unverified', reason: '', evidence: [] },
  ...patch,
});

const FIRE_HITS = [
  hit(at('coastnews.example', '/2026/11/24/port-elsworth-warehouse-fire'), 'Port Elsworth warehouse destroyed by fire', '2026-11-24', [
    'A fire destroyed a warehouse at the Port Elsworth docks overnight, the fire service said. Three people were injured and taken to hospital.',
  ]),
  hit(at('harbourgazette.example', '/news/2026/11/24/warehouse-fire-port-elsworth-docks'), 'Warehouse fire at Port Elsworth docks', '2026-11-24', [
    'A warehouse at Port Elsworth docks was destroyed by fire overnight, the fire service said. Three people were treated for smoke inhalation.',
  ]),
  hit(at('coastalwire.example', '/world/2026/11/25/fire-destroys-dock-warehouse-port-elsworth'), 'Fire destroys dock warehouse in Port Elsworth', '2026-11-25', [
    'Fire destroyed a warehouse in Port Elsworth overnight. Firefighters from three stations attended the blaze, which started at about 2am.',
  ]),
];

const fireAi: Scenario['ai'] = (p, q) => {
  const ids = p.sources.map((s) => s.id);
  const report = base({
    matches: ids.map((source) => ({ source, status: 'strong' as const, reason: 'Same fire at the Port Elsworth docks.' })),
    subject: 'Fire destroys Port Elsworth warehouse',
    what_happened: [{ text: 'A fire destroyed a warehouse at the Port Elsworth docks overnight.', evidence: [q('Coast News', 'A fire destroyed a warehouse at the Port Elsworth docks overnight'), q('Harbour Gazette', 'A warehouse at Port Elsworth docks was destroyed by fire overnight')] }],
    facts: [
      { text: 'A warehouse at the Port Elsworth docks was destroyed by fire overnight.', evidence: [q('Coast News', 'A fire destroyed a warehouse at the Port Elsworth docks overnight'), q('Harbour Gazette', 'A warehouse at Port Elsworth docks was destroyed by fire overnight')] },
      { text: 'Firefighters from three stations attended the blaze.', evidence: [q('Coastal Wire', 'Firefighters from three stations attended the blaze')] },
    ],
    unclear: [{ text: 'The cause of the fire has not been established by the sources reviewed.', evidence: [] }],
    // A model can miss a wrong number: this one calls the headline accurate. The rules check it anyway (D79).
    headline: { verdict: 'accurate', reason: 'The reports say a fire destroyed the warehouse.', evidence: [q('Coast News', 'A fire destroyed a warehouse at the Port Elsworth docks overnight')] },
  });
  // A headline about an inquiry no report mentions: a careful model can't call it accurate. (The rules couldn't catch
  // it if the model did: the audit's LP-08.)
  if (p.headline?.toLowerCase().includes('inquiry')) report.headline = { verdict: 'unverified', reason: 'No report found mentions an inquiry.', evidence: [] };
  // The page or the selected text: the model "reads" it, and only writes about what it says.
  const own = p.article ?? p.post;
  if (own) {
    const claims = [
      { text: 'A fire destroyed a warehouse at the Port Elsworth docks overnight.', article_quote: 'A fire destroyed a warehouse at the Port Elsworth docks overnight.', evidence: [q('Coast News', 'A fire destroyed a warehouse at the Port Elsworth docks overnight'), q('Harbour Gazette', 'A warehouse at Port Elsworth docks was destroyed by fire overnight')] },
      { text: 'A warehouse at the Port Elsworth docks was destroyed by fire.', article_quote: 'Huge fire at the Port Elsworth docks tonight, the warehouse is completely destroyed', evidence: [q('Coast News', 'A fire destroyed a warehouse at the Port Elsworth docks overnight'), q('Harbour Gazette', 'A warehouse at Port Elsworth docks was destroyed by fire overnight')] },
      // The number is wrong: three were hurt. No passage is offered for it; the rules find the reports' number.
      { text: 'Seven people were injured in the fire.', article_quote: 'Seven people were injured, the fire service said.', evidence: [] },
      { text: 'Seven people were hurt in the fire.', article_quote: 'Seven people were hurt in the fire, according to someone at the scene', evidence: [] },
      { text: 'Firefighters from three stations attended.', article_quote: 'Firefighters from three stations attended the scene.', evidence: [q('Coastal Wire', 'Firefighters from three stations attended the blaze')] },
      { text: 'The owner, Elsworth Freight, said the building was empty.', article_quote: 'The owner, Elsworth Freight, said the building was empty at the time.', evidence: [] },
      { text: 'An inquiry has been opened into the cause of the fire.', article_quote: 'An inquiry has been opened into the cause of the fire', evidence: [] },
    ].filter((c) => own.includes(c.article_quote));
    report.article_claims = claims;
    report.gist = p.post
      ? `The ${p.post.includes('Huge fire') ? 'post' : 'text'} says a fire destroyed a warehouse at the Port Elsworth docks${p.post.includes('Seven people') ? ' and that seven people were hurt' : ''}.`
      : own.includes('Seven people were injured')
        ? 'The article says a fire destroyed a warehouse at the Port Elsworth docks overnight and seven people were injured. It says firefighters from three stations attended and the owner, Elsworth Freight, said the building was empty.'
        : 'The part of the article that could be read says an inquiry has been opened into the cause of the fire that destroyed a warehouse at the Port Elsworth docks.';
  }
  return report;
};

export const WORLD: Scenario[] = [
  { id: 'fire', keys: [['port', 'elsworth'], ['elsworth', 'warehouse'], ['elsworth', 'fire']], hits: FIRE_HITS, searchMs: 350, ai: fireAi },
  {
    id: 'kovac',
    keys: [['kovac']],
    searchMs: 300,
    hits: [
      hit(at('dailyledger.example', '/2026/11/24/mayor-kovac-survives-vote'), 'Mayor Ines Kovac survives no-confidence vote', '2026-11-24', ['Mayor Ines Kovac survived a no-confidence vote on Monday and will stay on, the council said.']),
      hit(at('harbourgazette.example', '/news/2026/11/24/kovac-survives-vote'), 'Kovac survives council vote', '2026-11-24', ['Ines Kovac remains in office after councillors rejected the motion by 21 votes to 14 on Monday.']),
    ],
    ai: (p, q) =>
      base({
        matches: p.sources.map((s) => ({ source: s.id, status: 'strong' as const, reason: 'The same council vote.' })),
        subject: 'Mayor Ines Kovac survives no-confidence vote',
        what_happened: [{ text: 'Mayor Ines Kovac survived a no-confidence vote on Monday and will stay on.', evidence: [q('Daily Ledger', 'Mayor Ines Kovac survived a no-confidence vote on Monday and will stay on'), q('Harbour Gazette', 'Ines Kovac remains in office after councillors rejected the motion')] }],
        facts: [{ text: 'Councillors rejected the motion by 21 votes to 14.', evidence: [q('Harbour Gazette', 'councillors rejected the motion by 21 votes to 14')] }],
        headline: { verdict: 'misleading', reason: 'The reports say she survived the vote and will stay on, not that she resigned.', evidence: [q('Daily Ledger', 'Mayor Ines Kovac survived a no-confidence vote on Monday and will stay on')] },
      }),
  },
  {
    id: 'lighthouse',
    keys: [['lighthouse']],
    // A slow search service: the card shows each stage while it waits.
    searchMs: 3500,
    hits: [
      hit(at('northernpost.example', '/2026/11/23/old-lighthouse-restored'), 'Old lighthouse restored and relit', '2026-11-23', ['The old lighthouse at Gull Point was relit on Sunday after a two-year restoration, the harbour trust said.']),
      hit(at('coastnews.example', '/2026/11/23/gull-point-lighthouse-relit'), 'Gull Point lighthouse relit', '2026-11-23', ['The Gull Point lighthouse shone again on Sunday after a two-year restoration by the harbour trust.']),
    ],
    ai: (p, q) =>
      base({
        matches: p.sources.map((s) => ({ source: s.id, status: 'strong' as const, reason: 'Same restoration.' })),
        subject: 'Gull Point lighthouse relit after restoration',
        what_happened: [{ text: 'The old lighthouse at Gull Point was relit on Sunday after a two-year restoration.', evidence: [q('Northern Post', 'The old lighthouse at Gull Point was relit on Sunday after a two-year restoration'), q('Coast News', 'The Gull Point lighthouse shone again on Sunday after a two-year restoration')] }],
        facts: [{ text: 'The lighthouse at Gull Point was relit on Sunday after a two-year restoration.', evidence: [q('Northern Post', 'The old lighthouse at Gull Point was relit on Sunday after a two-year restoration'), q('Coast News', 'The Gull Point lighthouse shone again on Sunday after a two-year restoration')] }],
        headline: { verdict: 'accurate', reason: 'Both reports say the lighthouse was relit after a restoration.', evidence: [q('Northern Post', 'The old lighthouse at Gull Point was relit on Sunday after a two-year restoration')] },
      }),
  },
  // The search service is down.
  { id: 'outage', keys: [['ferry', 'timetable']], hits: [], fail: true },
];
