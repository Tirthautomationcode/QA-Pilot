# QA Pilot

AI-powered website QA testing portal: paste a URL, get a client-ready QA report. See [docs/MASTER_PROMPT.md](docs/MASTER_PROMPT.md) for the full spec.

## Setup (Node.js 20+ and pnpm only; no Docker)

```bash
pnpm install
pnpm run setup   # creates .env, the SQLite DB (data/qa-pilot.db); installs the Playwright browsers (Chromium, Firefox, WebKit)
pnpm dev         # web on http://localhost:3000 + worker
```

Other commands: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm format`.

> Use `pnpm run setup` (plain `pnpm setup` is also routed to the script here, but `run` is unambiguous).

## Layout

`apps/web` (Next.js portal + API), `apps/worker` (test engine), `packages/db` (Prisma/SQLite), `packages/shared` (Zod schemas, bug model), `docs/`.

## Using it

1. Create your portal login once: `pnpm run create-user -- you@example.com`. Open http://localhost:3000, log in, paste a URL, tick the authorization box and press Start Testing.
2. Watch live progress; open the report when it finishes (tabs, filters, PDF / Excel / CSV export).
3. Re-run the same site to see New / Still open / Fixed.
4. Protected site? Tick "Test this site while signed in" under Advanced settings and enter a dedicated test account (see docs/DECISIONS.md for how it is protected).

AI: `AI_PROVIDER` is `claude-cli` (default, uses the installed Claude CLI), `anthropic-api` (needs `ANTHROPIC_API_KEY`) or `none` (deterministic checks only).

## Safety

Production-safe by design: no state-changing requests, no form submits, SSRF protection, robots.txt respected. Only test sites you are authorized to test.

## Tests

`pnpm test` (unit), `pnpm --filter @qa-pilot/worker test:int` (engine, uses the planted-bug fixture), `pnpm test:e2e` (portal, about 7 minutes). Fixture: `node fixtures/test-site/server.mjs`, then run with `QA_ALLOW_PRIVATE_TARGETS=true` (dev only) against http://127.0.0.1:4100.

## Docs

[ARCHITECTURE](docs/ARCHITECTURE.md), [DECISIONS](docs/DECISIONS.md), [TESTING_MODULES](docs/TESTING_MODULES.md).

## Status

Phases 0-10 complete.
