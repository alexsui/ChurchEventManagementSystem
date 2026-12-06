# Punch Activity Managers — Design Document

| Item    | Details                                                        |
| :------ | :------------------------------------------------------------- |
| Version | v1.0                                                           |
| Date    | 2026-12-06                                                     |
| Status  | In production (2026-12-06)                                     |
| Scope   | Letting a team leader keep one punch (打卡) activity's records |

---

## 1. Problem

The worship team leader needs to make up punches (補打卡), mark members
無需出席, and fix mistaken punches for the worship team's activity. All of these
required `attendance:write`. That permission is module-wide: it also allows
creating and deleting any punch activity, editing any roster, regenerating share
links, and taking attendance for every event. Roles are global, so a new role
would have the same reach.

## 2. Solution

An activity can have managers, stored in `PunchActivityManager`. The table has
`activityId` and `userId`, is unique on the pair, and is indexed on `userId`.
Rows are deleted when the activity or the user is deleted.

- **Who adds managers**: anyone with `attendance:write`, through the 管理者
  button on `/admin/punch/[activityId]`. The dialog lists the current managers,
  each with a 移除 button, and has a user search to add more.
- **What a manager can do, on that activity only**:
  - view the activity page;
  - 補打卡;
  - delete punch records, both made-up ones and self check-ins;
  - mark 無需出席 and undo it (還原).
- **What stays with `attendance:write`**:
  - creating, editing and deleting activities;
  - the roster;
  - deleting a whole date;
  - share links;
  - the manager list.
- **A manager's role does not change.** A 一般會員 manager sees 管理後台 in the
  site header and only 打卡管理 in the admin sidebar. The list shows only the
  activities they manage.
- **Server side**: `authorizePunchActivity(activityId, "read" | "records")` in
  `src/app/api/punch-activities/shared.ts`.
  - `"read"` passes for `attendance:read` or a manager of the activity.
  - `"records"` needs an active account plus `attendance:write` or manager
    status.
  - `GET /api/punch-activities/[activityId]` returns `canManageRecords`, so the
    page knows whether to show the record actions.
  - `GET /api/punch-activities` returns every activity for `attendance:read`,
    otherwise only the managed ones. A user with neither gets 403.
  - `/api/me/permissions` returns `punchManager` (manages at least one
    activity) for the sidebar and the header.
- **API**: `POST /api/punch-activities/[activityId]/managers` with
  `{ "userId" }`, and `DELETE .../managers/[userId]`. Error codes:
  `USER_NOT_FOUND`, `ALREADY_MANAGER` (409), `MANAGER_NOT_FOUND` (404).

## 3. Alternatives considered

- **Turn on 組長 (TEAM_LEADER) `attendance:write` in 角色權限**: no code change,
  but every team leader would get the whole module, including deleting
  activities and taking event attendance.
- **A new role such as 敬拜團長**: needs a `Role` enum change and still carries
  the module-wide permission. Each future team leader would need another role.

## 4. Testing

- Unit tests in `src/services/punch.service.test.ts` cover the list filter,
  manager lookups, and adding and removing managers.
- `e2e/12-admin-punch.spec.ts`:
  - an admin adds 黃美玲 (一般會員) as a manager;
  - she sees only that activity and does 補打卡, 無需出席, 還原, and a record
    deletion;
  - the API refuses her the roster, activity, date, share-link and manager
    endpoints and another activity;
  - after she is removed, she gets 403 and the admin area sends her to
    `/events`.
