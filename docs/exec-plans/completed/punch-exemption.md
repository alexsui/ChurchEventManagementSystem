# Punch 無需出席: excuse a member from a rehearsal

This ExecPlan is a living document. The sections Progress, Surprises & Discoveries, Decision Log, and Outcomes & Retrospective must be kept up to date as work proceeds. It is maintained in accordance with `docs/PLANS.md` at the repository root.

## Purpose / Big Picture

The punch (打卡) module computes each member's attendance rate as rehearsals they punched divided by rehearsals held while they were on the roster. A "rehearsal" is any date on which at least one member punched. The worship team said not every member needs to come every time, so a member who was told not to come is counted as absent and their rate drops unfairly.

After this change, an admin with `attendance:write` opens a member's 打卡紀錄 dialog on `/admin/punch/<id>` and marks a date 無需出席 ("not needed"), either on a 缺席 row after the fact or with the date picker ahead of time. That date stops counting toward the member's 應出席 (expected count), so 1 / 2 (50%) becomes 1 / 1 (100%). 還原 undoes it. The Excel export and the public share page show 無需出席 as －. If the member punches anyway, the punch wins and the date counts as attended.

## Progress

- [x] (2026-12-05) Agreed design with the user: default everyone is expected; admins with `attendance:write` mark exceptions, before or after; a punch wins; mark is －. The team does not rotate on a fixed schedule, so no 排班.
- [x] (2026-12-05) Worktree `../church-event-punch-exempt` (renamed from the merged punch-share worktree), branch `feature/punch-exempt` from `origin/dev` 1b9d95b.
- [x] (2026-12-05) Schema `PunchExemption` and migration `20261205065711_punch_exemption` (CREATE TABLE, unique index, two foreign keys; nothing dropped). Applied to the local Docker DB.
- [x] (2026-12-05) `src/lib/punch-attendance.ts` (`isActiveOn`, `punchDayStatus`, `PUNCH_MARK`); `computePunchStats` uses it. Service `exemptPunchDate`, `deletePunchExemption`; detail and share stats read exemptions.
- [x] (2026-12-05) API routes, admin dialog, Excel export, share page, labels in `src/lib/constants.ts`.
- [x] (2026-12-05) Unit tests: 281 passed (23 new). `tsc` clean. ESLint: only the 12 known errors in untouched files.
- [x] (2026-12-05) Local full e2e with installed Google Chrome: 66 passed, 3 failed; the 3 are the known `1-auth` and `3-public-event` ×2 failures. The 4 new tests passed. `npm run build`: OK. `npx tsx prisma/safe-migrate.ts --check-only`: all migrations pass.
- [x] (2026-12-05) Subagent review: no serious bugs. Fixed: a punch (self or make-up) now deletes that date's 無需出席 mark, so deleting a mistaken punch later cannot silently bring it back; the dialog's default date stays inside the selectable range when the activity or the member's join date is in the future; the new-rehearsal hint now says it applies to 補打卡. Rollout order: apply the migration to Neon dev before pushing, because dev builds do not migrate. Unit: 283 passed. Punch e2e rerun: 20 passed.
- [x] (2026-12-05) Applied the migration to Neon dev, then fast-forwarded `dev` to c11bfed. Dev smoke test with temporary data (two users, one activity, one 無需出席), read through a Vercel share link: the share page showed － with 1 / 1 and 100%, no emails, `noindex`; anonymous POST/DELETE on the exemptions API returned 401. The test data was deleted, and the share link then returned 404.
- [x] (2026-12-05) Merged `dev` into `main` as 14758e7 (no-ff), at the user's request. Production deploy dpl_FeudGLJHb2UAaW8iGpuhmT8jycQS: safe-migrate created backup `pre-migrate-20261205-071357` (no compute), applied the migration, and pruned `pre-migrate-20261121-064009` (kept 3). Read-only checks: `migrate status` up to date; `/events` 200; anonymous exemptions POST and DELETE 401; unknown share token 404; POST to a share page 405.

## Surprises & Discoveries

- The admin page has no per-date grid; per-member dates live in the 打卡紀錄 dialog, which only listed punches. The dialog now lists every rehearsal in the member's window plus any punch or 無需出席 date, so absences can be excused in place.

## Decision Log

