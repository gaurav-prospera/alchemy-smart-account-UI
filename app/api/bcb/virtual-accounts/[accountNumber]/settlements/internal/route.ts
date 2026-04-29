import { NextResponse } from "next/server";
import {
  isBcbConfigured,
  settlementTransferInternal,
  type SettlementInternalPayload,
} from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * POST - Counter-party settlement transfer (internal): debit settlement account, credit counterparty account.
 * Path: accountNumber = settlementAccountNumber. Body: debitCurrency, creditAmount { currency, amount }, creditAccountNumber.
 * Optional Idempotency-Key. Requires Authorization: Bearer <session-jwt>.
 */
export async function POST(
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
  const settlementAccountNumber = accountNumber?.trim();
  if (!settlementAccountNumber) {
    return NextResponse.json(
      { error: "settlementAccountNumber (accountNumber) is required" },
      { status: 400 }
    );
  }

  try {
    const body = (await request.json().catch(() => ({}))) as SettlementInternalPayload & { idempotencyKey?: string };
    const idempotencyKey = request.headers.get("Idempotency-Key")?.trim() || body.idempotencyKey;

    const result = await settlementTransferInternal(
      settlementAccountNumber,
      {
        debitCurrency: body.debitCurrency,
        creditAmount: body.creditAmount,
        creditAccountNumber: body.creditAccountNumber,
      },
      { idempotencyKey: idempotencyKey || undefined }
    );
    return NextResponse.json(result, { status: 201 });
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e.message || "Unknown error";
    const status = e.status === 400 ? 400 : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}
