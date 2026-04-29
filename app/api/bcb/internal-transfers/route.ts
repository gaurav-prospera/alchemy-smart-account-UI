import { NextResponse } from "next/server";
import {
  createInternalTransfer,
  isBcbConfigured,
} from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * POST - Internal transfer between two accounts (BCB: POST /v1/internal-transfers).
 * Body: debitAccountNumber, debitAmountCurrency, creditAccountNumber, creditAmountCurrency, debitAmount;
 *       endToEndIdentification?, remittanceInformation?.
 * Optional header: Idempotency-Key (UUID). Accept: application/json or text/csv.
 * Requires Authorization: Bearer <session-jwt>.
 */
export async function POST(request: Request) {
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

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400 }
    );
  }

  const debitAccountNumber =
    typeof body.debitAccountNumber === "string" ? body.debitAccountNumber.trim() : "";
  const debitAmountCurrency =
    typeof body.debitAmountCurrency === "string" ? body.debitAmountCurrency.trim() : "";
  const creditAccountNumber =
    typeof body.creditAccountNumber === "string" ? body.creditAccountNumber.trim() : "";
  const creditAmountCurrency =
    typeof body.creditAmountCurrency === "string" ? body.creditAmountCurrency.trim() : "";
  const debitAmount =
    typeof body.debitAmount === "string"
      ? body.debitAmount.trim()
      : typeof body.debitAmount === "number"
        ? String(body.debitAmount)
        : "";

  if (!debitAccountNumber || !creditAccountNumber || !debitAmount) {
    return NextResponse.json(
      { error: "debitAccountNumber, creditAccountNumber, and debitAmount are required." },
      { status: 400 }
    );
  }
  if (!debitAmountCurrency || !creditAmountCurrency) {
    return NextResponse.json(
      { error: "debitAmountCurrency and creditAmountCurrency are required (3-letter ISO 4217)." },
      { status: 400 }
    );
  }

  const idempotencyKey =
    request.headers.get("Idempotency-Key")?.trim() ||
    (typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : undefined);
  const accept = request.headers.get("Accept")?.toLowerCase().includes("text/csv")
    ? "text/csv"
    : "application/json";

  try {
    const result = await createInternalTransfer(
      {
        debitAccountNumber,
        debitAmountCurrency,
        creditAccountNumber,
        creditAmountCurrency,
        debitAmount,
        endToEndIdentification:
          typeof body.endToEndIdentification === "string"
            ? body.endToEndIdentification.trim() || undefined
            : undefined,
        remittanceInformation:
          typeof body.remittanceInformation === "string"
            ? body.remittanceInformation.trim() || undefined
            : undefined,
      },
      { idempotencyKey: idempotencyKey || undefined, accept }
    );

    if (typeof result === "string") {
      return new NextResponse(result, {
        status: 201,
        headers: { "Content-Type": "text/csv" },
      });
    }
    return NextResponse.json(result, { status: 201 });
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e instanceof Error ? e.message : "Unknown error";
    const status = e.status && e.status >= 400 ? e.status : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}
