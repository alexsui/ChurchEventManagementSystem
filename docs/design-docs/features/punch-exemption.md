# Punch 無需出席 (Exemption) — Design Document

| Item    | Details                                                              |
| :------ | :------------------------------------------------------------------- |
| Version | v1.0                                                                 |
| Date    | 2026-12-05                                                           |
| Status  | In production (2026-12-05)                                           |
| Scope   | Excusing a punch (打卡) member from a rehearsal so it is not counted |

---

## 1. Problem

The attendance rate counted every rehearsal in a member's roster window. Not
every worship team member is needed at every rehearsal, so a member who was
told not to come was shown as absent, and their rate dropped. The team does not
rotate on a fixed schedule; most people come most of the time, and a few are
excused now and then.

## 2. Solution

A third per-date status, 無需出席 ("not needed"), next to 出席 (present) and
缺席 (absent). It is stored as one row per member per date in
`PunchExemption` (`memberId`, `date`, `createdById`, unique on
`memberId + date`; cascades with the member, `createdById` is set to null if
the admin's user is deleted).

- **Rate**: 應出席 (expected) = rehearsals in the member's roster window minus
  無需出席 dates they did not punch. 出席 is unchanged. The rule lives in one
  place, `src/lib/punch-attendance.ts` (`punchDayStatus`), used by
  `computePunchStats` in `src/services/punch.service.ts`, the admin dialog, the
  Excel export, and the public share page.
- **A punch wins**: if a member marked 無需出席 punches anyway (or an admin
  makes up a punch), the date counts as attended and expected, and the mark is
  deleted. Otherwise deleting a mistaken punch later would silently bring the
  mark back. Marking 無需出席 on a date the member already punched is refused
  (`ALREADY_PUNCHED`), so a punch and a mark normally do not coexist.
- **Rehearsal dates are unchanged**: a date is still a rehearsal only when
  someone punched. A 無需出席 mark on any other date (for example, one marked
  ahead of time) has no effect until that date becomes a rehearsal.
- **Who marks it**: anyone with `attendance:write`, the same permission as
  make-up punches (補打卡). Members cannot mark themselves, so the rate stays
  trustworthy. The admin who marked it is recorded and shown in the dialog,
  but never on the public share page.
- **When**: any date in the activity period and the member's roster window,
  before or after the fact. Make-up punches stay limited to today or earlier.
- **API**: `POST /api/punch-activities/[activityId]/members/[memberId]/exemptions`
  with `{ "date": "YYYY-MM-DD" }`, and
  `DELETE .../exemptions/[exemptionId]` to undo (還原). Error codes:
  `OUT_OF_RANGE`, `NOT_ON_ROSTER`, `ALREADY_PUNCHED`, `ALREADY_EXEMPT` (409),
  `EXEMPTION_NOT_FOUND` (404).
- **UI**: the member's 打卡紀錄 dialog lists every rehearsal in their window
  plus any punch or 無需出席 date, newest first. A 缺席 row has a 無需出席
  button; a 無需出席 row has 還原. The date picker at the top has 補打卡 and
  無需出席 side by side for dates not in the list (such as future ones).
- **Marks**: the share page and Excel export show ✓ present, ✗ absent,
  － 無需出席, and blank when the member was not on the roster that day.

## 3. Alternatives considered

- **A schedule (排班)**: admins pick who is expected for every rehearsal. Most
  precise, but it needs rehearsal dates to exist in advance and work every
  week. Rejected because the team does not rotate; exceptions are rare.
- **A target frequency per member** (e.g. twice a month): least work, but it
  cannot say which absences are excused.
- **Members excuse themselves**: no admin work, but members could erase their
  own absences, which makes the rate meaningless.
