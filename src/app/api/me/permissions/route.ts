import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getPermissionsForRole } from "@/services/role-permission.service";
import { managesAnyPunchActivity } from "@/services/punch.service";

/**
 * GET /api/me/permissions
 *
 * Returns the current user's module permissions.
 * Only requires authentication — any logged-in user can check their own permissions.
 *
 * Response:
 *   { isAdmin: true } for ADMIN role
 *   { isAdmin: false, permissions: { events: { read: true, write: false }, ... }, punchManager }
 *
 * punchManager: the user manages at least one 打卡 activity, so they get the 打卡管理 page
 * for those activities even without attendance permissions.
 */
export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const role = session.user.role;

  if (role === "ADMIN") {
    return NextResponse.json({ isAdmin: true });
  }

  try {
    const [permissions, punchManager] = await Promise.all([
      getPermissionsForRole(role),
      managesAnyPunchActivity(session.user.id),
    ]);
    return NextResponse.json({ isAdmin: false, permissions: permissions ?? {}, punchManager });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
