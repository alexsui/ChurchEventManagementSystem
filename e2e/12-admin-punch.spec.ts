import { test, expect, type Browser, type Page } from "@playwright/test";
import * as XLSX from "xlsx";
import { taipeiToday, formatDateOnlyWithWeekday, formatMonthDay } from "../src/lib/taipei-date";

test.use({ storageState: "e2e/.auth/admin.json" });

const TITLE = "E2E 敬拜團團練";
const DAY_MS = 24 * 60 * 60 * 1000;
const today = taipeiToday();
const shift = (days: number) =>
  new Date(new Date(`${today}T00:00:00.000Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);

/** A fresh, logged-out browser page (not using the admin storage state). */
async function anonymousPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  return context.newPage();
}

/** The ✓ / ✗ / blank mark for a member under a date column on the public share page. */
async function shareMark(page: Page, name: string, date: string) {
  const headers = await page.getByRole("columnheader").allTextContents();
  const column = headers.indexOf(formatMonthDay(date));
  expect(column, `column for ${date}`).toBeGreaterThan(-1);
  return page
    .getByRole("row")
    .filter({ hasText: name })
    .getByRole("cell")
    .nth(column)
    .textContent();
}

async function fillLogin(page: Page, email: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("密碼").fill("password123");
  await page.getByRole("button", { name: "登入", exact: true }).click();
}

/** A fresh browser page logged in as a seeded user. */
async function loginAs(browser: Browser, email: string): Promise<Page> {
  const page = await anonymousPage(browser);
  await page.goto("/login");
  await fillLogin(page, email);
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  return page;
}

test.describe("打卡 (punch) activity", () => {
  test.describe.configure({ mode: "serial" });

  let activityId: string;
  let shareUrl: string;
  let otherActivityId: string;

  test("admin creates an activity → detail page shows QR code", async ({ page }) => {
    await page.goto("/admin/punch");
    await expect(page.getByRole("heading", { name: "打卡管理" })).toBeVisible();

    await page.getByRole("button", { name: "新增打卡活動" }).click();
    await page.getByLabel("名稱").fill(TITLE);
    await page.getByLabel("開始日期").fill(shift(-30));
    await page.getByLabel("結束日期").fill(shift(30));
    await page.getByRole("button", { name: "建立", exact: true }).click();

    await page.waitForURL(/\/admin\/punch\/[^/]+$/);
    activityId = page.url().split("/").pop()!;
    await expect(page.getByRole("heading", { name: TITLE })).toBeVisible();
    await expect(page.getByAltText("QR Code")).toBeVisible({ timeout: 10000 });
  });

  test("list page shows the new activity", async ({ page }) => {
    await page.goto("/admin/punch");
    await expect(page.getByRole("row").filter({ hasText: TITLE })).toBeVisible();
  });

  test("admin adds 劉大華 to the roster", async ({ page }) => {
    await page.goto(`/admin/punch/${activityId}`);
    await page.getByRole("button", { name: "新增成員" }).click();
    await page.getByLabel("搜尋使用者").fill("劉大華");
    await page.getByRole("button", { name: "加入 劉大華" }).click();
    await expect(page.getByText("已加入名單")).toBeVisible({ timeout: 5000 });
    await page.getByRole("button", { name: "完成" }).click();

    const row = page.getByRole("row").filter({ hasText: "劉大華" });
    await expect(row).toContainText("0 / 0");
    await expect(row).toContainText("—");
  });

  test("logged out → login prompt; login returns to the punch page; punch succeeds", async ({
    browser,
  }) => {
    const page = await anonymousPage(browser);
    await page.goto(`/punch/${activityId}`);
    await expect(page.getByText(TITLE)).toBeVisible({ timeout: 10000 });
    await expect(page).toHaveTitle(TITLE);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", TITLE);

    await page.getByRole("link", { name: "登入後打卡" }).click();
    await page.waitForURL(/\/login/);
    await fillLogin(page, "dahua@example.com");
    await page.waitForURL(`/punch/${activityId}`);

    await page.getByRole("button", { name: "打卡", exact: true }).click();
    await expect(page.getByRole("heading", { name: "打卡成功！" })).toBeVisible({ timeout: 5000 });
    await expect(page.getByText(/\d{1,2}:\d{2}/)).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { name: "今天已打卡" })).toBeVisible({
      timeout: 10000,
    });
    await page.context().close();
  });

  test("user not on the roster sees the not-member message", async ({ browser }) => {
    const page = await anonymousPage(browser);
    await page.goto(`/login?callbackUrl=${encodeURIComponent(`/punch/${activityId}`)}`);
    await fillLogin(page, "yating@example.com");
    await page.waitForURL(`/punch/${activityId}`);
    await expect(page.getByText("你不在這個打卡名單中")).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole("button", { name: "打卡", exact: true })).toHaveCount(0);
    await page.context().close();
  });

  test("admin sees 1 / 1 and 100%, today's rehearsal, and can export Excel", async ({ page }) => {
    await page.goto(`/admin/punch/${activityId}`);
    const row = page.getByRole("row").filter({ hasText: "劉大華" });
    await expect(row).toContainText("1 / 1");
    await expect(row).toContainText("100%");
    await expect(page.getByRole("heading", { name: "團練日期 1" })).toBeVisible();
    await expect(
      page.getByRole("row").filter({ hasText: formatDateOnlyWithWeekday(today) })
    ).toContainText("1");

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "匯出 Excel" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`${TITLE}_出席率.xlsx`);

    const workbook = XLSX.readFile(await download.path());
    const rows = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets["出席率"], { header: 1 });
    expect(rows[0]).toEqual([
      "姓名",
      "電話",
      "加入日期",
      "退出日期",
      "出席次數",
      "應出席次數",
      "出席率",
      today,
    ]);
    expect(rows[1]).toEqual(["劉大華", "0972345678", today, "", 1, 1, "100%", "✓"]);
  });

  test("admin generates a share link → anyone can view the stats without logging in", async ({
    page,
    browser,
  }) => {
    await page.goto(`/admin/punch/${activityId}`);
    await page.getByRole("button", { name: "共用" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "產生連結" }).click();
    const link = dialog.getByLabel("共用連結");
    await expect(link).toHaveValue(/\/punch\/shared\/[A-Za-z0-9_-]{43}$/);
    shareUrl = await link.inputValue();

    const visitor = await anonymousPage(browser);
    const response = await visitor.goto(shareUrl);
    expect(response?.status()).toBe(200);
    await expect(visitor.getByRole("heading", { name: TITLE })).toBeVisible();
    await expect(visitor.getByRole("columnheader", { name: formatMonthDay(today) })).toBeVisible();
    const row = visitor.getByRole("row").filter({ hasText: "劉大華" });
    await expect(row).toContainText("1 / 1");
    await expect(row).toContainText("100%");
    await expect(row).toContainText("✓");

    // Names and attendance only: the phone number is nowhere in the HTML (incl. RSC payload)
    const html = await (await visitor.request.get(shareUrl)).text();
    expect(html).not.toContain("0972345678");
    await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      "noindex, nofollow"
    );
    await expect(visitor).toHaveTitle(`${TITLE} 出席率`);
    await expect(visitor.locator('meta[property="og:title"]')).toHaveAttribute(
      "content",
      `${TITLE} 出席率`
    );
    await visitor.context().close();
  });

  test("the share page has no write path", async ({ browser }) => {
    const visitor = await anonymousPage(browser);
    await visitor.goto(shareUrl);
    await expect(visitor.getByRole("heading", { name: TITLE })).toBeVisible();
    await expect(visitor.locator("main").locator("form, button, input, textarea")).toHaveCount(0);

    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const res = await visitor.request.fetch(shareUrl, { method, data: {} });
      expect(res.status(), method).toBe(405);
    }
    // Generating a link needs an admin session
    const api = await visitor.request.post(`/api/punch-activities/${activityId}/share`);
    expect(api.status()).toBe(401);

    // Same link, same data
    await visitor.goto(shareUrl);
    await expect(visitor.getByRole("row").filter({ hasText: "劉大華" })).toContainText("1 / 1");
    await visitor.context().close();
  });

  test("a user with only attendance:read cannot create or regenerate the link", async ({
    browser,
  }) => {
    // 傳道人 (PASTOR) is seeded with attendance: ["read"], so this proves the write gate
    const reader = await anonymousPage(browser);
    await reader.goto("/login");
    await fillLogin(reader, "pastor@church.org");
    await reader.waitForURL((url) => !url.pathname.startsWith("/login"));
    const api = `/api/punch-activities/${activityId}/share`;
    expect((await reader.request.post(api)).status()).toBe(403);
    expect((await reader.request.post(api, { data: { regenerate: true } })).status()).toBe(403);

    // The link that was already shared keeps working
    expect((await reader.request.get(shareUrl)).status()).toBe(200);
    await reader.context().close();
  });

  test("admin regenerates the link → the old link is 404, the new one works", async ({
    page,
    browser,
  }) => {
    await page.goto(`/admin/punch/${activityId}`);
    await page.getByRole("button", { name: "共用" }).click();
    const dialog = page.getByRole("dialog");
    const link = dialog.getByLabel("共用連結");
    await expect(link).toHaveValue(shareUrl);

    await dialog.getByRole("button", { name: "重新產生" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "重新產生" }).click();
    await expect(page.getByText("已重新產生")).toBeVisible({ timeout: 5000 });
    await expect(link).not.toHaveValue(shareUrl);
    const newUrl = await link.inputValue();
    expect(newUrl).toMatch(/\/punch\/shared\/[A-Za-z0-9_-]{43}$/);

    const visitor = await anonymousPage(browser);
    expect((await visitor.goto(shareUrl))?.status()).toBe(404);
    expect((await visitor.goto(newUrl))?.status()).toBe(200);
    await expect(visitor.getByRole("heading", { name: TITLE })).toBeVisible();
    await visitor.context().close();
    shareUrl = newUrl;
  });

  test("admin makes up a punch for yesterday → new rehearsal date, marked as made up", async ({
    page,
  }) => {
    const yesterday = shift(-1);
    await page.goto(`/admin/punch/${activityId}`);

    // 劉大華 joined today; backdate the join so yesterday is within the roster window
    await page.getByRole("button", { name: "編輯 劉大華" }).click();
    await page.getByLabel("加入日期").fill(shift(-7));
    await page.getByRole("button", { name: "儲存" }).click();
    await expect(page.getByText("已更新")).toBeVisible({ timeout: 5000 });

    await page.getByRole("button", { name: "打卡紀錄 劉大華" }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("listitem").filter({ hasText: formatDateOnlyWithWeekday(today) })
    ).toContainText(/\d{1,2}:\d{2}/);

    await dialog.getByLabel("日期").fill(yesterday);
    await expect(dialog.getByText("補打卡後，這天會成為新的團練日期")).toBeVisible();
    await dialog.getByRole("button", { name: "補打卡" }).click();
    await expect(page.getByText("已補打卡")).toBeVisible({ timeout: 5000 });
    await expect(
      dialog.getByRole("listitem").filter({ hasText: formatDateOnlyWithWeekday(yesterday) })
    ).toContainText("補打卡");

    await page.keyboard.press("Escape");
    await expect(page.getByRole("row").filter({ hasText: "劉大華" })).toContainText("2 / 2");
    await expect(page.getByRole("heading", { name: "團練日期 2" })).toBeVisible();
  });

  test("the share page is live: the made-up punch shows up in its own column", async ({
    browser,
  }) => {
    const visitor = await anonymousPage(browser);
    await visitor.goto(shareUrl);
    await expect(visitor.getByRole("row").filter({ hasText: "劉大華" })).toContainText("2 / 2");
    expect(await shareMark(visitor, "劉大華", today)).toBe("✓");
    expect(await shareMark(visitor, "劉大華", shift(-1))).toBe("✓");
    // Newest rehearsal first
    const headers = await visitor.getByRole("columnheader").allTextContents();
    expect(headers.indexOf(formatMonthDay(today))).toBeLessThan(
      headers.indexOf(formatMonthDay(shift(-1)))
    );
    await visitor.context().close();
  });

  test("admin deletes the made-up punch → that date is no longer a rehearsal", async ({ page }) => {
    const yesterday = shift(-1);
    await page.goto(`/admin/punch/${activityId}`);
    await page.getByRole("button", { name: "打卡紀錄 劉大華" }).click();

    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: `刪除 ${yesterday} 的打卡` }).click();
    await expect(page.getByText("這是當天唯一的打卡，這天會從團練日期移除。")).toBeVisible();
    await page.getByRole("button", { name: "確定刪除" }).click();
    await expect(page.getByText("已刪除", { exact: true })).toBeVisible({ timeout: 5000 });

    await expect(
      dialog.getByRole("listitem").filter({ hasText: formatDateOnlyWithWeekday(yesterday) })
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("row").filter({ hasText: "劉大華" })).toContainText("1 / 1");
    await expect(page.getByRole("heading", { name: "團練日期 1" })).toBeVisible();
  });

  test("admin deletes today's records → no longer counts as a rehearsal", async ({ page }) => {
    await page.goto(`/admin/punch/${activityId}`);
    await page.getByRole("button", { name: `刪除 ${today}` }).click();
    await page.getByRole("button", { name: "確定刪除" }).click();
    await expect(page.getByText("已刪除這天的紀錄")).toBeVisible({ timeout: 5000 });

    const row = page.getByRole("row").filter({ hasText: "劉大華" });
    await expect(row).toContainText("0 / 0");
    await expect(page.getByRole("heading", { name: "團練日期 0" })).toBeVisible();
  });

  test("the share page reflects deletions → 0 / 0", async ({ browser }) => {
    const visitor = await anonymousPage(browser);
    await visitor.goto(shareUrl);
    await expect(visitor.getByRole("row").filter({ hasText: "劉大華" })).toContainText("0 / 0");
    await visitor.context().close();
  });

  /** Make up a punch from a member's 打卡紀錄 dialog (left open). */
  async function makeUp(page: Page, name: string, date: string) {
    await page.getByRole("button", { name: `打卡紀錄 ${name}` }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("日期").fill(date);
    await dialog.getByRole("button", { name: "補打卡" }).click();
    await expect(
      dialog.getByRole("listitem").filter({ hasText: formatDateOnlyWithWeekday(date) })
    ).toContainText("補打卡");
    return dialog;
  }

  test("admin marks an absence as 無需出席 → it no longer counts toward 應出席", async ({
    page,
  }) => {
    await page.goto(`/admin/punch/${activityId}`);
    // 趙雅婷 joins; 劉大華 comes on day -2, 趙雅婷 on day -1, so 劉大華 missed day -1
    await page.getByRole("button", { name: "新增成員" }).click();
    await page.getByLabel("加入日期").fill(shift(-7));
    await page.getByLabel("搜尋使用者").fill("趙雅婷");
    await page.getByRole("button", { name: "加入 趙雅婷" }).click();
    await expect(page.getByText("已加入名單")).toBeVisible({ timeout: 5000 });
    await page.getByRole("button", { name: "完成" }).click();

    await makeUp(page, "劉大華", shift(-2));
    await page.keyboard.press("Escape");
    await makeUp(page, "趙雅婷", shift(-1));
    await page.keyboard.press("Escape");
    const dahua = page.getByRole("row").filter({ hasText: "劉大華" });
    await expect(dahua).toContainText("1 / 2");
    await expect(dahua).toContainText("50%");

    await page.getByRole("button", { name: "打卡紀錄 劉大華" }).click();
    const dialog = page.getByRole("dialog");
    const missed = dialog
      .getByRole("listitem")
      .filter({ hasText: formatDateOnlyWithWeekday(shift(-1)) });
    await expect(missed).toContainText("缺席");
    await missed.getByRole("button", { name: `無需出席 ${shift(-1)}` }).click();
    await expect(page.getByText("已標記無需出席")).toBeVisible({ timeout: 5000 });
    await expect(missed.getByRole("button", { name: `還原 ${shift(-1)}` })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(dahua).toContainText("1 / 1");
    await expect(dahua).toContainText("100%");
    await expect(page.getByRole("row").filter({ hasText: "趙雅婷" })).toContainText("1 / 2");
  });

  test("the share page and Excel show 無需出席 as －", async ({ page, browser }) => {
    const visitor = await anonymousPage(browser);
    await visitor.goto(shareUrl);
    await expect(visitor.getByRole("row").filter({ hasText: "劉大華" })).toContainText("1 / 1");
    expect(await shareMark(visitor, "劉大華", shift(-1))).toBe("－");
    expect(await shareMark(visitor, "劉大華", shift(-2))).toBe("✓");
    expect(await shareMark(visitor, "趙雅婷", shift(-2))).toBe("✗");
    await visitor.context().close();

    await page.goto(`/admin/punch/${activityId}`);
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "匯出 Excel" }).click();
    const workbook = XLSX.readFile(await (await downloadPromise).path());
    const rows = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets["出席率"], { header: 1 });
    expect(rows[0].slice(-2)).toEqual([shift(-2), shift(-1)]);
    expect(rows.find((r) => r[0] === "劉大華")).toEqual([
      "劉大華",
      "0972345678",
      shift(-7),
      "",
      1,
      1,
      "100%",
      "✓",
      "－",
    ]);
  });

  test("無需出席 can be marked ahead of time, and undone", async ({ page }) => {
    await page.goto(`/admin/punch/${activityId}`);
    await page.getByRole("button", { name: "打卡紀錄 劉大華" }).click();
    const dialog = page.getByRole("dialog");

    // A future date: no make-up punch, but 無需出席 is allowed
    await dialog.getByLabel("日期").fill(shift(3));
    await expect(dialog.getByRole("button", { name: "補打卡" })).toBeDisabled();
    await dialog.getByRole("button", { name: "無需出席", exact: true }).click();
    await expect(
      dialog
        .getByRole("listitem")
        .filter({ hasText: formatDateOnlyWithWeekday(shift(3)) })
        .getByRole("button", { name: `還原 ${shift(3)}` })
    ).toBeVisible();

    const excused = dialog
      .getByRole("listitem")
      .filter({ hasText: formatDateOnlyWithWeekday(shift(-1)) });
    await excused.getByRole("button", { name: `還原 ${shift(-1)}` }).click();
    await expect(page.getByText("已還原")).toBeVisible({ timeout: 5000 });
    await expect(excused).toContainText("缺席");

    await page.keyboard.press("Escape");
    const dahua = page.getByRole("row").filter({ hasText: "劉大華" });
    await expect(dahua).toContainText("1 / 2");
    await expect(dahua).toContainText("50%");
  });

  test("marking 無需出席 needs attendance:write", async ({ page, browser }) => {
    const detail = await (await page.request.get(`/api/punch-activities/${activityId}`)).json();
    const member = detail.members.find((m: { name: string }) => m.name === "劉大華");
    const api = `/api/punch-activities/${activityId}/members/${member.memberId}/exemptions`;
    const data = { date: shift(-1) };

    const visitor = await anonymousPage(browser);
    expect((await visitor.request.post(api, { data })).status()).toBe(401);
    await visitor.context().close();

    // 傳道人 (PASTOR) is seeded with attendance: ["read"]
    const reader = await anonymousPage(browser);
    await reader.goto("/login");
    await fillLogin(reader, "pastor@church.org");
    await reader.waitForURL((url) => !url.pathname.startsWith("/login"));
    expect((await reader.request.post(api, { data })).status()).toBe(403);
    const exemptionId = member.exemptions[0].id;
    expect((await reader.request.delete(`${api}/${exemptionId}`)).status()).toBe(403);
    await reader.context().close();
  });

  // 黃美玲 is a seeded 一般會員 (MEMBER) with no module permissions
  test("admin adds 黃美玲 as a manager of the activity", async ({ page }) => {
    await page.goto(`/admin/punch/${activityId}`);
    await page.getByRole("button", { name: "管理者" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("尚無管理者");

    await dialog.getByLabel("搜尋使用者").fill("黃美玲");
    await dialog.getByRole("button", { name: "加入 黃美玲" }).click();
    await expect(page.getByText("已加入管理者")).toBeVisible({ timeout: 5000 });
    await expect(dialog.getByRole("listitem").filter({ hasText: "黃美玲" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "加入 黃美玲" })).toHaveCount(0);
  });

  test("a manager sees only their activity and keeps its punch records", async ({
    page,
    browser,
  }) => {
    const other = await page.request.post("/api/punch-activities", {
      data: { title: "E2E 其他打卡活動", startDate: shift(-30), endDate: shift(30) },
    });
    expect(other.status()).toBe(201);
    otherActivityId = (await other.json()).id;

    const manager = await loginAs(browser, "meiling@example.com");
    await manager.goto("/events");
    await expect(manager.getByRole("link", { name: "管理後台" }).first()).toBeVisible();

    // The only admin page she gets is 打卡管理, and it lists only her activity
    await manager.goto("/admin/events");
    await manager.waitForURL(/\/admin\/punch$/);
    await expect(manager.getByRole("row").filter({ hasText: TITLE })).toBeVisible();
    await expect(manager.getByText("E2E 其他打卡活動")).toHaveCount(0);
    await expect(manager.getByRole("button", { name: "新增打卡活動" })).toHaveCount(0);

    await manager.goto(`/admin/punch/${activityId}`);
    await expect(manager.getByRole("heading", { name: TITLE })).toBeVisible();
    for (const name of ["管理者", "編輯", "刪除", "新增成員"]) {
      await expect(manager.getByRole("button", { name, exact: true })).toHaveCount(0);
    }
    await expect(manager.getByRole("button", { name: `刪除 ${shift(-2)}` })).toHaveCount(0);

    // 補打卡, 無需出席, 還原, and deleting a punch
    const dialog = await makeUp(manager, "劉大華", shift(-3));
    const madeUp = dialog
      .getByRole("listitem")
      .filter({ hasText: formatDateOnlyWithWeekday(shift(-3)) });
    await expect(madeUp).toContainText("黃美玲");

    const missed = dialog
      .getByRole("listitem")
      .filter({ hasText: formatDateOnlyWithWeekday(shift(-1)) });
    await missed.getByRole("button", { name: `無需出席 ${shift(-1)}` }).click();
    await expect(manager.getByText("已標記無需出席")).toBeVisible({ timeout: 5000 });
    await missed.getByRole("button", { name: `還原 ${shift(-1)}` }).click();
    await expect(manager.getByText("已還原")).toBeVisible({ timeout: 5000 });
    await expect(missed).toContainText("缺席");

    await madeUp.getByRole("button", { name: `刪除 ${shift(-3)} 的打卡` }).click();
    await manager.getByRole("button", { name: "確定刪除" }).click();
    await expect(manager.getByText("已刪除", { exact: true })).toBeVisible({ timeout: 5000 });
    await expect(madeUp).toHaveCount(0);
    await manager.context().close();
  });

  test("a manager cannot change the roster, the activity, or other activities", async ({
    browser,
  }) => {
    const manager = await loginAs(browser, "meiling@example.com");
    const api = `/api/punch-activities/${activityId}`;
    const detail = await (await manager.request.get(api)).json();
    expect(detail.canManageRecords).toBe(true);
    const member = detail.members.find((m: { name: string }) => m.name === "劉大華");
    const managerUserId = detail.managers[0].userId;

    const list = await (await manager.request.get("/api/punch-activities")).json();
    expect(list.map((a: { id: string }) => a.id)).toEqual([activityId]);

    const activity = { title: "x", startDate: shift(-30), endDate: shift(30) };
    const forbidden: [string, Promise<{ status(): number }>][] = [
      ["create activity", manager.request.post("/api/punch-activities", { data: activity })],
      ["edit activity", manager.request.patch(api, { data: activity })],
      ["delete activity", manager.request.delete(api)],
      ["add member", manager.request.post(`${api}/members`, { data: { userId: managerUserId } })],
      ["edit member", manager.request.patch(`${api}/members/${member.memberId}`, { data: {} })],
      ["remove member", manager.request.delete(`${api}/members/${member.memberId}`)],
      ["delete a date", manager.request.delete(`${api}/dates/${shift(-2)}`)],
      ["share link", manager.request.post(`${api}/share`)],
      ["add manager", manager.request.post(`${api}/managers`, { data: { userId: member.userId } })],
      ["remove manager", manager.request.delete(`${api}/managers/${managerUserId}`)],
      ["other activity", manager.request.get(`/api/punch-activities/${otherActivityId}`)],
      [
        "other activity 補打卡",
        manager.request.post(`/api/punch-activities/${otherActivityId}/members/x/records`, {
          data: { date: shift(-1) },
        }),
      ],
    ];
    for (const [label, request] of forbidden) {
      expect((await request).status(), label).toBe(403);
    }

    // Another activity's page says it cannot be found instead of loading forever
    await manager.goto(`/admin/punch/${otherActivityId}`);
    await expect(manager.getByText("找不到此打卡活動")).toBeVisible();
    await manager.context().close();

    // A user with only attendance:read can view but not keep records
    const reader = await loginAs(browser, "pastor@church.org");
    expect((await (await reader.request.get(api)).json()).canManageRecords).toBe(false);
    await reader.context().close();
  });

  test("removing the manager takes the access away", async ({ page, browser }) => {
    await page.goto(`/admin/punch/${activityId}`);
    await page.getByRole("button", { name: "管理者" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "移除 黃美玲" }).click();
    await expect(page.getByText("已移除管理者")).toBeVisible({ timeout: 5000 });
    await expect(dialog).toContainText("尚無管理者");

    const manager = await loginAs(browser, "meiling@example.com");
    const api = `/api/punch-activities/${activityId}`;
    expect((await manager.request.get(api)).status()).toBe(403);
    expect((await manager.request.get("/api/punch-activities")).status()).toBe(403);
    await manager.goto("/admin/punch");
    await manager.waitForURL(/\/events$/);
    await manager.context().close();
  });
});
