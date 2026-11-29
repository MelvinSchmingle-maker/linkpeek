/**
 * The dates around a story (D80), as given and nothing more: when the article (or link) says it was published and
 * updated, when the event happened as the reports establish it, and when the independent reports were published.
 * Anything that doesn't fit is flagged in plain terms. A date nobody gives is never filled in.
 */
import type { StoryReport, StoryRequest, Timeline, TimelineFlag } from './contract.js';
import { datesWritten } from './evidence.js';
import { daysBetween, isoDay } from './text.js';

/** Older than this, a story may be shared again as if it were new. */
export const OLD_STORY_DAYS = 30;
/** Every report this much older than the article: it may be repeating an older story. */
const REPORTS_OLDER_DAYS = 7;
/** Reports this far apart: the story developed, or they're about different events. */
const SPREAD_DAYS = 14;

/** "2026-11" (a month only, from an address): its last day, so nothing is called older than it can be. */
function lastDay(v: string): string | undefined {
  if (/^\d{4}-\d{2}$/.test(v)) {
    const d = new Date(Date.UTC(Number(v.slice(0, 4)), Number(v.slice(5, 7)), 0));
    return d.toISOString().slice(0, 10);
  }
  return isoDay(v);
}

/** The event's day, when the reports' "when" gives a full date (or a day and month in the reports' year). */
function eventDay(text: string, reports: string[]): string | undefined {
  const d = datesWritten(text)[0];
  if (!d) return undefined;
  const year = d.year ?? (reports[0] ? Number(reports[0].slice(0, 4)) : undefined);
  if (!year) return undefined;
  const day = new Date(Date.UTC(year, d.month, d.day));
  return day.getUTCMonth() === d.month ? day.toISOString().slice(0, 10) : undefined;
}

export function buildTimeline(report: StoryReport, req: StoryRequest, today: string): Timeline {
  const published = req.mode === 'page' ? req.article?.published : req.mode === 'selection' ? undefined : req.date;
  const updated = req.mode === 'page' ? req.article?.modified : undefined;
  const when = report.details.find((d) => d.label === 'when');
  const reports = report.sources
    .filter((s) => s.copyOf === undefined && !s.original && s.published)
    .map((s) => ({ n: s.n, published: s.published! }))
    .sort((a, b) => (isoDay(a.published) ?? '').localeCompare(isoDay(b.published) ?? ''));
  const flags: TimelineFlag[] = [];
  const pubDay = published ? lastDay(published) : undefined;
  const reportDays = reports.map((r) => isoDay(r.published)).filter((d): d is string => Boolean(d));

  if (published && updated) {
    const a = Date.parse(published);
    const b = Date.parse(updated);
    if (!Number.isNaN(a) && !Number.isNaN(b) && b < a - 60_000) flags.push('updated-before-published');
  }
  if (pubDay && (daysBetween(today, pubDay) ?? 0) > 1 && pubDay > today) flags.push('dated-in-future');
  if (pubDay && pubDay < today && (daysBetween(pubDay, today) ?? 0) > OLD_STORY_DAYS) flags.push('old-story');
  if (pubDay && reportDays.length && reportDays.every((d) => d < pubDay && (daysBetween(d, pubDay) ?? 0) > REPORTS_OLDER_DAYS)) flags.push('reports-older');
  const event = when ? eventDay(when.text, reportDays) : undefined;
  if (pubDay && event && pubDay < event && (daysBetween(pubDay, event) ?? 0) > 1) flags.push('before-event');
  if (reportDays.length >= 2 && (daysBetween(reportDays[0]!, reportDays.at(-1)!) ?? 0) > SPREAD_DAYS) flags.push('reports-spread');

  return {
    ...(published ? { published, publishedFrom: req.mode === 'page' ? ('article' as const) : ('link' as const) } : {}),
    ...(updated ? { updated } : {}),
    ...(when ? { event: { text: when.text, sources: when.sources } } : {}),
    reports,
    flags,
  };
}
