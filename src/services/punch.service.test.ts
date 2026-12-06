import { describe, it, expect, vi, beforeEach } from "vitest";

const mockPrisma = vi.hoisted(() => ({
  punchActivity: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
  },
  punchMember: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  punchRecord: {
    findUnique: vi.fn(),
    create: vi.fn(),
    deleteMany: vi.fn(),
  },
  punchExemption: {
    create: vi.fn(),
    deleteMany: vi.fn(),
  },
  punchActivityManager: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    deleteMany: vi.fn(),
  },
  user: {
    findUnique: vi.fn(),
  },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

vi.mock("@/generated/prisma/client", () => ({
  Prisma: {
    PrismaClientKnownRequestError: class PrismaClientKnownRequestError extends Error {
      code: string;
      constructor(message: string, { code }: { code: string }) {
        super(message);
        this.code = code;
      }
    },
  },
}));

import { Prisma } from "@/generated/prisma/client";
import {
  taipeiToday,
  parseDateOnly,
  formatDateOnly,
  computePunchStats,
  createPunchActivity,
  addPunchMember,
  updatePunchMember,
  getPunchActivityDetail,
  getPunchActivityTitle,
  getTodayStatus,
  punchToday,
  deletePunchDate,
  makeUpPunch,
  deletePunchRecord,
  createPunchShareToken,
  regeneratePunchShareToken,
  getPunchSharedStats,
  exemptPunchDate,
  deletePunchExemption,
  listPunchActivities,
  isPunchActivityManager,
  managesAnyPunchActivity,
  addPunchManager,
  removePunchManager,
  PunchServiceError,
} from "./punch.service";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

const activity = {
  id: "act-1",
  title: "2027 敬拜團團練",
  startDate: d("2027-01-01"),
  endDate: d("2027-12-31"),
};

// 2027-03-10 10:00 Taipei = 02:00 UTC
const NOW = new Date("2027-03-10T02:00:00.000Z");

function prismaUniqueError() {
  const Err = Prisma.PrismaClientKnownRequestError as unknown as new (
    message: string,
    opts: { code: string }
  ) => Error;
  return new Err("Unique constraint failed", { code: "P2002" });
}

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toBeInstanceOf(PunchServiceError);
  await expect(promise).rejects.toMatchObject({ code });
}

