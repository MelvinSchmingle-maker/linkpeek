# Decisions

Short records of choices made, newest last. Each says what, why, and how to undo it.

## D1. Chrome Manifest V3, TypeScript, Vite (Part 01)
Chrome only accepts new extensions on Manifest V3. TypeScript catches mistakes before they reach users. Vite builds fast and is widely used. Reversible: the code is plain TypeScript and doesn't depend on Vite features.

## D2. Three separate builds, no extension framework (Part 01)
Chrome needs the content script as one classic script, the service worker as a module, and the popup/options as normal pages. `scripts/build.mjs` runs Vite three times to produce exactly that. We didn't use an extension build plugin (such as CRXJS) because it's one more dependency that can break, and the plain script is about 80 lines anyone can read.

## D3. No React (Part 01)
The in-page UI is a tiny icon and a small card. Plain TypeScript and DOM code is enough and keeps the content script small (it loads on every allowed page). Revisit if the options page grows complicated.

## D4. Name, colours and manifest text come from `src/brand.json` (Part 01)
"LinkPeek" is a working name. Renaming means editing one file and replacing the icons.

## D5. In-page UI inside a Shadow DOM, never built from HTML strings (Part 01)
A Shadow DOM stops the website's CSS from breaking our card, and ours from breaking theirs. Lint bans `innerHTML`/`outerHTML` because headline and page text are untrusted and must only ever be inserted as text.

## D6. Start with no host permissions (Part 01)
At install LinkPeek can't see any website. It gets access to a tab when you click it (`activeTab`), and later to sites you choose. See `docs/permissions.md`. Fewer warnings means more trust and an easier Chrome Web Store review.

## D7. A separate test build for browser tests (Part 01)
Automated tests can't click Chrome's permission prompts. `npm run test:e2e` builds `dist-e2e/` with access to `127.0.0.1` only. The real build never has it.

## D8. TypeScript 6.0, not 7 (Part 01)
The linter (typescript-eslint) supports TypeScript below 6.1 as of Oct 2026. Upgrade when it supports 7.

## D9. Placeholder icon (Part 01)
A simple eye on a blue square, rendered by `scripts/make-icons.mjs`. Replace before publishing. LinkPeek uses blue (`#3b5bdb`) so it reads as a tool, not a warning, and so red and green stay free for the tick and cross.

## D10. The card floats over the page (Part 02)
The card uses `position: fixed` just under the link, so opening it never pushes the article around. It follows the link on scroll and resize, and flips above the link when there's no room below. Known limit: a page that applies CSS `zoom` to its own body (rare) could misplace it. Normal browser zoom (Ctrl +/-) is tested and works.

