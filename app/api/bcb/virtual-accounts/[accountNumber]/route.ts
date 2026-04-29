import { NextResponse } from "next/server";
import {
  getVirtualAccount,
  isBcbConfigured,
  updateVirtualAccount,
  type UpdateVirtualAccountPayload,
} from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";
import { getOrCreateClientReferenceForWallet } from "@/lib/bcb-store";

/**
 * GET - Virtual account details (BCB: single object with parentAccount, settlementAccount).
 * Requires Authorization: Bearer <session-jwt>. Only the account owner (clientReference match) can view.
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
    return NextResponse.json(
      { error: "virtualAccountNumber (accountNumber) is required" },
      { status: 400 }
    );
  }

  try {
    const details = await getVirtualAccount(virtualAccountNumber);
    const ref = details.clientReference;
    const walletRef = getOrCreateClientReferenceForWallet(walletAddress);
    if (ref !== walletRef) {
      return NextResponse.json(
        { error: "Virtual account does not belong to this wallet." },
        { status: 403 }
      );
    }
    return NextResponse.json(details);
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e.message || "Unknown error";
    return NextResponse.json({ error: msg }, { status: e.status === 404 ? 404 : 502 });
  }
}

/**
 * PATCH - Update virtual account (BCB: only provided fields; immutable fields 409 after first update).
 * Requires Authorization: Bearer <session-jwt>. Only the account owner (clientReference match) can update.
 */
export async function PATCH(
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
      { error: "virtualAccountNumber (accountNumber) is required" },
      { status: 400 }
    );
  }

  try {
    const existing = await getVirtualAccount(virtualAccountNumber);
    const ref = existing.clientReference;
    const walletRef = getOrCreateClientReferenceForWallet(walletAddress);
    if (ref !== walletRef) {
      return NextResponse.json(
        { error: "Virtual account does not belong to this wallet." },
        { status: 403 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as UpdateVirtualAccountPayload & { idempotencyKey?: string };
    const idempotencyKey = request.headers.get("Idempotency-Key")?.trim() || body.idempotencyKey;

    const result = await updateVirtualAccount(
      virtualAccountNumber,
      {
        accountHolderName: body.accountHolderName,
        accountName: body.accountName,
        clientReference: body.clientReference,
        dob: body.dob,
        nativeLanguageName: body.nativeLanguageName,
      },
      { idempotencyKey: idempotencyKey || undefined }
    );
    return NextResponse.json(result);
  } catch (err: unknown) {
    const e = err as Error & { status?: number; code?: string };
    if (e.status === 409 && e.code === "ACCOUNT_NAMES_IMMUTABLE") {
      return NextResponse.json(
        { error: "ACCOUNT_NAMES_IMMUTABLE", message: "Immutable fields cannot be changed after first update." },
        { status: 409 }
      );
    }
    const msg = e.message || "Unknown error";
    return NextResponse.json({ error: msg }, { status: e.status === 404 ? 404 : 502 });
  }
}
