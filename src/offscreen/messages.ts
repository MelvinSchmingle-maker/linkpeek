/** Messages between the service worker and the offscreen document. */
import type { Assessment } from '../core/extract/assess';
import type { PageArticle } from '../core/story/page';
import type { RawFetch } from '../core/retrieve/fetcher';
import type { SummaryEngine } from '../core/summary/provider';
import type { RemoteConfig } from '../core/summary/remote';

export const OFFSCREEN_TARGET = 'linkpeek-offscreen';

export type OffscreenRequest = OffscreenAssessRequest | OffscreenReadRequest;

export interface OffscreenAssessRequest {
  target: typeof OFFSCREEN_TARGET;
  type: 'assess';
  raw: RawFetch;
  /** The link's text, so a summary that only repeats it can be rejected. */
  headline: string;
  engine: SummaryEngine;
  /** Only when the engine is "remote": where the backend is, and this install's random ID. */
  remote?: RemoteConfig;
}

export type OffscreenResponse = { ok: true; assessment: Assessment } | { ok: false; error: string };

/** "Summarise with LinkPeek" on a page (D80): read the article the reader is on, from a copy of its markup. */
export interface OffscreenReadRequest {
  target: typeof OFFSCREEN_TARGET;
  type: 'read-article';
  html: string;
  url: string;
}

export type OffscreenReadResponse = { ok: true; article: PageArticle } | { ok: false; error: string };

export function isOffscreenRequest(msg: unknown): msg is OffscreenRequest {
  return typeof msg === 'object' && msg !== null && (msg as { target?: unknown }).target === OFFSCREEN_TARGET;
}
