import type { RetrieveRequest } from '../background/retrieve';
/** Messages the popup and service worker send to the content script. */
export type ContentMessage =
  | { type: 'ping' }
  /** One-off scan of the page (Scan mode, or the popup button in any mode). */
  | { type: 'scan' }
  /** Open the card for the link with this URL (right-click > Peek). */
  | { type: 'peek'; url: string }
  /** Open the card for the focused link (keyboard shortcut). */
  | { type: 'peek-focused' }
  /** The site was turned on or off: check again whether to run by itself. */
  | { type: 'refresh' }
  /** A card is about to open in another frame of this tab: close ours. */
  | { type: 'close-card' }
  /** Access to a site was just granted: try the open card's link again. */
  | { type: 'retry' }
  /**
   * Right-click > "Summarise with LinkPeek" on the link with this URL. `selection` only if the user had selected
   * text. `clickedAt`: when they clicked the menu (Date.now() in the service worker), for the timings (D80).
   */
  | { type: 'story'; url: string; selection?: string; clickedAt?: number }
  /** Right-click > "Summarise with LinkPeek" on the page itself (D80). */
  | { type: 'story-page'; clickedAt?: number }
  /** Right-click > "Summarise selected text with LinkPeek" (D80). */
  | { type: 'story-selection'; selection: string; clickedAt?: number };

export interface ContentResponse {
  ok: boolean;
  /** For scan: how many links now have an icon. */
  found?: number;
}

const TYPES = new Set(['ping', 'scan', 'peek', 'peek-focused', 'refresh', 'close-card', 'retry', 'story', 'story-page', 'story-selection']);

export function isContentMessage(msg: unknown): msg is ContentMessage {
  return typeof msg === 'object' && msg !== null && TYPES.has((msg as { type?: unknown }).type as string);
}

/** Messages the content script and LinkPeek's pages send to the service worker. */
export type WorkerMessage =
  | { type: 'site-status' }
  | RetrieveRequest
  /** Open LinkPeek's small window that asks for access to a link's site. */
  | { type: 'open-permission'; url: string }
  /** Sent by that window once access is granted. */
  | { type: 'permission-granted'; tabId: number }
  /** The user asked for the site's corrections page (Part 08). */
  | { type: 'corrections'; url: string }
  /** "Summarise with LinkPeek" on the page (D80): read its article, from a copy of its markup, in the offscreen document. */
  | { type: 'read-page'; html: string };

const WORKER_TYPES = new Set(['site-status', 'retrieve', 'open-permission', 'permission-granted', 'corrections', 'read-page']);

export function isWorkerMessage(msg: unknown): msg is WorkerMessage {
  return typeof msg === 'object' && msg !== null && WORKER_TYPES.has((msg as { type?: unknown }).type as string);
}

export interface SiteStatus {
  /** LinkPeek has access to this site, so Smart mode may run here by itself. */
  allowed: boolean;
}
