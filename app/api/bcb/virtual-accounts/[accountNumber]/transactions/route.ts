import { NextResponse } from "next/server";
import {
  getVirtualAccount,
  getVirtualAccountTransactions,
  isBcbConfigured,
} from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";
import { getOrCreateClientReferenceForWallet } from "@/lib/bcb-store";

/**
 * GET - Virtual account transactions in date range (BCB: fromDate, toDate required; max 1 year; cursor pagination).
 * Query: fromDate, toDate (yyyy-MM-dd or yyyyMMdd), pageSize?, pageToken?, pageStart?.
 * Requires Authorization: Bearer <session-jwt>. Only the account owner can view.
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

  const walletAddress = await getWalletFromRequest(request);
  if (!walletAddress) {
    return NextResponse.json(
      { error: "Authorization required. Send Bearer token from POST /api/auth/session." },
      { status: 401 }
    );
  }

  const { accountNumber } = await params;
  const virtualAccountNumber = accountNumber?.trim();
  if (!virtualAccountNumber) {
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

  try {
    const va = await getVirtualAccount(virtualAccountNumber);
    const ref = va.clientReference;
    const walletRef = getOrCreateClientReferenceForWallet(walletAddress);
    if (ref !== walletRef) {
      return NextResponse.json(
        { error: "Virtual account does not belong to this wallet." },
        { status: 403 }
      );
    }

    const pageSizeParam = searchParams.get("pageSize");
    const pageToken = searchParams.get("pageToken") || undefined;
    const pageStartParam = searchParams.get("pageStart");

    const result = await getVirtualAccountTransactions(virtualAccountNumber, {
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
