# MASTER PROMPT — Build "QA Pilot": An AI-Powered Website QA Testing Portal

> Paste this whole file into Claude Code, or save it as `docs/MASTER_PROMPT.md` in an empty folder and tell Claude Code: *"Read docs/MASTER_PROMPT.md and follow it. Start with Phase 0 in plan mode."*

---

## 0. Your Role

Act as a **Senior AI Engineer and Full-Stack Architect** with deep experience in:
- browser automation (Playwright), web crawling and test frameworks
- LLM-powered applications (the Anthropic Claude API, prompt design, structured outputs)
- QA engineering: functional, visual, responsive, accessibility (WCAG 2.2), performance and API testing
- production-grade TypeScript, job queues, databases and secure system design

You are building a real product, not a demo. Write clean, typed, modular, tested code. Make sensible engineering decisions on your own, and explain them briefly in `docs/DECISIONS.md`.

---

## 1. Product Vision

**QA Pilot** is a web portal where a QA engineer:

1. Pastes a website URL into a text field.
2. Optionally adjusts the test settings (or keeps the defaults).
3. Confirms they are authorized to test the site.
4. Clicks **Start Testing**.
5. Watches live progress while the portal crawls and tests the site, acting like a Senior QA Lead with 15+ years of experience.
6. Receives a clear, professional, client-ready **QA report** with confirmed bugs, evidence screenshots, an executive summary and recommendations. The report can be exported to PDF, Excel (.xlsx) and CSV.

The portal must combine **deterministic automated checks**, which are reliable and measurable, with **AI analysis**, which adds the judgment of an experienced QA. AI never invents bugs. Every reported bug must have evidence.

---

## 2. Tech Stack (use this unless you have a strong reason, recorded in DECISIONS.md)

| Layer | Choice |
|---|---|
| Monorepo | pnpm workspaces + Turborepo |
| Frontend | Next.js 15 (App Router), TypeScript, Tailwind CSS, shadcn/ui, lucide-react icons, TanStack Table |
| Backend API | Next.js Route Handlers (REST) + Server-Sent Events (SSE) for live progress |
| Test engine / worker | Node.js + TypeScript worker running **Playwright** (Chromium, Firefox, WebKit) |
| Job queue | A simple in-process job queue in the worker (e.g. `p-queue`) that reads queued runs from the database. **No Redis.** Keep it behind a `JobQueue` interface so it can be swapped for BullMQ + Redis later |
| Database | **SQLite** (a single file, `./data/qa-pilot.db`) + Prisma ORM. **No database server to install.** Keep the schema Postgres-compatible so it can move to PostgreSQL later by changing one setting |
| File storage | Local `./storage` folder behind a `StorageProvider` interface (cloud storage can be added later) |
| Accessibility | `@axe-core/playwright` (WCAG 2.0/2.1/2.2 A + AA rules) |
| Performance | Lighthouse (programmatic, via `chrome-launcher`) + `web-vitals` injected into the page |
| AI | Pluggable `AIProvider` interface with three providers, chosen by the `AI_PROVIDER` env variable: `claude-cli` (**default**; calls the locally installed, logged-in Claude Code CLI in headless mode: `claude -p --output-format json`, no API key needed; falls back to `none` automatically if the CLI is missing or not logged in), `none` (deterministic checks only), `anthropic-api` (Anthropic SDK + `ANTHROPIC_API_KEY`, for later). Structured JSON output validated with Zod for every provider |
| Reports | PDF via Playwright `page.pdf()` from an HTML report template; Excel via `exceljs`; CSV |
| Validation | Zod everywhere (API input, AI output, config) |
| Testing the tool itself | Vitest (unit), Playwright Test (E2E of the portal) |
| Dev environment | **No Docker.** Only Node.js 20+ and pnpm are needed. `pnpm install` + `pnpm setup` (installs Playwright browsers, creates the SQLite DB) + `pnpm dev` must be enough to run everything on Windows, macOS and Linux |
| Code quality | ESLint, Prettier, strict TypeScript, Husky + lint-staged |

