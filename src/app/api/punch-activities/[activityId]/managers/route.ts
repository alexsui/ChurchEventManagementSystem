import { NextResponse } from "next/server";
import { addPunchManager } from "@/services/punch.service";
import { authorizeAttendance, punchErrorResponse, readJson } from "../../shared";

type Params = { params: Promise<{ activityId: string }> };

/**
 * POST /api/punch-activities/[activityId]/managers — add a manager (attendance:write).
 * Body: { userId }
 */
export async function POST(request: Request, { params }: Params) {
  const { response } = await authorizeAttendance("write");
  if (response) return response;

  const body = await readJson<{ userId?: string }>(request);
  if (!body) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });

  const { activityId } = await params;
  try {
    const manager = await addPunchManager(activityId, body.userId ?? "");
    return NextResponse.json(manager, { status: 201 });
  } catch (error) {
    return punchErrorResponse(error);
  }
}