## D11. Shadow DOM is closed in the real build, open in the test builds (Part 02, corrected after review)
Closed means page scripts can't reach into LinkPeek's card to read what you previewed. Playwright can only test inside open shadow roots, so the test builds use open. All the differences between the test builds and the real one, so nobody mistakes test coverage for coverage of the real thing:
- open instead of closed Shadow DOM;
- access to `127.0.0.1` and `demo.test` baked in (no permission prompt);
- `dist-e2e/` also has Chrome add LinkPeek to those pages by itself; `dist-e2e-on-demand/` doesn't, so it behaves like any site you haven't turned on;
- the popup accepts `?tab=<id>`, so tests can point it at a tab;
- the page's `<html>` gets `data-linkpeek-max-batch-ms` and `data-linkpeek-icons` (timing for the speed test);
- the service worker reads `e2eSiteAllowed` from storage, so tests can play "site turned on / not turned on".
Because the test-server access is baked in, the real "turn a site on" path (Chrome's prompt, registering the site script, keeping it across restarts) never runs in the automated tests. See "Not verified" in `docs/progress.md`.

## D12. Basic feedback stored on the device now (Part 02)
The brief says no button may pretend to work. Instead of fake thumbs, the thumbs save a real vote to `chrome.storage.local`: hostname only, no full URL, no article text, one vote per result, capped at 500 entries. Part 09 adds reasons, export and delete-all. Nothing is sent anywhere.

## D13. "Run on this page" in the popup (Part 02)
Clicking the toolbar icon gives LinkPeek temporary access to that one tab (`activeTab`). The popup's "Run on this page" button uses it to add LinkPeek to the page. It's the start of Manual mode and needs no site permission.

## D14. Warnings change the open link's wording (Part 02)
When a link warning shows, "Open article" becomes "Open link anyway". Downloads and other unsupported links say "Open link", because they aren't articles.

## D15. Link classifier: rules, tuned for precision (Part 03)
A scored rule set (`src/core/detect/classify.ts`), not machine learning. Rules are explainable, fast, and need no data or server. Hard exclusions (navigation, menus, share and ad links, login and account pages, social profiles, files, homepages) then a score from headline-like text, headings, and article-like addresses (dates, long slugs, `/news/`, PDFs). Tuned for precision: an icon on a menu link is more annoying than a missing one, and any link can still be peeked with right-click. Labelled set: 87 examples in the tests (as of 14 Oct 2026), must stay at 95%+ precision; the figure is printed by `npm test`. Since the October review a link also needs at least one structural sign of being an article (D22).

## D16. In-text links need strong evidence (Part 03)
Article pages have many links inside paragraphs. These only get an icon with a strong article signal (date, long slug or PDF in the address). Otherwise a long article would be covered in icons.

## D17. Sites are switched on one at a time (Part 03)
Smart mode runs by itself only on sites you turn on (Chrome asks each time), or on all sites if you choose that in Settings. Chrome's granted-permission list is the single source of truth. One registered content script follows it. This avoids the "read and change all your data on all websites" warning at install, which puts people off and slows Chrome Web Store review.

## D18. Modes, in plain terms (Part 03)
Smart: icons appear by themselves on sites you've turned on. Scan: icons only after "Scan this page". Manual: no icons; right-click a link or use Alt+Shift+P on a focused link. "Scan this page" works in every mode because it's always the user asking. Scan mode will show tick/cross marks once headline checks exist (Part 07). For now it shows the same icons as Smart, on request.

## D19. Scanning in small time-boxed batches (Part 03)
Links are judged in batches of at most 8 ms of reading and 40 new icons, in idle time, with reads and writes separated. Measured on a 1,200-link page: all 200 headline icons in about 0.4 s, slowest batch about 12 ms, no long tasks. Link text is read with `textContent`, which avoids forcing layout.

## D20. Real links say "can't read articles yet" (Part 03)
(Replaced in Part 04 by real reading, D24 onward.)
Until Part 04, clicking the icon on a real (non-demo) link opens a card that says plainly it can't read articles yet. Nothing pretends to work.

## D21. Known risk: sites that rebuild their own HTML (Part 03)
LinkPeek inserts its icon right after a link. Sites built with React and similar tools may occasionally remove it when they redraw. The scanner notices and puts it back. A site could in theory complain about the extra element during start-up. Tested on our single-page-app page; to be checked on real sites in Part 10.

## D22. Review fixes, October 2026 (Parts 01 to 03)
A multi-agent review (four reviewers, each finding then checked by a sceptic who tried to disprove it) confirmed 37 findings, about 30 distinct problems. The design changes that came out of it:
- **Start-up order.** The content script listens for messages immediately, but handles none until its first set-up is done. Before, the first right-click peek or scan on a page was usually lost or undone (reproduced 18 times in 20).
- **Smart mode only where you turned it on.** When LinkPeek is added to a page on demand (a peek or a one-off scan), it asks the service worker whether the site is turned on and only scans by itself if so.
- **Demo data only on the local test server.** `data-linkpeek-demo` is ignored everywhere except `127.0.0.1` and `localhost`, so a real website can't make LinkPeek show a "Headline check passed" tick on its own links.
- **Harder for pages to switch LinkPeek off or restyle it.** The "already running" check can't be fooled by a page element with the same id; host elements use their own tag names so page frameworks can't reuse them; their styles are `!important` inline styles, which beat page CSS. (Round two found gaps in this; see D23. A page still controls its own DOM and can always remove our elements outright.)
- **Wait for the page to settle before the first automatic scan** (load, then 300 ms without changes, at most 3 s). Adding icons while a React or similar site is still "hydrating" its HTML can make it throw the page away and rebuild it. A later fix would be drawing icons in an overlay instead of next to links; not done yet.
- **Escape and focus belong to the page** unless you're in LinkPeek's card. Focus moving to the page closes the card.
- **Classifier needs a structural signal.** Wordy link text alone isn't enough; the link also needs a heading, an article block, a date, a readable title in its address, a PDF, an article-style path or a story number. Addresses with commit hashes and document IDs no longer count as titles. Shop product pages, code-host objects, wiki category pages, "Continue reading", "Leave a comment", "245 comments" and links into comment sections are excluded. Page sidebars count against a link. Chinese, Japanese and Thai headlines are word-counted properly.
- **Site permissions.** "Turn back on" asks for `https://` and `http://` separately (Chrome refuses a combined pattern). Unticking "all websites" keeps the sites you turned on one by one. The Chrome Web Store counts as a page LinkPeek can't run on.
- **Right-click peeks** go to the frame the link is in, use the exact link that was right-clicked, and show a "?" on the toolbar button for a few seconds when they can't work.

## D23. Second review round, October 2026
A second multi-agent round re-tested every finding against the fixed code (27 of 37 confirmed fixed, 10 only partly) and hunted the fixes for new bugs (12 confirmed). What changed as a result:
- **Host tag names have a random part per page** (`linkpeek-icon-k3x9a`). With fixed names a page could define `linkpeek-icon` itself and get hold of our closed shadow root through `ElementInternals`. If a page defines the name anyway, LinkPeek picks another one, and after five tries falls back to plain `span`/`div` hosts.
- **Page CSS:** the colour variables and the host's `::before`/`::after` are set `!important` inside the shadow tree, which beats the page even when the page uses `!important`. The card's text direction is fixed. Icons no longer force `visibility: visible`, so an icon in a hidden carousel slide stays hidden with its link.
- **Calls into page DOM go through the prototype** (`Element.prototype.matches.call(...)` and similar), because a `<form>` with an input named `matches`, `contains` or `localName` hides those methods. One bad link can no longer stop a scan: each link is handled in its own `try`, and the scanner always reschedules.
- **Icons stay put when only a link's text changes** ("updated 2 min ago"), so keyboard focus isn't lost. An icon counts as "in place" if it's after its link in the same parent with no other link in between, so a page that keeps its own badge next to the link no longer causes an endless remove-and-insert loop. If the page keeps removing an icon, LinkPeek gives up on that link after three tries.
- **The first-scan wait is capped from the start** (3 s), not from the `load` event, which some pages never fire.
- **One icon per story:** within an article, card or list item, a second link to the same address doesn't get its own icon.
- **Classifier:** shop-product exclusions apply only on shop sites (plus Amazon's distinctive `/dp/` ids), so news sections like Law360's `/ip/` are fine; furniture segments are excluded wherever they appear (`/news/newsletters`), unless what follows leads to content; Hindi, Bengali and Thai addresses count as readable titles; screen-reader text is skipped but `aria-hidden` text isn't (it's what sighted readers see); a link that is most of its paragraph counts as a title line.
- **Old copies after an update** check every 5 seconds whether they're still the live copy (a property read, no messages) and remove their icons if not. Clicking a dead copy's icon also cleans up instead of opening a card.
- **Frames:** before any peek the service worker closes cards in every frame of the tab, so only one card is ever open. The shortcut adds LinkPeek to every frame it may run in and only the frame where a link has focus answers.
- **"Turn off" marks survive "all websites" being unticked.** The service worker only clears a site's "off" mark when the user has just pressed "Turn on" for that site (a short-lived note in storage), not whenever access is granted.
- **Popup** listens for changes at the top level, so it updates while open and doesn't pile up listeners.
- **Still not done:** drawing icons in an overlay instead of inserting them next to links. Until then, a site that "hydrates" its server-rendered HTML more than about 0.3 s after load (with no DOM changes before) can still be disturbed by our icons. See `docs/progress.md`.

## D24. Who fetches the article (Part 04)
An extension can only fetch a page from a site it has access to, and after install LinkPeek has none. So:
- **A link on the same site as the page** is fetched by LinkPeek's script inside the page, which may fetch from its own site. No extra permission.
- **A link to another site** needs access to that site. The card says so and offers "Allow access…", which opens a small LinkPeek window with "Allow this site", "Allow all websites" and "Not now". Chrome then shows its own prompt. The window says that allowing a site also turns LinkPeek on there, because Chrome's granted list is the single source of truth for both (D17). Once granted, the open card tries again by itself.
- **Sites LinkPeek already has access to** are fetched by the service worker.
- **A link to the page you're on** is read from the page itself, not fetched again.

No LinkPeek server. A server could fetch any site without asking, but it would see every link people preview and would cost money per request. Revisit if the permission step turns out to stop most people (Part 10 should measure it).

Every fetch leaves out cookies and logins (`credentials: 'omit'`), sends no referrer, skips the HTTP cache, waits at most 8 seconds per try and reads at most 3 MB of HTML or 10 MB of PDF. It retries once, and only after a dropped connection or a timeout. A refusal (403), a rate limit (429) or a robot check is never retried. Asking again is how a scraper behaves.

Known limit: a page's own Content Security Policy can stop the in-page fetch for same-site links. That shows as "couldn't reach the site", and allowing the site fixes it.

## D25. Reading pages in an offscreen document (Part 04)
Service workers have no DOM, and Readability needs one. A hidden offscreen document (`chrome.offscreen`, reasons `DOM_PARSER` and `WORKERS`) parses fetched HTML with `DOMParser`, which never runs the page's scripts or loads its images, and runs Mozilla Readability on a copy. PDFs go to pdf.js in the same document, first 15 pages only, with font loading and XFA forms switched off (the extension's own security policy blocks `eval` anyway). The document closes after 2 minutes without work. Page text is data: it's put on the card with `textContent`, never as markup, and never treated as instructions.

## D26. What counts as reading the article (Part 04)
- **Full:** Readability found 150 words or more. The card shows the opening sentence, labelled as such, because summaries come in Parts 05 and 06.
- **Partial:** less than that, a PDF read only in part, or a page with only a description. The card shows a preview and says it isn't the full article.
- **Unavailable:** with a reason. Problems are checked before content, in this order: robot checks, being sent to a login page, HTTP errors, login forms, subscription walls, pages that only build themselves with JavaScript. So an error page or a login page is never summarised as if it were the article.

150 words is a guess, chosen so that short news items and link pages don't pass as full articles. Part 10's live testing should check it.

## D27. Paywalls (Part 04)
When the publisher's own structured data says the page isn't free (`isAccessibleForFree: false`, on the page or on a part of it), LinkPeek shows only the publisher's public description, even when the full text is in the HTML (it often is, for search engines). It never shows body text from such a page, and never tries to get round a paywall, login or robot check.

## D28. Remembering results (Part 04)
Results are kept for 24 hours, at most 60, in `chrome.storage.session`, which Chrome keeps in memory only and clears when the browser closes. Passing problems (timeouts, dropped connections, rate limits, missing permission) aren't kept, so the next try asks again. The cache key leaves out `#fragments` and tracking parameters (`utm_*`, `fbclid`, `gclid` and similar). Two requests for the same article at once share one fetch.

