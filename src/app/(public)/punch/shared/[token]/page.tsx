export const dynamic = "force-dynamic";

import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPunchSharedStats, type SharedAttendance } from "@/services/punch.service";
import { punchShareLabels } from "@/lib/constants";
import { formatPercent } from "@/lib/formatters";
import {
  formatDateOnlyDisplay,
  formatDateOnlyWithWeekday,
  formatMonthDay,
} from "@/lib/taipei-date";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

/**
 * Public read-only attendance table behind an unguessable share token.
 * Server-rendered on every request; there is no form, action, or API behind it.
 */

type Params = { params: Promise<{ token: string }> };

// Shared by generateMetadata and the page so the stats load once per request
const loadStats = cache(getPunchSharedStats);

// Same marks as the Excel export; null (not on the roster that day) stays blank
const MARK: Record<Exclude<SharedAttendance, null>, string> = { present: "✓", absent: "✗" };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { token } = await params;
  const stats = await loadStats(token);
  if (!stats) notFound();

  const title = `${stats.title} ${punchShareLabels.pageTitleSuffix}`;
  return {
    title,
    openGraph: { title },
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function PunchSharedPage({ params }: Params) {
  const { token } = await params;
  const stats = await loadStats(token);
  if (!stats) notFound();

  // Newest rehearsal first, like the admin page
  const columns = stats.dates.map((date, index) => ({ date, index })).reverse();

  return (
    <main className="mx-auto max-w-5xl space-y-4 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold">{stats.title}</h1>
        <p className="text-sm text-muted-foreground">
          {formatDateOnlyDisplay(stats.startDate)} – {formatDateOnlyDisplay(stats.endDate)}
        </p>
      </div>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="sticky left-0 bg-card">{punchShareLabels.name}</TableHead>
              <TableHead className="text-right">{punchShareLabels.attendedOfEligible}</TableHead>
              <TableHead className="text-right">{punchShareLabels.rate}</TableHead>
              {columns.map(({ date }) => (
                <TableHead
                  key={date}
                  className="text-center"
                  title={formatDateOnlyWithWeekday(date)}
                >
                  {formatMonthDay(date)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {stats.members.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={3 + columns.length}
                  className="text-center text-muted-foreground"
                >
                  {punchShareLabels.noMembers}
                </TableCell>
              </TableRow>
            ) : (
              stats.members.map((m, row) => (
                <TableRow key={row}>
                  <TableCell className="sticky left-0 bg-card font-medium">
                    {m.name ?? "—"}
                  </TableCell>
                  <TableCell className="text-right">
                    {m.attended} / {m.eligible}
                  </TableCell>
                  <TableCell className="text-right font-medium">{formatPercent(m.rate)}</TableCell>
                  {columns.map(({ date, index }) => {
                    const status = m.attendance[index];
                    return (
                      <TableCell
                        key={date}
                        className={
                          status === "absent" ? "text-center text-muted-foreground" : "text-center"
                        }
                      >
                        {status ? MARK[status] : ""}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </main>
  );
}
