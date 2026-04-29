import { NextResponse } from "next/server";
import {
  createSwiftPayment,
  isBcbConfigured,
  type SwiftPaymentPayload,
} from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * Build SwiftPaymentPayload from request body. Supports full spec or legacy flat fields.
 * Legacy: debtorAccount, currency, amount, creditorIban, creditorName, creditorBic, chargesType?
 */
function parseSwiftBody(body: Record<string, unknown>): SwiftPaymentPayload {
  const hasNested =
    body.instructedAmount != null &&
    typeof body.debtorAccount === "object" &&
    body.creditorAccount != null &&
    body.creditorAgent != null;

  if (hasNested) {
    const debtorAccount = body.debtorAccount as Record<string, unknown>;
    const instructedAmount = body.instructedAmount as Record<string, unknown>;
    const creditorAccount = body.creditorAccount as Record<string, unknown>;
    const creditorAgent = body.creditorAgent as Record<string, unknown>;
    const chargesType = (typeof body.chargesType === "string" ? body.chargesType.trim().toUpperCase() : "OUR").slice(0, 3);
    const remittance = Array.isArray(body.remittanceInformation)
      ? (body.remittanceInformation as string[]).map((s) => String(s))
      : [""];

    return {
      instructionIdentification:
        typeof body.instructionIdentification === "string" ? body.instructionIdentification.trim() || undefined : undefined,
      debtorAccount: {
        identification: String(debtorAccount?.identification ?? "").trim(),
      },
      instructedAmount: {
        currency: String(instructedAmount?.currency ?? "").trim(),
        amount: String(instructedAmount?.amount ?? "").trim(),
      },
      creditorAccount: {
        identification: String(creditorAccount?.identification ?? "").trim(),
        name: typeof creditorAccount?.name === "string" ? creditorAccount.name : undefined,
        additionalInformation: Array.isArray(creditorAccount?.additionalInformation)
          ? (creditorAccount.additionalInformation as string[])
          : undefined,
      },
      creditorAgent: {
        identification: typeof creditorAgent?.identification === "string" ? creditorAgent.identification : undefined,
        name: typeof creditorAgent?.name === "string" ? creditorAgent.name : undefined,
        additionalInformation: Array.isArray(creditorAgent?.additionalInformation)
          ? (creditorAgent.additionalInformation as string[])
          : undefined,
      },
      intermediaryAgent:
        body.intermediaryAgent != null && typeof body.intermediaryAgent === "object"
          ? (body.intermediaryAgent as Record<string, unknown>)
          : undefined,
      chargesType: ["OUR", "SHA", "BEN"].includes(chargesType) ? chargesType : "OUR",
      remittanceInformation: remittance,
    };
  }

  // Legacy flat format (debtorAccount, currency, amount, creditorIban, creditorName, creditorBic)
  const debtorAccount = typeof body.debtorAccount === "string" ? body.debtorAccount.trim() : "";
  const currency = typeof body.currency === "string" ? body.currency.trim() : "";
  const amount = typeof body.amount === "string" ? body.amount : body.amount != null ? String(body.amount) : "";
  const creditorIban = typeof body.creditorIban === "string" ? body.creditorIban.trim() : "";
  const creditorName = typeof body.creditorName === "string" ? body.creditorName.trim() : "";
  const creditorBic = typeof body.creditorBic === "string" ? body.creditorBic.trim() : "";
  const chargesType = (typeof body.chargesType === "string" ? body.chargesType.trim().toUpperCase() : "OUR").slice(0, 3);

  return {
    debtorAccount: { identification: debtorAccount },
    instructedAmount: { currency, amount },
    creditorAccount: {
      identification: creditorIban,
      name: creditorName || undefined,
    },
    creditorAgent: { identification: creditorBic },
    chargesType: ["OUR", "SHA", "BEN"].includes(chargesType) ? chargesType : "OUR",
    remittanceInformation: [],
  };
}

/**
 * POST - SWIFT payment (BCB: POST /v1/payments/swift).
 * Full body: instructionIdentification?, debtorAccount, instructedAmount, creditorAccount, creditorAgent,
 * intermediaryAgent?, chargesType, remittanceInformation.
 * Legacy body: debtorAccount, currency, amount, creditorIban, creditorName, creditorBic, chargesType?.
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
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const payload = parseSwiftBody(body);

  if (!payload.debtorAccount.identification || !payload.instructedAmount.currency || !payload.instructedAmount.amount) {
    return NextResponse.json(
      { error: "debtorAccount.identification, instructedAmount (currency, amount) are required." },
      { status: 400 }
    );
  }
  if (!payload.creditorAccount.identification) {
    return NextResponse.json(
      { error: "creditorAccount.identification (or creditorIban) is required." },
      { status: 400 }
    );
  }
  const agent = payload.creditorAgent;
  const hasAgent =
    (agent.identification != null && String(agent.identification).trim() !== "") ||
    (agent.name != null && String(agent.name).trim() !== "") ||
    (Array.isArray(agent.additionalInformation) && agent.additionalInformation.length > 0);
  if (!hasAgent) {
    return NextResponse.json(
      { error: "creditorAgent must have identification (BIC) or name and/or additionalInformation (or creditorBic)." },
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
    const result = await createSwiftPayment(payload, {
      idempotencyKey: idempotencyKey || undefined,
      accept,
    });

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
