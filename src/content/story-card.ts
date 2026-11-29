/**
 * Builds the Story Search card's DOM from a StoryView. Same rules as the
 * preview card (card.ts): text only through textContent, never markup, and
 * links only to http(s) addresses. Source links open in a new tab, without
 * a referrer; the card never opens the original link by itself.
 */
import { MSG } from '../core/messages';
import { icon } from './svg';
import type { StoryView, ViewItem, ViewSection, ViewTimeline, ViewTiming } from './story-view';

export interface StoryCardHandlers {
  onClose: () => void;
  onConfirm: () => void;
  onCancel: () => void;
  onRetry: () => void;
}

function el(tag: string, className = '', content?: string): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function button(className: string, label: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

function isWeb(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

function refs(nums: number[]): HTMLElement {
  const wrap = el('span', 'refs');
  for (const n of nums) {
    const r = el('sup', 'ref', `[${n}]`);
    r.setAttribute('aria-label', MSG.story.sourceRef(n));
    wrap.append(r);
  }
  return wrap;
}

/** The passages behind a claim, closed until asked for: "Show evidence". */
function evidenceNode(evidence: { ref: string; quote: string }[], weak = false): HTMLElement {
  const details = el('details', 'story-evidence');
  details.append(el('summary', 'story-evidence-toggle', MSG.story.showEvidence));
  const list = el('ul', 'story-evidence-list');
  for (const q of evidence) {
    const li = el('li', 'story-quote');
    li.append(el('span', 'story-quote-ref', `${q.ref}: `), el('q', 'story-quote-text', q.quote));
    list.append(li);
  }
  details.append(list);
  if (weak) details.append(el('p', 'story-evidence-weak', MSG.story.evidenceWeak));
  return details;
}

function itemNode(tag: 'p' | 'li', item: ViewItem): HTMLElement {
  const node = el(tag, 'claim');
  if (item.label) node.append(el('strong', 'detail-label', `${item.label}: `));
  node.append(document.createTextNode(item.text));
  if (item.refs.length) node.append(' ', refs(item.refs));
  // Its status, where it can be seen (D80): "One report", "Reports say otherwise".
  if (item.tag) {
    const tag = el('span', `tag story-claim-tag ${item.tag.tone}`, item.tag.text);
    tag.setAttribute('data-tone', item.tag.tone);
    node.append(' ', tag);
  }
  // A weak claim says so where it can be seen, not only inside its evidence.
  if (item.weak) node.append(' ', el('span', 'tag story-weak-tag', MSG.story.weakTag));
  if (item.evidence?.length) node.append(evidenceNode(item.evidence, item.weak));
  return node;
}

function headlineNode(h: NonNullable<StoryView['headline']>): HTMLElement {
  const section = el('section', 'story-section story-headline-check');
  const heading = el('h3', 'story-heading', h.heading);
  heading.id = 'lp-story-headline';
  section.setAttribute('aria-labelledby', heading.id);
  const line = el('p', 'story-headline-line');
  const verdict = el('span', `tag story-verdict ${h.tone}`, h.verdict);
  verdict.setAttribute('data-tone', h.tone);
  line.append(verdict, ' ', el('span', 'story-headline-checked', `${MSG.story.headlineChecked} “${h.headline}”`));
  section.append(heading, line);
  if (h.reason) section.append(el('p', 'story-headline-reason', h.reason));
  if (h.evidence.length) section.append(evidenceNode(h.evidence));
  return section;
}

function sectionNode(s: ViewSection): HTMLElement {
  const section = el('section', `story-section ${s.id}`);
  const id = `lp-story-${s.id}`;
  const heading = el('h3', 'story-heading', s.heading);
  heading.id = id;
  section.setAttribute('aria-labelledby', id);
  section.append(heading);
  if (s.note) section.append(el('p', 'story-section-note', s.note));
  if (!s.items.length && s.empty) section.append(el('p', 'story-empty', s.empty));
  else if (s.kind === 'paragraph') {
    for (const item of s.items) section.append(itemNode('p', item));
  } else {
    const list = el('ul', s.kind === 'details' ? 'story-details' : 'story-list');
    for (const item of s.items) list.append(itemNode('li', item));
    section.append(list);
  }
  if (s.more) {
    section.append(el('p', 'story-more-lead', s.more.lead));
    for (const item of s.more.items) section.append(itemNode('p', item));
  }
  return section;
}

/** When it was published and happened, and what doesn't fit (D80). */
function timelineNode(t: ViewTimeline): HTMLElement {
  const section = el('section', 'story-section story-timeline');
  const heading = el('h3', 'story-heading', MSG.story.timeline);
  heading.id = 'lp-story-timeline';
  section.setAttribute('aria-labelledby', heading.id);
  section.append(heading);
  const dl = el('dl', 'story-timeline-rows');
  for (const r of t.rows) {
    const dd = el('dd', '', r.value);
    if (r.refs?.length) dd.append(' ', refs(r.refs));
    if (r.from) dd.append(el('span', 'story-from', ` (${r.from})`));
    dl.append(el('dt', '', r.label), dd);
  }
  section.append(dl);
  for (const f of t.flags) {
    const flag = el('p', 'story-timeline-flag', f);
    flag.setAttribute('role', 'note');
    section.append(flag);
  }
  return section;
}

/** How long it took, and each stage, under "Technical details" (D80). */
function timingNode(t: ViewTiming, extra: HTMLElement[]): HTMLElement {
  const wrap = el('div', 'story-timing');
  wrap.append(el('p', 'story-took', t.total));
  const details = el('details', 'story-tech');
  details.append(el('summary', 'story-tech-toggle', MSG.story.timing.details));
  if (t.rows.length) {
    const table = el('table', 'story-tech-table');
    for (const r of t.rows) {
      const tr = el('tr');
      tr.append(el('th', '', r.label), el('td', '', r.value));
      table.append(tr);
    }
    details.append(table);
  }
  for (const n of t.notes) details.append(el('p', 'story-tech-note', n));
  for (const x of extra) details.append(x);
  wrap.append(details);
  return wrap;
}

export function renderStoryCard(view: StoryView, href: string, handlers: StoryCardHandlers): HTMLElement {
  const card = el('div', 'card story');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', MSG.story.cardLabel);
  card.tabIndex = -1;

  const top = el('div', 'top');
  top.append(el('span', 'story-brand', view.brand));
  // Which summary this is, in the header, so it's never missed (D80).
  if (view.summaryType) {
    const type = el('span', `story-type ${view.summaryType.kind}`, view.summaryType.label);
    type.setAttribute('data-kind', view.summaryType.kind);
    top.append(type);
  } else top.append(el('span', 'story-title', view.title));
  for (const t of view.tags) {
    const tag = el('span', `tag story-tag ${t.tone}`, t.text);
    tag.setAttribute('data-tone', t.tone);
    top.append(tag);
  }
  top.append(el('span', 'spacer'));
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'close';
  close.setAttribute('aria-label', MSG.close);
  close.title = MSG.close;
  close.append(icon('close'));
  close.addEventListener('click', handlers.onClose);
  top.append(close);
  card.append(top);

  const body = el('div', 'body story-body');
  body.setAttribute('aria-live', 'polite');
  body.setAttribute('aria-busy', String(view.busy));
  if (view.summaryType) body.append(el('p', 'story-basis', view.summaryType.basis));

  if (view.subject) {
    const subject = el('p', 'story-subject');
    if (view.subjectLabel) subject.append(el('span', 'story-subject-label', `${view.subjectLabel} `));
    subject.append(document.createTextNode(view.subject));
    body.append(subject);
  }

  if (view.stages) {
    const list = el('ol', 'story-stages');
    for (const s of view.stages) {
      const li = el('li', `stage ${s.state}`);
      li.setAttribute('data-state', s.state);
      if (s.state === 'active') li.append(el('span', 'spinner'));
      else li.append(el('span', 'stage-mark', s.state === 'done' ? '✓' : ''));
      li.append(el('span', 'stage-label', s.label));
      if (s.state !== 'todo') li.append(el('span', 'sr-only', ` (${s.state === 'done' ? MSG.story.stageDone : MSG.story.stageNow})`));
      if (s.state === 'active') li.setAttribute('aria-current', 'step');
      list.append(li);
    }
    body.append(list);
  }

  if (view.confirm) {
    const c = view.confirm;
    body.append(el('p', 'story-intro', c.intro));
    const dl = el('dl', 'story-preview');
    for (const l of c.lines) {
      const dt = el('dt', '', l.label);
      const dd = el('dd', '', l.text);
      if (l.from) dd.append(el('span', 'story-from', ` (${l.from})`));
      dl.append(dt, dd);
    }
    body.append(dl, el('p', 'story-not-sent', c.notSent));
    const actions = el('div', 'story-actions');
    actions.append(button('action story-go', c.go, handlers.onConfirm), button('secondary story-cancel', c.cancel, handlers.onCancel));
    body.append(actions);
  }

  if (view.message) body.append(el('p', 'message story-message', view.message));
  if (view.caution) {
    const caution = el('p', 'story-caution');
    caution.setAttribute('role', 'note');
    caution.textContent = view.caution;
    body.append(caution);
  }
  for (const s of view.sections) body.append(sectionNode(s));
  if (view.notes.length) {
    const notes = el('ul', 'story-notes');
    for (const n of view.notes) notes.append(el('li', '', n));
    body.append(notes);
  }
  if (view.headline) body.append(headlineNode(view.headline));

  if (view.sources.length) {
    const section = el('section', 'story-section sources');
    const heading = el('h3', 'story-heading', view.sourcesHeading ?? MSG.story.sources);
    heading.id = 'lp-story-sources';
    section.setAttribute('aria-labelledby', heading.id);
    const list = el('ol', 'story-sources');
    for (const s of view.sources) {
      const li = el('li', 'story-source') as HTMLLIElement;
      li.value = s.n;
      li.setAttribute('data-n', String(s.n));
      if (isWeb(s.url)) {
        const a = document.createElement('a');
        a.href = s.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.referrerPolicy = 'no-referrer';
        a.className = 'story-source-link';
        a.textContent = s.title;
        a.title = `${s.title} (${MSG.story.openSource})`;
        li.append(a);
      } else {
        li.append(el('span', 'story-source-link', s.title));
      }
      li.append(el('span', 'story-source-meta', s.meta));
      for (const t of s.tags) li.append(el('span', 'tag story-source-tag', t));
      // What this report establishes (D80).
      for (const e of s.establishes) {
        const p = el('span', 'story-source-establishes');
        if (e.label) p.append(el('span', 'story-establishes-label', `${e.label} `));
        p.append(document.createTextNode(e.text));
        li.append(p);
      }
      list.append(li);
    }
    section.append(heading);
    if (view.sourcesSummary?.length) {
      const summary = el('div', 'story-sources-summary');
      for (const line of view.sourcesSummary) summary.append(el('p', 'story-sources-line', line));
      section.append(summary);
    }
    section.append(list);
    body.append(section);
  }

  if (view.timeline) body.append(timelineNode(view.timeline));

  const searched: HTMLElement[] = [];
  if (view.searchedFor) {
    const p = el('p', 'story-searched');
    p.append(el('span', 'story-searched-label', `${MSG.story.searchedFor} `), document.createTextNode(`“${view.searchedFor}”`));
    searched.push(p);
  }
  if (view.setAside) searched.push(el('p', 'story-set-aside', view.setAside));
  // With timings, what was searched for goes with them under "Technical details"; without, where it always was.
  if (view.timing) body.append(timingNode(view.timing, searched));
  else body.append(...searched);
  if (view.retry) body.append(button('action story-retry', view.retry, handlers.onRetry));
  if (view.footnote) body.append(el('p', 'story-footnote', view.footnote));
  card.append(body);

  if (!view.busy && !view.confirm && isWeb(href)) {
    const footer = el('div', 'footer');
    const open = document.createElement('a');
    open.className = 'open';
    open.href = href;
    open.rel = 'noopener noreferrer';
    open.textContent = view.openLabel;
    footer.append(open);
    card.append(footer);
  }
  return card;
}
