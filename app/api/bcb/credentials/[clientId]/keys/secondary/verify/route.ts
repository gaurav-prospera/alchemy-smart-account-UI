import { NextResponse } from "next/server";
import { verifySecondaryKeyOwnership, isBcbConfigured } from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * POST - Verify secondary key ownership (BCB: POST /v1/credentials/{clientId}/keys/secondary/verify).
 * Body: { challenge, signature } (both Base64). Requires Authorization: Bearer <session-jwt>.
 */
export async function POST(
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

  const challenge = typeof body.challenge === "string" ? body.challenge.trim() : "";
  const signature = typeof body.signature === "string" ? body.signature.trim() : "";
  if (!challenge || !signature) {
    return NextResponse.json(
      { error: "challenge and signature are required (Base64 strings)." },
      { status: 400 }
    );
  }

  try {
    const metadata = await verifySecondaryKeyOwnership(id, { challenge, signature });
    return NextResponse.json(metadata);
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e instanceof Error ? e.message : "Unknown error";
    const status = e.status && e.status >= 400 ? e.status : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}

