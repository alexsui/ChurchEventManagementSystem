import { NextResponse } from "next/server";
import { deletePunchRecord } from "@/services/punch.service";
import { authorizePunchActivity, punchErrorResponse } from "../../../../../shared";

type Params = { params: Promise<{ activityId: string; memberId: string; recordId: string }> };

/**
 * DELETE /api/punch-activities/[activityId]/members/[memberId]/records/[recordId]
 * attendance:write or a manager of the activity.
 */
export async function DELETE(_request: Request, { params }: Params) {
  const { activityId, memberId, recordId } = await params;
  const { response } = await authorizePunchActivity(activityId, "records");
  if (response) return response;

  try {
    await deletePunchRecord(activityId, memberId, recordId);
    return NextResponse.json({ success: true });
  } catch (error) {
    return punchErrorResponse(error);
  }
}
