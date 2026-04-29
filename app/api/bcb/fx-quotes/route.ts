import { NextResponse } from "next/server";
import { getFxQuote, isBcbConfigured } from "@/lib/bcb-api";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * GET - FX quote for currency conversion (BCB: GET /v1/fx-quotes).
 * Query: unitCurrency, currencyOfTransfer, instructedAmount (required).
 * Accept: application/json (default) or text/csv. Requires Authorization: Bearer <session-jwt>.
 */
export async function GET(request: Request) {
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

  const { searchParams } = new URL(request.url);
  const unitCurrency = searchParams.get("unitCurrency")?.trim();
  const currencyOfTransfer = searchParams.get("currencyOfTransfer")?.trim();
  const instructedAmount = searchParams.get("instructedAmount")?.trim();

  if (!unitCurrency || !currencyOfTransfer || !instructedAmount) {
    return NextResponse.json(
      { error: "unitCurrency, currencyOfTransfer, and instructedAmount are required." },
      { status: 400 }
    );
  }

  const accept = request.headers.get("Accept")?.toLowerCase().includes("text/csv")
    ? "text/csv"
    : "application/json";

  try {
    const quote = await getFxQuote(
      { unitCurrency, currencyOfTransfer, instructedAmount },
      accept
    );

    if (typeof quote === "string") {
      return new NextResponse(quote, {
        headers: { "Content-Type": "text/csv" },
      });
    }
    return NextResponse.json(quote);
  } catch (err: unknown) {
    const e = err as Error & { status?: number };
    const msg = e instanceof Error ? e.message : "Unknown error";
    const status = e.status && e.status >= 400 ? e.status : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}