- Decision: store 無需出席 as its own table (`PunchExemption`), not as a status on `PunchRecord`. Rationale: a punch row means "was here" and drives which dates are rehearsals; an exemption must not create a rehearsal date and must coexist with a later punch. Date: 2026-12-05.
- Decision: a punch wins over 無需出席, and marking a date the member already punched is refused (`ALREADY_PUNCHED`). Rationale: agreed with the user; refusing keeps an attended date from looking excused. Date: 2026-12-05.
- Decision: a punch (self or make-up) deletes the 無需出席 mark on that date, after the record is created (not in a transaction). Rationale: from the review; a hidden mark would come back if the punch were deleted. If the delete fails, the leftover mark is harmless because the punch still wins. Date: 2026-12-05.
- Decision: allow future dates for 無需出席 (within the activity and roster window); keep 補打卡 limited to today or earlier, with its button disabled for future dates. Date: 2026-12-05.
- Decision: the public share page shows － but never who marked it; it selects only `exemptions.date`. Date: 2026-12-05.

## Outcomes & Retrospective

Shipped to production on 2026-12-05 (main 14758e7). Admins can now excuse a member from a rehearsal before or after it, and the rate, the Excel export, and the share link all follow the same rule from `src/lib/punch-attendance.ts`. The review caught one real behaviour gap (a hidden mark coming back after a punch was deleted), fixed before release by clearing the mark when a punch is recorded. No technical debt was added. The 3 known e2e failures and 12 lint errors are unchanged and unrelated.

## Context and Orientation

Files: `prisma/schema.prisma` (models `PunchActivity`, `PunchMember`, `PunchRecord`, `PunchExemption`), `src/lib/punch-attendance.ts` (per-date rule), `src/services/punch.service.ts` (all punch logic), `src/app/api/punch-activities/[activityId]/members/[memberId]/exemptions/` (POST, DELETE), `src/app/admin/punch/[activityId]/page.tsx` (admin page), `src/lib/excel-export.ts` (`exportPunchStatsToExcel`), `src/app/(public)/punch/shared/[token]/page.tsx` (public share page). Design rationale: `docs/design-docs/features/punch-exemption.md`.

## Plan of Work

Add the table and migration, put the per-date rule in one pure function, make `computePunchStats` use it, add the two service functions and routes, then update the three views (admin dialog, Excel, share page). Tests: unit tests for the rule, the stats, the service functions and the share whitelist; e2e at the end of `e2e/12-admin-punch.spec.ts` for excusing an absence, the － mark on the share page and Excel, marking a future date, 還原, and 401/403 for the API.

## Concrete Steps

From the worktree root:

    npm run test:run            # unit, expect all passed
    npx tsc --noEmit -p .
    npm run lint                # expect only the 12 known errors in untouched files
    npm run test:e2e            # local Docker DB; 3 known failures (1-auth, 3-public-event x2)
    npm run build

Dev migration (Vercel dev builds do not migrate):

    set -a; source .env; set +a
    DIRECT_URL="$DEV_DIRECT_URL" DATABASE_URL="$DEV_DIRECT_URL" npx prisma migrate deploy

Production migrates in the Vercel build through `prisma/safe-migrate.ts`; never run `migrate deploy` against production by hand.

## Validation and Acceptance

On the admin page, with 劉大華 present on day -2 and absent on day -1 (when someone else punched), 劉大華 shows 1 / 2 and 50%. Clicking 無需出席 on the day -1 row shows 已標記無需出席, the row reads 無需出席 · <admin>, and the table shows 1 / 1 and 100%. The share page shows － under day -1 and ✓ under day -2; the Excel row ends with ✓, －. 還原 brings back 缺席 and 1 / 2. Anonymous POST to the exemptions API returns 401; a user with only `attendance:read` gets 403.

## Idempotence and Recovery

The migration only creates a table, so rerunning `migrate deploy` is a no-op once applied. Marking the same date twice returns 409 `ALREADY_EXEMPT`; 還原 of a missing row returns 404. Rolling back the code leaves the table unused and harmless.

## Artifacts and Notes

Migration SQL:

    CREATE TABLE "PunchExemption" ("id" TEXT NOT NULL, "memberId" TEXT NOT NULL, "date" DATE NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "createdById" TEXT, ...PRIMARY KEY ("id"));
    CREATE UNIQUE INDEX "PunchExemption_memberId_date_key" ON "PunchExemption"("memberId", "date");
    -- FK memberId -> PunchMember ON DELETE CASCADE; FK createdById -> User ON DELETE SET NULL

## Interfaces and Dependencies

In `src/lib/punch-attendance.ts`:

    export type PunchDayStatus = "present" | "absent" | "exempt" | null;
    export function punchDayStatus(date: string, member: { joinedOn; leftOn; punchedDates; exemptDates? }): PunchDayStatus;

In `src/services/punch.service.ts`:

    export async function exemptPunchDate(activityId, memberId, date, createdById): Promise<PunchExemption>;
    export async function deletePunchExemption(activityId, memberId, exemptionId): Promise<void>;

`getPunchActivityDetail` members gain `exemptions: { id, date, createdBy: { name } | null }[]`; `getPunchSharedStats` attendance values gain `"exempt"`.
