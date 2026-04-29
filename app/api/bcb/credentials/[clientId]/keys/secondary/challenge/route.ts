import { NextResponse } from "next/server";
import { generateSecondaryKeyChallenge, isBcbConfigured } from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * POST - Generate secondary key challenge (BCB: POST /v1/credentials/{clientId}/keys/secondary/challenge).
 * Returns a time-limited Base64 challenge bound to the secondary key. Requires Authorization: Bearer <session-jwt>.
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

  try {
    const challenge = await generateSecondaryKeyChallenge(id);
    return NextResponse.json(challenge);
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e instanceof Error ? e.message : "Unknown error";
    const status = e.status && e.status >= 400 ? e.status : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}