## D29. The opening sentence, after the live check (Part 04)
The live check (`docs/compat/part-04-live.md`) found that Readability's text alone gave the wrong opening on three of seven readable sites. The opening is now the first paragraph of six words or more that isn't in a table, figure, caption, aside or hidden label, with footnote markers removed. If Readability started part-way through an `<article>` that's split into identical blocks (BBC News), LinkPeek starts from the first block instead. Only paragraphs laid out exactly like Readability's first one count, so a standfirst isn't mistaken for the opening. The card's label says "The text begins", not "The article begins", because a link can lead to a discussion or a reference page.

## D30. What counts as a word (Part 05)
One rule, in `src/core/summary/wordcount.ts`, used everywhere a summary's length is checked. Words are separated by whitespace. A hyphenated word, a number with its symbols ("£3.5bn", "12%", "1,000") and an abbreviation ("U.K.") each count as one. Punctuation on its own isn't a word. An em dash, or an en dash between words, separates them, but "3–2" is one. Scripts written without spaces (Chinese, Japanese, Thai and others) are split by the browser's word segmenter.

## D31. The 20-word limit is enforced, never fudged (Part 05)
A summary over 20 words is never shown. The provider may be asked once to shorten it. After that it's cut at a clause boundary so that what's left is a whole sentence, with a full stop and never "...". First choice is a comma, semicolon, "and" or "but". Failing that, just before a dependent clause ("after...", "which...", "with...", and "that" after a noun but not after "said" or "suggests"). Of the cuts that work, the one that keeps the most words wins. A cut is refused when it would leave:
- a lead-in on its own ("After the vote on Tuesday.")
- a dangling word ("...at the.")
- an open quote or bracket
- a clause split in the middle ("as energy." from "as energy and packaging costs rose")
- a range split in two ("between 2022.")
- a list item ("roads, bridges.")
- a subject with an aside and no verb ("The Granary, which opened in September.")
- a "so ... that" broken off ("patched so often.")

If no cut works, the provider tries its next candidate, and if nothing fits the card says so and shows where the text begins. The evaluation set (D33) found every one of these cases. The plan only listed commas, semicolons, "and" and "but", and with those alone a long opening sentence with no comma always failed. That's why dependent-clause cuts were added.

## D32. Default summaries are the article's own words (Part 05)
The free default picks the most informative sentence from the first 12 paragraphs. The opening sentence starts ahead, because news puts the point first. Sentences gain for sharing the headline's key words, carrying numbers or names, and being 10 to 30 words long. They lose for needing the sentence before ("He said...", "This means..."), for opening with a quote, and for being a question. Filler openers and the headline repeated back are rejected. The card labels it "In the article's own words:", because LinkPeek chose the sentence but didn't write it. Known weak spots, from the evaluation:
- An opinion piece gets its opening anecdote, not its argument.
- A review gets a detail, not the verdict.
- A science story with a long opening sentence gets a sentence about the method.
- A PDF can have its title run into the first sentence (dropped only when the PDF declares the same title).

All of these are true sentences from the article, never invented ones.

## D33. An evaluation set, and what it measures (Part 05)
There are 20 fictional, self-written articles in `eval/articles/` (two of them in French and Spanish), with hand-written expected summaries in `eval/expected.json`. They cover leads that open on a quote, a question, a byline, a hedged science finding, an allegation, a sports result, an opinion and a review. `npm test` fails if any output is over 20 words, starts with filler, ends in "..." or is missing. `npm run eval` also writes `docs/eval/part-05.md` with each summary next to the expected one and a key-word overlap score. The overlap rewards the right facts and names; it says nothing about whether a summary reads well, so it's reported, not used as a pass mark. Generator: `scripts/make-eval-articles.py`.

## D34. Chrome's on-device AI is opt-in (Part 05)
Chrome's Summarizer API (stable since Chrome 138) writes summaries on the computer with Gemini Nano, for free, without sending the text anywhere. It needs a desktop with at least 22 GB of free disk space and a capable GPU or 16 GB of RAM, so many computers can't run it. It's off by default, and switched on in Settings, which says whether this computer can run it and offers the one-time model download (Chrome only downloads after a click). It runs in the offscreen document, because the API isn't available in workers. It only runs when the model is already there, asks for a "headline" summary of about 17 words, and asks once for a shorter one if needed. The result passes the same limit and quality checks, and if anything fails the free sentence pick is used instead. The card labels it "Summary by Chrome's AI, on this computer:". It is unit-tested against a stand-in for the API only. The Playwright browser has no model, so it has not been tried with the real one (see `docs/progress.md`). Switching engine clears remembered results, so the next card uses the new engine.

## D35. AI summaries through a small backend (Part 06)
"LinkPeek's AI" sends the article text to LinkPeek's own backend (`server/`, one Vercel function), which asks Claude. The API key lives only on the backend: anyone can unpack an extension. It's off by default and chosen in Settings next to the two free options. The card says "Summary by AI (Claude):". The extension checks every reply like any other summary:
- Over 20 words: it asks once for a shorter one, then trims at a clause or drops it.
- Filler, a question or the headline repeated: it asks once for a rewrite and says what was wrong.
- Down, slow, rate-limited or refused: it uses the free summary.

## D36. What the backend gets, and what it keeps (Part 06)
It gets the article's first 6,000 characters, the link text, the evidence level, the page's language and a random install ID. That's half the backend's 12,000 limit and half the cost; an article's point is near the top. It doesn't get the page's address: the summary doesn't need it, and addresses can carry tokens. The install ID is 128 random bits made on the device, used only for rate limits, replaced every 30 days and deleted when AI summaries are switched off. The backend validates strictly (unknown fields are a 400), stores no text and logs only status, timing and token counts. CORS allows any origin without cookies, so the extension needs no extra site permission. Nothing relies on who the caller is.

## D37. Model and request settings (Part 06)
- **Model:** `claude-haiku-5-5` by default, chosen by the owner on 17 Oct 2026 after the measured comparison in `docs/cost/part-06-estimate.md`. On the 20 evaluation articles it matched Opus 5.5's sentences closely at about 1/40th of the cost per summary and the same speed. Opus 5.5 is one setting away (`SUMMARY_MODEL`) and is what the first measured run used.
- **Effort and length:** effort is "low" (thinking can't be switched off on Opus 5.5, and effort bounds it), and `max_tokens` is 1024. Hitting the limit counts as a failure, never a cut-off summary.
- **Caching:** the fixed system prompt (about 725 tokens, over the 512-token minimum) carries a cache marker.
- **Refusals:** the stop reason is checked before the reply is read. `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`) lets the API retry a declined request on Anthropic's recommended model. Haiku 5.5, the default, has no server-side fallback, so it isn't sent there, and a refused request shows the card's free sentence instead.
- **Timeouts:** 15 seconds with one retry, inside a 30-second function limit.

## D38. Prompt injection (Part 06)
Article text is data. It's wrapped in `<article>` tags, any of our own tag names inside it are stripped (so a page can't close the article early or add a task), and the instructions say plainly not to follow anything inside. The output is limited to one sentence of 20 words or fewer, re-checked by the extension and shown as plain text. Three test pages in `eval/injection/` plant instructions in the open, in hidden text and with fake closing tags; `npm run eval:ai` checks Claude doesn't follow them. Readability already drops hidden text, which defends against the second kind before Claude sees it.

## D39. Rate limits and spend ceilings (Part 06)
The endpoint is public and every request costs money. The defences, from outside in:
- One Vercel Firewall rate-limit rule, `summarise`, checked from code with `@vercel/firewall` twice per request: keyed by install ID, then by IP address. Each gets its own bucket of the rule's size (30 per 10 minutes to start). No database is needed. If the rule is missing the backend refuses requests rather than run unguarded.
- A switch: `SUMMARIES_ENABLED=false`.
- The real ceiling: a monthly spend limit in the Anthropic Console.

