import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasPermission } from "@/lib/authorization";
import { listPunchActivities, createPunchActivity } from "@/services/punch.service";
import { authorizeAttendance, punchErrorResponse, readJson } from "./shared";

/**
 * GET /api/punch-activities — every activity with attendance:read, otherwise the ones the
 * user manages. 403 when the user has neither.
 */
export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    if (await hasPermission(session.user.role, "attendance", "read")) {
      return NextResponse.json(await listPunchActivities());
    }
    const managed = await listPunchActivities({ managedBy: session.user.id });
    if (managed.length === 0) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json(managed);
  } catch (error) {
    return punchErrorResponse(error);
  }
}

/**
 * POST /api/punch-activities — create (attendance:write).
 * Body: { title, startDate: "YYYY-MM-DD", endDate: "YYYY-MM-DD" }
 */
export async function POST(request: Request) {
  const { response } = await authorizeAttendance("write");
  if (response) return response;

  const body = await readJson<{ title?: string; startDate?: string; endDate?: string }>(request);
  if (!body) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });

  try {
    const activity = await createPunchActivity({
      title: body.title ?? "",
      startDate: body.startDate ?? "",
      endDate: body.endDate ?? "",
    });
    return NextResponse.json(activity, { status: 201 });
  } catch (error) {
    return punchErrorResponse(error);
  }
}
