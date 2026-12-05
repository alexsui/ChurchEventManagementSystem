import { NextResponse } from "next/server";
import { exemptPunchDate } from "@/services/punch.service";
import { authorizeAttendance, punchErrorResponse, readJson } from "../../../../shared";

type Params = { params: Promise<{ activityId: string; memberId: string }> };

/**
 * POST /api/punch-activities/[activityId]/members/[memberId]/exemptions
 * Mark the member as 無需出席 on a date. Body: { date: "YYYY-MM-DD" }
 */
export async function POST(request: Request, { params }: Params) {
  const { session, response } = await authorizeAttendance("write");
  if (response) return response;

  const body = await readJson<{ date?: string }>(request);
  if (!body) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });

  const { activityId, memberId } = await params;
  try {
    const exemption = await exemptPunchDate(activityId, memberId, body.date ?? "", session.user.id);
    return NextResponse.json(exemption, { status: 201 });
  } catch (error) {
    return punchErrorResponse(error);
  }
}
