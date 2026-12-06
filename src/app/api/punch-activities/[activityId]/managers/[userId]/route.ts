import { NextResponse } from "next/server";
import { removePunchManager } from "@/services/punch.service";
import { authorizeAttendance, punchErrorResponse } from "../../../shared";

type Params = { params: Promise<{ activityId: string; userId: string }> };

/** DELETE /api/punch-activities/[activityId]/managers/[userId] — remove a manager (attendance:write). */
export async function DELETE(_request: Request, { params }: Params) {
  const { response } = await authorizeAttendance("write");
  if (response) return response;

  const { activityId, userId } = await params;
  try {
    await removePunchManager(activityId, userId);
    return NextResponse.json({ success: true });
  } catch (error) {
    return punchErrorResponse(error);
  }
}
