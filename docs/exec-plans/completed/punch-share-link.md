# Punch share link: public read-only attendance table

This ExecPlan is a living document. The sections Progress, Surprises & Discoveries, Decision Log, and Outcomes & Retrospective must be kept up to date as work proceeds. It is maintained in accordance with `docs/PLANS.md` at the repository root.

## Purpose / Big Picture

Staff who run a punch (打卡) activity, such as the worship team's 2027 rehearsals, share attendance today by exporting Excel and sending the file around. They asked for something like a Google-Forms spreadsheet: one link, pasted into a LINE group, that anyone can open without logging in and that always shows the latest attendance.

After this change, an admin with `attendance:write` opens the activity at `/admin/punch/<id>`, clicks 共用 next to 匯出 Excel, and clicks 產生連結. A link of the form `/punch/shared/<43-character token>` appears, with 複製 and 重新產生. Anyone who opens the link sees the activity name, the date range, and a table of names, attended / eligible, attendance rate, and one ✓ / ✗ / blank column per rehearsal, newest first. Phone numbers and ids are not shown or sent. If the link leaks, 重新產生 replaces the token after a confirmation, and the old link returns 404 at once.

## Progress

- [x] (2026-12-05) Read `ARCHITECTURE.md`, `CLAUDE.md`, and the punch service, routes, and pages. Sibling worktree `../church-event-punch-share` on branch `feature/punch-share`, based on `main` 0b74e91.
- [x] (2026-12-05) Schema: `PunchActivity.shareToken String? @unique`. Migration `20261205025224_punch_share_token` (ADD COLUMN + CREATE UNIQUE INDEX). `prisma/migration-review.ts` finds nothing dangerous. Applied to the local Docker DB.
- [x] (2026-12-05) Service: `createPunchShareToken`, `regeneratePunchShareToken`, `getPunchSharedStats`; `getPunchActivityDetail` returns `shareToken` (admin only). Unit tests written first.
- [x] (2026-12-05) API `POST /api/punch-activities/[activityId]/share` (`attendance:write`), public page `/punch/shared/[token]`, middleware 405 for non-GET/HEAD, admin 共用 dialog, labels in `src/lib/constants.ts`.
- [x] (2026-12-05) Subagent review. Fixed: idempotent first generation, single-query whitelist select, stronger e2e (read-only role gets 403, liveness and column order, non-vacuous no-form check). Recorded the roster-window question for the user.
- [x] (2026-12-05) Local verification, rerun after the interruption (disk full, Docker restart):
  - Unit: 257 passed.
  - `tsc`: clean. ESLint on changed files: clean. The 12 repo-wide errors are in untouched files and also exist on `main`.
  - Full e2e, run with installed Google Chrome because the Playwright browser cache was gone: 62 passed, 3 failed. The 3 failures (`1-auth`, `3-public-event` ×2) are the same as on `main`.
  - `npm run build`: OK.
  - curl against `next start` (`AUTH_TRUST_HOST=true`):
    - Admin create returns a 43-character token. A second create returns the same token.
    - Anonymous GET: 200, no phone in the HTML, `noindex`.
    - POST/PUT/PATCH/DELETE on the page: 405. Anonymous share API: 401. PASTOR (`attendance:read`): 403.
    - After regenerate: old token 404, new token 200. The public punch API does not contain the token.
- [x] (2026-12-05) Commit 9af03a1. Applied migration `20261205025224_punch_share_token` to Neon dev (`migrate status`: up to date). Fast-forwarded `dev` c52765b..9af03a1. The Vercel preview deployment for 9af03a1 succeeded.
- [x] Verify on dev (curl and e2e). Blocked: the dev alias redirects every path to `vercel.com/sso-api` (Vercel Authentication). The Vercel MCP fails to connect (410), because its auth was cleared on 2026-11-21 at the user's request. There is no Vercel CLI login and no bypass secret. The user needs to choose how to get access.
- [x] (2026-12-05) Verified on dev through a Vercel MCP share link (`get_access_to_vercel_url`), with my own test user and activity on Neon dev, deleted afterwards:
  - Anonymous GET: 200, no phone, `noindex`, `og:title` set.
  - POST/PUT/PATCH/DELETE: 405. Anonymous share API (create and regenerate): 401.
  - After regenerate: old token 404, new token 200.
  - The admin UI e2e was not run on dev, because that needs a dev admin account.
