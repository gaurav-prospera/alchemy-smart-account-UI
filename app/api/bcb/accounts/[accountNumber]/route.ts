import { NextResponse } from "next/server";
import { getAccountDetails, isBcbConfigured } from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * GET - Account details and balance (BCB: GET /v1/accounts/{accountNumber}).
 * Path: accountNumber (human-readable). Accept: application/json (default) or text/csv.
 * Requires Authorization: Bearer <session-jwt>.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ accountNumber: string }> }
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

  const { accountNumber } = await params;
  const account = accountNumber?.trim();
  if (!account) {
    return NextResponse.json({ error: "Account number required" }, { status: 400 });
  }

  const accept = request.headers.get("Accept")?.toLowerCase().includes("text/csv")
    ? "text/csv"
    : "application/json";

  try {
    const result = await getAccountDetails(account, accept);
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