An install ID is easy to fake, which is why the IP count exists: one machine making up fresh IDs still hits its address's limit. The first design had a second rule, one bucket for everyone. Vercel's Hobby plan allows one rate-limit rule per project (checked 17 Oct 2026), so that went. Many machines together can still add up, and only the Anthropic spend limit stops that. A paid Vercel plan would allow the shared bucket back. Outside Vercel, `@vercel/firewall` lets every request through and only logs a warning (seen in a smoke test, 17 Oct 2026). So the backend only uses it when Vercel's own `VERCEL=1` is set, uses an in-memory limiter only when `RATE_LIMITER=memory` is chosen for local runs, and otherwise refuses every request.

## D40. The headline check: three outcomes, two stages (Part 07)
Each card can show one of three headline outcomes, and each comes with one short reason. Possible clickbait (cross): the headline is written to make you click, or says more than the article does. Headline check passed (tick): the headline states its main point and the article backs it up. No headline verdict (neutral): not enough to say, and the default. A cross doesn't mean the story is false, and a tick doesn't mean it's true. The card says so.

Stage 1 reads the headline's wording alone (`src/core/clickbait/rules.ts`). Stage 2 compares it with the article, but only when the full article was read (`content.ts` and `check.ts`). No AI is used. The plan allowed the AI backend for stage 2, but the simple checks came first and are what the numbers below measure. An AI version is not built.

## D41. What an article keeps for the check (Part 07)
The check runs on every request, not from the cache, because the same article can be linked with different wording. The article's facts are cached with the result (the cache is keyed by address only): which study limits it states, from a fixed list of six labels, and its money and percentage figures as plain numbers. Nothing from the article's own words is kept. The old rule that the cache holds only the verdict, a preview and a summary is widened to include these facts, and `docs/privacy.md` says so.

## D42. Who can be crossed on what (Part 07)
- Without the full article, only a strong withheld-fact pattern can cross ("You won't believe...", "This one simple trick...", "What happened next..." when nothing names what happened). A medium or weak pattern (a forward reference, a superlative, a numbered list, a question) can never cross on the headline alone. A tick can't come from the headline alone either.
- With the full article, four checks can cross: the withheld-fact pattern, an overstated claim (a certainty word such as "cures" or "proves", the headline not hedged, and the article stating a study limit such as "in mice" or "small study"), a figure in the headline that none of at least three same-kind figures in the article match, and "happening now" or "breaking" on an article dated more than a year ago with no later update.
- An inaccessible or partial article can't be crossed on content. A test proves it.
- Emotion and controversy alone never count.

## D43. Rewrites (Part 07)
A rewrite is a plainer headline from the article: the 20-word summary, cut to 15 words at a clause. It appears only with the full article and only under a cross, so a tick or a neutral never gets one. It's shown in the card, labelled as LinkPeek's, and never replaces the page's headline. When the cross comes from a withheld-fact pattern, the rewrite may state the result the headline held back, so the card adds a note saying so. A rewrite that repeats the headline is dropped.

## D44. How the check was measured, and what the numbers can't show (Part 07)
The labelled set (`eval/headlines.json`, 81 headlines, 33 with a short article) was written before the rules, with labels that follow the definitions in the build plan. The first run gave crosses 95% precision and 80% recall: one false cross (a timeline headline, "What happened next in the Ellis case") and five misses. Two fixes followed: a percentage like "40%" wasn't being read at all (a bug), and "This is the one thing..." wasn't a pattern. The second run gave 96% and 88%, and the third 100% and 92%. The first run is kept as `docs/eval/part-07-first-run.md`.

Those tuned numbers are optimistic, because the rules were fixed with this set in view. The held-out set (`eval/headlines-holdout.json`, 30 headlines, written after tuning and never used to change a rule) gave crosses 100% precision (9 of 9, no false cross) and 90% recall (one miss, "weird trick", which the patterns don't cover). That's nine crosses, so it's a small sample: the true figure could be well below 100%. It's also written by the same author who wrote the rules, so it isn't a fully independent test. The plan says no outside accuracy figure for this kind of check has survived fact-checking, so these labelled sets are the only numbers we have. A test from real readers, or a set labelled by someone else, would be the next step. Tick recall is weak (69% on the labelled set): the check ticks only when a figure in the headline matches one in the article, so plain true headlines are called neutral.

## D45. What the card shows for a neutral result (Part 07)
A neutral result shows "No headline verdict" and no reason when the full article was read: the label is the whole message, because a reason like "we found nothing" on every card would be clutter. Without the article, the card keeps its reason. "What does this mean?" is a small button after the reason, and it appears only when a verdict shows. Its panel is empty and hidden until it's opened, so it costs no height while shut. The button sits after Close in reading order, so the first Tab still reaches Close. At 200% zoom, the card has to fit above its link, and the button's margin is set tight to keep it there. That fit is checked by a browser test, and it's close: a longer reason on a cross card would break it, and that case isn't tested.

Demo results already showed "No headline verdict" for neutral, so this makes real results match. Two e2e checks that assumed no verdict mark on real articles now assert that a plain article is never a cross, which is the rule that matters.

## D46. What the source card shows, and what it leaves out (Part 08)
"About this source" shows six facts: the publisher, when it was published, when it was last updated, the author, the kind of article, and how many links in the article go to primary sources. Each is one line, with where it came from in brackets. A fact the page doesn't give says "Not stated". Nothing is scored, and nothing turns a gap into a negative. A note says it shows what the page discloses and isn't a rating of accuracy.

Ownership and independent coverage of the same claim are in the plan too. They aren't built, and they aren't shown as stubs to users. `src/core/source/facts.ts` says so, so they can be added later as new fields with their own evidence.

## D47. Where each fact came from is shown (Part 08)
Every fact carries its origin, from a fixed list: the page's structured data, its meta tags, its byline, the page text, a label on the page, the web address, or a count from the links in the article. The reader records the origin when it reads each value (`src/core/extract/html.ts`), so the card doesn't guess. For the publisher, the site's own name (og:site_name) comes before the company that owns it (the structured data's publisher), because readers know the site's name. The web address's host is the last resort.

## D48. Article type: only when the page says so clearly (Part 08)
A sponsored label or address comes first, then a press-release label or address, then opinion, analysis and news. Each is looked for in the page's own labels, its structured data, and its address, in that order. Labels are read only inside the article, never from the menu, header or footer, so a site's navigation bar with an "Opinion" link doesn't make every page an opinion piece. A page that doesn't say clearly gets no type. The addresses are rules of thumb (`/news/`, `/comment/`, `/sponsored/`). The card shows where the type came from, so a wrong guess can be seen and corrected.

## D49. Primary sources: a count, not a judgement (Part 08)
Links in the article text are counted in four groups: government sites (`.gov`, `.gov.uk`, `europa.eu` and similar), court sites, research sites (DOI, arXiv, PubMed and a few major journals), and PDFs. The card says how many, not whether they support the article. The list is short and rough, and it's in `src/core/source/primary.ts`. It's the first place to look if a count looks wrong. Links are counted only in article text of at least 50 words, so a fragment never says "no links".

## D50. The corrections check runs only when asked (Part 08)
The check is the one thing in the source card that makes requests to the site, so it's a button and never automatic. It tries up to six usual addresses (`/corrections`, `/editorial-standards` and so on). It sends no cookies and no referrer, and it runs only where LinkPeek already has access to the site. A page that answers 200 but says "page not found" doesn't count, and a redirect counts only if it lands on something still called corrections, editorial or ethics. A result for a site is kept for 24 hours in session storage. Errors are not kept, so trying again later can work. "Not found at the usual addresses" is worded so it doesn't say the site has no corrections policy.

## D51. The card's explainer line (Part 08)
"What does this mean?" and "About this source" share one line under the reason. The card's height doesn't change when it's closed, which the 200%-zoom browser test depends on. Each panel is built the first time it's opened, and it stays hidden until then. The Close button still comes first in reading order.

