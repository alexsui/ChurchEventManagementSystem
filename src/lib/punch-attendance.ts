/**
 * Per-date attendance rule for 打卡 activities, shared by the service (rates), the admin
 * page, the Excel export, and the public share page. Dates are "YYYY-MM-DD" strings.
 */

/** null = not on the roster that day (blank cell). */
export type PunchDayStatus = "present" | "absent" | "exempt" | null;

export interface PunchMemberDays {
  joinedOn: string;
  leftOn: string | null;
  punchedDates: string[];
  /** 無需出席 dates */
  exemptDates?: string[];
}

/** A member is active on a date when joinedOn <= date <= leftOn (leftOn empty = still a member). */
export function isActiveOn(date: string, joinedOn: string, leftOn: string | null): boolean {
  return joinedOn <= date && (leftOn === null || date <= leftOn);
}

/** A punch wins over 無需出席: someone who came anyway counts as present. */
export function punchDayStatus(date: string, member: PunchMemberDays): PunchDayStatus {
  if (!isActiveOn(date, member.joinedOn, member.leftOn)) return null;
  if (member.punchedDates.includes(date)) return "present";
  if (member.exemptDates?.includes(date)) return "exempt";
  return "absent";
}

/** Cell marks used by the Excel export and the share page. */
export const PUNCH_MARK: Record<Exclude<PunchDayStatus, null>, string> = {
  present: "✓",
  absent: "✗",
  exempt: "－",
};
