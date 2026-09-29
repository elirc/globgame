# GlobGame — daily puzzles and an authoring studio

A Next.js, React, Prisma and PostgreSQL learning project. `/studio` now supports validated daily-mini puzzle CRUD, version conflicts, publication and archival. `/` plays published editions. The structured editor uses four categories of four unique words and one final theme.

## Local setup

Use Node 22+ and a **fresh local PostgreSQL database**. Install dependencies and generate the client:

```powershell
npm ci
npm run prisma:generate
Copy-Item .env.example .env
```

Set `DATABASE_URL` in `.env` to that empty learning database. Generate a local author token and keep it in your own environment or `.env`:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Set `GLOBS_AUTHOR_TOKEN` to the generated value. Then apply the initial schema and start:

```powershell
npm run prisma:deploy
npm run dev
```

Open `http://localhost:3000/studio`, enter your local token, and create today's edition. The token stays in page memory and clears on reload/sign-out. Publishing permanently freezes the words, date and locale. Archive removes the edition from public play while retaining history. Delete is limited to never-published drafts without results.

The initial migration targets an empty database. Existing databases require a reviewed migration/baseline plan. These instructions do not authorize erasing existing data. The optional `npm run prisma:seed` creates the preserved sample for **2026-02-18** and leaves an existing sample untouched; open `/?date=2026-02-18` to play it.

## Explicit sample mode

Set `GLOBS_DEMO_MODE=true` to play a visibly labeled sample for a requested date without reading PostgreSQL. Set it back to `false` to play published database editions. Database failures are otherwise reported as errors, not silently replaced with a sample. The authoring studio still requires PostgreSQL in either mode.

## Save behavior

Studio fields stay as drafts until an accepted response. Conflicts and server failures retain the editor; export it before loading current data. A timed-out creation may already have committed, so reload the library before retrying. There are no durable idempotency receipts yet.

Game moves are adopted only after local storage accepts them. Web Locks and saved-value comparisons detect competing tabs. Damaged sessions remain available for raw export before a confirmed reset. Pending move exports are diagnostic/recovery material; there is no session-import UI. Use localhost or HTTPS with a browser supporting Web Locks.

## Verification and learning

```powershell
npm test
npm run test:database
npx playwright install chromium
npm run verify
```

The database helper creates its own loopback PostgreSQL cluster and replaces its test DATABASE_URL. It never selects an existing personal database. Set `POSTGRES_BIN` to your PostgreSQL binary directory if needed; the Windows default is `C:\Program Files\PostgreSQL\18\bin`. Complete verification runs real transaction tests, seeds twice, lints, builds with webpack, runs Chromium, and stops/removes its owned test cluster. Logs default to `.verification/`.

Read the [detailed CRUD learning course](astraupskill/README.md) for code maps, worked changes, examples, debugging labs, and exercises in account ownership, idempotency, SQL transactions, and notification outboxes. The earlier [roadmap](docs/globs-plan-v2.md) is historical planning material; this README and course describe the implemented scope.

This is a local authoring workshop with a shared token, not a complete multi-user service. Public payloads expose puzzle relationships. There is no protected leaderboard, account management, deployment verification, or production-security certification.