- [x] (2026-12-05) The user merged to `main` as 217e7f1. Production deploy `dpl_9i22vkvLQYmMdFwogTukMbxDK6y2` failed in `safe-migrate` step 3: `Neon API createBranch failed: endpoints limit exceeded; endpoint_type:"read_only"`. Prod still serves the previous build, and the prod DB is untouched (`migrate status`: `20261205025224_punch_share_token` not applied).
- [x] (2026-12-05) Fix on branch `fix/neon-backup-no-compute`: `prisma/neon-branch.ts` creates backup branches without `endpoints`. Neon docs: without `endpoints` the branch is created with no compute. Test added first; it failed, then passed.
- [x] (2026-12-05) Production: the user approved; merged as 42bb335. Prod deploy `dpl_9kHpdgpiPnAFSwbeagkfLJj3jKNG` succeeded. Safe-migrate created backup `pre-migrate-20261205-063516` (no compute), applied `20261205025224_punch_share_token`, and pruned the oldest backup. Read-only checks: `migrate status` up to date; unknown token 404; POST on the share page 405; anonymous share API 401.

## Surprises & Discoveries

- Observation: in this non-interactive session `prisma migrate dev` refuses to run.
  Evidence: "Prisma Migrate has detected that the environment is non-interactive, which is not supported."
  Workaround: `npx prisma migrate diff --from-schema <previous schema> --to-schema prisma/schema.prisma --script` into a new migration folder, then `npx prisma migrate deploy` locally, then `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`, which printed "This is an empty migration."

- Observation: Next.js 16 answers POST/PUT/PATCH/DELETE on an App Router page with 200 and renders the page. Nothing is written, but the request is not rejected. A POST with a `Next-Action` header got 404.
  Evidence: curl against `next dev` returned 200 for every method on `/punch/shared/<token>` before the middleware rule, and 405 after it.

- Observation: `next start` locally fails NextAuth with `UntrustedHost` (production mode without `AUTH_URL` / `AUTH_TRUST_HOST`). Vercel handles this automatically.
  Evidence: `/api/auth/csrf` returned 500 and the server log said "UntrustedHost". It worked with `AUTH_TRUST_HOST=true` set only for that command.

- Observation: the machine ran out of disk (161 MB free, then ENOSPC). Docker Desktop's daemon hung and the Playwright browser cache disappeared.
  Evidence: `npx playwright install chromium` failed with ENOSPC; `com.docker.virtualization.log` reported "no space left on device". The user freed space (5.8 GB).

## Decision Log

- Decision: store a random 256-bit token on the activity (`crypto.randomBytes(32)`, base64url, 43 characters), in plain text with a unique index.
  Rationale: admins must be able to copy the link again later, so it cannot be hash-only. Anyone with DB access can read the attendance itself anyway.
  Date/Author: 2026-12-05 / Claude.

- Decision: render the public page on the server (`force-dynamic`), with no public API, form, or server action, and answer non-GET/HEAD with 405 in `src/middleware.ts`.
  Rationale: with no write path to defend, a read-only page is the simplest guarantee. The middleware rule turns "nothing gets written" into "the request is rejected", which is what the acceptance criteria ask for.
  Date/Author: 2026-12-05 / Claude.

- Decision: `getPunchSharedStats` selects only titles, dates, names, and punch dates in one query, and returns a fixed shape. Rehearsal dates and rates use the same rules as the admin page (`computePunchStats`).
  Rationale: phone numbers never even reach the server function's memory, and a deleted activity returns 404 instead of failing between two queries (review finding).
  Date/Author: 2026-12-05 / Claude.

- Decision: `POST .../share` with no body creates a token only if there is none and otherwise returns the existing one. `{ "regenerate": true }` replaces it. The admin dialog refetches the activity when it opens.
  Rationale: review finding. An admin with a stale page clicking 產生連結 must not silently break a link another admin already shared.
  Date/Author: 2026-12-05 / Claude.

- Decision: generating and regenerating need `attendance:write`. Users with `attendance:read` can open the 共用 dialog and copy an existing link.
  Rationale: same permission model as the other punch admin actions. Read users can already see more data (phones) on the admin page.
  Date/Author: 2026-12-05 / Claude. Listed as an open question for the user.

- Decision: page title and `og:title` are "<activity> 出席率", with `robots: noindex, nofollow` and `referrer: no-referrer`. `htmlLimitedBots: /.*/` (already in `next.config.ts`) keeps the metadata in `<head>` for LINE.
  Rationale: same link-preview mechanism as the event and punch pages. The suffix tells the stats link apart from the punch QR link in a chat.
  Date/Author: 2026-12-05 / Claude.

## Outcomes & Retrospective

