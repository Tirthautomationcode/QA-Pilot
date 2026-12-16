# Testing modules

Thresholds live in `qa.config.ts`. Modules never touch the network directly: every request and click goes through the `SafetyGuard`. Findings are written to the `Finding` table as **candidates**; the validation pipeline (Phase 6) reproduces, dedups and promotes them to confirmed bugs or observations.

Each finding carries `ruleId`, a `fingerprint` (same root cause = same fingerprint, so duplicates merge later), a suggested severity from the §7.3 rules, evidence (screenshot with the element highlighted where an element exists) and a `recheck` descriptor for reproduction.

## Discovery (Phase 2)

robots.txt + sitemap.xml seeds, breadth-first crawl (same host), SPA route detection via `history.pushState`, payment/mailto/tel URLs never visited. External links are noted, never crawled.

## A. Smoke (`modules/smoke`)

| Check                                                    | Result                   | Severity                                                                                |
| -------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------- |
| Page status / load (4xx, 5xx, timeout, redirect loop)    | `smoke.page-status`      | Homepage failure Critical; 5xx key page Critical; 404 key page High; others Medium/High |
| Blank page (< 10 chars of text and < 3 visible elements) | `smoke.blank-page`       | High (key) / Medium                                                                     |
| `<title>` present                                        | `smoke.missing-title`    | Low                                                                                     |
| header / nav / main / footer visible                     | `smoke.missing-landmark` | Low                                                                                     |
| 200 response that says "not found"                       | `smoke.soft-404`         | Medium                                                                                  |
| Primary navigation links resolve                         | `smoke.nav-link-broken`  | High                                                                                    |

"Key page" = homepage, depth ≤ 1, or linked from the homepage's primary navigation.

## B. Functional (`modules/functional`)

- Clicks safe interactive elements (`button`, `[role=button|tab|menuitem|switch]`, `summary`, `[aria-expanded]`, `[aria-haspopup]`, `[onclick]`, `href="#"`/`javascript:` anchors) through `guard.safeClick`. "Something happened" = URL change, DOM signature change (classes, inline style, ARIA state, visible element count), popup, or JS dialog. Nothing → `functional.dead-click` (Medium, High inside header/nav; confidence 0.8). Labels like copy/print/share/close/cookie are ignored (expected no-op).
- Anchor links (`#id`): the target must exist (`functional.anchor-target-missing`, Medium). Scroll position is not asserted.
- Internal links use crawl results (HEAD/GET fallback for uncrawled ones; robots.txt-disallowed URLs are skipped and recorded as blocked). External links use HEAD with GET fallback, capped per mode. 401/403/405/429/999 are "unverifiable", not broken. Broken: nav High, internal Medium, external Low.
- `target="_blank"` without `rel=noopener|noreferrer`: Low (Security).
- GET search forms: valid, empty and special-character terms; findings for 5xx, raw server errors and blank pages. The form is never submitted; the result URL is built and opened.
- **Not covered yet**: filters/sorting widgets, and elements that only appear after opening a menu (the mobile menu is covered by module E).

## J. Negative (`modules/negative`)

- Unknown URL: must be 404/410 (`negative.soft-404` Medium, 5xx High) and the 404 page must be helpful (≥ 30 characters of text and at least one link).
- Malformed GET parameters (`?page=-1`, `?id=abc`, 2000-character `q`): 5xx or leaked stack trace → High/Medium.
- Reflected output: a `<script>` probe in common parameters and in the real search form endpoint; unescaped in the raw HTML → **Critical** (Security). Reflection only, nothing is exploited.
- Search input: whitespace-only, very long, quotes/brackets.
- Rapid repeated clicks (5×) on safe buttons: stacked dialogs or script errors → Medium.
- Form fields (email/tel/url) get an invalid value and are blurred, never submitted: no native validity error, `aria-invalid` or visible message → Low; a message that is not linked via ARIA → Low (WCAG 3.3.1).
- Extreme viewports 280px wide and 640px wide (≈ 200% zoom of 1280): horizontal overflow → Low (Responsive, WCAG 1.4.10). The full overflow check at all 13 viewports is module E.

