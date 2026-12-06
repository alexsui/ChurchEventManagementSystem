import { NextResponse } from "next/server";
import { deletePunchExemption } from "@/services/punch.service";
import { authorizePunchActivity, punchErrorResponse } from "../../../../../shared";

type Params = { params: Promise<{ activityId: string; memberId: string; exemptionId: string }> };

/**
 * DELETE /api/punch-activities/[activityId]/members/[memberId]/exemptions/[exemptionId]
 * attendance:write or a manager of the activity.
 */
export async function DELETE(_request: Request, { params }: Params) {
  const { activityId, memberId, exemptionId } = await params;
  const { response } = await authorizePunchActivity(activityId, "records");
  if (response) return response;

  try {
    await deletePunchExemption(activityId, memberId, exemptionId);
    return NextResponse.json({ success: true });
  } catch (error) {
    return punchErrorResponse(error);
  }
}
