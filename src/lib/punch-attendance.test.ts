import { describe, it, expect } from "vitest";
import { isActiveOn, punchDayStatus } from "./punch-attendance";

describe("punch-attendance", () => {
  describe("isActiveOn", () => {
    it("includes the join and leave dates", () => {
      expect(isActiveOn("2027-01-10", "2027-01-10", "2027-02-01")).toBe(true);
      expect(isActiveOn("2027-02-01", "2027-01-10", "2027-02-01")).toBe(true);
      expect(isActiveOn("2027-01-09", "2027-01-10", null)).toBe(false);
      expect(isActiveOn("2027-02-02", "2027-01-10", "2027-02-01")).toBe(false);
    });
  });

  describe("punchDayStatus", () => {
    const member = {
      joinedOn: "2027-01-10",
      leftOn: "2027-06-30",
      punchedDates: ["2027-01-12", "2027-01-19"],
      exemptDates: ["2027-01-19", "2027-01-26"],
    };

    it("is null outside the roster window, even with a punch or 無需出席", () => {
      expect(punchDayStatus("2027-01-05", { ...member, punchedDates: ["2027-01-05"] })).toBeNull();
      expect(punchDayStatus("2027-07-01", { ...member, exemptDates: ["2027-07-01"] })).toBeNull();
    });

    it("is present when punched", () => {
      expect(punchDayStatus("2027-01-12", member)).toBe("present");
    });

    it("is present when punched on a 無需出席 date (the punch wins)", () => {
      expect(punchDayStatus("2027-01-19", member)).toBe("present");
    });

    it("is exempt on a 無需出席 date without a punch", () => {
      expect(punchDayStatus("2027-01-26", member)).toBe("exempt");
    });

    it("is absent otherwise, including when no 無需出席 dates are given", () => {
      expect(punchDayStatus("2027-02-02", member)).toBe("absent");
      expect(punchDayStatus("2027-01-26", { ...member, exemptDates: undefined })).toBe("absent");
    });
  });
});
