import { NextResponse } from "next/server";
import { listAccounts, isBcbConfigured } from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * GET - List accounts for the authenticated customer (BCB: GET /v1/accounts).
 * Query: pageSize?, pageToken?, pageStart?. Accept: application/json (default) or text/csv.
 * Requires Authorization: Bearer <session-jwt>.
 */
export async function GET(request: Request) {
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

  const { searchParams } = new URL(request.url);
  const pageSizeParam = searchParams.get("pageSize");
  const pageToken = searchParams.get("pageToken") || undefined;
  const pageStartParam = searchParams.get("pageStart");
  const accept = request.headers.get("Accept")?.toLowerCase().includes("text/csv")
    ? "text/csv"
    : "application/json";

  try {
    const result = await listAccounts(
      {
        ...(pageSizeParam != null && pageSizeParam !== "" && { pageSize: Number(pageSizeParam) }),
        ...(pageToken && { pageToken }),
        ...(pageStartParam != null && pageStartParam !== "" && { pageStart: Number(pageStartParam) }),
      },
      accept
    );

    if (typeof result === "string") {
      return new NextResponse(result, {
        headers: { "Content-Type": "text/csv" },
      });
    }
    return NextResponse.json(result);
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e instanceof Error ? e.message : "Unknown error";
    const status = e.status && e.status >= 400 ? e.status : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}

