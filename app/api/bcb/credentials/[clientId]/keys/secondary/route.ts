import { NextResponse } from "next/server";
import { uploadSecondaryKey, deleteSecondaryKey, isBcbConfigured } from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * PUT - Upload secondary public key (BCB: PUT /v1/credentials/{clientId}/keys/secondary).
 * Body: { publicKeyPem: string } (RSA public key in PEM format). Requires Authorization: Bearer <session-jwt>.
 */
export async function PUT(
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

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const publicKeyPem = typeof body.publicKeyPem === "string" ? body.publicKeyPem.trim() : "";
  if (!publicKeyPem) {
    return NextResponse.json(
      { error: "publicKeyPem is required (RSA public key in PEM format)." },
      { status: 400 }
    );
  }

  try {
    const metadata = await uploadSecondaryKey(id, { publicKeyPem });
    return NextResponse.json(metadata);
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e instanceof Error ? e.message : "Unknown error";
    const status = e.status && e.status >= 400 ? e.status : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}

/**
 * DELETE - Delete secondary public key (BCB: DELETE /v1/credentials/{clientId}/keys/secondary).
 * Clears the secondary key slot; idempotent if none exists. Requires Authorization: Bearer
 * <session-jwt>.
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
    const metadata = await deleteSecondaryKey(id);
    return NextResponse.json(metadata);
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e instanceof Error ? e.message : "Unknown error";
    const status = e.status && e.status >= 400 ? e.status : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}

