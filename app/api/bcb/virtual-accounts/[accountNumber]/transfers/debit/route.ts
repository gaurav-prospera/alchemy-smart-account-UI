import { NextResponse } from "next/server";
import {
  debitVirtualAccount,
  getVirtualAccount,
  isBcbConfigured,
  type DebitVirtualAccountPayload,
} from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";
import { getOrCreateClientReferenceForWallet } from "@/lib/bcb-store";

/**
 * POST - Debit virtual account (BCB: transfer from VA to parent/settlement account). Optional Idempotency-Key.
 * Body: { debitAmount, debitAmountCurrency, creditAccountNumber, creditAmountCurrency }.
 * Requires Authorization: Bearer <session-jwt>. Only the VA owner can debit.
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
  const virtualAccountNumber = accountNumber?.trim();
  if (!virtualAccountNumber) {
    return NextResponse.json(
      { error: "accountNumber (virtual account to debit) is required" },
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

    const body = (await request.json().catch(() => ({}))) as DebitVirtualAccountPayload & { idempotencyKey?: string };
    const idempotencyKey = request.headers.get("Idempotency-Key")?.trim() || body.idempotencyKey;

    const result = await debitVirtualAccount(
      virtualAccountNumber,
      {
        debitAmount: body.debitAmount,
        debitAmountCurrency: body.debitAmountCurrency,
        creditAccountNumber: body.creditAccountNumber,
        creditAmountCurrency: body.creditAmountCurrency,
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
