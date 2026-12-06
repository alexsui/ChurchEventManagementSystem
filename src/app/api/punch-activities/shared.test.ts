import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  hasPermission: vi.fn(),
  isPunchActivityManager: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));

vi.mock("@/lib/authorization", () => ({
  hasPermission: mocks.hasPermission,
  assertActive: (user: { isActive?: boolean }) =>
    user.isActive === false
      ? Response.json({ error: "Account is inactive" }, { status: 403 })
      : null,
}));

vi.mock("@/services/punch.service", () => ({
  PunchServiceError: class PunchServiceError extends Error {},
  isPunchActivityManager: mocks.isPunchActivityManager,
}));

import { authorizePunchActivity } from "./shared";

function loginAs(user: { id: string; role: string; isActive?: boolean }) {
  mocks.auth.mockResolvedValue({ user: { isActive: true, ...user } });
}

/** Role permissions as a set of "attendance:read" / "attendance:write". */
function grant(...permissions: string[]) {
  mocks.hasPermission.mockImplementation(async (_role: string, module: string, action: string) =>
    permissions.includes(`${module}:${action}`)
  );
}

function managerOf(activityId: string) {
  mocks.isPunchActivityManager.mockImplementation(async (id: string) => id === activityId);
}

describe("authorizePunchActivity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    managerOf("none");
  });

  it("returns 401 when logged out", async () => {
    mocks.auth.mockResolvedValue(null);
    const { response } = await authorizePunchActivity("act-1", "read");
    expect(response?.status).toBe(401);
  });

  it("lets a manager of the activity read it and keep its records", async () => {
    loginAs({ id: "u9", role: "MEMBER" });
    grant();
    managerOf("act-1");

    const read = await authorizePunchActivity("act-1", "read");
    expect(read.response).toBeUndefined();
    expect(read.canManageRecords).toBe(true);

    const records = await authorizePunchActivity("act-1", "records");
    expect(records.response).toBeUndefined();
    expect(mocks.isPunchActivityManager).toHaveBeenCalledWith("act-1", "u9");
  });

  it("refuses a manager of a different activity", async () => {
    loginAs({ id: "u9", role: "MEMBER" });
    grant();
    managerOf("act-2");

    expect((await authorizePunchActivity("act-1", "read")).response?.status).toBe(403);
    expect((await authorizePunchActivity("act-1", "records")).response?.status).toBe(403);
  });

  it("refuses an inactive manager's record changes but still lets them read", async () => {
    loginAs({ id: "u9", role: "MEMBER", isActive: false });
    grant();
    managerOf("act-1");

    expect((await authorizePunchActivity("act-1", "records")).response?.status).toBe(403);
    const read = await authorizePunchActivity("act-1", "read");
    expect(read.response).toBeUndefined();
    expect(read.canManageRecords).toBe(false);
  });

  it("lets attendance:read view every activity without record actions", async () => {
    loginAs({ id: "u2", role: "PASTOR" });
    grant("attendance:read");

    const read = await authorizePunchActivity("act-1", "read");
    expect(read.response).toBeUndefined();
    expect(read.canManageRecords).toBe(false);
    expect((await authorizePunchActivity("act-1", "records")).response?.status).toBe(403);
  });

  it("gives record actions to a read-only user who also manages the activity", async () => {
    loginAs({ id: "u3", role: "TEAM_LEADER" });
    grant("attendance:read");
    managerOf("act-1");

    expect((await authorizePunchActivity("act-1", "read")).canManageRecords).toBe(true);
    expect((await authorizePunchActivity("act-1", "records")).response).toBeUndefined();
  });

  it("lets attendance:write keep any activity's records without a manager lookup", async () => {
    loginAs({ id: "u1", role: "STAFF_ADMIN" });
    grant("attendance:read", "attendance:write");

    const records = await authorizePunchActivity("act-1", "records");
    expect(records.response).toBeUndefined();
    expect(records.canManageRecords).toBe(true);
    expect(mocks.isPunchActivityManager).not.toHaveBeenCalled();
  });

  it("keeps the read gate for a role with attendance:write but not read", async () => {
    loginAs({ id: "u4", role: "STAFF_GENERAL" });
    grant("attendance:write");

    expect((await authorizePunchActivity("act-1", "read")).response?.status).toBe(403);
    expect((await authorizePunchActivity("act-1", "records")).response).toBeUndefined();
  });
});
