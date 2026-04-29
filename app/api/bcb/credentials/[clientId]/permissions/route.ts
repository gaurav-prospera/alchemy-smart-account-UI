import { NextResponse } from "next/server";
import { getClientPermissions, isBcbConfigured } from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * GET - Permissions for an existing API client (BCB: GET /v1/credentials/{clientId}/permissions).
 * Path: clientId (GUID). Requires Authorization: Bearer <session-jwt>.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ clientId: string }> }
) {
  if (!isBcbConfigured()) {
    return NextResponse.json(
      { error: "BCB integration not configured." },
      { status: 503 }
    );
  }

  const wallet = await getWalletFromRequest(request);
  if (!wallet) {
    return NextResponse.json(
      { error: "Authorization required. Send Bearer token from POST /api/auth/session." },
      { status: 401 }
    );
  }

  const { clientId } = await params;
  const id = clientId?.trim();
  if (!id) {
    return NextResponse.json({ error: "clientId is required" }, { status: 400 });
  }

  try {
    const permissions = await getClientPermissions(id);
    return NextResponse.json(permissions);
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e instanceof Error ? e.message : "Unknown error";
    const status = e.status && e.status >= 400 ? e.status : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}
