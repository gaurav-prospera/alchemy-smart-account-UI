import { NextResponse } from "next/server";

/**
 * POST - Deposits webhook receiver.
 *
 * For now we accept and echo payload for debugging.
 * In production you should verify signatures (if provided) and persist events.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));

  // Avoid logging secrets in plain text; the payload should be safe for UAT.
  // eslint-disable-next-line no-console
  console.log("BCB Deposits webhook received:", {
    keys: body && typeof body === "object" ? Object.keys(body) : [],
  });

  return NextResponse.json({ ok: true }, { status: 200 });
}

