import { NextResponse } from "next/server";
import {
  createCredentials,
  isBcbConfigured,
  type CreateCredentialsPayload,
} from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * POST - Create new API client credentials (BCB: POST /v1/credentials).
 * Body: allowedIps? (optional; comma-separated IPs/CIDR, or omit/"*" for all).
 * Optional header: Idempotency-Key (UUID). Requires Authorization: Bearer <session-jwt>.
 * New credentials inherit roles/permissions from the BCB client; clientSecret and messageSigningSecret returned only once.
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

  let body: Record<string, unknown> = {};
  try {
    const contentType = request.headers.get("Content-Type") ?? "";
    if (contentType.toLowerCase().includes("application/json")) {
      body = await request.json();
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const payload: CreateCredentialsPayload = {};
  if (body.allowedIps != null) {
    payload.allowedIps = typeof body.allowedIps === "string" ? body.allowedIps.trim() || undefined : undefined;
  }

  const idempotencyKey =
    request.headers.get("Idempotency-Key")?.trim() ||
    (typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : undefined);

  try {
    const result = await createCredentials(payload, {
      idempotencyKey: idempotencyKey || undefined,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e instanceof Error ? e.message : "Unknown error";
    const status = e.status && e.status >= 400 ? e.status : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}
