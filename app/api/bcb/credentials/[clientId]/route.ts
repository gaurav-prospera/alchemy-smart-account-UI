import { NextResponse } from "next/server";
import { rotateCredentials, disableCredentials, isBcbConfigured } from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * PATCH - Rotate client secret and message signing secret for an existing API client
 * (BCB: PATCH /v1/credentials/{clientId}).
 * Path: clientId (GUID). Optional header: Idempotency-Key (UUID).
 * Requires Authorization: Bearer <session-jwt>. Returns new clientSecret and messageSigningSecret once.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ clientId: string }> }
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

  const { clientId } = await params;
  const id = clientId?.trim();
  if (!id) {
    return NextResponse.json({ error: "clientId is required" }, { status: 400 });
  }

  const idempotencyKey = request.headers.get("Idempotency-Key")?.trim();

  try {
    const result = await rotateCredentials(id, {
      idempotencyKey: idempotencyKey || undefined,
    });
    return NextResponse.json(result);
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e instanceof Error ? e.message : "Unknown error";
    const status = e.status && e.status >= 400 ? e.status : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}

/**
 * DELETE - Disable an existing API client (BCB: DELETE /v1/credentials/{clientId}).
 * Immediately prevents authentication and revokes active tokens. Idempotent when already inactive.
 * Requires Authorization: Bearer <session-jwt>.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ clientId: string }> }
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

  const { clientId } = await params;
  const id = clientId?.trim();
  if (!id) {
    return NextResponse.json({ error: "clientId is required" }, { status: 400 });
  }

  try {
    const result = await disableCredentials(id);
    return NextResponse.json(result);
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e instanceof Error ? e.message : "Unknown error";
    const status = e.status && e.status >= 400 ? e.status : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}

