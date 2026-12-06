# Punch activity managers: let a team leader keep one activity's records

This ExecPlan is a living document. The sections Progress, Surprises & Discoveries, Decision Log, and Outcomes & Retrospective must be kept up to date as work proceeds. It is maintained in accordance with `docs/PLANS.md` at the repository root.

## Purpose / Big Picture

世宏 leads the worship team. He needs to make up punches (補打卡), mark members 無需出席, undo 無需出席, and delete punch records for the worship team's 打卡 activity. Today all of these need the `attendance:write` permission. That permission is module-wide: it also lets the holder create and delete any punch activity, edit any roster, regenerate share links, and take attendance for every event. A new role would carry the same module-wide permission.

After this change, a user with `attendance:write` opens an activity on `/admin/punch/<id>`, clicks 管理者, searches for a user, and adds them as a manager of that activity. That user keeps their role (it can be 一般會員). When they log in, the site header shows 管理後台. The admin sidebar shows 打卡管理, and the list shows only the activities they manage. Inside a managed activity they can open a member's 打卡紀錄 and do 補打卡, 無需出席, 還原, and delete punch records. They cannot edit or delete the activity, change the roster, delete a whole date, create share links, or manage managers. They cannot see other activities. Removing them as a manager takes all of this away.

## Progress

- [x] (2026-12-06) Agreed with the user: per-activity managers instead of a new role. Managers may delete punch records, including self check-ins.
- [x] (2026-12-06) Worktree `../church-event-punch-managers`, branch `feature/punch-managers` from `origin/dev` f306039.
- [x] (2026-12-06) Schema `PunchActivityManager` and migration `20261206022355_punch_activity_manager` (CREATE TABLE, two indexes, two cascading foreign keys; nothing dropped). Applied to the local Docker DB.
- [x] (2026-12-06) Service: managers in the activity detail, `listPunchActivities({ managedBy })`, `isPunchActivityManager`, `managesAnyPunchActivity`, `addPunchManager`, `removePunchManager`.
- [x] (2026-12-06) API: `authorizePunchActivity` guard; record and exemption routes accept managers; detail returns `canManageRecords`; list returns managed activities; managers POST/DELETE; `/api/me/permissions` returns `punchManager`.
- [x] (2026-12-06) UI: 管理者 dialog; record actions gated by `canManageRecords`; sidebar and site header show the admin area to managers. Screenshots checked at desktop and 375px width.
- [x] (2026-12-06) Subagent review: no critical or important findings. Fixed: an empty user id now lists or matches nothing (it could have matched every activity); the activity page shows 找不到此打卡活動 on 403 instead of loading forever; `authorizePunchActivity` has unit tests (`src/app/api/punch-activities/shared.test.ts`). Not changed: a removed manager who copied the share link keeps it until it is regenerated (same as any former reader); a manager on the roster can make up or excuse their own dates (same as `attendance:write`; the actor is recorded).
- [x] (2026-12-06) Unit: 305 passed. `tsc` clean. ESLint clean on changed files. `npm run build` OK. `npx tsx prisma/safe-migrate.ts --check-only`: all migrations pass. Punch e2e: 24 passed (4 new). Full e2e before the review fixes: 70 passed, 3 failed (the known `1-auth` and `3-public-event` ×2).
- [x] (2026-12-06) Docs: `docs/design-docs/features/punch-managers.md`, ARCHITECTURE Punch section and data model, role-permissions sidebar table, design-docs index.
- [x] (2026-12-06) Rollout, at the user's request:
  - Applied the migration to the Neon dev branch by hand, then fast-forwarded `dev` to 0934060. The Vercel dev build succeeded (GitHub commit status). No UI smoke test on dev: the Vercel MCP was disconnected, so there was no way to get a share link past Vercel SSO.
  - Merged `dev` into `main` as 8720946 (no-ff). The production build succeeded; `safe-migrate.ts` runs inside it, so the migration was applied. The backup branch name was not checked, because no Vercel or Neon tool was available.
  - Production checks: `/events` 200. Anonymous GET of the activity list and detail, POST and DELETE on the managers routes, and POST on records all returned 401; the new routes exist, since a missing route would return 404.

## Surprises & Discoveries

- Before this change a 一般會員 could never reach `/admin/punch/<id>`, so the page only handled 404. A manager can now reach the page for an activity they do not manage, and the API answers 403, which left the page on 載入中. It now treats 403 like 404.
- One punch e2e run right after editing files failed in the existing 無需出席 test. The next three runs passed. The failure output was overwritten before it was read, so the cause is unknown; a slow first compile after the edit is the likeliest guess.

## Decision Log

- Decision: scope the delegation to one activity with a `PunchActivityManager` table, not a new `Role` value and not by granting `attendance:write` to 組長. Rationale: roles are global and the permission is module-wide, so both alternatives would also allow deleting activities, editing rosters, and taking attendance for every event. Per-activity managers also cover future team leaders without new roles. Date: 2026-12-06.
- Decision: managers get read access to their activity plus the four record actions (補打卡, delete punch record, 無需出席, 還原). Roster, activity settings, whole-date deletion, share links, and the manager list stay with `attendance:write`. Rationale: the user asked for 補打卡 and 無需出席, and confirmed record deletion so a manager can fix a wrong make-up date. Date: 2026-12-06.
- Decision: the server decides whether the viewer can act on records and returns `canManageRecords` with the activity detail. Rationale: the client only knows role permissions, not per-activity membership, so it cannot work this out by itself. Date: 2026-12-06.
- Decision: a user who manages no activity and lacks `attendance:read` still gets 403 from the list API, as before. Date: 2026-12-06.

## Outcomes & Retrospective

