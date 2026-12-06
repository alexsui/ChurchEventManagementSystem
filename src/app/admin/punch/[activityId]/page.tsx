"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  CalendarCheck,
  Copy,
  Download,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  Share2,
  Trash2,
  UserCog,
  UserPlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { QRCodeDisplay } from "@/components/shared/qrcode-display";
import { useAdminPermissions } from "@/contexts/admin-permissions";
import {
  punchErrorMessages,
  punchExemptLabels,
  punchManagerLabels,
  punchNavLabel,
  punchShareLabels,
} from "@/lib/constants";
import { isActiveOn } from "@/lib/punch-attendance";
import { formatPercent } from "@/lib/formatters";
import { exportPunchStatsToExcel } from "@/lib/excel-export";
import {
  taipeiToday,
  formatDateOnlyDisplay,
  formatDateOnlyWithWeekday,
  formatTaipeiClock,
} from "@/lib/taipei-date";

interface PunchRecordItem {
  id: string;
  date: string;
  punchedAt: string;
  /** Admin who made up the punch; null = self check-in */
  punchedBy: { name: string | null } | null;
}

interface PunchExemptionItem {
  id: string;
  date: string;
  /** Admin who marked 無需出席 */
  createdBy: { name: string | null } | null;
}

interface MemberStats {
  memberId: string;
  userId: string;
  name: string | null;
  phone: string | null;
  joinedOn: string;
  leftOn: string | null;
  attendedDates: string[];
  attended: number;
  eligible: number;
  rate: number | null;
  records: PunchRecordItem[];
  exemptions: PunchExemptionItem[];
}

interface ActivityDetail {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  /** Public read-only stats link token; null = not shared yet */
  shareToken: string | null;
  dates: { date: string; count: number }[];
  members: MemberStats[];
  managers: { userId: string; name: string | null }[];
  /** Viewer may do 補打卡, delete punch records, and mark 無需出席 (attendance:write or a manager) */
  canManageRecords: boolean;
}

interface UserResult {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
}

interface ConfirmState {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}

/** Send a JSON request; on failure show a toast and return null. */
async function send(url: string, method: string, body?: unknown) {
  try {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(punchErrorMessages[data.code] ?? data.error ?? "操作失敗");
      return null;
    }
    return data;
  } catch {
    toast.error("網路連線錯誤");
    return null;
  }
}

/** A records-dialog status plus the admin who set it, in smaller type so it wraps cleanly on a phone. */
function StatusWithActor({ status, actor }: { status: string; actor: string | null | undefined }) {
  return (
    <span className="flex flex-wrap items-baseline gap-x-1.5 text-muted-foreground">
      <span>{status}</span>
      <span className="text-xs">{actor ?? "—"}</span>
    </span>
  );
}