---

## 3. Project Structure

```
qa-pilot/
├── apps/
│   ├── web/                      # Next.js portal (UI + REST API + SSE)
│   │   ├── app/
│   │   │   ├── page.tsx                  # Home: URL input + Start Testing
│   │   │   ├── runs/[id]/page.tsx        # Live progress view
│   │   │   ├── runs/[id]/report/page.tsx # Final QA report
│   │   │   ├── history/page.tsx          # Past runs
│   │   │   └── api/
│   │   │       ├── runs/route.ts         # POST create run, GET list
│   │   │       ├── runs/[id]/route.ts    # GET run, DELETE cancel
│   │   │       ├── runs/[id]/events/route.ts  # SSE stream
│   │   │       └── runs/[id]/export/route.ts  # ?format=pdf|xlsx|csv
│   │   └── components/
│   └── worker/                   # Test engine (BullMQ consumer)
│       └── src/
│           ├── orchestrator.ts           # Runs the test pipeline for a job
│           ├── crawler/                  # Site discovery
│           ├── modules/                  # One folder per testing type (see §6)
│           ├── safety/                   # Production-safety guard (see §5)
│           ├── ai/                       # Claude client, prompts, schemas
│           ├── evidence/                 # Screenshots, HAR, traces
│           ├── dedup/                    # Bug de-duplication
│           └── report/                   # Report builders (HTML/PDF/XLSX/CSV)
├── packages/
│   ├── db/                       # Prisma schema + client
│   ├── shared/                   # Zod schemas, types, constants (bug format, severities)
│   └── config/                   # ESLint/TS/Tailwind shared config
├── docs/
│   ├── MASTER_PROMPT.md
│   ├── ARCHITECTURE.md
│   ├── DECISIONS.md
│   └── TESTING_MODULES.md
├── data/                         # SQLite database file (git-ignored)
├── storage/                      # Screenshots, traces, exports (git-ignored)
├── .env.example
└── README.md
```

Each testing module must implement one common interface so modules can be added, removed or run on their own:

```ts
interface TestModule {
  id: TestingType;                 // 'smoke' | 'functional' | 'e2e' | ...
  name: string;
  run(ctx: ModuleContext): Promise<ModuleResult>;
}

interface ModuleResult {
  scenarios: Scenario[];           // every scenario executed: passed | failed | blocked | skipped
  findings: RawFinding[];          // candidate bugs before validation and dedup
  metrics?: Record<string, number>;
}
```

---

## 4. User Flow and Screens

### 4.1 Home page (`/`)
- Product name, a one-line description and a large **URL input field**.
- URL validation: must be `http`/`https`, must be a valid hostname, and is normalized (trailing slash, lowercase host).
- **"Advanced settings"** collapsible panel, with defaults:
  - Max pages to crawl: `30` (range 1–300)
  - Max crawl depth: `3`
  - Browsers: Chromium ✔, Firefox ✔, WebKit (Safari engine) ✔, Edge (only if installed)
  - Viewports: all 13 (see §6E), with presets "Quick (3 viewports)" and "Full (13 viewports)"
  - Testing types: checkboxes for all 11 types (all on by default)
  - AI visual analysis: on/off
  - Run mode: **Quick Scan** (about 5 min) / **Standard** / **Deep Audit**
  - Optional: login session (paste cookies or upload a Playwright `storageState.json`). Never ask for or store passwords in plain text.
- Required checkbox: **"I own this website or I am authorized to test it."** Start Testing stays disabled until it is checked.
- **Start Testing** button. It creates the run and redirects to `/runs/[id]`.

