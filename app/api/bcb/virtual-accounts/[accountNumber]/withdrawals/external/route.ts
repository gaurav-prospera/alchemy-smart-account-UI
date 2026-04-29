import { NextResponse } from "next/server";
import {
  getVirtualAccount,
  isBcbConfigured,
  withdrawExternal,
  type WithdrawExternalPayload,
} from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";
import { getOrCreateClientReferenceForWallet } from "@/lib/bcb-store";

/**
 * POST - Withdraw funds (external): from virtual account to external beneficiary.
 * Path: accountNumber = virtualAccountId. Body: debitCurrency, creditAmount, debtor, debtorAgent?,
 * creditorAccount, chargesType, creditorAgent, optional intermediaryAgent, remittanceInformation.
 * Optional Idempotency-Key. Requires Authorization: Bearer <session-jwt>. Only the VA owner can withdraw.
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
  const virtualAccountId = accountNumber?.trim();
  if (!virtualAccountId) {
    return NextResponse.json(
      { error: "virtualAccountId (accountNumber) is required" },
      { status: 400 }
    );
  }

  try {
    const va = await getVirtualAccount(virtualAccountId);
    const ref = va.clientReference;
    const walletRef = getOrCreateClientReferenceForWallet(walletAddress);
    if (ref !== walletRef) {
      return NextResponse.json(
        { error: "Virtual account does not belong to this wallet." },
        { status: 403 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as WithdrawExternalPayload & { idempotencyKey?: string };
    const idempotencyKey = request.headers.get("Idempotency-Key")?.trim() || body.idempotencyKey;

    const result = await withdrawExternal(
      virtualAccountId,
      {
        debitCurrency: body.debitCurrency,
        creditAmount: body.creditAmount,
        debtor: body.debtor,
        debtorAgent: body.debtorAgent,
        creditorAccount: body.creditorAccount,
        chargesType: body.chargesType,
        creditorAgent: body.creditorAgent,
        intermediaryAgent: body.intermediaryAgent,
        remittanceInformation: body.remittanceInformation,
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
