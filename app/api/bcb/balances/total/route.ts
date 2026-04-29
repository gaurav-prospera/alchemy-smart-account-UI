import { NextResponse } from "next/server";
import { getVirtualAccountBalancesTotal, isBcbConfigured } from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * GET - Total balance across all virtual accounts (BCB: GET /v1/virtual-accounts/balances/total).
 * Returns { currency, amount }. Requires Authorization: Bearer <session-jwt>.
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

  try {
    const result = await getVirtualAccountBalancesTotal();
    return NextResponse.json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
