# LinkPeek

A Chrome extension that helps you decide whether a link is worth opening.

**Understand the link. Check the risk. Control the experience.**

> Status: early prototype. See "What works today" below. Nothing here is a finished product, and any result marked "Demo data" is a made-up example, not a real assessment.

## What works today

| Part | Status |
|---|---|
| 01 Project setup | Done |
| 02 Inline button and card (demo data) | Done |
| 03 Link detection and modes | Done |
| 04 Fetching and reading articles | Done |
| 05 Summary engine (no AI) | Done. Summaries of 20 words or fewer: the article's own most informative sentence, or Chrome's on-device AI if you switch it on |
| 06 AI summaries | Done. Deployed at `linkpeek-api.vercel.app`, Claude Haiku 5.5 by default. Measured in `docs/eval/part-06.md` |
| 07 Clickbait tick, cross or neutral | Built. Headline checks with one reason each, from the headline alone or with the article. Measured on a labelled set and a held-out set (`docs/eval/part-07.md`); the held-out numbers are small, so read them as a first check, not a guarantee |
| 08 Source card ("About this source") | Built. Publisher, dates, author, article type and links to primary sources, each with where it came from, plus a corrections-page check on request. Measured on the test pages and five real sites (`docs/compat/part-04-live.md`) |
| Summarise with LinkPeek (Story Search) | Built and tested in a real browser against the real backend code, with fixed search results and a scripted AI; not yet run with Claude itself (no keys here). Right-click a link, the page or selected text > "Summarise with LinkPeek": a popup over the page says which summary it is (Link Jist, Full article summary, Partial article summary, Post Jist, Selection Jist), what is established, what needs caution, the headline assessment, the independent coverage, a timeline and how long it took. The link itself is never opened (`docs/story-search.md`, D80; audit: `docs/audit/2026-11-29-audit.md`) |
| 09 onward | Not started |

The build plan is in `build-plan/`. Each file there is one stage.

## Install the extension (unpacked)

