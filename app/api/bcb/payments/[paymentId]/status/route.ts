import { NextResponse } from "next/server";
import { getPaymentStatus, isBcbConfigured } from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * GET - Payment status by ID (BCB: GET /v1/payments/{paymentId}/status).
 * Accept: application/json (default) or text/csv. Requires Authorization: Bearer <session-jwt>.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ paymentId: string }> }
) {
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

  const { paymentId } = await params;
  const id = paymentId?.trim();
  if (!id) {
    return NextResponse.json({ error: "Payment ID required" }, { status: 400 });
  }

  const accept = request.headers.get("Accept")?.toLowerCase().includes("text/csv")
    ? "text/csv"
    : "application/json";

  try {
    const result = await getPaymentStatus(id, accept);

    if (typeof result === "string") {
      return new NextResponse(result, {
        headers: { "Content-Type": "text/csv" },
      });
    }
    return NextResponse.json(result);
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e instanceof Error ? e.message : "Unknown error";
    const status = e.status && e.status >= 400 ? e.status : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}