The feature is live in production, and 世宏 can now be added as a manager of the worship team activity. A manager is scoped to one activity, with no role change. The server decides access (`authorizePunchActivity`, `canManageRecords`). Unit tests cover the guard and the service; four e2e tests drive a 一般會員 manager through the allowed actions and the refused ones.

Left for later:

- Whether a manager on the roster should be blocked from changing their own dates.
- Whether removing a manager should also regenerate the share link.

## Context and Orientation

Punch admin API routes live under `src/app/api/punch-activities/`. All of them call `authorizeAttendance(action)` in `src/app/api/punch-activities/shared.ts`. It checks login, an active account for writes, and `hasPermission(role, "attendance", action)` from `src/lib/authorization.ts`. ADMIN always passes. Business logic is in `src/services/punch.service.ts`, with unit tests in `src/services/punch.service.test.ts` (Prisma mocked).

The admin UI:

- `src/app/admin/layout.tsx` builds the sidebar from `/api/me/permissions`. 打卡管理 shows when the user has `attendance.read`. A user with no visible items is redirected to `/events`.
- `src/components/shared/public-navbar.tsx` shows 管理後台 when the user can read any module other than `users`.
- `src/app/admin/punch/page.tsx` lists activities.
- `src/app/admin/punch/[activityId]/page.tsx` is the activity page. Its `canWrite` comes from `useAdminPermissions("attendance")`.

E2E: `e2e/12-admin-punch.spec.ts` runs serially as admin and logs in other seeded users with `fillLogin`. 黃美玲 (`meiling@example.com`) is a seeded 一般會員 with no permissions.

## Plan of Work

1. Prisma: add the model `PunchActivityManager (id, activityId, userId, createdAt)`, unique on `(activityId, userId)`, indexed on `userId`, cascading on delete from both the activity and the user. Back-relations: `PunchActivity.managers` and `User.punchActivitiesManaged`. Generate the migration with `prisma migrate diff`, since `migrate dev` refuses to run in a non-interactive shell (see `prisma/WORKFLOW.md`).
2. Service:
   - `getPunchActivityDetail` returns `managers: { userId, name }[]`.
   - `listPunchActivities(options?)` filters by `managedBy`.
   - Add `isPunchActivityManager(activityId, userId)`, `managesAnyPunchActivity(userId)`, `addPunchManager(activityId, userId)` (errors NOT_FOUND, USER_NOT_FOUND, ALREADY_MANAGER) and `removePunchManager(activityId, userId)` (MANAGER_NOT_FOUND).
3. `shared.ts`:
   - Add `authorizePunchActivity(activityId, access)`. With `"read"` it passes on `attendance:read` or for a manager. With `"records"` it needs an active account plus `attendance:write` or manager status. It returns `{ session, canManageRecords }`.
   - Map the two new error codes to HTTP statuses.
4. Routes:
   - GET `[activityId]` uses `"read"` and adds `canManageRecords` to the response.
   - Records POST/DELETE and exemptions POST/DELETE use `"records"`.
   - The GET list falls back to managed activities.
   - New `[activityId]/managers` POST and `[activityId]/managers/[userId]` DELETE, both under `attendance:write`.
   - `/api/me/permissions` adds `punchManager`.
5. UI:
   - Labels go in `src/lib/constants.ts`.
   - The activity page gets a 管理者 header button (`canWrite`) that opens a dialog with the current managers, a 移除 button for each, and a user search to add more.
   - The records dialog actions switch from `canWrite` to `canManageRecords`.
   - The sidebar shows 打卡管理 when `punchManager`; the site header shows 管理後台 when `punchManager`.
6. Tests:
   - Unit tests for the new service functions and the list filter.
   - E2E: admin adds 黃美玲 as a manager. She sees only that activity and can do 補打卡, 無需出席, 還原 and delete a record. The API refuses her the roster, activity, date, share and manager endpoints and other activities. After removal she gets 403.

## Concrete Steps

From `/Users/samuel/Developer/church-event-punch-managers`:

    git show HEAD:prisma/schema.prisma > node_modules/.cache/prev-schema.prisma
    npx prisma migrate diff --from-schema node_modules/.cache/prev-schema.prisma --to-schema prisma/schema.prisma --script > prisma/migrations/<ts>_punch_activity_manager/migration.sql
    npx prisma migrate deploy && npx prisma generate
    npm run test:run
    npx tsc --noEmit
    npx playwright test --config <temp config with channel chrome> 12-admin-punch

## Validation and Acceptance

- Unit tests pass.
- The punch e2e spec passes, including the new manager tests.
- The full e2e suite fails only on the 3 known failures.
- `npm run build` succeeds, and `npx tsx prisma/safe-migrate.ts --check-only` passes.

## Idempotence and Recovery

The migration only creates a table and its index and foreign keys; nothing is dropped. Rolling back the code leaves an unused table. Before pushing to `dev`, apply the migration to the Neon dev branch by hand, because dev builds do not migrate. Production migrates in its build through `safe-migrate.ts`, which takes a backup branch first.

## Artifacts and Notes

(to be filled in)

## Interfaces and Dependencies

`src/app/api/punch-activities/shared.ts`:

    export async function authorizePunchActivity(
      activityId: string,
      access: "read" | "records"
    ): Promise<{ session: Session; canManageRecords: boolean; response?: never } | { session?: never; canManageRecords?: never; response: Response }>

`src/services/punch.service.ts`:

    export async function listPunchActivities(options?: { managedBy?: string })
    export async function isPunchActivityManager(activityId: string, userId: string): Promise<boolean>
    export async function managesAnyPunchActivity(userId: string): Promise<boolean>
    export async function addPunchManager(activityId: string, userId: string): Promise<{ userId: string; name: string | null }>
    export async function removePunchManager(activityId: string, userId: string): Promise<void>
