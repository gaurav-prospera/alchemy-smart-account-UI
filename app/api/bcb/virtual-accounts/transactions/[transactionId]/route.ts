import { NextResponse } from "next/server";
import {
  getVirtualAccountTransactionDetail,
  isBcbConfigured,
  reverseVirtualAccountTransaction,
} from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * GET - Virtual account transaction detail by ID (BCB: single transaction object).
 * Requires Authorization: Bearer <session-jwt>.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ transactionId: string }> }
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

  const { transactionId } = await params;
  const id = transactionId?.trim();
  if (!id) {
    return NextResponse.json(
      { error: "transactionId is required" },
      { status: 400 }
    );
  }

  try {
    const detail = await getVirtualAccountTransactionDetail(id);
    return NextResponse.json(detail);
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e.message || "Unknown error";
    return NextResponse.json({ error: msg }, { status: e.status === 404 ? 404 : 502 });
  }
}

/**
 * DELETE - Reverse virtual account transaction (BCB: same-day, Completed only; optional Idempotency-Key).
 * Requires Authorization: Bearer <session-jwt>. Returns 201 with reversal details.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ transactionId: string }> }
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

  const { transactionId } = await params;
  const id = transactionId?.trim();
  if (!id) {
    return NextResponse.json(
      { error: "transactionId is required" },
      { status: 400 }
    );
  }

  try {
    const idempotencyKey = request.headers.get("Idempotency-Key")?.trim();
    const result = await reverseVirtualAccountTransaction(id, { idempotencyKey: idempotencyKey || undefined });
    return NextResponse.json(result, { status: 201 });
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e.message || "Unknown error";
    const status = e.status === 400 ? 400 : e.status === 409 ? 409 : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}