export default function PunchActivityDetailPage() {
  const { activityId } = useParams<{ activityId: string }>();
  const router = useRouter();
  const { canWrite } = useAdminPermissions("attendance");
  const apiBase = `/api/punch-activities/${activityId}`;

  const [detail, setDetail] = useState<ActivityDetail | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [punchUrl, setPunchUrl] = useState("");
  const [origin, setOrigin] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  // Edit activity dialog
  const [editOpen, setEditOpen] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editStart, setEditStart] = useState("");
  const [editEnd, setEditEnd] = useState("");

  // Add member dialog
  const [addOpen, setAddOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<UserResult[]>([]);
  const [joinedOn, setJoinedOn] = useState("");
  const searchTimeout = useRef<ReturnType<typeof setTimeout>>(null);

  // Edit member dialog
  const [editingMember, setEditingMember] = useState<MemberStats | null>(null);
  const [memberJoined, setMemberJoined] = useState("");
  const [memberLeft, setMemberLeft] = useState("");

  // Per-activity managers dialog
  const [managersOpen, setManagersOpen] = useState(false);

  // Member punch records dialog (補打卡)
  const [recordsMemberId, setRecordsMemberId] = useState<string | null>(null);
  const [makeUpDate, setMakeUpDate] = useState("");

  const fetchDetail = useCallback(async () => {
    const res = await fetch(apiBase);
    // 403: not (or no longer) a manager of this activity, e.g. a 一般會員 manager on another one
    if (res.status === 404 || res.status === 403) {
      setNotFound(true);
      return;
    }
    if (!res.ok) {
      toast.error("無法載入打卡活動");
      return;
    }
    setDetail(await res.json());
  }, [apiBase]);

  useEffect(() => {
    fetchDetail();
    setPunchUrl(`${window.location.origin}/punch/${activityId}`);
    setOrigin(window.location.origin);
  }, [fetchDetail, activityId]);

  function openEditActivity() {
    if (!detail) return;
    setEditTitle(detail.title);
    setEditStart(detail.startDate);
    setEditEnd(detail.endDate);
    setEditOpen(true);
  }

  async function handleSaveActivity(e: React.FormEvent) {
    e.preventDefault();
    const ok = await send(apiBase, "PATCH", {
      title: editTitle,
      startDate: editStart,
      endDate: editEnd,
    });
    if (!ok) return;
    toast.success("已更新");
    setEditOpen(false);
    fetchDetail();
  }

  function confirmDeleteActivity() {
    setConfirm({
      title: `刪除「${detail?.title ?? ""}」？`,
      description: "名單和打卡紀錄會一併刪除，無法復原。",
      confirmLabel: "確定刪除",
      onConfirm: async () => {
        if (await send(apiBase, "DELETE")) {
          toast.success("已刪除");
          router.push("/admin/punch");
        }
      },
    });
  }

  function openAddMember() {
    setSearch("");
    setResults([]);
    setJoinedOn(taipeiToday());
    setAddOpen(true);
  }

  function handleSearchChange(query: string) {
    setSearch(query);
    if (searchTimeout.current) clearTimeout(searchTimeout.current);
    if (!query.trim()) {
      setResults([]);
      return;
    }
    searchTimeout.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/users?search=${encodeURIComponent(query)}`);
        if (!res.ok) throw new Error();
        setResults((await res.json()).data);
      } catch {
        setResults([]);
      }
    }, 300);
  }

  async function handleAddMember(userId: string) {
    const ok = await send(`${apiBase}/members`, "POST", { userId, joinedOn });
    if (!ok) return;
    toast.success("已加入名單");
    fetchDetail();
  }

  function openManagers() {
    setSearch("");
    setResults([]);
    setManagersOpen(true);
  }

  async function handleAddManager(userId: string) {
    const ok = await send(`${apiBase}/managers`, "POST", { userId });
    if (!ok) return;
    toast.success(punchManagerLabels.added);
    fetchDetail();
  }

  async function handleRemoveManager(userId: string) {
    const ok = await send(`${apiBase}/managers/${userId}`, "DELETE");
    if (!ok) return;
    toast.success(punchManagerLabels.removed);
    fetchDetail();
  }

  function openEditMember(member: MemberStats) {
    setEditingMember(member);
    setMemberJoined(member.joinedOn);
    setMemberLeft(member.leftOn ?? "");
  }

  async function handleSaveMember(e: React.FormEvent) {
    e.preventDefault();
    if (!editingMember) return;
    const ok = await send(`${apiBase}/members/${editingMember.memberId}`, "PATCH", {
      joinedOn: memberJoined,
      leftOn: memberLeft || null,
    });
    if (!ok) return;
    toast.success("已更新");
    setEditingMember(null);
    fetchDetail();
  }

  function confirmRemoveMember(member: MemberStats) {
    setConfirm({
      title: `將「${member.name ?? ""}」移出名單？`,
      description: "打卡紀錄會一併刪除。",
      confirmLabel: "確定移除",
      onConfirm: async () => {
        if (await send(`${apiBase}/members/${member.memberId}`, "DELETE")) {
          toast.success("已移出名單");
          fetchDetail();
        }
      },
    });
  }

  /**
   * Selectable dates: within the activity and the member's roster window. 無需出席 can be
   * marked ahead of time; a make-up punch only up to today (punchMax).
   */
  function makeUpRange(member: MemberStats) {
    if (!detail) return { min: "", max: "", punchMax: "" };
    const min = [detail.startDate, member.joinedOn].sort().at(-1)!;
    const max = [detail.endDate, member.leftOn ?? detail.endDate].sort()[0];
    const punchMax = [taipeiToday(), max].sort()[0];
    return { min, max, punchMax };
  }

  function openRecords(member: MemberStats) {
    setRecordsMemberId(member.memberId);
    // Today when selectable; otherwise the nearest selectable date
    const { min, punchMax } = makeUpRange(member);
    setMakeUpDate([min, punchMax].sort().at(-1)!);
  }

  async function handleMakeUp(e: React.FormEvent) {
    e.preventDefault();
    if (!recordsMemberId) return;
    const ok = await send(`${apiBase}/members/${recordsMemberId}/records`, "POST", {
      date: makeUpDate,
    });
    if (!ok) return;
    toast.success("已補打卡");
    fetchDetail();
  }

  async function handleExempt(memberId: string, date: string) {
    const ok = await send(`${apiBase}/members/${memberId}/exemptions`, "POST", { date });
    if (!ok) return;
    toast.success(punchExemptLabels.exempted);
    fetchDetail();
  }

  async function handleRestore(memberId: string, exemption: PunchExemptionItem) {
    if (!(await send(`${apiBase}/members/${memberId}/exemptions/${exemption.id}`, "DELETE"))) {
      return;
    }
    toast.success(punchExemptLabels.restored);
    fetchDetail();
  }

  function confirmDeleteRecord(memberId: string, record: PunchRecordItem) {
    const onlyPunch = detail?.dates.find((d) => d.date === record.date)?.count === 1;
    setConfirm({
      title: `刪除 ${formatDateOnlyWithWeekday(record.date)} 的打卡？`,
      description: onlyPunch ? "這是當天唯一的打卡，這天會從團練日期移除。" : "",
      confirmLabel: "確定刪除",
      onConfirm: async () => {
        if (await send(`${apiBase}/members/${memberId}/records/${record.id}`, "DELETE")) {
          toast.success("已刪除");
          fetchDetail();
        }
      },
    });
  }

  function confirmDeleteDate(date: string, count: number) {
    setConfirm({
      title: `刪除 ${formatDateOnlyWithWeekday(date)}？`,
      description: `${count} 筆打卡紀錄會一併刪除。`,
      confirmLabel: "確定刪除",
      onConfirm: async () => {
        if (await send(`${apiBase}/dates/${date}`, "DELETE")) {
          toast.success("已刪除這天的紀錄");
          fetchDetail();
        }
      },
    });
  }

  function openShare() {
    // Refresh first so a stale page shows a link another admin already created
    fetchDetail();
    setShareOpen(true);
  }

  async function generateShareLink() {
    // Creates a link only if there is none; never replaces an existing one
    if (await send(`${apiBase}/share`, "POST")) fetchDetail();
  }

  function confirmRegenerateShareLink() {
    setConfirm({
      title: punchShareLabels.regenerateConfirmTitle,
      description: punchShareLabels.regenerateConfirmDescription,
      confirmLabel: punchShareLabels.regenerate,
      onConfirm: async () => {
        if (await send(`${apiBase}/share`, "POST", { regenerate: true })) {
          toast.success(punchShareLabels.regenerated);
          fetchDetail();
        }
      },
    });
  }

  async function copyShareLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(punchShareLabels.copied);
    } catch {
      toast.error(punchShareLabels.copyFailed);
    }
  }

  function handleExport() {
    if (!detail) return;
    exportPunchStatsToExcel({
      title: detail.title,
      dates: detail.dates.map((d) => d.date),
      members: detail.members,
    });
  }

  if (notFound) {
    return (
      <div className="space-y-4">
        <p className="text-muted-foreground">找不到此打卡活動</p>
        <Button asChild variant="outline">
          <Link href="/admin/punch">返回{punchNavLabel}</Link>
        </Button>
      </div>
    );
  }

  if (!detail) {
    return <p className="text-muted-foreground">載入中...</p>;
  }

  const memberIds = new Set(detail.members.map((m) => m.userId));
  const searchResults = results.filter((u) => !memberIds.has(u.id));
  const managerIds = new Set(detail.managers.map((m) => m.userId));
  const managerSearchResults = results.filter((u) => !managerIds.has(u.id));
  const { canManageRecords } = detail;
  const recordsMember = detail.members.find((m) => m.memberId === recordsMemberId) ?? null;
  const shareUrl = detail.shareToken && origin ? `${origin}/punch/shared/${detail.shareToken}` : "";
  const makeUpBounds = recordsMember ? makeUpRange(recordsMember) : null;
  const makeUpIsFuture = !!makeUpBounds && makeUpDate > makeUpBounds.punchMax;
  const makeUpIsNewDate =
    !!makeUpDate && !makeUpIsFuture && !detail.dates.some((d) => d.date === makeUpDate);
  // Dialog rows: rehearsals in the member's window, plus any punch or 無需出席 date; newest first
  const recordsDays = recordsMember
    ? [
        ...new Set([
          ...detail.dates
            .map((d) => d.date)
            .filter((date) => isActiveOn(date, recordsMember.joinedOn, recordsMember.leftOn)),
          ...recordsMember.records.map((r) => r.date),
          ...recordsMember.exemptions.map((e) => e.date),
        ]),
      ]
        .sort()
        .reverse()
    : [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-2">
        <Link
          href="/admin/punch"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {punchNavLabel}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">{detail.title}</h1>
            <p className="text-muted-foreground text-sm">
              {formatDateOnlyDisplay(detail.startDate)} – {formatDateOnlyDisplay(detail.endDate)}
            </p>
          </div>
          {canWrite && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={openManagers}>
                <UserCog className="size-4" />
                {punchManagerLabels.managers}
              </Button>
              <Button variant="outline" onClick={openEditActivity}>
                <Pencil className="size-4" />
                編輯
              </Button>
              <Button
                variant="outline"
                className="text-destructive hover:text-destructive"
                onClick={confirmDeleteActivity}
              >
                <Trash2 className="size-4" />
                刪除
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* QR code */}
      <Card className="w-fit">
        <CardContent>
          {punchUrl && (
            <QRCodeDisplay url={punchUrl} downloadFileName={`${detail.title}_打卡QRCode.png`} />
          )}
        </CardContent>
      </Card>

      {/* Members & attendance */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">成員</h2>
          <div className="flex gap-2">
            {(canWrite || detail.shareToken) && (
              <Button variant="outline" onClick={openShare}>
                <Share2 className="size-4" />
                {punchShareLabels.share}
              </Button>
            )}
            <Button variant="outline" onClick={handleExport}>
              <Download className="size-4" />
              匯出 Excel
            </Button>
            {canWrite && (
              <Button onClick={openAddMember}>
                <UserPlus className="size-4" />
                新增成員
              </Button>
            )}
          </div>
        </div>
        <div className="rounded-lg border bg-card overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>姓名</TableHead>
                <TableHead>電話</TableHead>
                <TableHead>加入日期</TableHead>
                <TableHead>退出日期</TableHead>
                <TableHead className="text-right">出席 / 應出席</TableHead>
                <TableHead className="text-right">出席率</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {detail.members.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground">
                    尚無成員
                  </TableCell>
                </TableRow>
              ) : (
                detail.members.map((m) => (
                  <TableRow key={m.memberId}>
                    <TableCell className="font-medium">{m.name ?? "—"}</TableCell>
                    <TableCell>{m.phone ?? "—"}</TableCell>
                    <TableCell>{formatDateOnlyDisplay(m.joinedOn)}</TableCell>
                    <TableCell>{m.leftOn ? formatDateOnlyDisplay(m.leftOn) : "—"}</TableCell>
                    <TableCell className="text-right">
                      {m.attended} / {m.eligible}
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      {formatPercent(m.rate)}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openRecords(m)}
                          aria-label={`打卡紀錄 ${m.name ?? ""}`}
                        >
                          <CalendarCheck className="size-4" />
                        </Button>
                        {canWrite && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openEditMember(m)}
                              aria-label={`編輯 ${m.name ?? ""}`}
                            >
                              <Pencil className="size-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:text-destructive"
                              onClick={() => confirmRemoveMember(m)}
                              aria-label={`移除 ${m.name ?? ""}`}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </section>

      {/* Rehearsal dates */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">
          團練日期 <span className="font-normal text-muted-foreground">{detail.dates.length}</span>
        </h2>
        <div className="rounded-lg border bg-card max-w-xl">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>日期</TableHead>
                <TableHead className="text-right">打卡人數</TableHead>
                {canWrite && <TableHead className="w-0" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {detail.dates.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={3} className="text-center text-muted-foreground">
                    尚無打卡紀錄
                  </TableCell>
                </TableRow>
              ) : (
                [...detail.dates].reverse().map(({ date, count }) => (
                  <TableRow key={date}>
                    <TableCell>{formatDateOnlyWithWeekday(date)}</TableCell>
                    <TableCell className="text-right">{count}</TableCell>
                    {canWrite && (
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => confirmDeleteDate(date, count)}
                          aria-label={`刪除 ${date}`}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </section>

      {/* Edit activity */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <form onSubmit={handleSaveActivity} className="space-y-4">
            <DialogHeader>
              <DialogTitle>編輯打卡活動</DialogTitle>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="edit-title">名稱</Label>
              <Input
                id="edit-title"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-start">開始日期</Label>
                <Input
                  id="edit-start"
                  type="date"
                  value={editStart}
                  onChange={(e) => setEditStart(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-end">結束日期</Label>
                <Input
                  id="edit-end"
                  type="date"
                  value={editEnd}
                  onChange={(e) => setEditEnd(e.target.value)}
                  required
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>
                取消
              </Button>
              <Button type="submit">儲存</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add member */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新增成員</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="member-joined">加入日期</Label>
              <Input
                id="member-joined"
                type="date"
                value={joinedOn}
                onChange={(e) => setJoinedOn(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="member-search">搜尋使用者</Label>
              <Input
                id="member-search"
                value={search}
                onChange={(e) => handleSearchChange(e.target.value)}
              />
            </div>
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {search.trim() && searchResults.length === 0 && (
                <p className="text-sm text-muted-foreground">找不到符合的使用者</p>
              )}
              {searchResults.map((u) => (
                <div
                  key={u.id}
                  className="flex items-center justify-between rounded-md border px-3 py-2"
                >
                  <div className="text-sm">
                    <p className="font-medium">{u.name ?? "—"}</p>
                    <p className="text-muted-foreground">{u.phone ?? u.email ?? ""}</p>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => handleAddMember(u.id)}
                    aria-label={`加入 ${u.name ?? ""}`}
                  >
                    <Plus className="size-4" />
                    加入
                  </Button>
                </div>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              完成
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit member */}
      <Dialog open={!!editingMember} onOpenChange={(open) => !open && setEditingMember(null)}>
        <DialogContent>
          <form onSubmit={handleSaveMember} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{editingMember?.name ?? ""}</DialogTitle>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-joined">加入日期</Label>
                <Input
                  id="edit-joined"
                  type="date"
                  value={memberJoined}
                  onChange={(e) => setMemberJoined(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-left">退出日期</Label>
                <Input
                  id="edit-left"
                  type="date"
                  value={memberLeft}
                  onChange={(e) => setMemberLeft(e.target.value)}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditingMember(null)}>
                取消
              </Button>
              <Button type="submit">儲存</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Per-activity managers */}
      <Dialog open={managersOpen} onOpenChange={setManagersOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{punchManagerLabels.managers}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <ul className="divide-y rounded-md border">
              {detail.managers.length === 0 ? (
                <li className="p-3 text-center text-sm text-muted-foreground">
                  {punchManagerLabels.none}
                </li>
              ) : (
                detail.managers.map((m) => (
                  <li
                    key={m.userId}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm"
                  >
                    <span>{m.name ?? "—"}</span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleRemoveManager(m.userId)}
                      aria-label={`${punchManagerLabels.remove} ${m.name ?? ""}`}
                    >
                      {punchManagerLabels.remove}
                    </Button>
                  </li>
                ))
              )}
            </ul>
            <div className="space-y-2">
              <Label htmlFor="manager-search">{punchManagerLabels.search}</Label>
              <Input
                id="manager-search"
                value={search}
                onChange={(e) => handleSearchChange(e.target.value)}
              />
            </div>
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {search.trim() && managerSearchResults.length === 0 && (
                <p className="text-sm text-muted-foreground">{punchManagerLabels.noResults}</p>
              )}
              {managerSearchResults.map((u) => (
                <div
                  key={u.id}
                  className="flex items-center justify-between rounded-md border px-3 py-2"
                >
                  <div className="text-sm">
                    <p className="font-medium">{u.name ?? "—"}</p>
                    <p className="text-muted-foreground">{u.phone ?? u.email ?? ""}</p>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => handleAddManager(u.id)}
                    aria-label={`${punchManagerLabels.add} ${u.name ?? ""}`}
                  >
                    <Plus className="size-4" />
                    {punchManagerLabels.add}
                  </Button>
                </div>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setManagersOpen(false)}>
              {punchManagerLabels.done}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Member punch records + make-up punch */}
      <Dialog open={!!recordsMember} onOpenChange={(open) => !open && setRecordsMemberId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{recordsMember?.name ?? ""}</DialogTitle>
          </DialogHeader>
          {canManageRecords && recordsMember && makeUpBounds && (
            <form onSubmit={handleMakeUp} className="space-y-2">
              <Label htmlFor="makeup-date">日期</Label>
              {/* On a phone the date takes its own line, so the dialog does not overflow */}
              <div className="flex flex-wrap gap-2">
                <Input
                  id="makeup-date"
                  type="date"
                  className="basis-full sm:basis-0 sm:flex-1"
                  value={makeUpDate}
                  min={makeUpBounds.min}
                  max={makeUpBounds.max}
                  onChange={(e) => setMakeUpDate(e.target.value)}
                  required
                />
                <Button type="submit" className="flex-1 sm:flex-none" disabled={makeUpIsFuture}>
                  補打卡
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1 sm:flex-none"
                  disabled={!makeUpDate}
                  onClick={() => handleExempt(recordsMember.memberId, makeUpDate)}
                >
                  {punchExemptLabels.exempt}
                </Button>
              </div>
              {makeUpIsNewDate && (
                <p className="text-sm text-muted-foreground">補打卡後，這天會成為新的團練日期</p>
              )}
            </form>
          )}
          <div className="max-h-80 overflow-y-auto rounded-md border">
            {!recordsMember || recordsDays.length === 0 ? (
              <p className="p-3 text-center text-sm text-muted-foreground">尚無打卡紀錄</p>
            ) : (
              <ul className="divide-y">
                {recordsDays.map((date) => {
                  const record = recordsMember.records.find((r) => r.date === date);
                  const exemption = recordsMember.exemptions.find((e) => e.date === date);
                  return (
                    <li
                      key={date}
                      className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 px-3 py-1.5 text-sm"
                    >
                      <span className="tabular-nums">{formatDateOnlyWithWeekday(date)}</span>
                      {/* A punch wins over 無需出席 */}
                      {record ? (
                        <>
                          {record.punchedBy ? (
                            <StatusWithActor status="補打卡" actor={record.punchedBy.name} />
                          ) : (
                            <span className="text-muted-foreground">
                              {formatTaipeiClock(record.punchedAt)}
                            </span>
                          )}
                          {canManageRecords && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:text-destructive"
                              onClick={() => confirmDeleteRecord(recordsMember.memberId, record)}
                              aria-label={`刪除 ${record.date} 的打卡`}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          )}
                        </>
                      ) : exemption ? (
                        <>
                          <StatusWithActor
                            status={punchExemptLabels.exempt}
                            actor={exemption.createdBy?.name}
                          />
                          {canManageRecords && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleRestore(recordsMember.memberId, exemption)}
                              aria-label={`${punchExemptLabels.restore} ${date}`}
                            >
                              {punchExemptLabels.restore}
                            </Button>
                          )}
                        </>
                      ) : (
                        <>
                          {/* The only state that needs a decision, so it is not muted */}
                          <span>{punchExemptLabels.absent}</span>
                          {canManageRecords && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleExempt(recordsMember.memberId, date)}
                              aria-label={`${punchExemptLabels.exempt} ${date}`}
                            >
                              {punchExemptLabels.exempt}
                            </Button>
                          )}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Public read-only share link */}
      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{punchShareLabels.dialogTitle}</DialogTitle>
          </DialogHeader>
          {shareUrl ? (
            <div className="flex gap-2">
              <Input
                readOnly
                value={shareUrl}
                aria-label={punchShareLabels.link}
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button variant="outline" onClick={() => copyShareLink(shareUrl)}>
                <Copy className="size-4" />
                {punchShareLabels.copy}
              </Button>
            </div>
          ) : (
            canWrite && (
              <Button onClick={generateShareLink} className="w-fit">
                <Link2 className="size-4" />
                {punchShareLabels.generate}
              </Button>
            )
          )}
          {shareUrl && canWrite && (
            <DialogFooter>
              <Button variant="outline" onClick={confirmRegenerateShareLink}>
                <RefreshCw className="size-4" />
                {punchShareLabels.regenerate}
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>

      {/* Shared confirmation */}
      <AlertDialog open={!!confirm} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirm?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                await confirm?.onConfirm();
                setConfirm(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {confirm?.confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