You need [Node.js](https://nodejs.org) 22 or newer.

1. Open a terminal in this folder and run:
   ```
   npm install
   npm run build
   ```
   This creates a `dist` folder. That folder is the extension.
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the `dist` folder.
5. Pin LinkPeek from the puzzle-piece menu and click its icon. You should see "Installed".

After changing code, run `npm run build` again and click the reload arrow on LinkPeek's card in `chrome://extensions`.

## Try "Summarise with LinkPeek" (no keys, nothing deployed)

```
npm install
npx playwright install chromium
npm run demo
```

The first two are needed once. `npm run demo` opens a Chromium window with the test version of LinkPeek on four made-up pages: a news front page, an article, a social media post and an article behind a paywall. Right-click and choose **Summarise with LinkPeek** (on a link it may be inside a "LinkPeek (test build)" submenu); the first time, press **Search**. The search results are fixed and the AI is scripted, so it's free and works offline; everything else is LinkPeek's real code. Close the window, or press Ctrl+C, to stop.

## Try it on the test pages

```
node scripts/serve-test-pages.mjs
```

Then open http://127.0.0.1:4173/news-front.html in Chrome, click the LinkPeek toolbar icon and press **Scan this page** (or **Turn on** to have it run there by itself). Small eye icons appear next to the demo headlines. Click one to see the card. The test pages contain no real news, and every result there is tagged "Demo data".

http://127.0.0.1:4173/retrieval.html has one link for each thing that can happen when LinkPeek reads a real page: a full article, a short item, a login wall, a paywall, a robot check, error codes, a slow site, a huge page, PDFs and more. These are read for real, not demo data.

http://127.0.0.1:4173/story.html has links for Story Search. With the test build, its answers come from a stand-in on the test server, never a real search.

http://127.0.0.1:4173/clickbait.html has headlines to check against their articles (Part 07), and http://127.0.0.1:4173/source.html has links to articles with source facts, and "About this source" on each card (Part 08).

To refresh the screenshots in `docs/screenshots/`: `npm run screenshots`.

## Where to change things

The app is small enough to change by hand. Each of these is one place:

| To change | Edit |
|---|---|
| Any sentence the user reads (labels, reasons, notes, definitions) | `src/core/messages.ts` |
| How the card looks (colours, spacing, type) | `src/content/styles.css` (colours are variables in `src/ui/theme.ts`) |
| Layout of the card: what comes first, what is a line, what is a panel | `src/content/card.ts` (`renderCard`) |
| What the card shows for each result, in which states | `src/content/view-model.ts` |
| The headline check's patterns and thresholds | `src/core/clickbait/rules.ts` (wording) and `check.ts` (combining) |
| Which pages count as primary sources, or what counts as sponsored or opinion | `src/core/source/primary.ts` and `article-type.ts` |
| The addresses the corrections check tries | `src/core/source/corrections.ts` (`CORRECTIONS_PATHS`) |
| What Story Search reads from a page, and what it sends | `src/core/story/extract.ts` and `package.ts` |
| Story Search's searches, matching rules and report rules | `server/src/story/queries.ts`, `match.ts`, `report.ts`; claim evidence and dates in `evidence.ts`, which sources may confirm in `sources.ts`, headline accuracy in `headline.ts` |
| Which search provider Story Search uses | `STORY_SEARCH_PROVIDER` on the backend (`server/src/story/providers/`) |

After any change, `npm run build` again, then reload LinkPeek at `chrome://extensions` and try the test pages.

## Commands

| Command | What it does |
|---|---|
| `npm run build` | Build the extension into `dist/` |
| `npm run dev` | Rebuild automatically when files change |
| `npm run typecheck` | Check TypeScript types |
| `npm run lint` | Check code style and banned patterns |
| `npm test` | Unit tests (fast, no browser, no internet) |
| `npm run demo` | Opens Chromium with the test version of LinkPeek on four made-up pages, to try "Summarise with LinkPeek" by hand. Free and offline |
| `node scripts/build-demo.mjs` | Builds the same demo as a web page (`dist-demo/`): LinkPeek's real code running in any browser, with nothing to install (`e2e/demo/`) |
| `npm run test:e2e` | Builds two test versions (`dist-e2e/` loads by itself on the test pages; `dist-e2e-on-demand/` only when asked, like any other site) and runs them in a real Chromium |
| `npm run check` | typecheck + lint + unit tests + build, in one go |
| `npm run eval` | Summarises the 20 articles in `eval/articles/` and writes `docs/eval/part-05.md`. Also checks the headline check on `eval/headlines.json` and `eval/headlines-holdout.json`, writing `docs/eval/part-07.md` |
| `npm run eval:ai` | Same articles plus prompt-injection pages, with Claude through the backend code. **Calls Claude and costs money.** Needs `ANTHROPIC_API_KEY`. Writes `docs/eval/part-06.md` |
| `npm run test:server` | The backend's tests (`server/`); needs `npm install --prefix server` once |
| `npm run test:story-e2e:live`, `npm run test:story-e2e:fulltext` | Story Search with real Claude: on the recorded searches (stage 1), then on real stories with real searches and page text (stage 2). Need the Anthropic key, and for stage 2 the search keys, in a private cloud environment; costs and steps in `docs/story-search.md`, "Running the live AI test" |
| `npm run test:story-e2e` | Story Search end to end, from a link on a page to the card, on recorded real search results and synthetic cases (41 cases: evidence, sources, dates, headline accuracy, fallbacks). Offline and free; also part of `npm test` |
| `npm run test:story-e2e:record` | Records real Exa/Tavily results for real cases that have none yet. **Uses free search credit, once per case** |
| `npm run test:story-e2e:live` | The same cases with the real Claude. **Costs a little** (stops before $0.25). Needs `LINKPEEK_ANTHROPIC_API_KEY` |
| `npm run test:story-e2e:report` | Runs every suite and writes `docs/eval/story-live-e2e.md`. See `docs/story-search.md`, "Testing and evaluation" |
| `npm run test:story-live` | A quick look at the real Exa, Tavily and Claude, without recordings. **Uses free search credit and a little Claude** |
| `node scripts/build.mjs --live && node scripts/live-check.mjs` | Reads a list of real web pages with LinkPeek's own code and writes the results to `docs/compat/part-04-live.md`. Needs the internet; not part of the tests |

The browser tests use the Chromium that comes with Playwright. If it isn't installed on your machine, run `npx playwright install chromium` once. To use a Chromium that's already installed elsewhere instead, set `LINKPEEK_CHROMIUM_PATH` to its executable.

## Project layout

```
src/
  brand.json, brand.ts   name and colours (rename the product here)
  background/            service worker
  content/               runs inside web pages: icon, card
  popup/, options/       the toolbar popup and settings page
  core/                  one folder per job (see src/core/README.md)
  adapters/              platform-specific code (later)
scripts/                 build, icons, local test server
test-pages/              local pages for trying LinkPeek
e2e/                     real-browser tests
docs/                    decisions, permissions, privacy, references
build-plan/              the staged build plan
```

## Configuration

The extension needs none. Story Search calls `https://linkpeek-api.vercel.app/api/story` (set `LINKPEEK_STORY_API_URL` to use another, or empty to build without it); the backend needs a search key for it to work (`docs/story-search.md`). Production builds use LinkPeek's deployed summary backend (`https://linkpeek-api.vercel.app/api/summarise`) for the optional AI summaries; set `LINKPEEK_API_URL` to use another one, or `LINKPEEK_API_URL=` to build without (`server/README.md`). The backend's own settings, including the Anthropic API key, are in `server/.env.example`. The key never goes in the extension.

## Docs

- `docs/decisions.md`: choices made and why
- `docs/permissions.md`: every browser permission in plain English
- `docs/privacy.md`: what data goes where (today: nowhere)
- `docs/references.md`: official docs relied on
- `docs/progress.md`: what each part delivered and what was tested
- `docs/story-search.md`: Story Search, how it works, what it costs and what's verified