### 4.2 Live run page (`/runs/[id]`)
- Overall progress bar plus a step list (Discovery → Smoke → Functional → … → Report), each step showing a status icon.
- Live counters: pages found, pages tested, scenarios passed/failed/blocked, bugs found (by severity).
- Live activity log, streamed over SSE, for example: "Testing /contact at 375px in WebKit…"
- Thumbnail strip of the latest screenshots.
- **Cancel run** button.
- When the run finishes, automatically show a **View Report** button.

### 4.3 Report page (`/runs/[id]/report`)
Tabs that follow the QA deliverables exactly:
1. **Executive Summary**: stat cards (pages inspected, scenarios executed, passed/failed/blocked, confirmed bugs by severity), an overall quality score (0–100) with grade, and a 3–5 sentence AI-written assessment in plain client-friendly English.
2. **Bug Report**: a sortable, filterable table with the **exact 12 columns** (see §7). Filters cover severity, category, page, browser and viewport, plus a search box. Clicking a row opens a side drawer with full details and a screenshot lightbox (the problem area highlighted with a red box).
3. **Observations & Suggestions**: kept separate from confirmed bugs. This tab holds intermittent issues, low-confidence AI findings and improvement ideas.
4. **Testing Coverage**: a table with one row per testing type, showing scenarios executed, passed, failed, blocked and notes.
5. **Critical Findings**: the top issues to fix first, ranked by severity × user impact.
6. **Recommendations**: grouped as Functionality / UI / Responsive / Accessibility / Performance / Content.
7. **Pending / Blocked Scenarios**: every scenario that was blocked, with its reason (e.g. **Blocked – Production Safety Restriction**, "Browser not available", "Login required").
8. **Site Map**: the discovered pages tree with a status per page.

Export buttons: **PDF** (styled, branded, client-ready), **Excel** (one sheet per deliverable; the Bug Report sheet uses the exact 12 columns with screenshot links), **CSV** (bugs only).

### 4.4 History page (`/history`)
A list of past runs (URL, date, duration, bugs, score), with links to reports. Re-run button.

### 4.5 UI quality bar
- A clean, modern, professional SaaS look. Light and dark mode.
- Fully responsive. Keyboard accessible. The portal itself must pass axe-core with **zero** serious or critical violations.
- Severity colors: Critical = red, High = orange, Medium = amber, Low = blue. Always pair the color with a text label, never color alone.
- Empty, loading and error states for every screen.

---

## 5. Production Safety Guard (non-negotiable)

The site under test may be a live production website. Build a `SafetyGuard` layer that every module goes through. It cannot be bypassed.

1. **Network interception** (`page.route('**/*')`):
   - Allow `GET`, `HEAD` and `OPTIONS`.
   - **Block** `POST`, `PUT`, `PATCH` and `DELETE` to the target site by default. Log every blocked request as a scenario with status **Blocked – Production Safety Restriction**.
   - Keep an allow-list for known harmless third-party POSTs (analytics beacons) so pages still render normally. Make it configurable.
2. **Click guard**: before clicking any element, classify it. **Never click** elements that:
   - are `type="submit"`, or sit inside a `<form>` and would submit it;
   - have text, `aria-label`, `value` or `title` matching (case-insensitive, multilingual-friendly): submit, send, book, book now, reserve, place order, checkout, pay, buy, purchase, register, sign up, subscribe, delete, remove, cancel subscription, confirm, apply now, donate, logout/log out;
   - link to `mailto:`, `tel:`, `sms:`, or payment or checkout URLs.
   Record these as **Blocked – Production Safety Restriction** with the element's details.
3. **Forms**: you may inspect fields, labels, placeholders, `required` attributes, input types, autocomplete and accessibility. You may type into fields **and blur them** to trigger client-side validation messages. Never press Enter inside a form and never submit.
4. **No account creation, no messages, no purchases, no bookings, no data changes**.
5. **Polite crawling**: respect `robots.txt` (with an option to override, which is logged in the report), a maximum of 2 concurrent pages per domain by default, a delay between requests, and a clear User-Agent: `QA-Pilot/1.0 (+authorized QA audit)`.
6. **SSRF protection**: reject URLs that resolve to private, loopback, link-local or metadata IP ranges (10.x, 172.16–31.x, 192.168.x, 127.x, 169.254.x, ::1, fc00::/7). Re-check after redirects.
7. **Scope**: crawl only the same registrable domain (subdomains are optional). External links are checked with `HEAD`/`GET` only, never crawled.
8. **Hard limits**: maximum run time (default 30 min, configurable) and a per-page timeout. A run is always cancellable.