## D. UI / Visual (`modules/ui`)

One in-page DOM pass (`ui/scan.ts`, read-only, no clicks) at 1366×768 in the primary browser; pages are scrolled once first so lazy images and fonts load. Thresholds live in `qaConfig.ui`.

| Rule                       | Check                                                                                                                                                                                   | Severity             |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `ui.horizontal-overflow`   | `scrollWidth > clientWidth`; names the root-cause element (content that scrolls or clips inside its own container is ignored)                                                           | Medium               |
| `ui.overlapping-controls`  | two visible clickable elements overlap by ≥ 20% of the smaller one, neither containing the other                                                                                        | Medium               |
| `ui.clipped-text`          | `overflow: hidden` horizontally with `scrollWidth > clientWidth`, no ellipsis, not a slider/carousel                                                                                    | Low                  |
| `ui.clipped-text-vertical` | same vertically (often an intentional collapsed panel)                                                                                                                                  | Low, **observation** |
| `ui.broken-image`          | visible `<img>` that finished loading with `naturalWidth === 0`                                                                                                                         | Medium               |
| `ui.distorted-image`       | rendered aspect ratio differs from natural by > 5% with `object-fit: fill` (images under 24px ignored)                                                                                  | Low                  |
| `ui.font-failed`           | a `@font-face` whose status is `error`                                                                                                                                                  | Low                  |
| `ui.inconsistent-style`    | in a group of ≥ 4 same-tag, same-class buttons/headings/cards, an element differs in font size/weight, radius or padding from a ≥ 70% majority (confidence 0.7; cards are observations) | Low                  |
| `ui.typography-sprawl`     | more than 10 font sizes or 3 families on a page                                                                                                                                         | Low, **observation** |

AI visual review arrives with Phase 7.

## E. Cross-browser & Responsive (`modules/responsive`)

- **Viewports**: the run's selected widths, sampled evenly down to `viewportSample` per mode (first and last always kept). Height follows the width (phones 800, tablets 1000, desktops 800).
- **Per page × viewport** (primary browser): overflow, overlaps, clipped text and image checks from module D (category _Responsive_ below 1100px). On mobile and tablet widths also **tap targets** (`responsive.small-tap-target`, WCAG 2.5.8, 24×24px, inline text links exempt, Low) and, on mobile, **body text** under 16px (`responsive.small-body-font`, Low, **observation**, "a recommendation, not a bug").
- **Mobile menu** (viewports ≤ 768px, home page plus three more pages): if navigation links are visible nothing is needed. Otherwise a menu button is located, clicked through the SafetyGuard, and the links must become visible inside the viewport and hide again (second click, then Escape). `responsive.menu-missing` and `responsive.menu-does-not-open` are **High**, `responsive.menu-does-not-close` Medium.
- **Other browsers** (those selected besides the primary): overflow, overlap and image checks at the smallest and largest sampled viewport, plus a layout comparison against the primary browser: `xbrowser.element-missing` (visible `#id` elements that are not visible there, Medium), `xbrowser.overflow` (scrolls sideways only there, Medium), `xbrowser.height-difference` (≥ 15% and ≥ 150px, Low, **observation**). WebKit is labelled "Safari engine (WebKit)". A browser that is not installed (Edge via `channel: 'msedge'`) gives a **Blocked – Environment unavailable** scenario.

`kind: 'observation'` is stored in the finding's evidence; Phase 6 keeps those out of confirmed bugs.

## F. API (`modules/api`) — passive

Each page is loaded with listeners attached (`api/collect.ts`) and up to `apiInteractions` safe clicks (through the guard) so calls made by interactions are recorded too. Mutating requests are never sent: any that a page tries are aborted by the guard and shown as Blocked scenarios, not as API failures. Only same-origin GETs that robots.txt allows are ever re-sent.