Shipped to production on 2026-12-05 (main 42bb335). Admins can create, copy, and regenerate a public read-only attendance link. The page shows names and attendance only, rejects every method except GET/HEAD, and a regenerated link invalidates the old one at once. The first production deploy failed for an unrelated reason: the Neon backup step in `safe-migrate` asked for a compute and hit the endpoint limit. Backups are now created without a compute.

Lesson: dev deploys skip `safe-migrate`, so anything in the migration guardrail path is only exercised by a production build.

Open questions for the user before production:

1. Should members who have left still appear on the public table? Today they do, with blank cells after their leave date, and the blank cells reveal roughly when someone joined or left.
2. Should users with only `attendance:read` see and copy the existing link? Today they can.
3. Is a "stop sharing" action (clear the token) or an expiry needed, beyond 重新產生?

## Context and Orientation

- Punch module overview: `ARCHITECTURE.md` (Punch section) and `docs/exec-plans/completed/punch-check-in.md`.
- `src/services/punch.service.ts` holds all punch logic. `serializeActivity` is used by both admin and public outputs, so it must never include `shareToken`.
- Admin APIs live under `src/app/api/punch-activities/`. `shared.ts` has `authorizeAttendance(action)`.
- Admin page: `src/app/admin/punch/[activityId]/page.tsx`. Public punch page: `src/app/(public)/punch/[activityId]/`.
- `src/middleware.ts` runs only for the paths in its `matcher`.

## Plan of Work

1. Add `shareToken` to `PunchActivity` and generate the migration SQL. Check it with `prisma/migration-review.ts`.
2. Add the service functions and unit tests.
3. Add the share API route and the public page. Add the middleware rule.
4. Add the admin dialog and the labels in `constants.ts`.
5. Extend `e2e/12-admin-punch.spec.ts`.
6. Update docs: `ARCHITECTURE.md`, `docs/design-docs/features/punch-share-link.md` and its index row, and this plan.
7. Run review, unit, lint, e2e, and build. Then apply the migration to Neon dev before pushing to `dev`, because dev builds do not migrate. Without the migration, every full-row `PunchActivity` query fails.

## Concrete Steps

From the worktree root:

    npx vitest run src/services/punch.service.test.ts
    npm run test:run
    npx eslint <changed files>
    npx playwright test --config e2e/playwright.config.ts 12-admin-punch
    npm run build

To apply the migration to Neon dev without printing the URL:

    set -a; source .env; set +a; DIRECT_URL="$DEV_DIRECT_URL" DATABASE_URL="$DEV_DIRECT_URL" npx prisma migrate deploy

## Validation and Acceptance

- Unit (`src/services/punch.service.test.ts`):
  - The token is 43-character base64url, and two calls produce different tokens.
  - The first generation does not replace an existing token.
  - Shared stats return the whitelist only, select no personal fields, and make no writes.
  - Malformed or unknown tokens return null.
  - The public punch page never contains the token.
- E2E (`e2e/12-admin-punch.spec.ts`):
  - An admin generates the link. An anonymous visitor gets 200, sees name, 1 / 1, 100% and ✓, and the HTML has no phone number. The page has noindex and title / `og:title`.
  - POST/PUT/PATCH/DELETE on the page return 405. Anonymous POST to the share API returns 401.
  - A PASTOR (`attendance:read`) gets 403 for both create and regenerate, and the old link still works.
  - After regenerating, the old link returns 404 and the new one 200.
  - After a make-up punch, the page shows 2 / 2 with ✓ in the right columns, newest first. After the deletions it shows 0 / 0.

## Idempotence and Recovery

The migration is additive (a nullable column and a unique index). Rolling the code back leaves an unused column. Creating a link is idempotent. Regenerating can be repeated, and each call invalidates the previous link.

## Artifacts and Notes

Migration SQL:

    ALTER TABLE "PunchActivity" ADD COLUMN     "shareToken" TEXT;
    CREATE UNIQUE INDEX "PunchActivity_shareToken_key" ON "PunchActivity"("shareToken");

## Interfaces and Dependencies

In `src/services/punch.service.ts`:

    export async function createPunchShareToken(activityId: string): Promise<{ shareToken: string }>
    export async function regeneratePunchShareToken(activityId: string): Promise<{ shareToken: string }>
    export type SharedAttendance = "present" | "absent" | null
    export async function getPunchSharedStats(token: string): Promise<{
      title: string; startDate: string; endDate: string; dates: string[];
      members: { name: string | null; attended: number; eligible: number; rate: number | null; attendance: SharedAttendance[] }[];
    } | null>

HTTP: `POST /api/punch-activities/[activityId]/share`, with an optional body `{ "regenerate": true }`; it returns `{ shareToken }`. Page: `GET /punch/shared/[token]`.
