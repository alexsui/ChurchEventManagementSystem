import { NextResponse } from "next/server";
import { createPunchShareToken, regeneratePunchShareToken } from "@/services/punch.service";
import { authorizeAttendance, punchErrorResponse, readJson } from "../../shared";

type Params = { params: Promise<{ activityId: string }> };

/**
 * POST /api/punch-activities/[activityId]/share — public read-only stats link.
 * No body: return the existing token, creating one if there is none.
 * Body { regenerate: true }: replace the token, so the previous link stops working.
 */
export async function POST(request: Request, { params }: Params) {
  const { response } = await authorizeAttendance("write");
  if (response) return response;

  const body = await readJson<{ regenerate?: boolean }>(request);
  const { activityId } = await params;
  try {
    const result =
      body?.regenerate === true
        ? await regeneratePunchShareToken(activityId)
        : await createPunchShareToken(activityId);
    return NextResponse.json(result);
  } catch (error) {
    return punchErrorResponse(error);
  }
}