Write unit tests for the SafetyGuard. It is the most important module in the system.

---

## 6. Testing Modules (the QA "skills")

Every module produces **scenarios**, each with a status of passed / failed / blocked / skipped, and **findings**. Map every check to one of the user's testing types.

### Discovery (runs first)
- Read `sitemap.xml` and `robots.txt`, then crawl `<a href>` links breadth-first up to the max pages and depth.
- Detect SPA routes (watch `history.pushState`) and links rendered by JavaScript.
- Build the site map: URL, title, depth, status code, parent page.

### A. Smoke Testing
- Every discovered page: HTTP status, load success, no blank screen (detect a body with almost no visible text or elements), `<title>` present, main landmarks visible (header, nav, main, footer).
- Primary navigation links resolve.
- Report 4xx/5xx pages, blank pages, timeouts and redirect loops.

### B. Functional Testing
- Find all interactive elements: links, buttons, tabs, accordions, dropdowns, menus, carousels, modals, icons with click handlers.
- Click each **safe** element (through the SafetyGuard) and verify that *something* happened: URL change, DOM change, element expanded or visible, modal opened, scroll position changed. An element that does nothing → a finding.
- Anchor links (`#id`): verify the target exists and the page scrolls to it.
- Search: try a valid term, an empty term and special characters (GET-based search only). Check for results or an empty state.
- Filters and sorting where present (GET only).
- Internal links: no 404s. External links: report broken ones (4xx/5xx/DNS errors), handling rate limits gracefully.
- `target="_blank"` links: check `rel="noopener"`.

### C. End-to-End Testing
- Automatically build 3–8 key user journeys from the navigation structure. Example: Home → Services → Service detail → Contact page (stop before submit). The AI may propose journeys from the site map, but each journey is executed deterministically.
- Report dead ends, unexpected redirects, broken back-navigation and lost state.
- Journeys that need a restricted action end with a **Blocked – Production Safety Restriction** step.

### D. UI / Visual Testing
Deterministic DOM checks (run in the page with `page.evaluate`):
- Horizontal overflow (`scrollWidth > clientWidth`), and elements overflowing their container.
- Overlapping interactive elements (bounding-box intersection of clickable elements).
- Clipped text (`scrollWidth > clientWidth` with `overflow: hidden`, or text-overflow).
- Broken images (`naturalWidth === 0`), distorted images (rendered aspect ratio vs natural ratio differs by more than 5% when `object-fit` is not set).
- Missing icons or fonts (failed font requests, fallback fonts detected).
- Inconsistent styles across similar components: group buttons, headings and cards by role, and flag outliers in font-size, font-weight, padding, border-radius and color.
- Typography: a large number of distinct font sizes or families.

**AI visual review** (if enabled): send full-page screenshots, sectioned into viewport-sized chunks, plus a compact DOM and computed-style summary to Claude using the visual-review prompt in §8. AI findings without a deterministic signal are marked `source: "ai"` and need a confidence of at least 0.75 to count as a confirmed bug. Below that, they go to Observations.

### E. Cross-Browser & Responsive Testing
- Browsers: Chromium, Firefox, WebKit (labelled "Safari engine (WebKit)"), and Microsoft Edge via `channel: 'msedge'` only if it is installed. Otherwise mark it **Blocked – Environment unavailable**.
- Viewports:
  - Mobile: 320, 360, 375, 390, 414, 440
  - Tablet: 768, 820, 1024
  - Desktop: 1280, 1366, 1440, 1920
