import { NextResponse } from "next/server";
import { getJobResult, isBcbConfigured } from "@/lib/bcb-api";
import { getJobMeta, appendAccountsForWallet, type StoredVirtualAccount } from "@/lib/bcb-store";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * GET - Fetch job result from BCB and persist created accounts to the wallet.
 * Prefer JWT: Authorization Bearer token identifies user; wallet can also come from query (resultUrl + walletAddress) after restart.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ jobId: string }> }
) {
  if (!isBcbConfigured()) {
    return NextResponse.json(
      { error: "BCB integration not configured." },
      { status: 503 }
    );
  }

  const { jobId } = await params;
  if (!jobId) {
    return NextResponse.json({ error: "jobId required" }, { status: 400 });
  }

  const jwtWallet = await getWalletFromRequest(request);
  const { searchParams } = new URL(request.url);
  const resultUrl = searchParams.get("resultUrl");
  const queryWallet = searchParams.get("walletAddress")?.trim();

  // Resolve wallet: JWT first, then query (for polling after restart)
  const walletAddress = jwtWallet ?? (queryWallet && /^0x[a-fA-F0-9]{40}$/.test(queryWallet) ? queryWallet : undefined);

  let meta = getJobMeta(jobId);
  if (!meta && resultUrl && walletAddress) {
    meta = { resultUrl, walletAddress };
  }
  if (!meta) {
    return NextResponse.json(
      {
        error: "Job not found. Send Bearer token or pass resultUrl and walletAddress in query.",
      },
      { status: 404 }
    );
  }
  // When JWT is present, restrict to that user's job
  if (jwtWallet && meta.walletAddress !== jwtWallet) {
    return NextResponse.json({ error: "Job does not belong to this account." }, { status: 403 });
  }

  try {
    const result = await getJobResult(meta.resultUrl);

    // BCB result can be array of job items or envelope with data/items.
    // Each job item has resultJson which contains the actual virtual account fields.
    const rawList = Array.isArray(result)
      ? result
      : (result as { data?: unknown[]; items?: unknown[] }).data ??
        (result as { items?: unknown[] }).items ??
        [];
    const accounts: StoredVirtualAccount[] = rawList
      .map((item: Record<string, unknown>) => {
        // Prefer parsing resultJson (stringified VA) when present
        const parsed =
          item.resultJson != null
            ? (JSON.parse(String(item.resultJson)) as Record<string, unknown>)
            : item;

        const virtualAccountNumber = String(
          parsed.virtualAccountNumber ?? parsed.accountNumber ?? ""
        );
        if (!virtualAccountNumber) {
          return null;
        }

        const balanceValue =
          parsed.balance != null && typeof parsed.balance === "object"
            ? (parsed.balance as { currency: string; amount: string })
            : undefined;

        return {
          virtualAccountNumber,
          bicCode: String(parsed.bicCode ?? ""),
          currency: String(parsed.currency ?? "USD"),
          ...(parsed.accountHolderName != null && {
            accountHolderName: String(parsed.accountHolderName),
          }),
          ...(parsed.accountName != null && {
            accountName: String(parsed.accountName),
          }),
          ...(balanceValue ? { balance: balanceValue } : {}),
          ...(parsed.category != null && { category: String(parsed.category) }),
        } satisfies StoredVirtualAccount | null;
      })
      .filter((a): a is StoredVirtualAccount => !!a)

    if (accounts.length > 0) {
      appendAccountsForWallet(meta.walletAddress, accounts);
    }

    return NextResponse.json({ result, accounts });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
