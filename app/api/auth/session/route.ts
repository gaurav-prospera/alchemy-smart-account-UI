import { NextResponse } from "next/server";
import { signSession, isAuthConfigured } from "@/lib/auth";

/**
 * POST - Issue a session JWT for the given wallet address.
 * Body: { walletAddress: string }
 * Returns: { token: string }
 * Frontend should send this token as Authorization: Bearer <token> on BCB (and other) API calls.
 */
export async function POST(request: Request) {
  if (!isAuthConfigured()) {
    return NextResponse.json(
      { error: "Session auth not configured. Set JWT_SECRET (min 16 chars)." },
      { status: 503 }
    );
  }
  try {
    const body = await request.json();
    const walletAddress = typeof body.walletAddress === "string" ? body.walletAddress.trim() : "";
    if (!walletAddress || !/^0x[a-fA-F0-9]{40}$/.test(walletAddress)) {
      return NextResponse.json(
        { error: "Valid walletAddress (0x + 40 hex) is required" },
        { status: 400 }
      );
    }
    const token = await signSession(walletAddress);
    return NextResponse.json({ token });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
