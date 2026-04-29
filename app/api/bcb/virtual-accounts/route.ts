import { NextResponse } from "next/server";
import { createVirtualAccounts, isBcbConfigured, listVirtualAccounts } from "@/lib/bcb-api";
import {
  getAccountsForWallet,
  getOrCreateClientReferenceForWallet,
  setJobMeta,
} from "@/lib/bcb-store";
import { getWalletFromRequest } from "@/lib/auth";

/**
 * GET - List virtual accounts for the authenticated user.
 * Requires Authorization: Bearer <session-jwt>. Wallet is derived from JWT (no identifier in URL).
 */
export async function GET(request: Request) {
  if (!isBcbConfigured()) {
    return NextResponse.json(
      { error: "BCB integration not configured." },
      { status: 503 }
    );
  }

  const walletAddress = await getWalletFromRequest(request);
  if (!walletAddress) {
    return NextResponse.json(
      { error: "Authorization required. Send Bearer token from POST /api/auth/session." },
      { status: 401 }
    );
  }

  // clientReference we use for this wallet (short, stable id stored on VAs)
  const walletRef = getOrCreateClientReferenceForWallet(walletAddress);
  const seen = new Set<string>();
  const { searchParams } = new URL(request.url);
  const currencyFilter = searchParams.get("currency")?.trim();
  const currency = currencyFilter && /^[A-Z]{3}$/i.test(currencyFilter) ? currencyFilter.toUpperCase() : undefined;

  // Start with in-memory store (survives until restart)
  const fromStore = getAccountsForWallet(walletAddress);
  const accounts: Array<{
    virtualAccountNumber: string;
    bicCode?: string;
    accountHolderName?: string;
    accountName?: string;
    currency?: string;
    balance?: { amount: string; currency: string };
    category?: string;
  }> = [];
  for (const a of fromStore) {
    if (a.virtualAccountNumber && !seen.has(a.virtualAccountNumber)) {
      if (currency && a.currency !== currency) continue;
      seen.add(a.virtualAccountNumber);
      accounts.push(a);
    }
  }

  // Fetch from BCB and filter by clientReference (source of truth across restarts)
  try {
    const pageSize = 1000;
    const first = await listVirtualAccounts({ pageSize, currency });
    const data = first?.data ?? [];
    const pagination = first?.meta?.pagination;
    const totalSize = pagination?.total_size ?? 0;
    const totalPages = totalSize > 0 ? Math.ceil(totalSize / (pagination?.page_size ?? pageSize)) : 1;
    let collected = [...data];
    const pageToken = pagination?.page_token;

    for (let pageStart = 2; pageStart <= totalPages && pageToken; pageStart++) {
      const next = await listVirtualAccounts({ pageToken, pageStart });
      const nextData = next?.data ?? [];
      collected = collected.concat(nextData);
    }

    for (const va of collected) {
      const ref = (va as { clientReference?: string }).clientReference;
      if (ref === walletRef && va.virtualAccountNumber && !seen.has(va.virtualAccountNumber)) {
        if (currency && va.currency !== currency) continue;
        seen.add(va.virtualAccountNumber);
        accounts.push({
          virtualAccountNumber: va.virtualAccountNumber,
          bicCode: va.bicCode,
          accountHolderName: va.accountHolderName,
          accountName: va.accountName,
          currency: va.currency,
          balance: va.balance,
          category: va.category,
        });
      }
    }
  } catch {
    // BCB list failed; rely on store only
  }

  return NextResponse.json({ accounts });
}

/**
 * POST - Create virtual account(s) (BCB virtual IBAN). User identified by JWT.
 * Requires Authorization: Bearer <session-jwt>. Body: { items: [...] } or legacy single { currency, accountHolderName }.
 */
export async function POST(request: Request) {
  if (!isBcbConfigured()) {
    return NextResponse.json(
      { error: "BCB integration not configured. Add BCB_CLIENT_ID and BCB_CLIENT_SECRET." },
      { status: 503 }
    );
  }

  const walletAddress = await getWalletFromRequest(request);
  if (!walletAddress) {
    return NextResponse.json(
      { error: "Authorization required. Send Bearer token from POST /api/auth/session." },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    const walletFromBody = body.walletAddress?.trim();
    const effectiveWallet =
      /^0x[a-fA-F0-9]{40}$/.test(walletFromBody ?? "") ? walletFromBody : walletAddress;
    const clientRef = getOrCreateClientReferenceForWallet(effectiveWallet);

    // Build items per BCB doc: min 1, max 1000; currency required; accountHolderName/accountName required unless unallocated
    let items: Array<{
      currency: string;
      accountHolderName?: string;
      accountName?: string;
      clientReference?: string;
      unallocated?: boolean;
      dob?: string;
      nativeLanguageName?: string;
    }>;
    if (Array.isArray(body.items) && body.items.length > 0) {
      if (body.items.length > 1000) {
        return NextResponse.json(
          { error: "items array must have between 1 and 1000 elements" },
          { status: 400 }
        );
      }
      items = body.items.map((item: Record<string, unknown>) => {
        const unallocated = item.unallocated === true;
        const currency = (item.currency ?? "USD") as string;
        const accountHolderName = item.accountHolderName != null ? String(item.accountHolderName).trim() : "";
        const accountName = item.accountName != null ? String(item.accountName).trim() : accountHolderName;
        const row: (typeof items)[number] = {
          currency,
          unallocated,
          ...(clientRef && { clientReference: clientRef }),
        };
        if (unallocated) {
          if (accountHolderName) row.accountHolderName = accountHolderName;
          if (accountName) row.accountName = accountName;
        } else {
          row.accountHolderName = accountHolderName || undefined;
          row.accountName = (accountName || accountHolderName) || undefined;
        }
        if (item.dob != null && String(item.dob).trim() !== "") row.dob = String(item.dob).trim();
        if (item.nativeLanguageName != null && String(item.nativeLanguageName).trim() !== "") {
          row.nativeLanguageName = String(item.nativeLanguageName).slice(0, 255);
        }
        return row;
      });
    } else {
      const currency = (body.currency ?? "USD") as string;
      const accountHolderName = body.accountHolderName?.trim();
      if (!accountHolderName) {
        return NextResponse.json(
          { error: "accountHolderName is required (or pass items[])" },
          { status: 400 }
        );
      }
      items = [
        {
          currency,
          accountHolderName,
          accountName: body.accountName?.trim() || accountHolderName,
          unallocated: false,
          ...(clientRef && { clientReference: clientRef }),
        },
      ];
    }

    const invalid = items.find((i) => !i.unallocated && (!i.accountHolderName || !i.accountName));
    if (invalid) {
      return NextResponse.json(
        { error: "Each non-unallocated item must have accountHolderName and accountName" },
        { status: 400 }
      );
    }

    const result = await createVirtualAccounts({
      items,
      callbackUrl: body.callbackUrl?.trim() || undefined,
      customHeaders: body.customHeaders && typeof body.customHeaders === "object" ? body.customHeaders : undefined,
      idempotencyKey: request.headers.get("Idempotency-Key")?.trim() || body.idempotencyKey?.trim() || undefined,
    });

    if (result.jobId && result.resultUrl) {
      setJobMeta(result.jobId, {
        resultUrl: result.resultUrl,
        walletAddress: effectiveWallet,
      });
    }

    return NextResponse.json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json(
      { error: msg },
      { status: 502 }
    );
  }
}