| Rule                                         | Check                                                                                                                               | Severity                                             |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `api.failed-request` / `api.failed-resource` | XHR/fetch (or script/stylesheet) answered 4xx/5xx or failed on the network. 401/403 are expected for a logged-out audit and ignored | 5xx/network Medium, 4xx Low                          |
| `api.slow-request`                           | slower than 2 s (5 s)                                                                                                               | Low (Medium)                                         |
| `api.invalid-json`                           | JSON content type (or a JSON-looking body) that does not parse                                                                      | Medium                                               |
| `api.large-payload`                          | response over 1 MB                                                                                                                  | Low                                                  |
| `api.mixed-content`                          | `http:` sub-request on an `https:` page (or the browser's own warning)                                                              | Medium, **Critical** on a page with a password field |
| `api.cors-error`                             | CORS message in the console                                                                                                         | Medium                                               |
| `api.uncaught-exception`                     | uncaught error or unhandled promise rejection                                                                                       | Medium                                               |
| `api.console-error`                          | console errors (resource-load noise is dropped, the network log covers it)                                                          | Low                                                  |
| `api.console-warning`                        | console warnings                                                                                                                    | Low, **observation**                                 |
| `api.inconsistent-response`                  | the same GET answered with a different status or JSON structure the second time                                                     | Medium, **observation** (confidence 0.6)             |

## K. Accessibility (`modules/accessibility`) — WCAG 2.2 AA

- **axe-core** on every page at 1366px and at 375px (first `a11yMobilePages` pages), tags `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa`. Injected through CDP evaluate so a page's CSP cannot block it. One finding **per rule per page** that lists every affected element (never one bug per element), rule id `a11y.axe.<axe-rule>`, mapped to its WCAG criterion and level. Severity (spec §7.3): critical = High on key pages (depth ≤ 1) else Medium, serious = Medium, moderate/minor = Low. axe's `target-size` is switched off because module E measures 2.5.8.
- **Keyboard** (Tab only; Enter/Space/click are never sent): `a11y.keyboard-trap` (focus stuck on one element, High, 2.1.2), `a11y.no-focus-indicator` (focused element looks identical to unfocused: no outline, shadow or colour change, Medium, 2.4.7), `a11y.focus-order` (3+ large backward jumps, Low observation, 2.4.3), `a11y.no-skip-link` (5+ controls before `<main>` and no skip link, Low observation because landmarks also satisfy 2.4.1).
- **Structure**: `a11y.heading-skip` (h2 → h4, Low, 1.3.1), `a11y.no-h1` (Low), `a11y.multiple-h1` (Low observation).
- **Motion**: with `prefers-reduced-motion: reduce` emulated, infinite animations that still run → `a11y.ignores-reduced-motion` (Low observation: 2.3.3 is level AAA).
- **Text resize**: root font size set to 200%; text newly clipped or newly overflowing → `a11y.text-resize-clipped` / `a11y.text-resize-overflow` (Medium, 1.4.4). If the site's text sizes are fixed in px the emulation has no effect and the scenario is recorded as skipped, not passed.
- Covered by axe, so not duplicated: `lang`, image alt text, form labels, colour contrast.

## H. Performance (`modules/performance`)

Only **measured numbers** are reported, each with the threshold band used (Google "good / needs improvement / poor", in `qaConfig.performance.bands`).

- **In-session** (desktop, one page at a time so loads do not distort each other): `web-vitals` injected before page scripts reports LCP, CLS, INP (Tab key presses provide the interaction), FCP and TTFB; a PerformanceObserver records long tasks. Every metric is a scenario named with its value and rating; a poor Core Web Vital is a Medium bug, any other poor metric Low, needs-improvement a Low observation (`perf.lcp`, `perf.cls`, ...).
- **Assets**: `perf.large-image` (> 300 KB, Medium over 1 MB), `perf.oversized-image` (natural width ≥ 2× displayed and > 100 KB), `perf.uncompressed-asset` (text asset ≥ 10 KB without Content-Encoding), `perf.render-blocking` (> 3 blocking resources, Low observation), `perf.too-many-requests` (> 100), `perf.long-tasks` (blocking time above 300 ms).
- **Lighthouse** (mobile and desktop) on the home page and the next top pages (`lighthousePages`): score, LCP, CLS, TBT, FCP, TTFB, Speed Index. It runs in its **own plain Node process** (`lh-runner.mjs`) against a dedicated headless Chromium whose every request goes through the SafetyGuard (`safety/cdp-guard.ts`: auto-attaches to every tab, pauses each request with the Fetch domain and aborts mutating methods and non-public hosts). `lighthouse-guard.int.test.ts` proves a page's POST/DELETE never reach the server. If Lighthouse cannot run, the scenario is "Blocked – Environment unavailable" with the reason and the in-session numbers are still reported. Hard timeout 150 s per run.
- The guard adds a little latency to Lighthouse's requests, so its numbers are slightly pessimistic; this is documented rather than hidden.

## Mode limits (`qaConfig.modes`)

|                                  | Quick | Standard | Deep     |
| -------------------------------- | ----- | -------- | -------- |
| Pages per module                 | 8     | 40       | 300      |
| Interactive elements per page    | 8     | 20       | 60       |
| External links checked           | 30    | 100      | 300      |
| Pages sampled for negative tests | 1     | 3        | 8        |
| Pages for UI / Visual            | 8     | 25       | 100      |
| Pages for Responsive             | 3     | 8        | 30       |
| Viewport widths used             | 3     | 6        | 13       |
| Pages for axe (desktop / mobile) | 5 / 2 | 20 / 5   | 100 / 15 |
| Pages for API recording          | 5     | 20       | 100      |
| Safe clicks per page (API)       | 3     | 6        | 12       |
| Pages measured in-session        | 3     | 8        | 30       |
| Pages through Lighthouse         | 1     | 3        | 5        |

## Validation pipeline (step 12, spec §7.4)

Modules only write **candidate findings**. The Validation step turns them into `Bug` rows:

1. **Expected-behavior filter** (`validation/expected.ts`): drops third-party console noise, failing third-party trackers and overlaps with cookie/consent widgets; downgrades a missing `rel=noopener` to an observation.
2. **Dedup**: findings with the same fingerprint (rule + normalized selector + component) become one issue with `affectedPages`, `affectedViewports` and every browser seen.
3. **Reproduce**: each issue's representative is re-run through the same module on that page in a fresh browser context (nothing persisted). Same fingerprint + viewport + browser again = reproduced. Not reproduced → one more attempt on a different page if the issue has one → `intermittent`. Lighthouse metrics are re-measured directly.
4. **Evidence + confidence gate** (`validation/decide.ts`): a screenshot or measured data is required; AI-only findings need confidence ≥ 0.75; observation-kind results are never confirmed.
5. **Numbering**: confirmed bugs are `BUG-001…` sorted by severity then page; observations and intermittent issues are `OBS-001…`.

Re-check budget per mode: `qaConfig.modes[mode].recheckJobs` (25/60/150). Issues past the budget are kept as observations with the reason "Not re-verified".

## AI layer (Phase 7, spec §8)

`AI_PROVIDER` = `claude-cli` (default), `anthropic-api` or `none`. `claude-cli` runs `claude -p --output-format json` with only the Read tool enabled, inside a private temp folder that holds that call's screenshots. At the start of each run it checks the CLI exists and is logged in, and falls back to `none` with a notice on the run page if not. Calls are serial, have a timeout and a per-run token budget, are cached, and must return Zod-valid JSON (one retry with the error, then skipped).

| Use               | Where                                  | Output                                                                                                      |
| ----------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Journey planner   | End-to-End (C)                         | 3–8 journeys, only URLs from the site map; each is executed deterministically                               |
| Visual review     | UI / Visual (D), first `aiPages` pages | issues with a selector that must exist on the page                                                          |
| UAT review        | UAT (I), first `uatPages` pages        | issues; quoted text must really appear on the page                                                          |
| Bug writer        | Validation                             | rewords confirmed deterministic bugs in batches; a rewrite that changes a number, path or quote is rejected |
| Executive summary | Report step                            | stored on the run; a template is used when AI is off or fails                                               |

Rules that keep AI honest: the page's text is passed inside `<untrusted_page_data>` tags and the system prompt says it is data; AI findings without a verifiable selector or quote are dropped; AI severity is a suggestion only (the AI schema cannot return Critical); "suggestion" results and confidence below 0.75 stay observations; AI findings are not machine re-run, so their `reproducedCount` is 0 and the details drawer says why.

Deterministic checks that work with AI off: UAT placeholder text (lorem ipsum, TBD/TODO, dummy phone numbers), stale or future copyright year, missing contact information; End-to-End dead ends, unexpected redirects and broken Back navigation, with journeys built from the site's own navigation.

### End-to-End journeys

Each journey runs in a fresh context. Links are clicked through the SafetyGuard; if the page has no such link the step falls back to opening the URL. A journey that ends at a form stops there and records "Blocked – Production Safety Restriction". Findings store their journey, and validation replays that journey to reproduce them. Not covered: lost form or session state.

## Reports (Phase 8, spec §4.3 and §10)

`/runs/[id]/report` has eight tabs: Executive Summary, Bug Report (exact 12 columns, sortable, filters for severity / category / page / browser / viewport plus search, row details drawer with screenshot lightbox), Observations & Suggestions (never mixed with bugs), Testing Coverage (a row for all 11 types, including ones not selected), Critical Findings (severity, then pages affected), Recommendations (Functionality / UI / Responsive / Accessibility / Performance / Content), Pending / Blocked, Site Map.

Exports (`GET /api/runs/:id/export/pdf|xlsx|csv`): PDF (landscape, branded, screenshots embedded for the first 30 bugs), Excel (one sheet per tab; Bug Report has exactly the 12 columns with clickable screenshot links), CSV (confirmed bugs only, 12 columns, UTF-8 with BOM). The score formula is printed in the report footer and in the exports.

## Regression (Module G, Phase 9)

Compares a run with the previous completed run of the same **origin** (host and port).

- **Bug classification:** each confirmed bug is `new` or `still_open`. Bugs from the earlier run that no longer appear are `fixed`, but only if the testing type ran again, every viewport and browser it was seen in was tested again, the current mode is not shallower, and the page still exists. Otherwise they are listed as "not re-checked".
- **Visual diff:** key pages are screenshotted and compared with the baseline using pixelmatch. A change above 0.3% of pixels creates an observation with a diff image.
- **Shared-component drift:** header, nav and footer structure is compared across pages (at least 3 pages, majority 60%). Drift is always an observation, never a confirmed bug.

## Fixture acceptance check (spec §13)

`apps/worker/src/acceptance.int.test.ts` runs a Deep audit (Chromium + Firefox, 375/768/1366) of `fixtures/test-site` with AI off, using its own temporary database. `expected-bugs.json` carries a fingerprint regex per planted bug. It asserts: recall of at least 90% (bugs that need an AI provider are excluded), no Critical/High confirmed bug that is not a planted one, the one-off `/api/once` failure never confirmed, the contact submit blocked by the SafetyGuard, and no POST reaching the server.

Last result: 100% (40 of 40). `typo` and `lorem-ipsum` need an AI provider and are not counted.

Two gaps found by this check and fixed: the malformed-parameter probe now covers more pages (5 / 15 / 40 by mode, `malformedParamPages`) because it needs no browser, and the deterministic journey planner now spends spare slots on pages no journey has reached yet. The malformed-parameter finding also points at the page, not the probe address, so a re-check can reproduce it.

## Signed-in testing (`apps/worker/src/auth`)

Optional email + password (see DECISIONS.md for the safety design). Before Discovery the worker looks for a login form (given address, then the target page, a visible "Log in" link, then common paths such as /login), classifies it (`form.ts`), fills the email and password and clicks the form's submit button inside the guard's login exception. Success means the password field is gone; otherwise the run stops with the site's own error text. Pages reached after sign-in (including the page the login lands on) are crawled and tested as that user. Logout, delete and every other submit stay blocked. `auth.int.test.ts` runs this against the fixture's `/login` and `/account` pages and checks that no password or email is left anywhere in the database.