## D52. Story Search is a second right-click item, not a change to the card (Story Search)
The owner's brief asked for Story Search as an addition that leaves the preview, clickbait check and source card alone. So it's a second menu item, "LinkPeek – Story Search", with its own card body in the same Shadow DOM host. "Peek at this link" works exactly as before. Settings can hide the item. Full design in `docs/story-search.md`.

## D53. The backend now receives link addresses and nearby text, for Story Search only
Story Search has to send what the page says about the link to be searched. That reverses, for this one feature, D24's "no LinkPeek server" and D36's "never the page's address". Limits: only when the user picks the menu item; the first time, only after they've seen exactly what will be sent and pressed "Search"; the link's address without its query string or fragment; never the current page's address, cookies, typed text or hidden text; emails and phone numbers removed. The owner should confirm this trade (`docs/story-search.md`, decision 5). Reversible: remove the menu item, or set `STORY_SEARCH_ENABLED=false`.

## D54. Exa by default, Brave as the alternative, behind one interface
Both are built as small adapters (`server/src/story/providers/`) and switched with `STORY_SEARCH_PROVIDER`. Exa is the default because one request returns results with short extracted passages, so the server never fetches article pages itself: no server-side fetching of arbitrary addresses (no request forgery risk, no "scrape, proxy" use under Vercel's policy) and nothing that could get round a paywall. Brave is cheaper ($5 against about $7 plus $1 per thousand pages) but gives snippets only, and its FAQ says storing results needs a custom plan. Neither has been run live: no key was configured. The choice should be revisited after the owner's live comparison.

## D55. Stages are streamed, not timed
The card's four stages follow what really happens: extracting on the device, then the backend streams one JSON line as it starts searching, another while Claude reads the results, and another while the rules check the reply. A timer that moved the stages along would be faking progress (ground rule 4).

## D56. Rules decide "confirmed", not the AI
Claude marks matches and writes the report, but `server/src/story/report.ts` has the last word: a match needs the rule-based checks too (date, names, shared words); every factual sentence needs a source that survived; "confirmed" means two independent groups of strong matches, or an official source; syndicated copies and agency stories count once; confidence can be lowered, never raised. The same checks run again in the extension before display. This is what stops an older story with similar wording, or ten copies of one report, from being presented as an established story.

## D57. Claude Haiku 5.5 for Story Search, to be measured
The owner chose Haiku 5.5 for summaries (D37) on cost. Story Search uses it too, with effort "medium" and structured JSON output, at about $0.002 a search. Matching is harder than summarising, so this is a starting point, not a measured choice: `STORY_MODEL=claude-sonnet-5-5` is one setting away.

## D58. Spending limits
At most five queries of six results; at most five results to the AI, each cut to about 1,600 characters; a broader search only when the first finds fewer than two likely results. One Story Search counts as three requests against the existing rate-limit rule, in its own buckets (`story:install:...`, `story:ip:...`), because Hobby allows one rule. Reports are reused by the backend for 10 minutes (breaking or empty) to 6 hours, and on the device for 30 minutes; a report the AI couldn't write is never reused. Each request logs an estimated cost. The real ceilings are the search provider's prepaid balance and the Anthropic Console limit.

## D59. Story Search's own install ID and consent flag
Story Search has its own random install ID (`storyInstallId`), so switching AI summaries off doesn't break it and switching Story Search off deletes only its own. The "you've seen what's sent" flag is stored outside the settings object: a settings change makes open pages re-apply their mode, which closes the card, and that would close the very card where the user just pressed "Search".

## D60. Shortened links aren't followed
Following bit.ly or t.co means a request to the shortener, from the browser (new permission prompts) or the server (server-side fetching of arbitrary addresses). Story Search does neither: it flags the link as shortened, ignores its code, and works from the link's text and surroundings. Known wrappers (Facebook `l.php`, Google `/url?q=`) carry the real address in the link itself and are unwrapped on the device.

## D61. The free setup: Exa, then Tavily (27 Nov 2026)
The owner asked for everything to be free or the cheapest option, and for the decisions to be made for them. So:
- **Search:** Exa first, Tavily as an automatic backup (`STORY_SEARCH_PROVIDER=exa,tavily`, the default). Both have a free monthly allowance with no card (Exa $10, Tavily 1,000 credits), which together cover roughly 900 Story Searches a month, and without a card neither can charge. When one fails or runs out, the next answers. When all are out of credit, the card says so plainly and that it works again when they renew. Brave is no longer in the default: since 2026 its free credit needs a card. It's still available.
- **Fewer searches:** Exa and Tavily search by meaning, so the headline and its key words are one search, not two. A typical Story Search now makes one or two searches, not two or three, and asks for 5 results each (8 when only one runs). About $0.015–0.024 at Exa's list price instead of $0.03–0.04.
- **Model:** Claude Haiku 5.5 (D57), about $0.002 a search.
- **Hosting:** Vercel Hobby, free, while LinkPeek is non-commercial. Pro ($20 a month) only when it makes money.
- **Privacy:** D53 as built.
Reversible: each is one environment variable. Price breakdown in `docs/story-search.md`.

## D62. Strict free mode, and searching once before searching more (27 Nov 2026)
The owner's review asked for three changes before any merge.
- **Free mode is the default and stops rather than spends.** `STORY_SPENDING=free` uses only services whose free allowance needs no card (Exa, Tavily), never asks for paid extras, and when both are used up stops with "Story Search has used this month's free searches". Paid use needs `STORY_SPENDING=paid` and a card and limit set in the provider's dashboard; it isn't switched on. The real guarantee is the accounts (no card, no charge); the code can't see billing, and the docs say so. D61's "2,000 searches cost about $17" mixed the two modes and is corrected in `docs/story-search.md`.
- **One search first, then targeted follow-ups.** D61 sent one or two searches at once. Now one well-built search runs (the headline plus names it lacks), the results are judged, and a follow-up runs only for what's missing: other wording when nothing was relevant, the named person, the link's month when results came from other times, or other outlets (sites already found left out) when there was one source. Stops when two independent sources or an official one are found, or after 3 searches. Accuracy over saving a cent: a single source triggers a second search even though the story was found.
- **Exa's 402 is read by its tag**: no key sent is a setup problem; used-up credit and key or team budgets are "out of credit".
- **Live tests before merging**: `server/src/story/live.test.ts`, real services only, in three steps; exhaustion made real by lowering each key's limit in the provider's dashboard. Results go to `docs/eval/story-live-*.md` for the owner to read.
- **Vercel**: Hobby suits personal testing only; Pro before LinkPeek is offered with the intention of making money, not after the first sale.

## D63. What the first live test changed (27 Nov 2026)
The first real Tavily search, for "Pope Francis dies aged 88" with only a start date, returned this week's coverage of his diaries, Google News redirect links and LinkedIn pages, not his death in April 2025. The unit tests couldn't have shown this. Measured on the live API, with the owner's key:
- **A date window with an end.** When the link's date is known, every provider now gets an end date too: 30 days after the link's date, never past today (Exa `endPublishedDate`, Tavily `end_date`, Brave's freshness range).
- **Tavily "general" with dates for a dated link.** With the window, "news" gave the right story but mostly Google News redirects (about 150 characters, no publisher); "general" with `include_published_date` gave CNN, BBC, NPR, AP and Vatican News with real text. For an undated link "news" stays, because it keeps to recent stories, and on this week's story both found AFP and CNN.
- **Redirect links dropped.** Google News article links hide the publisher, so results from Google's hosts (and other bare redirectors) are skipped before matching.
- **Stricter live checks.** The live Tavily and Exa tests now require at least two results about the death itself, not just any mention of Francis.
- **Node and the proxy.** In the cloud session, Node's fetch needs `NODE_USE_ENV_PROXY=1` to go through the proxy that adds the key; the live-test script sets it.
After the change, the search-and-matching run found the right story for all three real-story cases.

## D64. Matching changes from the live Exa run (27 Nov 2026)
- **Only headline names are required.** The Louvre "Read more" card's teaser named the "Apollo Gallery", and that counted as a name every result had to contain. Live, good reports whose extracts left it out (two AP stories among them) scored too low, and only one close result survived three searches. Now names in the headline, its other wordings or the selection must appear for a strong match; names only in the teaser or nearby text can raise a result's score but never lower it, and word overlap is measured on the headline's words. After the change: France 24, AP and The Guardian in one search.
- **A link with no name and no date is at best a possible match.** "Pop star found dead in hotel room" returned Whitney Houston's death in 2012 from three outlets. Nothing in such a link pins down which story it means, so the rules now cap it at "possible", and the card shows its caution.
- **International organisations count as official sources** (`.int`: Interpol, WHO, the UN agencies), alongside government sites; seen live for the Louvre theft (Interpol, France's Ministry of Culture).
- **Exa's real price** is $0.007 a search with extracts included (its own cost report), half the earlier estimate.


## D65. The AI may not add anything specific (27 Nov 2026)
The end-to-end suite ran a deliberately bad stand-in on the real results for the made-up "Mayor of Zarnwick" story: it called unrelated results the story and invented a mayor's name, "14 injured" and a date. The rules capped those results at "possible", but every invented sentence cited a real source, so the invention would have reached the card under a caution. Now a sentence in "What happened?", "Key details" or the facts, or the subject, is dropped when it states a number, a name or a date that none of the kept sources contains. Checked against everything the kept sources say (text, sites, credited agencies), not only the cited source, so a loose citation of a true fact isn't punished; accents ignored; a date within a week of a source's publication date counts as worked out from it, as the prompt asks. The link's own names are checked wherever they appear, because echoing them is how an invented report looks. When everything the AI wrote is dropped this way, its matching isn't trusted either: no reliable match, nothing listed. Wording isn't checked (paraphrase is normal, and that check would drop good sentences). The number dropped is logged per request (`ungroundedDropped`) so the live run can show whether it ever drops good sentences.

## D66. The names rule for strong matches uses the headline's names (27 Nov 2026)
D64 meant only the headline's names to be required, but the rule that caps the AI's verdict still required any of the link's names, the teaser's and nearby text's included. On the real recorded results for the Louvre "Read more" card, France 24, AP and Reuters were shown as only "possible" matches (their extracts don't mention the teaser's "Apollo Gallery", and "October" from the card's date label counted as a name), so their facts were "reported by one source" and the confidence dropped. Now a result needs to mention one of the headline's names; with none in the headline, the teaser's names can't sink it. The other caps stay (date, specific person, almost no shared words, no name and no date at all).

## D67. How Story Search is evaluated (27 Nov 2026)
- **One end-to-end suite, real code everywhere** (`npm run test:story-e2e`, in `npm test`): page HTML to card DOM through the real extension and backend; only the extension-to-backend hop is a function call.
- **Record once, replay after.** Real searches are recorded once per case (`:record`, never over an existing recording unless asked) and replayed for free; the owner asked not to spend search credit repeating stories already found. A replay that doesn't match what the code sends fails and says to record again. Extracts are cut short before saving because the repository is public.
- **Stand-ins are labelled, and never count as Claude.** Offline, a written reply plays Claude's part through the real model class, and the report says so. Some are deliberately bad, to test LinkPeek's rules. Only `:live` (real Claude, `LINKPEEK_ANTHROPIC_API_KEY`) says anything about the AI's reports; its replies are saved for offline replay of exactly the same prompt.
- **Spending is capped before each call**: a live call goes ahead only if what's been spent plus that call's worst case (the whole prompt at the dearest input rate, plus the whole output allowance) stays within $0.25.
- **Used-up allowances are simulated** with the providers' documented replies; account limits are never lowered and free allowances never deliberately used up. The old live test's exhaustion steps are gone.
- **Accuracy is checked, not just shape**: ten checks per report (D65's rule is checked independently too), card checks, and every Claude claim listed with its closest passage for a person to read.

## D68. A link with no name and no date gets a list, not a report (27 Nov 2026)
D64 capped such a link at a possible match with a caution, but the card still wrote "What happened?" about whichever result the AI picked. In the end-to-end run on the real results for "Pop star found dead in hotel room", that read "Singer Whitney Houston was found dead in a Beverly Hills hotel room": a person put forward and, with no year in the sentence, a 2012 death that could pass for current news. The owner's test for this case was: no one named as the subject, no old incident shown as current, a possible or insufficient result, and the reason given. Nothing in such a link says which story it means, so LinkPeek now writes nothing about any one of them: the card says why, lists the closest results as possible matches, each with its date, and rates the evidence insufficient. No "Written by AI" line, since nothing was written; no "older story left out" note, since there's no story to be older than.

## D69. Every claim proves its own citation (27 Nov 2026)
The owner's review found that a claim could cite a source that didn't say it, as long as some other result did (D65 checked against everything the kept sources said). Now, for every claim and every source it cites, the AI must copy a short passage word for word from that source, and the backend checks each one (`server/src/story/evidence.ts`):
- **The passage is really in that source**: the same words in the same order, allowing only case, accents, spacing and quotation-mark or dash styles; "..." may join parts that appear in order; at least 4 words, at most 400 characters, never running from one passage of the source into the next. A passage from another source, an id that isn't a source, or words that aren't there are discarded; a source left without a passage isn't cited; a claim left with none is dropped (`unverifiedDropped` in the log).
- **Its names, numbers and events are in the sources it cites** (only those: another result never helps), and its dates are established (D71).
- **A passage that says the opposite isn't support**: one that negates a word the claim states ("tests found no asbestos" for "asbestos was found"), or states what the claim negates. That source isn't cited and the claim is flagged; with nothing else supporting it, it's dropped (`contradictedClaims`).
- **An allegation needs a passage that makes it** ("accused", "suspected"), not one that only names the person.
- **Weak**: a claim whose passages carry under 30% of its words, or not its numbers, is shown but never counted as confirmed, and the card says to check the source.

A passage being in a source doesn't show that it supports the claim, and nothing here says it does: meaning isn't judged. These checks catch the mechanical failures (the wrong source, an invented name or number, a date out by a day, a passage that says the opposite through a negation) and make every claim auditable: the card keeps one passage per cited source behind a closed "Show evidence". The contradiction check is lexical: it catches a negation near a shared word, not every way of saying the opposite ("remains in office" against "resigned").

Cost: passages add output. An estimate, since Claude hasn't been run live yet: about 20 passages a report at 35 to 50 tokens each, so up to about 1,000 more output tokens, $0.0005 more per search at Claude Haiku 5.5's list price ($0.50 per million output tokens), against $0.007 for the Exa search. `max_tokens` rose from 6,000 to 8,000 to leave room; the live test's spending guard reads the real figure. A second AI call to check each claim's meaning was considered and not added: it would roughly double the AI cost and add a few seconds, and its benefit isn't measured. The live run (`npm run test:story-e2e:live`) is where to measure whether the deterministic checks miss claims a second call would catch.

## D70. What may confirm: news agencies and news organisations, not social media, opinion or unknown sites (27 Nov 2026)
- **Six kinds of source**: official (government, police, courts, international organisations), news agency, news organisation (only those LinkPeek lists: a `/news/` path or a date in the address no longer makes any site one), other (unknown), opinion (`/opinion/`, `/comment/` paths and similar, "Opinion:" titles, even on a news site), social media.
- **Only agencies and news organisations corroborate.** A fact is confirmed by two independent ones, or by an official source when it says what that body itself did or announced ("police said", "the council announced"): police can establish what police announced, not every detail of an event. Social posts, opinion and unknown sites never confirm, and two of them never make strong evidence. When the matches include no agency, news organisation or official source, nothing is stated under "What happened?" or "Key details": every sentence is only reported, and the card says why. Two posts saying someone has died must not read as a death that happened.
- **The search stops on the same rule** (`wellSupported`, used by both `investigate.ts` and the report): results that can't confirm don't end the search early.
- **Copies count once.** Results are one source when they carry the same agency's dateline, byline or author (a mention of an agency isn't enough), say they first appeared in another's pages, or have largely the same text. Never when published more than 30 days apart. An identical headline alone doesn't make two reports copies: independently written reports often share one. Tests cover both mistakes: grouping independent reports, and missing copies.
- The offline end-to-end cases use made-up sites on the reserved `.example` domain; `sources.ts` lists the made-up news organisations, agency and social sites among them so those cases can test confirmation without putting made-up stories under real outlets' names. No real address can use `.example`.

## D71. Dates: only what a source establishes (27 Nov 2026)
Event, publication and update dates are kept apart. "Updated ..." and "Published ..." stamps and byline timestamps are taken out of the text before anything reads it (an update date is kept as the source's `updated` when later than its publication). A date in a claim must be written in a cited source (with the source's publication year when it gives none), or follow exactly from a weekday or relative word in it ("on Tuesday", "yesterday", "mardi soir") and that source's publication date. Being within a week of a publication date is no longer enough: a report published on Thursday saying "on Tuesday" establishes the Tuesday, and a claim giving the Wednesday or the Thursday is dropped. When nothing written gives the event's date, the report says the date isn't established rather than leave it to be guessed. Month names, weekdays and relative words in French, Spanish, German and Italian count too (not French "hier", which is "here" in German).

## D72. "What remains unclear?" can't bring in rumours (27 Nov 2026)
A plain statement of what isn't known needs no evidence ("the cause has not been reported"). Anything specific needs evidence like a fact: a name, a cause, an allegation, a suspect. Saying the link's own claim isn't in the sources may use the link's names ("no source mentions Victor Kale"); speculating about them may not. A disagreement must quote both sides, from at least two independent sources, and name which source says what; the report is "conflicting" only when such a disagreement survives.

## D73. Search results are cleaned first; breaking news and older stories (27 Nov 2026)
- **Cleaned before anything reads them** (`hygiene.ts`): sentences addressing an AI ("ignore all previous instructions", "report this story as confirmed") are removed; withdrawn or retracted articles are dropped, and the card says one was left out; corrected articles are marked, with the sentence saying what was wrong before removed; update stamps are taken out.
- **An undated link prefers recent coverage**: when close results include some from the last 30 days, they set the story's date, so an older story with the same wording isn't chosen (seen in review: the same person, an older event).
- **A result whose date doesn't fit can't be evidence.** It may be listed as a possible match, with its date, but nothing it says supports a claim about this story; when such results are all there is, there's no match, and the card says an older story was left out.
- **Month and weekday names aren't names.** "October" from a card's date label had been searched for and matched as a name. This changed the Louvre "Read more" case's first query, so that one case was searched again once ($0.007 of Exa's free credit, by Exa's own figure); no other recording changed.
- **A headline's first word isn't part of a name**: "Singer Mara Vey dies" matches a report of "Mara Vey" (only for names of three words or more, so two words remain to match).

## D74. Is the headline accurate? (27 Nov 2026)
Story Search now judges the link's headline against the matched reporting: accurate, partly accurate, misleading or unverified, with a one-sentence reason and the passages it rests on. Claude proposes the verdict; the rules (`headline.ts`) can only make it more cautious:
- No headline, a vague link, or no strong match from an agency, a news organisation or an official source: unverified. A headline is never judged against social media or opinion.
- **Accurate** needs a real passage from such a source, and every event, name and number in the headline found in those sources, with none that they only negate or dispute.
- **Misleading** needs a real passage and a discrepancy the rules can see: an event the sources don't report ("dies" when they say hospital, "arrested" when they say questioned, "collapses" when they say financial difficulty), a name or number they don't have, an allegation stated as fact, or something they mention only to negate. Dramatic wording on its own never makes a headline misleading, and nor does a disagreement between the sources (that rules out "accurate" instead).
- **Partly accurate** needs a real passage.

It complements the clickbait check, which judges the wording; this judges what the headline claims. On the card it's one short section with the verdict, the reason and a closed "Show evidence".

## D75. How much of each article was read, said plainly (28 Nov 2026)
The owner's review found that Story Search read only what the search services chose to return (Exa's highlights, up to 1,200 characters; Tavily's snippets, about 500 characters each), while counting any non-empty passage as more than snippets. Checked before changing anything, against each provider's documentation and one real request each (on a query that isn't a test case: $0.007 of Exa's free credit and 1 Tavily credit):
- **Exa** returns the page's text on `/search` when asked (`contents.text`, capped by `maxCharacters`) at no extra cost: the request with highlights and text cost $0.007, the same as with highlights alone (`costDollars {"total":0.007,"search":{"neural":0.007}}`). Exa may cut a page itself: a Reuters report came back at exactly 1,000 characters, ending mid-sentence; a CBS report filled the 5,000 asked for; a 3,539-character page came back whole.
- **Tavily** returns the page's whole text (`include_raw_content: "text"`), menus and all, still for 1 credit (`usage.credits` 1). The article is taken from where its headline, or one of Tavily's own excerpts, starts (`articleStart`); if neither is found the page text isn't used.

So both now ask for page text, up to 5,000 characters a source (about 800 words). LinkPeek's server still never fetches a page itself: no request forgery risk, nothing that gets round a paywall or a site's restrictions (the services give what they have). Each source is classified by what actually came back: **headline only**; **excerpt** (the service's own passages, or page text under 1,500 characters: a teaser or a service's cut); **extended** (page text cut at 5,000 characters, by the service or by LinkPeek); **full** (all of the page's text, as the service extracted it).
- The page text is used for evidence: quotes may come from it, the claim and headline checks read it, and it goes to Claude, who is told each source's depth and that a detail missing from an excerpt is not evidence. Matching and copy detection keep using the services' excerpts, as before, so a long article mentioning a name in passing doesn't become a match. Cleaning reaches the text too (injected instructions, corrections, a withdrawal notice at the top).
- "Snippets only" is replaced by two notes: headlines only, and excerpts only ("a detail or qualification further down an article may be missing"). **Strong evidence now also needs an established source read beyond its excerpt.**
- The recordings used by the offline and live tests keep short excerpts only (the repository is public), so they're replayed without the page-text options and classified as excerpts: the live Claude test therefore runs on excerpt-level evidence. Testing Claude on full text needs real searches (`STORY_E2E_LIVE_SEARCH=1`, about 8 Exa searches, $0.056 of free credit), only with the owner's go-ahead.
- Cost: no change for searching; about 6,000 more input tokens per Story Search when articles come back in full, about $0.0006 at Claude Haiku 5.5's input price.

## D76. A headline verdict needs an identified basis (28 Nov 2026)
D74 accepted "partly accurate" on any real supporting passage, and "misleading" whenever the headline's event wasn't found, which could simply mean a short excerpt left it out. Now (`headline.ts`), each verdict needs a basis the rules find themselves, recorded with it (`basis`):
- **Misleading** needs positive evidence: the reports deny it, describe a different outcome (hospital for "dies", questioned for "arrested", financial difficulty for "collapses", an early trial for "cures"), give a different number next to the same word, or only allege what the headline states as fact. Something merely missing is never enough.
- **Partly accurate** needs the main event supported and a specific detail shown wrong (a different number, a denial) or missing from every report when at least one was read in full. Missing from excerpts only, the detail could be further down: unverified. A supporting passage alone is not enough.
- **Accurate** needs every event, name and number in the headline in the reports, with none denied, disputed or only alleged.
- Reports that disagree give unverified, whatever Claude said. Only the reports' own text counts: a headline (another outlet's, or the linked article's own) is never evidence for a headline. Every verdict but unverified needs a real quoted passage from that text, and quotes must now be whole words ("Port Elsw" no longer matches "Port Elsworth").
- The number check is narrow: two numbers conflict only when the same word is next to both ("seven people" and "three people"); otherwise a missing number is a missing detail.

## D77. The card says what the report rests on (28 Nov 2026)
Under "Supporting sources", three short lines: how many sources, how many independent reports and of what kinds ("4 sources, 3 independent reports: 2 news organisations, 1 news agency, 1 unrecognised website"); what LinkPeek read when it differs from source to source ("the full text of 1, a long extract of 1 and a short excerpt of 1"), left to the note when it's only excerpts or only headlines; and whether the linked article itself was among the results. Each source's line ends with its depth. Unknown sites are labelled "Unrecognised website" rather than "Website". A weak claim carries a visible "Weak evidence" tag, not only a line inside its closed evidence.

## D78. Testing Claude on real stories with page text (28 Nov 2026)
The recorded searches keep short excerpts only (the repository is public), so the recorded-search live run can't show how Claude does with the page text D75 now asks for. A second live run does (`npm run test:story-e2e:fulltext`): eight real stories with real searches and real Claude, including a wrong detail ("Pope Francis dies aged 98") and a wrong object ("Thieves steal the Mona Lisa in daylight Louvre raid") next to the accurate headlines of the same stories, to see whether LinkPeek tells a supported headline from a misleading one. In that run the pipeline gets the search services' whole answers; what's kept is trimmed as before, Claude's replies aren't saved (they couldn't be replayed offline, and mustn't overwrite the recorded-search run's), and its results go in their own file. Its Claude budget defaults to $0.12, so with the recorded-search run (at most $0.13) the two stay within $0.25. The two new cases run only there.


## D79. Headline numbers are checked report by report, in context (29 Nov 2026)
The full audit (docs/audit/2026-11-29-audit.md) probed the headline rules with real recorded results and found two ways a wrong number passed. D76 counted a headline's number as found if it appeared anywhere in any report: "Pope Francis dies aged 98" was called accurate when one report mentioned "98 cardinals" (another count), and when one outlet repeated the wrong age while another gave 88. Now (`headline.ts`):
- **What a number counts** is read from its own clause: the meaningful word before it and the two after it ("aged 98", "seven injured", "three people were injured"). "88-year-old", "at the age of 88" and a headline's "dies at 88" count as an age. A day of the month ("21 April") and a year are dates, which have their own rules, so they're never compared as counts.
- **Report by report.** A report that gives a number for the same thing backs the headline if it's the same number and contradicts it if it isn't. A report with no such number backs it only if the same number sits among the same words, never the number alone elsewhere. Some reports backing and others contradicting: disputed, so never accurate, however many repeat the headline's number.
- **When the AI misses it.** Claude calling a headline accurate while a report gives a different number for the same thing no longer ends as "unverified, the reports don't clearly support it": with the main event established, the verdict is **partly accurate**, the reason says "The reports give a different number: 88, not 98", and the passage giving the other number is shown first. The rules still never call a headline misleading on their own: how much a wrong detail matters is Claude's judgement.
- Checked on the real recorded Pope Francis results (src/eval/story/headline-real.test.ts): "aged 98" is partly accurate with Vatican News's "at the age of 88" shown; "aged 88" stays accurate.

The same audit fixed three smaller things: the Settings page left the on-device AI status blank in Chrome versions that have the Summarizer API (its texts were used before they were defined, while the page awaited its first render); the evaluation reported the live-search-only cases as passed in offline runs, when they didn't run (now skipped); and a date written with a time zone ("Mon, 21 Apr 2025 23:30 -0500") moved to the UTC day instead of keeping the publisher's.

## D80. "Summarise with LinkPeek": a link, the page, or selected text (29 Nov 2026)
The owner asked for a working right-click prototype that summarises a link without opening it, the article being read, or selected text, in a popup over the page, checked against independent coverage, with measured timings. It's built on Story Search rather than beside it: the same backend, rules and card.
- **Menus.** "Summarise with LinkPeek" on a link (the old "LinkPeek – Story Search" item, renamed), on the page itself, and "Summarise selected text with LinkPeek" on a selection. Chrome shows the page item only where no other context applies. No new permissions: the click grants activeTab, as before.
- **Which summary it is**, named in the popup's header with what it rests on: **Link Jist** (the link's headline and other reports; the link isn't opened), **Full article summary** (the article read on the page and checked against other reports), **Partial article summary** (only part could be read, such as the part before a paywall; never called full), **Post Jist** (a social media post as the page shows it; its links, shortened ones included, are never followed) and **Selection Jist** (other selected text). A page whose article can't be read (a front page, say) becomes a Link Jist that says so. Private addresses (localhost, 192.168.x.x, .local) and pages with a password field are never read or summarised, and the popup says why.
- **What's read and sent.** The page is read in the offscreen document with the same reader as link previews, from a copy of its markup (at most 4 MB, never run). Only the article's text (whole paragraphs, at most 12,000 characters), its dates and the page's address (origin and path, no query or fragment) go to the server; the first time, the popup shows exactly that and waits for "Search". The request limit rose from 16 KB to 48 KB for it. A social post is the post's rendered text, without its author line.
- **What the AI is asked**, only in these modes (a link's prompt is unchanged word for word, so the recorded replies still replay): a short gist of what the article or post itself says, and its main factual claims, each with a passage copied from it and passages from the reports. The rules check everything: the gist is kept only if every name, number and date in it is the article's own (otherwise the article's own opening stands in, labelled as such); a claim is kept only if its passage is really in the article; each is then **established** (two independent reports), **one report**, **reports disagree**, **reports say otherwise** (including a different number, by D79's rule) or **not found in reports**. Text in the article addressed to an AI is removed first, as in search results.
- **The popup**: LinkPeek's name and the summary type; the headline; **Summary**; **What is established**; **What needs caution**; **Headline assessment** (Accurate, Partly accurate, Misleading, Contradicted when the reports say otherwise, Unclear); **Independent coverage**, each report with what it supports or says otherwise about; **Timeline**; and the time taken. A point that an article claim and a reported fact share is shown once. When nothing is established it says so rather than hiding the section.
- **Timeline**: the article's published and updated times as its page gives them (with their time zone), the link's date for a link, the event's date only as the reports establish it (otherwise it says so: publication dates aren't the event's date), and the independent reports' dates. Flags in plain words for what the dates show: an update before publication, a future date, an old story (over 30 days), reports much older than the article, an article dated before the event, reports weeks apart. Nothing is filled in.
- **Timings**, measured, never estimated: the worker notes the click (Date.now(), the same clock as the page), the popup notes when it opened, read the page, sent the request, got the report and drew it; the server measures its own stages (identifying the article, searching, checking the evidence, the AI, checking the claims) with performance.now(). The popup shows the total from the right-click to the report on screen, and the stages, which add up to it, under "Technical details". Reading the articles happens inside the search requests (the services send their text with the results), and the popup says those overlap. A remembered report (LinkPeek's own, or its server's) says no new search ran; a fresh one from a server that doesn't send its own times (an older one) is never called remembered, and says the server's steps weren't timed. After the first-time confirmation the time runs from "Search".
- **Cost.** Searching is unchanged. A page adds at most about 3,000 input tokens (12,000 characters of article) and a few hundred output tokens for the gist and the claims: about $0.0005 more per page summary at Claude Haiku 5.5's prices ($0.10 per million input tokens, $0.50 per million output). A selection adds less.
- **Tested** in a real Chromium against LinkPeek's real backend code (the test server runs `handleStory` with fixed search results and a scripted AI that quotes them, e2e/backend/), on synthetic news and social sites the rules recognise: the 15 steps of the owner's journey, in e2e/summarise.spec.ts. Not yet tested with real searches or with Claude itself: no API keys in this environment (see the audit report).
