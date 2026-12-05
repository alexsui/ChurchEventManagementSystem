# Punch Share Link — Design Document

| Item    | Details                                                         |
| :------ | :-------------------------------------------------------------- |
| Version | v1.0                                                            |
| Date    | 2026-12-05                                                      |
| Status  | In production                                                   |
| Scope   | Public read-only attendance table for one punch (打卡) activity |

---

## 1. Problem

Staff share punch attendance by exporting Excel and sending the file. They want
one link they can paste into a LINE group that always shows the latest
attendance, without asking viewers to log in or download anything.

## 2. Solution

Each punch activity can have one share token, stored in
`PunchActivity.shareToken` (nullable, unique). The public page
`/punch/shared/[token]` looks up the activity by token and renders the
attendance table on the server on every request.

- **Generate / regenerate**: `POST /api/punch-activities/[activityId]/share`
  needs `attendance:write`, the same as the other punch admin actions. Without
  a body it returns the existing token and creates one only if there is none,
  so an admin on a stale page cannot break a link that was already shared. With
  `{ "regenerate": true }` it writes a new token, and the previous link returns
  404 at once. The admin page shows the link in a 共用 dialog next to 匯出
  Excel; regenerating asks for confirmation.
- **Token**: `crypto.randomBytes(32)` encoded as base64url (43 characters,
  256 bits). The page rejects anything that does not match
  `^[A-Za-z0-9_-]{43}$` before it touches the database.
- **Read-only**: the page is a server component with no form, server action, or
  API of its own. `src/middleware.ts` answers anything other than GET/HEAD on
  `/punch/shared/*` with 405, so even a request that looks like a server action
  cannot reach the page.
- **Privacy**: `getPunchSharedStats` selects only titles, dates, names, punch
  dates and 無需出席 (exemption) dates from the database, and returns title,
  date range, rehearsal dates, and per member name, attended, eligible, rate,
  and a present / absent / 無需出席 (－) mark per date, left blank on dates
  the member is not on the roster. It never returns phone numbers,
  user or record ids, or who made up a punch. Join/leave dates are not returned,
  but blank "not on roster" cells and the eligible count reveal roughly when a
  member joined or left.
  The token is returned only by the admin detail API, never by
  `serializeActivity`, which also feeds the public punch page.
- **Indexing and previews**: `robots: noindex, nofollow`, `referrer: no-referrer`,
  and `title` / `og:title` = "<activity> 出席率" through `generateMetadata`.
  `htmlLimitedBots: /.*/` (already set) keeps that metadata in `<head>` for
  LINE.

## 3. Trade-offs

- The token is stored in plain text so admins can copy the link again later.
  Anyone with database access can already read the attendance data itself.
- Anyone who has the link can read the table until it is regenerated. There is
  no expiry and no "stop sharing" action yet.
- Members who have left still appear, with blank cells after their leave date.
- Users with only `attendance:read` can open the 共用 dialog and copy an
  existing link, but cannot create or regenerate one.
- It is a web page, not a spreadsheet: viewers cannot sort, filter, or chart.
