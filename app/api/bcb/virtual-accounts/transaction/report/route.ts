import { NextResponse } from "next/server";
import {
  getVirtualAccountTransactionReport,
  isBcbConfigured,
} from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * GET - Virtual account transaction report (BCB: CSV report in JSON envelope).
 * Query: fromDate, toDate (required; yyyy-MM-dd or yyyyMMdd), pageSize?, pageToken?, pageStart?.
 * Response: meta.pagination + data (raw CSV string). Requires Authorization: Bearer <session-jwt>.
 */
export async function GET(request: Request) {
  if (!isBcbConfigured()) {
    return NextResponse.json(
      { error: "BCB integration not configured." },
      { status: 503 }
    );
  }

  const walletAddress = await getWalletFromRequest(request);
  if (!walletAddress) {
    return NextResponse.json(
      { error: "Authorization required. Send Bearer token from POST /api/auth/session." },
      { status: 401 }
    );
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

  try {
    const pageSizeParam = searchParams.get("pageSize");
    const pageToken = searchParams.get("pageToken") || undefined;
    const pageStartParam = searchParams.get("pageStart");

    const result = await getVirtualAccountTransactionReport({
      fromDate,
      toDate,
      ...(pageSizeParam != null && pageSizeParam !== "" && { pageSize: Number(pageSizeParam) }),
      ...(pageToken && { pageToken }),
      ...(pageStartParam != null && pageStartParam !== "" && { pageStart: Number(pageStartParam) }),
    });
    return NextResponse.json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