describe("punch.service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("taipeiToday", () => {
    it("returns the Taipei calendar date, not the UTC date", () => {
      // 2027-01-01 16:30 UTC is 2027-01-02 00:30 in Taipei
      expect(taipeiToday(new Date("2027-01-01T16:30:00.000Z"))).toBe("2027-01-02");
      // 2027-01-01 15:59 UTC is still 2027-01-01 23:59 in Taipei
      expect(taipeiToday(new Date("2027-01-01T15:59:00.000Z"))).toBe("2027-01-01");
    });
  });

  describe("parseDateOnly / formatDateOnly", () => {
    it("round-trips a valid date", () => {
      const date = parseDateOnly("2027-02-28");
      expect(date.toISOString()).toBe("2027-02-28T00:00:00.000Z");
      expect(formatDateOnly(date)).toBe("2027-02-28");
    });

    it.each(["", "2027/01/01", "2027-1-1", "2027-02-30", "2027-13-01", "abc"])(
      "rejects %j",
      (value) => {
        expect(() => parseDateOnly(value)).toThrow(PunchServiceError);
      }
    );
  });

  describe("computePunchStats", () => {
    const dates = ["2027-01-05", "2027-01-12", "2027-02-02", "2027-03-02"];

    it("counts all rehearsals for a member who joined before the activity", () => {
      const stats = computePunchStats(dates, {
        joinedOn: "2026-12-15",
        leftOn: null,
        punchedDates: ["2027-01-05", "2027-02-02", "2027-03-02"],
      });
      expect(stats).toEqual({
        attendedDates: ["2027-01-05", "2027-02-02", "2027-03-02"],
        attended: 3,
        eligible: 4,
        rate: 0.75,
      });
    });

    it("only counts rehearsals on or after the join date for a mid-year joiner", () => {
      const stats = computePunchStats(dates, {
        joinedOn: "2027-02-02",
        leftOn: null,
        punchedDates: ["2027-02-02", "2027-03-02"],
      });
      expect(stats.eligible).toBe(2);
      expect(stats.attended).toBe(2);
      expect(stats.rate).toBe(1);
    });

    it("stops counting after the leave date (inclusive)", () => {
      const stats = computePunchStats(dates, {
        joinedOn: "2026-12-01",
        leftOn: "2027-01-12",
        punchedDates: ["2027-01-12"],
      });
      expect(stats.eligible).toBe(2);
      expect(stats.attended).toBe(1);
      expect(stats.rate).toBe(0.5);
    });

    it("ignores punches outside the membership window", () => {
      const stats = computePunchStats(dates, {
        joinedOn: "2027-02-01",
        leftOn: null,
        punchedDates: ["2027-01-05", "2027-02-02"],
      });
      expect(stats.attendedDates).toEqual(["2027-02-02"]);
      expect(stats.attended).toBe(1);
      expect(stats.eligible).toBe(2);
    });

    it("returns a null rate when there are no eligible rehearsals", () => {
      const stats = computePunchStats(dates, {
        joinedOn: "2027-06-01",
        leftOn: null,
        punchedDates: [],
      });
      expect(stats).toEqual({ attendedDates: [], attended: 0, eligible: 0, rate: null });
    });

    it("does not count a 無需出席 date the member skipped toward 應出席", () => {
      const stats = computePunchStats(dates, {
        joinedOn: "2026-12-15",
        leftOn: null,
        punchedDates: ["2027-01-05", "2027-02-02"],
        exemptDates: ["2027-01-12", "2027-03-02"],
      });
      expect(stats).toEqual({
        attendedDates: ["2027-01-05", "2027-02-02"],
        attended: 2,
        eligible: 2,
        rate: 1,
      });
    });

    it("counts a punch on a 無需出席 date as attended", () => {
      const stats = computePunchStats(dates, {
        joinedOn: "2026-12-15",
        leftOn: null,
        punchedDates: ["2027-01-05"],
        exemptDates: ["2027-01-05", "2027-01-12"],
      });
      expect(stats.attendedDates).toEqual(["2027-01-05"]);
      expect(stats.eligible).toBe(3);
    });

    it("ignores 無需出席 dates that are not rehearsals", () => {
      const stats = computePunchStats(dates, {
        joinedOn: "2026-12-15",
        leftOn: null,
        punchedDates: ["2027-01-05"],
        exemptDates: ["2027-04-06"],
      });
      expect(stats.eligible).toBe(4);
    });

    it("returns a null rate when every rehearsal is 無需出席", () => {
      const stats = computePunchStats(dates, {
        joinedOn: "2026-12-15",
        leftOn: null,
        punchedDates: [],
        exemptDates: dates,
      });
      expect(stats).toEqual({ attendedDates: [], attended: 0, eligible: 0, rate: null });
    });
  });

  describe("createPunchActivity", () => {
    it("rejects an empty title", async () => {
      await expectCode(
        createPunchActivity({ title: "  ", startDate: "2027-01-01", endDate: "2027-12-31" }),
        "INVALID_INPUT"
      );
    });

    it("rejects an end date before the start date", async () => {
      await expectCode(
        createPunchActivity({ title: "x", startDate: "2027-12-31", endDate: "2027-01-01" }),
        "INVALID_INPUT"
      );
    });

    it("creates an activity with date-only values", async () => {
      mockPrisma.punchActivity.create.mockResolvedValue(activity);
      await createPunchActivity({
        title: " 2027 敬拜團團練 ",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
      });
      expect(mockPrisma.punchActivity.create).toHaveBeenCalledWith({
        data: { title: "2027 敬拜團團練", startDate: d("2027-01-01"), endDate: d("2027-12-31") },
      });
    });
  });

  describe("addPunchMember", () => {
    it("throws NOT_FOUND when the activity does not exist", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(null);
      await expectCode(
        addPunchMember("missing", { userId: "u1", joinedOn: "2027-01-01" }),
        "NOT_FOUND"
      );
    });

    it("throws USER_NOT_FOUND when the user does not exist", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.user.findUnique.mockResolvedValue(null);
      await expectCode(
        addPunchMember("act-1", { userId: "ghost", joinedOn: "2027-01-01" }),
        "USER_NOT_FOUND"
      );
    });

    it("throws ALREADY_MEMBER on a duplicate", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.user.findUnique.mockResolvedValue({ id: "u1" });
      mockPrisma.punchMember.create.mockRejectedValue(prismaUniqueError());
      await expectCode(
        addPunchMember("act-1", { userId: "u1", joinedOn: "2027-01-01" }),
        "ALREADY_MEMBER"
      );
    });
  });

  describe("updatePunchMember", () => {
    it("rejects a leave date before the join date", async () => {
      mockPrisma.punchMember.findFirst.mockResolvedValue({ id: "m1" });
      await expectCode(
        updatePunchMember("act-1", "m1", { joinedOn: "2027-03-01", leftOn: "2027-02-01" }),
        "INVALID_INPUT"
      );
    });

    it("throws MEMBER_NOT_FOUND for a member of another activity", async () => {
      mockPrisma.punchMember.findFirst.mockResolvedValue(null);
      await expectCode(
        updatePunchMember("act-1", "m-other", { joinedOn: "2027-01-01", leftOn: null }),
        "MEMBER_NOT_FOUND"
      );
    });
  });

  describe("getPunchActivityTitle", () => {
    it("returns the title, or null when the activity does not exist", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValueOnce({ title: "2027 敬拜團團練" });
      expect(await getPunchActivityTitle("act-1")).toBe("2027 敬拜團團練");
      expect(mockPrisma.punchActivity.findUnique).toHaveBeenCalledWith({
        where: { id: "act-1" },
        select: { title: true },
      });

      mockPrisma.punchActivity.findUnique.mockResolvedValueOnce(null);
      expect(await getPunchActivityTitle("missing")).toBeNull();
    });
  });

  describe("getPunchActivityDetail", () => {
    it("derives rehearsal dates from records and computes per-member stats", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue({
        ...activity,
        managers: [],
        shareToken: "admin-sees-token",
        members: [
          {
            id: "m1",
            userId: "u1",
            joinedOn: d("2026-12-01"),
            leftOn: null,
            user: { name: "劉大華", phone: "0972345678" },
            records: [{ date: d("2027-01-05") }, { date: d("2027-01-12") }],
            exemptions: [],
          },
          {
            id: "m2",
            userId: "u2",
            joinedOn: d("2027-01-10"),
            leftOn: null,
            user: { name: "趙雅婷", phone: null },
            records: [{ date: d("2027-01-12") }],
            exemptions: [],
          },
        ],
      });

      const detail = await getPunchActivityDetail("act-1");

      expect(detail.startDate).toBe("2027-01-01");
      expect(detail.shareToken).toBe("admin-sees-token");
      expect(detail.dates).toEqual([
        { date: "2027-01-05", count: 1 },
        { date: "2027-01-12", count: 2 },
      ]);
      expect(detail.members[0]).toMatchObject({
        name: "劉大華",
        attended: 2,
        eligible: 2,
        rate: 1,
      });
      expect(detail.members[1]).toMatchObject({
        name: "趙雅婷",
        joinedOn: "2027-01-10",
        attended: 1,
        eligible: 1,
        rate: 1,
      });
    });

    it("lists each member's records, marking admin make-up punches", async () => {
      const punchedAt = new Date("2027-01-05T11:00:00.000Z");
      mockPrisma.punchActivity.findUnique.mockResolvedValue({
        ...activity,
        managers: [],
        members: [
          {
            id: "m1",
            userId: "u1",
            joinedOn: d("2027-01-01"),
            leftOn: null,
            user: { name: "劉大華", phone: null },
            records: [
              { id: "r2", date: d("2027-01-12"), punchedAt, punchedBy: { name: "Grace" } },
              { id: "r1", date: d("2027-01-05"), punchedAt, punchedBy: null },
            ],
            exemptions: [],
          },
        ],
      });

      const detail = await getPunchActivityDetail("act-1");

      expect(detail.members[0].records).toEqual([
        { id: "r2", date: "2027-01-12", punchedAt, punchedBy: { name: "Grace" } },
        { id: "r1", date: "2027-01-05", punchedAt, punchedBy: null },
      ]);
    });
  });

  describe("getPunchActivityDetail with 無需出席", () => {
    it("lists exemptions (incl. future ones) and leaves them out of 應出席", async () => {
      const punchedAt = new Date("2027-01-05T11:00:00.000Z");
      mockPrisma.punchActivity.findUnique.mockResolvedValue({
        ...activity,
        managers: [],
        members: [
          {
            id: "m1",
            userId: "u1",
            joinedOn: d("2027-01-01"),
            leftOn: null,
            user: { name: "劉大華", phone: null },
            records: [{ id: "r1", date: d("2027-01-05"), punchedAt, punchedBy: null }],
            exemptions: [
              { id: "e2", date: d("2027-03-02"), createdBy: null },
              { id: "e1", date: d("2027-01-12"), createdBy: { name: "Grace" } },
            ],
          },
          {
            id: "m2",
            userId: "u2",
            joinedOn: d("2027-01-01"),
            leftOn: null,
            user: { name: "趙雅婷", phone: null },
            records: [{ id: "r2", date: d("2027-01-12"), punchedAt, punchedBy: null }],
            exemptions: [],
          },
        ],
      });

      const detail = await getPunchActivityDetail("act-1");

      expect(
        mockPrisma.punchActivity.findUnique.mock.calls[0][0].include.members.include
      ).toHaveProperty("exemptions");
      expect(detail.dates.map((x) => x.date)).toEqual(["2027-01-05", "2027-01-12"]);
      expect(detail.members[0]).toMatchObject({ attended: 1, eligible: 1, rate: 1 });
      expect(detail.members[0].exemptions).toEqual([
        { id: "e2", date: "2027-03-02", createdBy: null },
        { id: "e1", date: "2027-01-12", createdBy: { name: "Grace" } },
      ]);
      expect(detail.members[1]).toMatchObject({ attended: 1, eligible: 2, rate: 0.5 });
    });
  });

  describe("getPunchActivityDetail managers", () => {
    it("lists the activity's managers with their names", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue({
        ...activity,
        members: [],
        managers: [{ userId: "u9", user: { name: "世宏" } }],
      });

      const detail = await getPunchActivityDetail("act-1");

      expect(detail.managers).toEqual([{ userId: "u9", name: "世宏" }]);
    });
  });

  describe("listPunchActivities", () => {
    it("lists every activity by default", async () => {
      mockPrisma.punchActivity.findMany.mockResolvedValue([
        { ...activity, _count: { members: 3 } },
      ]);

      const list = await listPunchActivities();

      expect(mockPrisma.punchActivity.findMany.mock.calls[0][0].where).toBeUndefined();
      expect(list).toEqual([
        {
          id: "act-1",
          title: "2027 敬拜團團練",
          startDate: "2027-01-01",
          endDate: "2027-12-31",
          memberCount: 3,
        },
      ]);
    });

    it("lists nothing for an empty user id instead of every activity", async () => {
      expect(await listPunchActivities({ managedBy: "" })).toEqual([]);
      expect(await listPunchActivities({ managedBy: undefined })).toEqual([]);
      expect(mockPrisma.punchActivity.findMany).not.toHaveBeenCalled();
    });

    it("lists only the activities the user manages", async () => {
      mockPrisma.punchActivity.findMany.mockResolvedValue([]);

      await listPunchActivities({ managedBy: "u9" });

      expect(mockPrisma.punchActivity.findMany.mock.calls[0][0].where).toEqual({
        managers: { some: { userId: "u9" } },
      });
    });
  });

  describe("isPunchActivityManager / managesAnyPunchActivity", () => {
    it("is true only for a manager of that activity", async () => {
      mockPrisma.punchActivityManager.findUnique.mockResolvedValueOnce({ id: "pm1" });
      expect(await isPunchActivityManager("act-1", "u9")).toBe(true);
      expect(mockPrisma.punchActivityManager.findUnique.mock.calls[0][0].where).toEqual({
        activityId_userId: { activityId: "act-1", userId: "u9" },
      });

      mockPrisma.punchActivityManager.findUnique.mockResolvedValueOnce(null);
      expect(await isPunchActivityManager("act-2", "u9")).toBe(false);
    });

    it("tells whether the user manages any activity", async () => {
      mockPrisma.punchActivityManager.findFirst.mockResolvedValueOnce({ id: "pm1" });
      expect(await managesAnyPunchActivity("u9")).toBe(true);
      expect(mockPrisma.punchActivityManager.findFirst.mock.calls[0][0].where).toEqual({
        userId: "u9",
      });

      mockPrisma.punchActivityManager.findFirst.mockResolvedValueOnce(null);
      expect(await managesAnyPunchActivity("u1")).toBe(false);
    });

    it("is false for an empty user id without querying", async () => {
      expect(await isPunchActivityManager("act-1", "")).toBe(false);
      expect(await managesAnyPunchActivity("")).toBe(false);
      expect(mockPrisma.punchActivityManager.findUnique).not.toHaveBeenCalled();
      expect(mockPrisma.punchActivityManager.findFirst).not.toHaveBeenCalled();
    });
  });

  describe("addPunchManager", () => {
    it("throws NOT_FOUND when the activity does not exist", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(null);
      await expectCode(addPunchManager("missing", "u9"), "NOT_FOUND");
    });

    it("throws USER_NOT_FOUND when the user does not exist", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.user.findUnique.mockResolvedValue(null);
      await expectCode(addPunchManager("act-1", "ghost"), "USER_NOT_FOUND");
      expect(mockPrisma.punchActivityManager.create).not.toHaveBeenCalled();
    });

    it("throws ALREADY_MANAGER on a duplicate", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.user.findUnique.mockResolvedValue({ name: "世宏" });
      mockPrisma.punchActivityManager.create.mockRejectedValue(prismaUniqueError());
      await expectCode(addPunchManager("act-1", "u9"), "ALREADY_MANAGER");
    });

    it("adds the manager and returns their name", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.user.findUnique.mockResolvedValue({ name: "世宏" });
      mockPrisma.punchActivityManager.create.mockResolvedValue({ id: "pm1" });

      expect(await addPunchManager("act-1", "u9")).toEqual({ userId: "u9", name: "世宏" });
      expect(mockPrisma.punchActivityManager.create).toHaveBeenCalledWith({
        data: { activityId: "act-1", userId: "u9" },
      });
    });
  });

  describe("removePunchManager", () => {
    it("throws NOT_FOUND when the activity does not exist", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(null);
      await expectCode(removePunchManager("missing", "u9"), "NOT_FOUND");
    });

    it("throws MANAGER_NOT_FOUND when the user is not a manager", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.punchActivityManager.deleteMany.mockResolvedValue({ count: 0 });
      await expectCode(removePunchManager("act-1", "u1"), "MANAGER_NOT_FOUND");
    });

    it("removes only that activity's manager row", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.punchActivityManager.deleteMany.mockResolvedValue({ count: 1 });

      await removePunchManager("act-1", "u9");

      expect(mockPrisma.punchActivityManager.deleteMany).toHaveBeenCalledWith({
        where: { activityId: "act-1", userId: "u9" },
      });
    });
  });

  describe("getTodayStatus", () => {
    it("never exposes the share token on the public punch page", async () => {
      const shared = { ...activity, shareToken: "s".repeat(43) };
      mockPrisma.punchActivity.findUnique.mockResolvedValue(shared);
      mockPrisma.punchMember.findUnique.mockResolvedValue({
        id: "m1",
        joinedOn: d("2027-01-01"),
        leftOn: null,
      });
      mockPrisma.punchRecord.findUnique.mockResolvedValue(null);

      for (const userId of [undefined, "u1"]) {
        const result = await getTodayStatus("act-1", userId, NOW);
        expect(JSON.stringify(result)).not.toContain("s".repeat(43));
      }
    });

    it("returns NOT_LOGGED_IN without a user", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      const result = await getTodayStatus("act-1", undefined, NOW);
      expect(result.status).toBe("NOT_LOGGED_IN");
      expect(result.today).toBe("2027-03-10");
      expect(result.activity).toEqual({
        id: "act-1",
        title: "2027 敬拜團團練",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
      });
    });

    it("returns PUNCHED with the time when already punched today", async () => {
      const punchedAt = new Date("2027-03-10T01:00:00.000Z");
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.punchMember.findUnique.mockResolvedValue({
        id: "m1",
        joinedOn: d("2027-01-01"),
        leftOn: null,
      });
      mockPrisma.punchRecord.findUnique.mockResolvedValue({ punchedAt });
      const result = await getTodayStatus("act-1", "u1", NOW);
      expect(result.status).toBe("PUNCHED");
      expect(result.punchedAt).toEqual(punchedAt);
    });

    it("returns READY for an active member who has not punched", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.punchMember.findUnique.mockResolvedValue({
        id: "m1",
        joinedOn: d("2027-01-01"),
        leftOn: null,
      });
      mockPrisma.punchRecord.findUnique.mockResolvedValue(null);
      const result = await getTodayStatus("act-1", "u1", NOW);
      expect(result.status).toBe("READY");
    });
  });

  describe("punchToday", () => {
    it("throws NOT_FOUND when the activity does not exist", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(null);
      await expectCode(punchToday("missing", "u1", NOW), "NOT_FOUND");
    });

    it("throws OUT_OF_RANGE before the activity starts", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      await expectCode(
        punchToday("act-1", "u1", new Date("2026-12-31T02:00:00.000Z")),
        "OUT_OF_RANGE"
      );
    });

    it("throws NOT_MEMBER when the user is not on the roster", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.punchMember.findUnique.mockResolvedValue(null);
      await expectCode(punchToday("act-1", "u1", NOW), "NOT_MEMBER");
    });

    it("throws NOT_MEMBER when the member joins in the future", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.punchMember.findUnique.mockResolvedValue({
        id: "m1",
        joinedOn: d("2027-04-01"),
        leftOn: null,
      });
      await expectCode(punchToday("act-1", "u1", NOW), "NOT_MEMBER");
    });

    it("throws NOT_MEMBER when the member has left", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.punchMember.findUnique.mockResolvedValue({
        id: "m1",
        joinedOn: d("2027-01-01"),
        leftOn: d("2027-03-09"),
      });
      await expectCode(punchToday("act-1", "u1", NOW), "NOT_MEMBER");
    });

    it("records today's Taipei date for an active member", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.punchMember.findUnique.mockResolvedValue({
        id: "m1",
        joinedOn: d("2027-01-01"),
        leftOn: d("2027-03-10"),
      });
      mockPrisma.punchRecord.create.mockResolvedValue({ id: "r1" });

      await punchToday("act-1", "u1", NOW);

      expect(mockPrisma.punchMember.findUnique).toHaveBeenCalledWith({
        where: { activityId_userId: { activityId: "act-1", userId: "u1" } },
      });
      expect(mockPrisma.punchRecord.create).toHaveBeenCalledWith({
        data: { memberId: "m1", date: d("2027-03-10") },
      });
    });

    it("clears a 無需出席 mark on that date (the punch wins)", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.punchMember.findUnique.mockResolvedValue({
        id: "m1",
        joinedOn: d("2027-01-01"),
        leftOn: null,
      });
      mockPrisma.punchRecord.create.mockResolvedValue({ id: "r1" });

      await punchToday("act-1", "u1", NOW);

      expect(mockPrisma.punchExemption.deleteMany).toHaveBeenCalledWith({
        where: { memberId: "m1", date: d("2027-03-10") },
      });
    });

    it("throws ALREADY_PUNCHED on a second punch the same day", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.punchMember.findUnique.mockResolvedValue({
        id: "m1",
        joinedOn: d("2027-01-01"),
        leftOn: null,
      });
      mockPrisma.punchRecord.create.mockRejectedValue(prismaUniqueError());
      await expectCode(punchToday("act-1", "u1", NOW), "ALREADY_PUNCHED");
    });
  });

  describe("deletePunchDate", () => {
    it("deletes all records of the activity on that date", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.punchRecord.deleteMany.mockResolvedValue({ count: 3 });
      const result = await deletePunchDate("act-1", "2027-03-10");
      expect(mockPrisma.punchRecord.deleteMany).toHaveBeenCalledWith({
        where: { date: d("2027-03-10"), member: { activityId: "act-1" } },
      });
      expect(result).toEqual({ count: 3 });
    });

    it("rejects an invalid date", async () => {
      await expectCode(deletePunchDate("act-1", "2027-02-30"), "INVALID_DATE");
    });
  });

  describe("makeUpPunch", () => {
    const member = {
      id: "m1",
      activityId: "act-1",
      joinedOn: d("2027-01-10"),
      leftOn: d("2027-06-30"),
    };

    beforeEach(() => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.punchMember.findFirst.mockResolvedValue(member);
    });

    it("throws MEMBER_NOT_FOUND for a member of another activity", async () => {
      mockPrisma.punchMember.findFirst.mockResolvedValue(null);
      await expectCode(
        makeUpPunch("act-1", "m9", "2027-03-01", "admin-1", NOW),
        "MEMBER_NOT_FOUND"
      );
    });

    it("rejects an invalid date", async () => {
      await expectCode(makeUpPunch("act-1", "m1", "2027-02-30", "admin-1", NOW), "INVALID_DATE");
    });

    it("throws OUT_OF_RANGE for a date outside the activity period", async () => {
      mockPrisma.punchMember.findFirst.mockResolvedValue({ ...member, joinedOn: d("2026-01-01") });
      await expectCode(makeUpPunch("act-1", "m1", "2026-12-31", "admin-1", NOW), "OUT_OF_RANGE");
    });

    it("throws FUTURE_DATE for a date after today (Taipei)", async () => {
      await expectCode(makeUpPunch("act-1", "m1", "2027-03-11", "admin-1", NOW), "FUTURE_DATE");
    });

    it("throws NOT_ON_ROSTER before the join date", async () => {
      await expectCode(makeUpPunch("act-1", "m1", "2027-01-09", "admin-1", NOW), "NOT_ON_ROSTER");
    });

    it("throws NOT_ON_ROSTER after the leave date", async () => {
      const later = new Date("2027-08-01T02:00:00.000Z");
      await expectCode(makeUpPunch("act-1", "m1", "2027-07-01", "admin-1", later), "NOT_ON_ROSTER");
    });

    it("creates a record on that date, attributed to the admin", async () => {
      mockPrisma.punchRecord.create.mockResolvedValue({ id: "r1" });

      await makeUpPunch("act-1", "m1", "2027-03-10", "admin-1", NOW);

      expect(mockPrisma.punchMember.findFirst).toHaveBeenCalledWith({
        where: { id: "m1", activityId: "act-1" },
      });
      expect(mockPrisma.punchRecord.create).toHaveBeenCalledWith({
        data: { memberId: "m1", date: d("2027-03-10"), punchedById: "admin-1" },
      });
    });

    it("clears a 無需出席 mark on that date (the punch wins)", async () => {
      mockPrisma.punchRecord.create.mockResolvedValue({ id: "r1" });

      await makeUpPunch("act-1", "m1", "2027-03-01", "admin-1", NOW);

      expect(mockPrisma.punchExemption.deleteMany).toHaveBeenCalledWith({
        where: { memberId: "m1", date: d("2027-03-01") },
      });
    });

    it("throws ALREADY_PUNCHED when the member already has a record that day", async () => {
      mockPrisma.punchRecord.create.mockRejectedValue(prismaUniqueError());
      await expectCode(makeUpPunch("act-1", "m1", "2027-03-01", "admin-1", NOW), "ALREADY_PUNCHED");
      // A failed punch leaves any 無需出席 mark alone
      expect(mockPrisma.punchExemption.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe("deletePunchRecord", () => {
    it("deletes the record only within that member", async () => {
      mockPrisma.punchMember.findFirst.mockResolvedValue({ id: "m1" });
      mockPrisma.punchRecord.deleteMany.mockResolvedValue({ count: 1 });

      await deletePunchRecord("act-1", "m1", "r1");

      expect(mockPrisma.punchRecord.deleteMany).toHaveBeenCalledWith({
        where: { id: "r1", memberId: "m1" },
      });
    });

    it("throws MEMBER_NOT_FOUND for a member of another activity", async () => {
      mockPrisma.punchMember.findFirst.mockResolvedValue(null);
      await expectCode(deletePunchRecord("act-1", "m9", "r1"), "MEMBER_NOT_FOUND");
    });

    it("throws RECORD_NOT_FOUND when the record is not this member's", async () => {
      mockPrisma.punchMember.findFirst.mockResolvedValue({ id: "m1" });
      mockPrisma.punchRecord.deleteMany.mockResolvedValue({ count: 0 });
      await expectCode(deletePunchRecord("act-1", "m1", "r9"), "RECORD_NOT_FOUND");
    });
  });

  describe("exemptPunchDate", () => {
    const member = {
      id: "m1",
      activityId: "act-1",
      joinedOn: d("2027-01-10"),
      leftOn: d("2027-06-30"),
    };

    beforeEach(() => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.punchMember.findFirst.mockResolvedValue(member);
      mockPrisma.punchRecord.findUnique.mockResolvedValue(null);
    });

    it("throws NOT_FOUND when the activity does not exist", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(null);
      await expectCode(exemptPunchDate("act-9", "m1", "2027-03-01", "admin-1"), "NOT_FOUND");
    });

    it("throws MEMBER_NOT_FOUND for a member of another activity", async () => {
      mockPrisma.punchMember.findFirst.mockResolvedValue(null);
      await expectCode(exemptPunchDate("act-1", "m9", "2027-03-01", "admin-1"), "MEMBER_NOT_FOUND");
    });

    it("rejects an invalid date", async () => {
      await expectCode(exemptPunchDate("act-1", "m1", "2027-02-30", "admin-1"), "INVALID_DATE");
    });

    it("throws OUT_OF_RANGE for a date outside the activity period", async () => {
      mockPrisma.punchMember.findFirst.mockResolvedValue({ ...member, leftOn: null });
      await expectCode(exemptPunchDate("act-1", "m1", "2028-01-01", "admin-1"), "OUT_OF_RANGE");
    });

    it("throws NOT_ON_ROSTER outside the member's window", async () => {
      await expectCode(exemptPunchDate("act-1", "m1", "2027-01-09", "admin-1"), "NOT_ON_ROSTER");
      await expectCode(exemptPunchDate("act-1", "m1", "2027-07-01", "admin-1"), "NOT_ON_ROSTER");
    });

    it("throws ALREADY_PUNCHED when the member punched that day", async () => {
      mockPrisma.punchRecord.findUnique.mockResolvedValue({ id: "r1" });
      await expectCode(exemptPunchDate("act-1", "m1", "2027-03-01", "admin-1"), "ALREADY_PUNCHED");
      expect(mockPrisma.punchRecord.findUnique).toHaveBeenCalledWith({
        where: { memberId_date: { memberId: "m1", date: d("2027-03-01") } },
      });
      expect(mockPrisma.punchExemption.create).not.toHaveBeenCalled();
    });

    it("marks a future date, attributed to the admin", async () => {
      mockPrisma.punchExemption.create.mockResolvedValue({ id: "e1" });

      await exemptPunchDate("act-1", "m1", "2027-05-04", "admin-1");

      expect(mockPrisma.punchExemption.create).toHaveBeenCalledWith({
        data: { memberId: "m1", date: d("2027-05-04"), createdById: "admin-1" },
      });
    });

    it("throws ALREADY_EXEMPT when the date is already marked", async () => {
      mockPrisma.punchExemption.create.mockRejectedValue(prismaUniqueError());
      await expectCode(exemptPunchDate("act-1", "m1", "2027-03-01", "admin-1"), "ALREADY_EXEMPT");
    });
  });

  describe("deletePunchExemption", () => {
    it("deletes the exemption only within that member", async () => {
      mockPrisma.punchMember.findFirst.mockResolvedValue({ id: "m1" });
      mockPrisma.punchExemption.deleteMany.mockResolvedValue({ count: 1 });

      await deletePunchExemption("act-1", "m1", "e1");

      expect(mockPrisma.punchMember.findFirst).toHaveBeenCalledWith({
        where: { id: "m1", activityId: "act-1" },
      });
      expect(mockPrisma.punchExemption.deleteMany).toHaveBeenCalledWith({
        where: { id: "e1", memberId: "m1" },
      });
    });

    it("throws MEMBER_NOT_FOUND for a member of another activity", async () => {
      mockPrisma.punchMember.findFirst.mockResolvedValue(null);
      await expectCode(deletePunchExemption("act-1", "m9", "e1"), "MEMBER_NOT_FOUND");
    });

    it("throws EXEMPTION_NOT_FOUND when the exemption is not this member's", async () => {
      mockPrisma.punchMember.findFirst.mockResolvedValue({ id: "m1" });
      mockPrisma.punchExemption.deleteMany.mockResolvedValue({ count: 0 });
      await expectCode(deletePunchExemption("act-1", "m1", "e9"), "EXEMPTION_NOT_FOUND");
    });
  });

  describe("createPunchShareToken", () => {
    it("throws NOT_FOUND when the activity does not exist", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(null);
      await expectCode(createPunchShareToken("missing"), "NOT_FOUND");
      expect(mockPrisma.punchActivity.updateMany).not.toHaveBeenCalled();
    });

    it("creates a token only when there is none, and returns the stored one", async () => {
      mockPrisma.punchActivity.findUnique
        .mockResolvedValueOnce(activity)
        .mockResolvedValueOnce({ shareToken: "stored-token" });
      mockPrisma.punchActivity.updateMany.mockResolvedValue({ count: 1 });

      const result = await createPunchShareToken("act-1");

      const call = mockPrisma.punchActivity.updateMany.mock.calls[0][0];
      expect(call.where).toEqual({ id: "act-1", shareToken: null });
      expect(call.data.shareToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(result).toEqual({ shareToken: "stored-token" });
    });

    it("keeps an existing link instead of replacing it", async () => {
      mockPrisma.punchActivity.findUnique
        .mockResolvedValueOnce({ ...activity, shareToken: "existing-token" })
        .mockResolvedValueOnce({ shareToken: "existing-token" });
      mockPrisma.punchActivity.updateMany.mockResolvedValue({ count: 0 });

      expect(await createPunchShareToken("act-1")).toEqual({ shareToken: "existing-token" });
      expect(mockPrisma.punchActivity.update).not.toHaveBeenCalled();
    });
  });

  describe("regeneratePunchShareToken", () => {
    it("throws NOT_FOUND when the activity does not exist", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(null);
      await expectCode(regeneratePunchShareToken("missing"), "NOT_FOUND");
      expect(mockPrisma.punchActivity.update).not.toHaveBeenCalled();
    });

    it("stores a new random 256-bit base64url token each time", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(activity);
      mockPrisma.punchActivity.update.mockResolvedValue({});

      const first = await regeneratePunchShareToken("act-1");
      const second = await regeneratePunchShareToken("act-1");

      expect(first.shareToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(second.shareToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(second.shareToken).not.toBe(first.shareToken);
      expect(mockPrisma.punchActivity.update).toHaveBeenLastCalledWith({
        where: { id: "act-1" },
        data: { shareToken: second.shareToken },
      });
    });
  });

  describe("getPunchSharedStats", () => {
    const TOKEN = "A".repeat(42) + "_";

    function expectNoWrites() {
      for (const model of Object.values(mockPrisma)) {
        for (const [name, fn] of Object.entries(model)) {
          if (!name.startsWith("find")) expect(fn).not.toHaveBeenCalled();
        }
      }
    }

    it("returns null for a malformed token without querying the database", async () => {
      for (const token of ["", "short", "A".repeat(44), "A".repeat(42) + "!"]) {
        expect(await getPunchSharedStats(token)).toBeNull();
      }
      expect(mockPrisma.punchActivity.findUnique).not.toHaveBeenCalled();
    });

    it("returns null for an unknown (e.g. regenerated) token", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(null);
      expect(await getPunchSharedStats(TOKEN)).toBeNull();
      expect(mockPrisma.punchActivity.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { shareToken: TOKEN } })
      );
    });

    it("never selects personal data or ids from the database", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValue(null);
      await getPunchSharedStats(TOKEN);
      const { select } = mockPrisma.punchActivity.findUnique.mock.calls[0][0];
      const selected = JSON.stringify(select);
      for (const field of ["phone", "email", "userId", "punchedBy", "shareToken", '"id"']) {
        expect(selected).not.toContain(field);
      }
    });

    it("returns names and attendance only, read-only", async () => {
      const punchedAt = new Date("2027-01-05T11:00:00.000Z");
      // Extra fields (phone, ids) are included to prove the output is a whitelist
      mockPrisma.punchActivity.findUnique.mockResolvedValueOnce({
        ...activity,
        shareToken: TOKEN,
        members: [
          {
            id: "m1",
            userId: "u1",
            joinedOn: d("2027-01-01"),
            leftOn: null,
            user: { name: "劉大華", phone: "0972345678" },
            records: [{ id: "r1", date: d("2027-01-05"), punchedAt, punchedBy: { name: "Grace" } }],
            exemptions: [],
          },
          {
            id: "m2",
            userId: "u2",
            joinedOn: d("2027-01-10"),
            leftOn: null,
            user: { name: "趙雅婷", phone: "0911222333" },
            records: [{ id: "r2", date: d("2027-01-12"), punchedAt, punchedBy: null }],
            exemptions: [],
          },
        ],
      });

      const stats = await getPunchSharedStats(TOKEN);

      expect(stats).toEqual({
        title: "2027 敬拜團團練",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
        dates: ["2027-01-05", "2027-01-12"],
        members: [
          {
            name: "劉大華",
            attended: 1,
            eligible: 2,
            rate: 0.5,
            attendance: ["present", "absent"],
          },
          {
            name: "趙雅婷",
            attended: 1,
            eligible: 1,
            rate: 1,
            attendance: [null, "present"],
          },
        ],
      });
      const json = JSON.stringify(stats);
      for (const secret of ["0972345678", "0911222333", "u1", "m1", "r1", "Grace", TOKEN]) {
        expect(json).not.toContain(secret);
      }
      expectNoWrites();
    });

    it("shows 無需出席 dates as exempt, without who marked them", async () => {
      mockPrisma.punchActivity.findUnique.mockResolvedValueOnce({
        ...activity,
        members: [
          {
            joinedOn: d("2027-01-01"),
            leftOn: null,
            user: { name: "劉大華" },
            records: [{ date: d("2027-01-05") }],
            exemptions: [{ date: d("2027-01-12") }],
          },
          {
            joinedOn: d("2027-01-01"),
            leftOn: null,
            user: { name: "趙雅婷" },
            records: [{ date: d("2027-01-12") }],
            exemptions: [],
          },
        ],
      });

      const stats = await getPunchSharedStats(TOKEN);

      const { select } = mockPrisma.punchActivity.findUnique.mock.calls[0][0];
      expect(select.members.select.exemptions).toEqual({ select: { date: true } });
      expect(stats?.members).toEqual([
        { name: "劉大華", attended: 1, eligible: 1, rate: 1, attendance: ["present", "exempt"] },
        { name: "趙雅婷", attended: 1, eligible: 2, rate: 0.5, attendance: ["absent", "present"] },
      ]);
      expectNoWrites();
    });
  });
});
