import { NextResponse } from "next/server";
import { createDepositsWebhookSubscription, isBcbConfigured } from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * POST - Create/replace deposits webhook subscription.
 * Body:
 * {
 *   callbackUrl: string,
 *   customHeaders?: Record<string, string>
 * }
 *
 * Requires: Authorization Bearer <session-jwt> (wallet-derived auth), mainly to restrict usage.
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

  const body = (await request.json().catch(() => ({}))) as {
    callbackUrl?: string;
    customHeaders?: Record<string, string>;
  };

  try {
    const result = await createDepositsWebhookSubscription({
      callbackUrl: body.callbackUrl ?? "",
      customHeaders: body.customHeaders,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    const status = /required|invalid/i.test(msg) ? 400 : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}

