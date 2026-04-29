import { NextResponse } from "next/server";
import { getWalletFromRequest } from "@/lib/auth";
import { isBcbConfigured, simulateSwiftDeposit } from "@/lib/bcb-api";

/**
 * POST — UAT only: simulate inbound SWIFT deposit to a VA (credits test balance).
 * Requires BCB permission simulate-deposit on API credentials.
 * Body: creditAccountNumber, instructedAmount: { currency, amount }, externalAccountNumber,
 *       orderingBank, orderingCustomer: string[], remittanceInformation: string[].
 */
export async function POST(request: Request) {
  if (!isBcbConfigured()) {
    return NextResponse.json({ error: "BCB integration not configured." }, { status: 503 });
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
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const creditAccountNumber =
    typeof body.creditAccountNumber === "string" ? body.creditAccountNumber.trim() : "";
  const externalAccountNumber =
    typeof body.externalAccountNumber === "string" ? body.externalAccountNumber.trim() : "";
  const orderingBank = typeof body.orderingBank === "string" ? body.orderingBank.trim() : "";
  const ia = body.instructedAmount as { currency?: string; amount?: string | number } | undefined;
  const currency = typeof ia?.currency === "string" ? ia.currency.trim() : "";
  const amount =
    typeof ia?.amount === "number" ? String(ia.amount) : typeof ia?.amount === "string" ? ia.amount.trim() : "";
  const orderingCustomer = Array.isArray(body.orderingCustomer)
    ? body.orderingCustomer.map((x) => String(x).trim()).filter(Boolean)
    : [];
  const remittanceInformation = Array.isArray(body.remittanceInformation)
    ? body.remittanceInformation.map((x) => String(x).trim()).filter(Boolean)
    : [];

  const idempotencyKey =
    request.headers.get("Idempotency-Key")?.trim() ||
    (typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : undefined);

  try {
    const result = await simulateSwiftDeposit(
      {
        creditAccountNumber,
        instructedAmount: { currency, amount },
        externalAccountNumber,
        orderingBank,
        orderingCustomer,
        remittanceInformation,
      },
      { idempotencyKey: idempotencyKey || undefined }
    );
    return NextResponse.json(result, { status: 200 });
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e instanceof Error ? e.message : "Unknown error";
    const status = e.status && e.status >= 400 ? e.status : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}