- For each page × viewport (sampled sensibly in Quick mode): run the UI/visual checks, test the mobile menu (hamburger opens and closes, links reachable), check header and footer, measure tap target size (minimum 24×24 CSS px, WCAG 2.5.8), and verify readable font sizes (body text 16px or larger on mobile is a recommendation, not a bug).
- Cross-browser diff: compare layout metrics of the same page across browsers. Flag significant differences, such as elements missing in one browser or large height differences.

### F. API Testing (passive and safe)
- Record all XHR/fetch requests during page loads and interactions.
- Report failed requests (4xx/5xx, network errors, CORS errors), slow requests (above 2s), responses with invalid JSON, very large payloads, and requests to `http://` from an `https://` page (mixed content).
- Re-send `GET` requests only, to check consistency. Never replay mutating methods.
- Collect all console errors and warnings and unhandled promise rejections, and attach them to the page they occurred on.

### G. Regression Testing
- Shared components (header, footer, nav) are fingerprinted (structure and visual hash) on every page. Flag pages where a shared component differs unexpectedly.
- **Baseline comparison**: if a previous run of the same domain exists, compare results. Classify bugs as New, Still Open or Fixed, and show visual diffs of key pages with `pixelmatch`.

### H. Performance Testing
- Lighthouse (mobile and desktop) on the homepage plus the top N pages (default 5): Performance score, LCP, CLS, INP/TBT, FCP, TTFB, Speed Index.
- Inject `web-vitals` for field-style measurements during the session.
- Flag large images (above 300 KB, or images served much larger than their displayed size), uncompressed assets, render-blocking resources, too many requests and long tasks.
- **Report only measured numbers**, with the thresholds used (Google's "good / needs improvement / poor" bands). No guesses.

### I. User Acceptance Testing (AI-assisted)
- Claude reviews each key page's content and structure as a first-time visitor would, using the UAT prompt in §8. It looks at clarity of purpose, readable content, clear calls to action, trust signals, navigation that makes sense, consistent tone, typos and grammar, placeholder text (lorem ipsum, "TBD"), broken copyright year, and contact information present.
- UAT output usually goes to **Observations & Suggestions**. Clear defects (typos, lorem ipsum, wrong year, dead CTA) can become confirmed bugs, with evidence.

### J. Negative Testing
- Invalid URLs: request `/qa-pilot-nonexistent-<random>`. Check for a proper 404 status and a helpful 404 page (not a 200 "soft 404" and not a blank page).
- Malformed and missing query parameters on GET pages, for example `?page=-1`, `?id=abc`, very long strings, and `<script>` strings to check for **reflected output only** (report if the input appears unescaped in the HTML; do not try to exploit).
- Empty, whitespace-only, very long and special-character search input.
- Repeated rapid clicks on safe buttons (check for duplicate modals or broken state).
- Form fields (without submitting): type invalid values (wrong email format, letters in phone fields), blur, and check whether client-side validation messages appear and are accessible.
- Extreme viewports: 280px width, very short heights, 200% zoom.

### K. Accessibility Testing (WCAG 2.2 AA)
- axe-core on every page at desktop and mobile widths. Map each violation to its WCAG success criterion and level.
- Extra deterministic checks: keyboard navigation (Tab through the page; check visible focus indicator, focus traps, logical order), skip link, `lang` attribute, heading hierarchy, image alt text, form labels, color contrast, `prefers-reduced-motion` respected, and text resize to 200%.
- Group many axe instances of the same rule into one bug that lists the affected elements, instead of filing one bug per element.

---

## 7. Bug Model and Report Format

### 7.1 Exact 12 columns, in this order (never change the order or names)

| # | Column | Rules |
|---|---|---|
| 1 | **ID** | `BUG-001`, `BUG-002`, … assigned after dedup, sorted by severity then page |
| 2 | **URL** | exact page URL |
| 3 | **Page / Screen** | page title or a readable name |
| 4 | **Section / Component** | e.g. "Header › Main navigation › Services dropdown" plus a CSS selector in the details drawer |
| 5 | **Issue Title** | short and specific (under 80 characters) |
| 6 | **Current Behavior** | what actually happens, factual, with steps to reproduce in the details drawer |
| 7 | **UX Impact (Why it's a problem)** | how it affects the user or the business |
| 8 | **Recommendation** | a practical fix |
| 9 | **Category** | Functional, UI/Visual, Responsive, Navigation, Performance, API, Content, Accessibility, Security, SEO |
| 10 | **Severity** | Critical, High, Medium, Low |
| 11 | **Device / Screen Size** | browser + version, viewport (e.g. 375×812), OS, e.g. "WebKit 18 (Safari engine), 375×812, Linux" |
| 12 | **Attachments** | screenshot link(s) with the element highlighted, plus a trace or HAR link where relevant |

### 7.2 Internal fields (stored, shown in the details drawer, not in the 12-column export)
`stepsToReproduce[]`, `expectedBehavior`, `selector`, `evidence{ screenshots, consoleLogs, networkEntries, axeResult, metrics }`, `source: 'deterministic' | 'ai' | 'hybrid'`, `confidence (0–1)`, `reproducedCount`, `affectedPages[]`, `affectedViewports[]`, `wcagCriterion?`, `status: 'confirmed' | 'observation' | 'intermittent'`, `testingType`.

### 7.3 Severity rules (apply consistently; AI may suggest but rules decide where they apply)
- **Critical**: site or homepage down, 5xx on key pages, a core journey completely blocked, a security issue (mixed content on a login page, exposed secrets in JavaScript, reflected unescaped input).
- **High**: a broken primary navigation or CTA, a key page returning 404, the mobile menu not working, content unusable at a common viewport, axe "critical" violations on key pages.
- **Medium**: a broken feature with a workaround, horizontal overflow on mobile, broken images, axe "serious" violations, poor Core Web Vitals.
- **Low**: cosmetic inconsistencies, minor spacing problems, typos, axe "moderate/minor" violations.

### 7.4 Validation pipeline (before anything becomes a "confirmed" bug)
1. **Reproduce**: re-run the failing check at least once more, in a fresh page context. Passing on retry → `intermittent` → goes to Observations.
2. **Second environment**: where relevant, check one more viewport or browser and record all affected environments.
3. **Evidence**: there must be a screenshot with the element highlighted, plus the logs, network entries or metrics that support it.
4. **Expected-behavior filter**: drop known non-bugs (e.g. intentional `target=_blank`, cookie banners overlapping content on first load, third-party widget console noise if configured as ignored).
5. **Dedup**: merge findings with the same root cause, using the same rule or check, the same normalized selector and the same component fingerprint. Example: a header overflow seen on 20 pages = **1 bug** with 20 affected pages, not 20 bugs.
6. **Confidence gate**: deterministic findings are confirmed after reproduction. AI-only findings need a confidence of at least 0.75 **and** evidence, otherwise they go to Observations.

---

## 8. AI Layer (Claude)

### 8.1 Principles
- AI is used for **judgment** (visual review, UAT, writing report text, journey planning, dedup assistance), **never as the only source of measurement**.
- All AI calls return **strict JSON** validated by Zod. On a validation failure, retry once with the error message, then skip and log.
- Every AI finding must reference the evidence it is based on: a screenshot id and a region or selector.
- The prompts live in `apps/worker/src/ai/prompts/` as versioned files. Prompt version is stored with each run.
- Rate-limit and budget: a per-run token budget (configurable); downscale screenshots before sending; cache by page hash.
- **Providers** (set with `AI_PROVIDER`):
  - `none`: no AI. The portal still works fully with deterministic checks; report text uses templates; the report says AI analysis was off.
  - `claude-cli`: runs `claude -p "<prompt>" --output-format json` as a child process, using the Claude Code login already on this machine. Send screenshots by saving them to a temp folder and referencing the file paths in the prompt (allow read access only to that folder). Run AI calls one at a time, with a timeout, and check on startup that the `claude` command exists and is logged in. If not, fall back to `none` and show a clear message in the UI.
  - `anthropic-api`: Anthropic SDK, model from `ANTHROPIC_MODEL`, key from `ANTHROPIC_API_KEY`. Never hard-code or log the key.
- The provider in use is shown on the run page and in the report footer.

### 8.2 System prompt for all QA analysis calls (put this in `prompts/system-qa-lead.md`)
```
You are a Senior QA Lead with 15+ years of experience in website testing.
You review evidence collected by an automated test engine (screenshots, DOM summaries,
computed styles, console logs, network data, metrics).
Rules:
- Report only issues that are visible or provable in the evidence given. Never guess.
- Do not report personal design preferences as defects. Put them under "suggestions".
- Do not report expected behavior as a bug.
- Write in simple, professional, client-friendly English.
- For each issue give: title, currentBehavior, uxImpact, recommendation, category,
  suggestedSeverity, evidenceRef (screenshot id + region or selector), confidence (0-1).
- If you find nothing, return an empty list. An empty list is a good answer.
Return JSON only, matching the provided schema.
```

### 8.3 Task prompts to create
- `visual-review.md`: screenshot chunk + DOM/style summary → visual issues (alignment, spacing, overlap, clipping, distortion, inconsistent components, unwanted whitespace).
- `uat-review.md`: page text + structure + screenshot → clarity, trust, CTA, content, typos.
- `journey-planner.md`: site map → 3–8 realistic user journeys (as JSON steps limited to navigation and safe clicks).
- `bug-writer.md`: a raw deterministic finding → polished 12-column wording (Title, Current Behavior, UX Impact, Recommendation). It must not change facts or severity.
- `executive-summary.md`: aggregated run stats + top bugs → executive summary, quality assessment, critical findings ranking and recommendations.

---

## 9. Data Model (Prisma, minimum)

- `Run`: id, targetUrl, normalizedDomain, config (JSON), status (queued/running/completed/failed/cancelled), progress, startedAt, finishedAt, qualityScore, promptVersion, authorizationConfirmed (bool + timestamp), error.
- `Page`: id, runId, url, title, depth, statusCode, loadTimeMs, parentUrl.
- `Scenario`: id, runId, pageId?, testingType, name, browser, viewport, status (passed/failed/blocked/skipped), blockedReason?, durationMs, details (JSON).
- `Bug`: id, runId, displayId (BUG-001), the 12 report fields, the internal fields from §7.2, regressionStatus (new/still_open/fixed).
- `Artifact`: id, runId, bugId?, type (screenshot/trace/har/lighthouse/pdf/xlsx), storageKey, meta.
- `RunEvent`: id, runId, timestamp, level, message (used for the SSE live log).

---

## 10. Quality Score

`qualityScore = 100 − Σ(weight × bugs)` with weights Critical 15, High 7, Medium 3, Low 1, scaled by pages tested and clamped to 0–100. Also show sub-scores per area: Functionality, UI, Responsive, Accessibility, Performance, Content. Grades: A (90+), B (75–89), C (60–74), D (40–59), F (under 40). Document the formula in the report footer so it is transparent.

---

## 11. Non-Functional Requirements

- **Reliability**: one failing page or module must never crash the run. Catch errors, record them as scenarios with an error status, and continue.
- **Performance**: reuse browser instances; a pool of contexts; configurable concurrency.
- **Observability**: structured logging (pino), a run timeline, Playwright traces saved for failed scenarios.
- **Security**: SSRF protection (§5), input validation, no secrets in logs, uploaded session files encrypted at rest and deleted after the run, the API rate-limited per IP.
- **Configurability**: all thresholds in one `qa.config.ts` with comments.
- **Docs**: README with setup in 5 commands or fewer, ARCHITECTURE.md with a diagram (Mermaid), TESTING_MODULES.md describing every check and its threshold.

---

## 12. Build Plan — work in phases

Work **phase by phase**. At the start, use plan mode and show me the full plan. After each phase: run lint, type-check and tests, show me a short summary of what was built and how to try it, then **stop and wait for my "continue"**.

| Phase | Scope | Done when |
|---|---|---|
| **0. Foundation** | Monorepo, SQLite + Prisma schema, shared Zod types (bug model, 12 columns, severities), env handling, lint/format, README skeleton. No Docker | `pnpm dev` starts web + worker; SQLite DB is created automatically |
| **1. Portal shell** | Home page with URL input, advanced settings, authorization checkbox, Start Testing → creates a run, in-process job queue, live run page with SSE progress (fake steps for now), history page | I can start a run and watch live (dummy) progress |
| **2. Engine core + Safety** | Playwright browser pool, SafetyGuard (network + click guard + SSRF + limits) **with unit tests**, Discovery crawler, evidence capture (screenshots with highlight boxes) | Crawls a real site safely, shows the site map |
| **3. Smoke + Functional + Negative** | Modules A, B, J | Real scenarios and findings appear in the DB |
| **4. UI/Visual + Responsive + Cross-browser** | Modules D (deterministic part), E | Overflow/overlap/clipping bugs found at all viewports |
| **5. Accessibility + API + Performance** | Modules K, F, H | axe, network/console and Lighthouse results recorded |
| **6. Validation pipeline** | Reproduction, dedup, severity rules, confidence gate, observations split | Duplicates merged; intermittent issues separated |
| **7. AI layer** | `AIProvider` interface with `none`, `claude-cli` and `anthropic-api` providers, prompts, Zod schemas, visual review, UAT, journey planner (Module C E2E), bug-writer, executive summary | AI findings appear with evidence + confidence using the `claude-cli` provider; everything still works with `none` |
| **8. Report** | Report page (all tabs), quality score, exports PDF / XLSX / CSV with the exact 12 columns | I can download a client-ready PDF and Excel |
| **9. Regression + polish** | Module G baseline comparison, dark mode, empty/error states, portal's own a11y check, E2E tests of the portal | Re-running a site shows New/Still Open/Fixed |
| **10. Hardening** | Load test with 3 concurrent runs, timeouts, cancellation, docs complete | All docs written; all tests green |

---

## 13. How to test the tool itself

- Create `fixtures/test-site/`, a small local website **with deliberately planted bugs**: a broken link, a broken image, a button that does nothing, horizontal overflow at 375px, a missing alt attribute, low-contrast text, a console error, a failing API call, a soft 404, an overlapping element, a typo, and a form with a submit button (to prove the SafetyGuard blocks it).
- Keep a list of expected bugs in `fixtures/test-site/expected-bugs.json`. Add an automated check that QA Pilot finds at least 90% of them, with **zero** false Critical/High bugs, and that the SafetyGuard blocked the submit.
- This fixture is the regression suite for the tool. Run it in CI.

---

## 14. Rules for You (Claude Code)

1. Do not skip the SafetyGuard or weaken it to make a test pass.
2. Do not invent bugs or fake data in the real engine. Mock data only in clearly named dev seeds.
3. Keep the 12-column bug format exactly as defined in §7.1, everywhere (UI table, Excel, CSV, PDF).
4. Keep confirmed bugs, observations/suggestions and blocked scenarios separate in every view and export.
5. Prefer small, focused files (under 300 lines). Strong types, no `any`.
6. Write tests for core logic: SafetyGuard, dedup, severity rules, score, exporters, URL validation.
7. When you are unsure about a product decision, choose the safer and simpler option, write it in `docs/DECISIONS.md`, and move on.
8. After every phase, stop and report.

**Start now with Phase 0: show me the plan in plan mode first.**
