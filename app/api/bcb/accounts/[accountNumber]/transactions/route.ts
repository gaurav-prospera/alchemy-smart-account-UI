import { NextResponse } from "next/server";
import { getAccountTransactions, isBcbConfigured } from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * GET - Account transactions for the given account and date range (BCB: GET /v1/accounts/{accountNumber}/transactions).
 * Query: fromDate, toDate (required; yyyy-MM-dd or yyyyMMdd; max range 1 year), pageSize?, pageToken?, pageStart?.
 * Accept: application/json (default) or text/csv. Requires Authorization: Bearer <session-jwt>.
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

  const { searchParams } = new URL(request.url);
  const fromDate = searchParams.get("fromDate")?.trim();
  const toDate = searchParams.get("toDate")?.trim();
  if (!fromDate || !toDate) {
    return NextResponse.json(
      { error: "fromDate and toDate are required (format: yyyy-MM-dd or yyyyMMdd)" },
      { status: 400 }
    );
  }

  const pageSizeParam = searchParams.get("pageSize");
  const pageToken = searchParams.get("pageToken") || undefined;
  const pageStartParam = searchParams.get("pageStart");
  const accept = request.headers.get("Accept")?.toLowerCase().includes("text/csv")
    ? "text/csv"
    : "application/json";

  try {
    const result = await getAccountTransactions(
      account,
      {
        fromDate,
        toDate,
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
