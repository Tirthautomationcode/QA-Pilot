# Architecture

```mermaid
flowchart LR
  UI[Next.js portal] -->|REST| API[Route Handlers]
  API -->|create run| DB[(SQLite via Prisma)]
  W[Worker: poller + p-queue] -->|poll queued runs| DB
  W -->|events, scenarios, bugs| DB
  API -->|SSE from RunEvent| UI
  W --> PW[Playwright] --> Site[(Site under test)]
  W --> AI[AIProvider: claude-cli / none / anthropic-api]
  W --> FS[storage/ screenshots, traces]
```

## Run lifecycle

The web app writes a `Run` row (`queued`). The worker polls, runs the 14-step pipeline (Discovery → modules → Regression → Validation → AI summary → Report), writes `RunEvent` rows (streamed to the browser via SSE) and finally `completed`, `failed` or `cancelled`. Cancellation is a flag on the run that the worker checks between steps and before each click. Each run has a deadline (`maxRunMinutes`).

## Safety

All browser traffic passes the SafetyGuard (no POST/PUT/PATCH/DELETE, no submit/buy/delete clicks, SSRF checks, robots.txt). Lighthouse runs out of process behind a DevTools-level guard.

## Reports

`packages/report` builds one `ReportData` from the database and renders the web tabs, CSV, XLSX and PDF.
