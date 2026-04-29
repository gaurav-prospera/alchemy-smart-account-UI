import { NextResponse } from "next/server";
import { getVirtualAccountBalances, isBcbConfigured } from "@/lib/bcb-api";
import { getAccountsForWallet } from "@/lib/bcb-store";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * POST - Get virtual account balances (BCB: accountNumbers array, min 1 max 1000).
 * Body: { accountNumbers?: string[] }. If omitted, uses JWT wallet to resolve accounts from store.
 * Requires Authorization: Bearer <session-jwt> or body.walletAddress for fallback.
 */
export async function POST(request: Request) {
  if (!isBcbConfigured()) {
    return NextResponse.json(
      { error: "BCB integration not configured." },
      { status: 503 }
    );
  }

  try {
    const body = await request.json().catch(() => ({}));
    const jwtWallet = await getWalletFromRequest(request);
    const walletFromBody = body.walletAddress?.trim();
    const effectiveWallet = jwtWallet ?? (walletFromBody && /^0x[a-fA-F0-9]{40}$/.test(walletFromBody) ? walletFromBody : null);

    let accountNumbers: string[] = Array.isArray(body.accountNumbers)
      ? body.accountNumbers.map((n: unknown) => String(n).trim()).filter(Boolean)
      : [];

    if (accountNumbers.length === 0 && effectiveWallet) {
      const stored = getAccountsForWallet(effectiveWallet);
      accountNumbers = stored.map((a) => a.virtualAccountNumber).filter(Boolean);
    }

    if (accountNumbers.length === 0) {
      return NextResponse.json(
        { error: "accountNumbers (1–1000) required, or connect with JWT and have accounts" },
        { status: 400 }
      );
    }
    if (accountNumbers.length > 1000) {
      return NextResponse.json(
        { error: "accountNumbers must have between 1 and 1000 elements" },
        { status: 400 }
      );
    }

    const result = await getVirtualAccountBalances(accountNumbers);
    return NextResponse.json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
