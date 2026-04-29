/**
 * BCB (Bermuda Commercial Bank) Open Banking API client.
 * All calls run server-side only - never expose credentials to the frontend.
 * @see BCB_INTEGRATION.md
 */

const BCB_BASE_URL =
  process.env.BCB_API_BASE_URL || "https://api-uat.bcb.bm";
// BCB uses /auth/token (not /oauth2/token) per developers.bcb.bm
const AUTH_URL = `${BCB_BASE_URL}/auth/token`;

let cachedToken: { jwt: string; expiresAt: number } | null = null;

/** Generate BCB JWT (POST /auth/token). clientId + clientSecret; token valid 40 min. Cached with 5 min buffer. */
export async function getBcbToken(): Promise<string> {
  const clientId = process.env.BCB_CLIENT_ID?.trim();
  const clientSecret = process.env.BCB_CLIENT_SECRET?.trim();

  if (!clientId || !clientSecret) {
    throw new Error("BCB_CLIENT_ID and BCB_CLIENT_SECRET are required");
  }

  // Return cached token if still valid (with 5 min buffer)
  if (cachedToken && Date.now() < cachedToken.expiresAt - 300_000) {
    return cachedToken.jwt;
  }

  // BCB expects JSON with camelCase clientId/clientSecret (not form-encoded)
  const res = await fetch(AUTH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ clientId, clientSecret }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`BCB auth failed: ${res.status} ${text}`);
  }

  // Doc: response 200 has token (string) and expiration (string); token validity 40 min
  const data = (await res.json()) as {
    token: string;
    expiration?: string;
    expiresIn?: number;
  };
  const jwt = data.token;
  let expiresAt: number;
  if (data.expiration) {
    const t = new Date(data.expiration).getTime();
    expiresAt = Number.isNaN(t) ? Date.now() + 40 * 60 * 1000 : t;
  } else if (typeof data.expiresIn === "number") {
    expiresAt = Date.now() + data.expiresIn * 1000;
  } else {
    expiresAt = Date.now() + 40 * 60 * 1000; // 40 min default
  }
  cachedToken = { jwt, expiresAt };
  return cachedToken.jwt;
}

/** BCB JWK: RSA key for signature verification (PS256). */
export type BcbJwk = {
  kty: string;
  use: string;
  alg: string;
  kid: string;
  n: string;
  e: string;
};

/** Response from GET /v1/.well-known/jwks.json – bank's current signing public key(s). */
export type BcbJwksResponse = { keys: BcbJwk[] };

/**
 * Gets the bank's current signing public key in JWKS format (GET /v1/.well-known/jwks.json).
 * Requires OpenBankApi authorization. Returns JWKS with one RSA key (kid, kty, alg, use, n, e).
 */
export async function getBcbJwks(): Promise<BcbJwksResponse> {
  const token = await getBcbToken();
  const url = `${BCB_BASE_URL}/v1/.well-known/jwks.json`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB JWKS failed: ${res.status} ${text}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const data = (await res.json()) as BcbJwksResponse;
  if (!Array.isArray(data?.keys)) {
    throw new Error("BCB JWKS: invalid response (keys array required)");
  }
  return data;
}

/**
 * Item for batch virtual account creation (BCB doc alignment).
 * Required: currency; accountHolderName & accountName (unless unallocated); unallocated (boolean).
 * Optional: clientReference (max 35), dob, nativeLanguageName (max 255).
 */
export type CreateVirtualAccountItem = {
  currency: string;
  accountHolderName?: string | null;
  accountName?: string | null;
  clientReference?: string | null;
  unallocated?: boolean;
  dob?: string | null;
  nativeLanguageName?: string | null;
};

/** Create virtual accounts (async - returns job info). Single or batch (multi-currency). */
export async function createVirtualAccounts(params: {
  items: CreateVirtualAccountItem[];
  callbackUrl?: string | null;
  customHeaders?: Record<string, string> | null;
  idempotencyKey?: string | null;
}) {
  const token = await getBcbToken();
  const items = params.items.map((item) => {
    const unallocated = item.unallocated === true;
    const payload: Record<string, unknown> = {
      currency: item.currency,
      unallocated,
    };
    if (unallocated) {
      if (item.accountHolderName != null && String(item.accountHolderName).trim() !== "") payload.accountHolderName = item.accountHolderName;
      if (item.accountName != null && String(item.accountName).trim() !== "") payload.accountName = item.accountName;
    } else {
      const name = (item.accountHolderName ?? "").toString().trim();
      const official = (item.accountName ?? item.accountHolderName ?? "").toString().trim() || name;
      payload.accountHolderName = name;
      payload.accountName = official;
    }
    if (item.clientReference != null && String(item.clientReference).trim() !== "") {
      payload.clientReference = String(item.clientReference).slice(0, 35);
    }
    if (item.dob != null && String(item.dob).trim() !== "") {
      payload.dob = item.dob;
    }
    if (item.nativeLanguageName != null && String(item.nativeLanguageName).trim() !== "") {
      payload.nativeLanguageName = String(item.nativeLanguageName).slice(0, 255);
    }
    return payload;
  });

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (params.idempotencyKey?.trim() && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.idempotencyKey.trim())) {
    headers["Idempotency-Key"] = params.idempotencyKey.trim();
  }

  const body: Record<string, unknown> = { items };
  if (params.callbackUrl?.trim()) body.callbackUrl = params.callbackUrl.trim();
  if (params.customHeaders && typeof params.customHeaders === "object") {
    const trimmed: Record<string, string> = {};
    const entries = Object.entries(params.customHeaders).slice(0, 10);
    for (const [k, v] of entries) {
      if (k.length <= 50 && String(v).length <= 500) trimmed[k] = String(v);
    }
    if (Object.keys(trimmed).length > 0) body.customHeaders = trimmed;
  }

  const res = await fetch(`${BCB_BASE_URL}/v1/virtual-accounts`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`BCB create virtual accounts failed: ${res.status} ${text}`);
  }
  return res.json() as Promise<{
    jobId: string;
    status: string;
    statusUrl: string;
    resultUrl: string;
  }>;
}

/**
 * Get all virtual accounts (BCB: GET /v1/virtual-accounts).
 * Optional: currency (3-letter ISO), pageSize (default 100, max 1000), pageToken + pageStart for subsequent pages.
 * Do not send pageSize when using pageToken. Response: meta.pagination + data[].
 */
export type VirtualAccountListItem = {
  virtualAccountNumber: string;
  bicCode: string;
  accountHolderName: string;
  accountName: string;
  currency: string;
  balance: { currency: string; amount: string };
  category: string;
  clientReference?: string | null;
  dob?: string | null;
  nativeLanguageName?: string | null;
  unallocated?: boolean;
  effectiveDate?: string | null;
  createdAt?: string | null;
  parentAccount?: { accountNumber: string; accountName?: string };
  settlementAccount?: { accountNumber: string; accountName?: string };
};

export async function listVirtualAccounts(params?: {
  currency?: string | null;
  pageSize?: number;
  pageToken?: string | null;
  pageStart?: number;
}) {
  const token = await getBcbToken();
  const url = new URL(`${BCB_BASE_URL}/v1/virtual-accounts`);
  if (params?.currency && /^[A-Z]{3}$/i.test(params.currency.trim())) {
    url.searchParams.set("currency", params.currency.trim().toUpperCase());
  }
  if (params?.pageToken) {
    url.searchParams.set("pageToken", params.pageToken);
    if (params?.pageStart != null) url.searchParams.set("pageStart", String(params.pageStart));
  } else {
    if (params?.pageSize != null) url.searchParams.set("pageSize", String(Math.min(1000, Math.max(1, params.pageSize))));
    if (params?.pageStart != null) url.searchParams.set("pageStart", String(params.pageStart));
  }
  const res = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`BCB list virtual accounts failed: ${res.status} ${text}`);
  }
  return res.json() as Promise<{
    meta?: { pagination?: { page_start: number; page_token?: string | null; total_size: number; page_size: number } };
    data?: VirtualAccountListItem[];
  }>;
}

/**
 * Get virtual account details (BCB: GET /v1/virtual-accounts/{virtualAccountNumber}).
 * Returns full details including parentAccount and settlementAccount.
 */
export type VirtualAccountDetails = {
  virtualAccountNumber: string;
  bicCode: string;
  accountHolderName: string;
  accountName: string;
  currency: string;
  balance: { currency: string; amount: string };
  category: string;
  clientReference?: string | null;
  dob?: string | null;
  nativeLanguageName?: string | null;
  unallocated?: boolean;
  effectiveDate?: string | null;
  createdAt?: string | null;
  parentAccount?: Record<string, unknown>;
  settlementAccount?: Record<string, unknown>;
};

export async function getVirtualAccount(virtualAccountNumber: string): Promise<VirtualAccountDetails> {
  const token = await getBcbToken();
  const res = await fetch(
    `${BCB_BASE_URL}/v1/virtual-accounts/${encodeURIComponent(virtualAccountNumber)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
    }
  );
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB get virtual account failed: ${res.status} ${text}`) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  const raw = (await res.json()) as VirtualAccountDetails | { data?: VirtualAccountDetails };
  if ("data" in raw && raw.data) {
    return raw.data;
  }
  return raw as VirtualAccountDetails;
}

/**
 * Update virtual account (BCB: PATCH /v1/virtual-accounts/{virtualAccountNumber}).
 * Only provided fields are updated. accountHolderName, accountName, dob, nativeLanguageName
 * are immutable after first update; clientReference can be updated multiple times.
 * 409 + code ACCOUNT_NAMES_IMMUTABLE if updating immutable fields after first update.
 */
export type UpdateVirtualAccountPayload = {
  accountHolderName?: string | null;
  accountName?: string | null;
  clientReference?: string | null;
  dob?: string | null;
  nativeLanguageName?: string | null;
};

export async function updateVirtualAccount(
  virtualAccountNumber: string,
  payload: UpdateVirtualAccountPayload,
  options?: { idempotencyKey?: string | null }
) {
  const token = await getBcbToken();
  const body: Record<string, string> = {};
  if (payload.accountHolderName != null && String(payload.accountHolderName).trim() !== "") {
    body.accountHolderName = String(payload.accountHolderName).trim();
  }
  if (payload.accountName != null && String(payload.accountName).trim() !== "") {
    body.accountName = String(payload.accountName).trim();
  }
  if (payload.clientReference != null && String(payload.clientReference).trim() !== "") {
    body.clientReference = String(payload.clientReference).slice(0, 35);
  }
  if (payload.dob != null && String(payload.dob).trim() !== "") {
    body.dob = String(payload.dob).trim();
  }
  if (payload.nativeLanguageName != null && String(payload.nativeLanguageName).trim() !== "") {
    body.nativeLanguageName = String(payload.nativeLanguageName).slice(0, 255);
  }

  if (Object.keys(body).length === 0) {
    throw new Error(
      "At least one updateable field is required: accountHolderName, accountName, clientReference, dob, nativeLanguageName"
    );
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (options?.idempotencyKey?.trim() && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.idempotencyKey.trim())) {
    headers["Idempotency-Key"] = options.idempotencyKey.trim();
  }

  const res = await fetch(
    `${BCB_BASE_URL}/v1/virtual-accounts/${encodeURIComponent(virtualAccountNumber)}`,
    {
      method: "PATCH",
      headers,
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) {
    const text = await res.text();
    let err: Error & { status?: number; code?: string } = new Error(`BCB update virtual account failed: ${res.status} ${text}`);
    err.status = res.status;
    try {
      const json = JSON.parse(text) as { code?: string };
      if (json?.code) err.code = json.code;
    } catch {
      // ignore
    }
    throw err;
  }
  const data = await res.json();
  return (data?.data ?? data) as Record<string, unknown>;
}

/**
 * Get virtual account balances (BCB: POST /v1/virtual-accounts/balances).
 * accountNumbers: min 1, max 1000. Response: { meta?, data: [{ accountNumber, balance: { currency, amount } }] }.
 */
export async function getVirtualAccountBalances(accountNumbers: string[]) {
  const list = Array.isArray(accountNumbers)
    ? accountNumbers.map((n) => String(n).trim()).filter(Boolean)
    : [];
  if (list.length === 0 || list.length > 1000) {
    throw new Error("accountNumbers must have between 1 and 1000 elements");
  }
  const token = await getBcbToken();
  const res = await fetch(`${BCB_BASE_URL}/v1/virtual-accounts/balances`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ accountNumbers: list }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`BCB get balances failed: ${res.status} ${text}`);
  }
  return res.json() as Promise<{
    meta?: { pagination?: { page_start: number; page_token?: string; total_size: number; page_size: number } };
    data?: Array<{ accountNumber: string; balance: { currency: string; amount: string } }>;
  }>;
}

/**
 * Get total balance across all virtual accounts (BCB: GET /v1/virtual-accounts/balances/total).
 * Returns a single object { currency, amount }. No pagination.
 */
export async function getVirtualAccountBalancesTotal(): Promise<{ currency: string; amount: string }> {
  const token = await getBcbToken();
  const res = await fetch(`${BCB_BASE_URL}/v1/virtual-accounts/balances/total`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`BCB get balances total failed: ${res.status} ${text}`);
  }
  const body = (await res.json()) as { currency?: string; amount?: string; data?: { currency?: string; amount?: string } };
  const d = body?.data ?? body;
  return {
    currency: String(d?.currency ?? "USD"),
    amount: String(d?.amount ?? "0"),
  };
}

/** Fetch job result from BCB using the resultUrl returned by create. */
export async function getJobResult(resultUrl: string) {
  const token = await getBcbToken();
  const res = await fetch(resultUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`BCB get job result failed: ${res.status} ${text}`);
  }
  return res.json();
}

/** FX quote response (GET /v1/fx-quotes): source/target currency amounts, exchange rate, expiry. */
export type FxQuoteResult = {
  sourceCurrency: { currency: string; amount: string };
  targetCurrency: { currency: string; amount: string };
  expiryDateTime?: string | null;
  exchangeRate: number;
};

/**
 * Get FX quote (BCB: GET /v1/fx-quotes).
 * Query: unitCurrency, currencyOfTransfer, instructedAmount (required).
 * Validation: 3-letter ISO 4217; unitCurrency ≠ currencyOfTransfer; instructedAmount decimal up to 2 places.
 * Accept: application/json or text/csv. High-value (> 100k BMD) may be routed for manual quote.
 */
export async function getFxQuote(
  params: { unitCurrency: string; currencyOfTransfer: string; instructedAmount: string },
  accept: "application/json" | "text/csv" = "application/json"
): Promise<FxQuoteResult | string> {
  const unit = String(params.unitCurrency ?? "").trim().toUpperCase();
  const transfer = String(params.currencyOfTransfer ?? "").trim().toUpperCase();
  const amount = String(params.instructedAmount ?? "").trim();

  if (!unit || !transfer || !amount) {
    throw new Error("unitCurrency, currencyOfTransfer, and instructedAmount are required");
  }
  if (unit.length !== 3 || transfer.length !== 3) {
    throw new Error("unitCurrency and currencyOfTransfer must be valid 3-letter ISO 4217 codes");
  }
  if (unit === transfer) {
    throw new Error("unitCurrency and currencyOfTransfer must be different");
  }
  const amountNum = parseFloat(amount);
  if (Number.isNaN(amountNum) || amountNum < 0) {
    throw new Error("instructedAmount must be a valid non-negative decimal number");
  }
  if (!/^\d+(\.\d{1,2})?$/.test(amount)) {
    throw new Error("instructedAmount must have up to 2 decimal places (e.g. 100.00)");
  }

  const token = await getBcbToken();
  const url = new URL(`${BCB_BASE_URL}/v1/fx-quotes`);
  url.searchParams.set("unitCurrency", unit);
  url.searchParams.set("currencyOfTransfer", transfer);
  url.searchParams.set("instructedAmount", amount);

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: accept,
    },
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB FX quote failed: ${res.status} ${text}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  if (accept === "text/csv") return res.text();
  return res.json() as Promise<FxQuoteResult>;
}

/**
 * Get virtual account deposits (BCB: GET .../deposits).
 * fromDate, toDate required (yyyy-MM-dd or yyyyMMdd); max range 1 year. Cursor-based pagination.
 */
export type VirtualAccountDepositItem = {
  id: string;
  description?: string | null;
  bookingDate: string;
  valueDate: string;
  value: { currency: string; amount: string };
  proprietaryBankTransactionCode?: string | null;
  debitAccountNumber?: { number: string; accountRoutings?: Array<{ scheme: string; address: string }> };
  creditAccountNumber?: { number: string; accountRoutings?: Array<{ scheme: string; address: string }> };
  status: string;
  counterpartyReference?: string | null;
};

export async function getVirtualAccountDeposits(
  virtualAccountNumber: string,
  params: {
    fromDate: string;
    toDate: string;
    pageSize?: number;
    pageToken?: string | null;
    pageStart?: number;
  }
) {
  const from = parseDateParam(params.fromDate);
  const to = parseDateParam(params.toDate);
  if (!from || !to) {
    throw new Error("fromDate and toDate are required (format: yyyy-MM-dd or yyyyMMdd)");
  }
  const fromTime = new Date(from).getTime();
  const toTime = new Date(to).getTime();
  if (Number.isNaN(fromTime) || Number.isNaN(toTime) || fromTime > toTime) {
    throw new Error("fromDate must be before or equal to toDate");
  }
  const oneYearMs = 366 * 24 * 60 * 60 * 1000;
  if (toTime - fromTime > oneYearMs) {
    throw new Error("Date range must not exceed one year");
  }

  const token = await getBcbToken();
  const url = new URL(
    `${BCB_BASE_URL}/v1/virtual-accounts/${encodeURIComponent(virtualAccountNumber)}/deposits`
  );
  url.searchParams.set("fromDate", from);
  url.searchParams.set("toDate", to);
  if (params.pageToken) {
    url.searchParams.set("pageToken", params.pageToken);
    if (params.pageStart != null) url.searchParams.set("pageStart", String(params.pageStart));
  } else {
    if (params.pageSize != null) url.searchParams.set("pageSize", String(Math.min(1000, Math.max(1, params.pageSize))));
    if (params.pageStart != null) url.searchParams.set("pageStart", String(params.pageStart));
  }

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`BCB get deposits failed: ${res.status} ${text}`);
  }
  return res.json() as Promise<{
    meta?: { pagination?: { page_start: number; page_token?: string | null; total_size: number; page_size: number } };
    data?: VirtualAccountDepositItem[];
  }>;
}

/** Normalize date to yyyy-MM-dd; accept yyyy-MM-dd or yyyyMMdd. */
function parseDateParam(value: string): string | null {
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return null;
}

/** Account transaction (GET /v1/accounts/{accountNumber}/transactions) – thisAccount, otherAccount, details, metadata. */
export type AccountTransactionItem = {
  id: string;
  thisAccount: { number: string; accountRoutings: Array<{ scheme: string; address: string }> };
  otherAccount?: { number?: string; accountRoutings?: Array<{ scheme: string; address: string }> } | null;
  details: {
    type: string;
    description: string;
    posted: string;
    completed: string;
    newBalance?: { currency: string; amount: string } | null;
    value: { currency: string; amount: string };
  };
  metadata: { narrative?: string | null };
  transactionAttributes: Array<{ name: string; value: string }>;
};

/** Pagination meta for account transactions response. */
export type AccountTransactionsPagination = {
  page_start: number;
  page_token?: string | null;
  total_size: number;
  page_size: number;
};

/**
 * Get account transactions (BCB: GET /v1/accounts/{accountNumber}/transactions).
 * fromDate, toDate required (yyyy-MM-dd or yyyyMMdd); max range 1 year. Supports JSON or CSV via Accept.
 * Cursor pagination: pageSize (default 100, max 1000), pageToken, pageStart.
 */
export async function getAccountTransactions(
  accountNumber: string,
  params: {
    fromDate: string;
    toDate: string;
    pageSize?: number;
    pageToken?: string | null;
    pageStart?: number;
  },
  accept: "application/json" | "text/csv" = "application/json"
): Promise<
  | { meta?: { pagination?: AccountTransactionsPagination }; data?: AccountTransactionItem[] }
  | string
> {
  const from = parseDateParam(params.fromDate);
  const to = parseDateParam(params.toDate);
  if (!from || !to) {
    throw new Error("fromDate and toDate are required (format: yyyy-MM-dd or yyyyMMdd)");
  }
  const fromTime = new Date(from).getTime();
  const toTime = new Date(to).getTime();
  if (Number.isNaN(fromTime) || Number.isNaN(toTime) || fromTime > toTime) {
    throw new Error("fromDate must be before or equal to toDate");
  }
  const oneYearMs = 366 * 24 * 60 * 60 * 1000;
  if (toTime - fromTime > oneYearMs) {
    throw new Error("Date range must not exceed one year");
  }

  const token = await getBcbToken();
  const url = new URL(`${BCB_BASE_URL}/v1/accounts/${encodeURIComponent(accountNumber)}/transactions`);
  url.searchParams.set("fromDate", from);
  url.searchParams.set("toDate", to);
  if (params.pageToken) {
    url.searchParams.set("pageToken", params.pageToken);
    if (params.pageStart != null) url.searchParams.set("pageStart", String(params.pageStart));
  } else {
    if (params.pageSize != null) url.searchParams.set("pageSize", String(Math.min(1000, Math.max(1, params.pageSize))));
    if (params.pageStart != null) url.searchParams.set("pageStart", String(params.pageStart));
  }

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: accept,
    },
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB account transactions failed: ${res.status} ${text}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  if (accept === "text/csv") return res.text();
  return res.json() as Promise<{
    meta?: { pagination?: AccountTransactionsPagination };
    data?: AccountTransactionItem[];
  }>;
}

/** Account details (GET /v1/accounts/{accountNumber}) – id, cif, balances, owners, attributes, routing. */
export type AccountDetails = {
  accountId: string;
  cif: string;
  currency: string;
  accountSubType: string;
  accountNumber: string;
  status: string;
  availableBalance: { currency: string; amount: string };
  accountType?: string | null;
  nickname?: string | null;
  owners: Array<{ displayName: string; accountHolderType: string }>;
  accountAttributes: Array<{ name: string; value: string }>;
  openingDate?: string | null;
  balanceEffectiveDate?: string | null;
  accountRoutings?: Array<{ scheme: string; address: string }>;
};

/**
 * Get account details (BCB: GET /v1/accounts/{accountNumber}).
 * Returns account metadata, owners, availableBalance, attributes, and routing.
 * Accept: application/json or text/csv.
 */
export async function getAccountDetails(
  accountNumber: string,
  accept: "application/json" | "text/csv" = "application/json"
): Promise<AccountDetails | string> {
  const account = accountNumber?.trim();
  if (!account) {
    throw new Error("accountNumber is required");
  }

  const token = await getBcbToken();
  const res = await fetch(`${BCB_BASE_URL}/v1/accounts/${encodeURIComponent(account)}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: accept,
    },
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB account details failed: ${res.status} ${text}`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }

  if (accept === "text/csv") return res.text();
  return res.json() as Promise<AccountDetails>;
}

/** Account summary item for list endpoints (GET /v1/accounts). */
export type AccountSummary = AccountDetails;

/** Pagination meta for account list responses. */
export type AccountListPagination = {
  page_start: number;
  page_token?: string | null;
  total_size: number;
  page_size: number;
};

/**
 * List user accounts (BCB: GET /v1/accounts).
 * Uses the authenticated customer's context (from the BCB token) to return all associated accounts.
 * Cursor pagination: pageSize (default 100, max 1000), pageToken, pageStart. Accept: application/json or text/csv.
 */
export async function listAccounts(
  params: {
    pageSize?: number;
    pageToken?: string | null;
    pageStart?: number;
  } = {},
  accept: "application/json" | "text/csv" = "application/json"
): Promise<
  | { meta?: { pagination?: AccountListPagination }; data?: AccountSummary[] }
  | string
> {
  const token = await getBcbToken();
  const url = new URL(`${BCB_BASE_URL}/v1/accounts`);
  if (params.pageToken) {
    url.searchParams.set("pageToken", params.pageToken);
    if (params.pageStart != null) url.searchParams.set("pageStart", String(params.pageStart));
  } else {
    if (params.pageSize != null) {
      url.searchParams.set("pageSize", String(Math.min(1000, Math.max(1, params.pageSize))));
    }
    if (params.pageStart != null) {
      url.searchParams.set("pageStart", String(params.pageStart));
    }
  }

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: accept,
    },
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB list accounts failed: ${res.status} ${text}`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }

  if (accept === "text/csv") return res.text();
  return res.json() as Promise<{
    meta?: { pagination?: AccountListPagination };
    data?: AccountSummary[];
  }>;
}

/** Payment status item (GET /v1/accounts/{accountNumber}/payments) – type, status, transactionId, amounts, valueDate. */
export type AccountPaymentStatusItem = {
  type: string;
  externalReference?: string | null;
  status: string;
  remittanceInformation?: string | null;
  transactionId: string;
  debitAmount: { currency: string; amount: string };
  valueDate: string;
  creditAmount?: { currency?: string; amount?: string } | null;
  exchangeRate?: number | null;
};

/** Pagination meta for account payment statuses (same shape as other list endpoints). */
export type AccountPaymentStatusesPagination = {
  page_start: number;
  page_token?: string | null;
  total_size: number;
  page_size: number;
};

/**
 * List payment statuses for an account (BCB: GET /v1/accounts/{accountNumber}/payments).
 * Cursor pagination: pageSize (default 100, max 1000), pageToken, pageStart. Accept: application/json or text/csv.
 */
export async function getAccountPaymentStatuses(
  accountNumber: string,
  params?: {
    pageSize?: number;
    pageToken?: string | null;
    pageStart?: number;
  },
  accept: "application/json" | "text/csv" = "application/json"
): Promise<
  | { meta?: { pagination?: AccountPaymentStatusesPagination }; data?: AccountPaymentStatusItem[] }
  | string
> {
  const account = accountNumber?.trim();
  if (!account) {
    throw new Error("accountNumber is required");
  }

  const token = await getBcbToken();
  const url = new URL(`${BCB_BASE_URL}/v1/accounts/${encodeURIComponent(account)}/payments`);
  if (params?.pageToken) {
    url.searchParams.set("pageToken", params.pageToken);
    if (params.pageStart != null) url.searchParams.set("pageStart", String(params.pageStart));
  } else {
    if (params?.pageSize != null) url.searchParams.set("pageSize", String(Math.min(1000, Math.max(1, params.pageSize))));
    if (params?.pageStart != null) url.searchParams.set("pageStart", String(params.pageStart));
  }

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: accept,
    },
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB account payment statuses failed: ${res.status} ${text}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  if (accept === "text/csv") return res.text();
  return res.json() as Promise<{
    meta?: { pagination?: AccountPaymentStatusesPagination };
    data?: AccountPaymentStatusItem[];
  }>;
}

/**
 * Get payment status by ID (BCB: GET /v1/payments/{paymentId}/status).
 * Returns type, status, transactionId, externalReference, remittanceInformation, debitAmount, creditAmount, valueDate, exchangeRate.
 * Accept: application/json or text/csv.
 */
export async function getPaymentStatus(
  paymentId: string,
  accept: "application/json" | "text/csv" = "application/json"
): Promise<AccountPaymentStatusItem | string> {
  const id = paymentId?.trim();
  if (!id) {
    throw new Error("paymentId is required");
  }

  const token = await getBcbToken();
  const url = `${BCB_BASE_URL}/v1/payments/${encodeURIComponent(id)}/status`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: accept,
    },
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB payment status failed: ${res.status} ${text}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  if (accept === "text/csv") return res.text();
  return res.json() as Promise<AccountPaymentStatusItem>;
}

/**
 * Get virtual account transactions (BCB: GET .../transactions).
 * fromDate, toDate required (yyyy-MM-dd or yyyyMMdd); max range 1 year. Cursor-based pagination.
 */
export type VirtualAccountTransactionItem = {
  id: string;
  description?: string | null;
  bookingDate: string;
  valueDate: string;
  value: { currency: string; amount: string };
  proprietaryBankTransactionCode?: string | null;
  debitAccountNumber?: { number: string; accountRoutings?: Array<{ scheme: string; address: string }> };
  creditAccountNumber?: { number: string; accountRoutings?: Array<{ scheme: string; address: string }> };
  status: string;
  counterpartyReference?: string | null;
};

export async function getVirtualAccountTransactions(
  virtualAccountNumber: string,
  params: {
    fromDate: string;
    toDate: string;
    pageSize?: number;
    pageToken?: string | null;
    pageStart?: number;
  }
) {
  const from = parseDateParam(params.fromDate);
  const to = parseDateParam(params.toDate);
  if (!from || !to) {
    throw new Error("fromDate and toDate are required (format: yyyy-MM-dd or yyyyMMdd)");
  }
  const fromTime = new Date(from).getTime();
  const toTime = new Date(to).getTime();
  if (Number.isNaN(fromTime) || Number.isNaN(toTime) || fromTime > toTime) {
    throw new Error("fromDate must be before or equal to toDate");
  }
  const oneYearMs = 366 * 24 * 60 * 60 * 1000;
  if (toTime - fromTime > oneYearMs) {
    throw new Error("Date range must not exceed one year");
  }

  const token = await getBcbToken();
  const url = new URL(
    `${BCB_BASE_URL}/v1/virtual-accounts/${encodeURIComponent(virtualAccountNumber)}/transactions`
  );
  url.searchParams.set("fromDate", from);
  url.searchParams.set("toDate", to);
  if (params.pageToken) {
    url.searchParams.set("pageToken", params.pageToken);
    if (params.pageStart != null) url.searchParams.set("pageStart", String(params.pageStart));
  } else {
    if (params.pageSize != null) url.searchParams.set("pageSize", String(Math.min(1000, Math.max(1, params.pageSize))));
    if (params.pageStart != null) url.searchParams.set("pageStart", String(params.pageStart));
  }

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`BCB get transactions failed: ${res.status} ${text}`);
  }
  return res.json() as Promise<{
    meta?: { pagination?: { page_start: number; page_token?: string | null; total_size: number; page_size: number } };
    data?: VirtualAccountTransactionItem[];
  }>;
}

/**
 * Get virtual account transaction report (BCB: GET /v1/virtual-accounts/transaction/report).
 * Returns meta.pagination + data (raw CSV string). fromDate/toDate required; max range 1 year; cursor pagination.
 */
export async function getVirtualAccountTransactionReport(params: {
  fromDate: string;
  toDate: string;
  pageSize?: number;
  pageToken?: string | null;
  pageStart?: number;
}) {
  const from = parseDateParam(params.fromDate);
  const to = parseDateParam(params.toDate);
  if (!from || !to) {
    throw new Error("fromDate and toDate are required (format: yyyy-MM-dd or yyyyMMdd)");
  }
  const fromTime = new Date(from).getTime();
  const toTime = new Date(to).getTime();
  if (Number.isNaN(fromTime) || Number.isNaN(toTime) || fromTime > toTime) {
    throw new Error("fromDate must be before or equal to toDate");
  }
  const oneYearMs = 366 * 24 * 60 * 60 * 1000;
  if (toTime - fromTime > oneYearMs) {
    throw new Error("Date range must not exceed one year");
  }

  const token = await getBcbToken();
  const url = new URL(`${BCB_BASE_URL}/v1/virtual-accounts/transaction/report`);
  url.searchParams.set("fromDate", from);
  url.searchParams.set("toDate", to);
  if (params.pageToken) {
    url.searchParams.set("pageToken", params.pageToken);
    if (params.pageStart != null) url.searchParams.set("pageStart", String(params.pageStart));
  } else {
    if (params.pageSize != null) url.searchParams.set("pageSize", String(Math.min(1000, Math.max(1, params.pageSize))));
    if (params.pageStart != null) url.searchParams.set("pageStart", String(params.pageStart));
  }

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`BCB transaction report failed: ${res.status} ${text}`);
  }
  return res.json() as Promise<{
    meta?: { pagination?: { page_start: number; page_token?: string | null; total_size: number; page_size: number } };
    data?: string | null;
  }>;
}

/**
 * Get virtual account transaction detail by ID (BCB: GET /v1/virtual-accounts/transactions/{transactionId}).
 * Returns a single transaction detail object with full context (accounts, amounts, value date, narrative, accountRoutings).
 */
export type VirtualAccountTransactionDetail = {
  id: string;
  description?: string | null;
  bookingDate: string;
  valueDate: string;
  value: { currency: string; amount: string };
  proprietaryBankTransactionCode?: string | null;
  debitAccountNumber?: {
    number: string;
    accountRoutings?: Array<{ scheme: string; address: string }>;
  };
  creditAccountNumber?: {
    number: string;
    accountRoutings?: Array<{ scheme: string; address: string }>;
  };
  status: string;
  counterpartyReference?: string | null;
};

export async function getVirtualAccountTransactionDetail(
  transactionId: string
): Promise<VirtualAccountTransactionDetail> {
  const id = transactionId?.trim();
  if (!id) {
    throw new Error("transactionId is required");
  }
  const token = await getBcbToken();
  const res = await fetch(
    `${BCB_BASE_URL}/v1/virtual-accounts/transactions/${encodeURIComponent(id)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    }
  );
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB get transaction detail failed: ${res.status} ${text}`) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  const raw = (await res.json()) as
    | VirtualAccountTransactionDetail
    | { data?: VirtualAccountTransactionDetail };
  if ("data" in raw && raw.data) {
    return raw.data;
  }
  return raw as VirtualAccountTransactionDetail;
}

/**
 * Reverse virtual account transaction (BCB: DELETE /v1/virtual-accounts/transactions/{transactionId}).
 * Same-day only; transaction must be Completed. Optional Idempotency-Key (UUID). Returns 201 with reversal details.
 */
export type ReverseVirtualAccountTransactionResult = {
  transactionId: string;
  transactionStatus: string;
  status: string;
  uniqueIdentifier: string;
  value: { currency: string; amount: string };
};

export async function reverseVirtualAccountTransaction(
  transactionId: string,
  options?: { idempotencyKey?: string | null }
): Promise<ReverseVirtualAccountTransactionResult> {
  const id = transactionId?.trim();
  if (!id) {
    throw new Error("transactionId is required");
  }
  const token = await getBcbToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };
  if (options?.idempotencyKey?.trim() && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.idempotencyKey.trim())) {
    headers["Idempotency-Key"] = options.idempotencyKey.trim();
  }

  const res = await fetch(
    `${BCB_BASE_URL}/v1/virtual-accounts/transactions/${encodeURIComponent(id)}`,
    { method: "DELETE", headers }
  );
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB reverse transaction failed: ${res.status} ${text}`) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  const raw = (await res.json()) as
    | ReverseVirtualAccountTransactionResult
    | { data?: ReverseVirtualAccountTransactionResult };
  if ("data" in raw && raw.data) {
    return raw.data;
  }
  return raw as ReverseVirtualAccountTransactionResult;
}

/**
 * Credit virtual account (BCB: POST /v1/virtual-accounts/{accountNumber}/transfers/credit).
 * Transfers funds from debit (parent) account to the virtual account. Optional Idempotency-Key (UUID).
 */
export type CreditVirtualAccountPayload = {
  debitAccountNumber: string;
  debitAmountCurrency: string;
  creditAmountCurrency: string;
  debitAmount: string;
};

export type CreditVirtualAccountResult = {
  id: string;
  status: string;
  uniqueIdentifier: string;
  details?: {
    debitAmount: { currency: string; amount: string };
    valueDate: string;
    childTransactionId?: string | null;
    creditAmountCurrency: string;
    debitAccountNumber: { number: string; accountRoutings?: Array<{ scheme: string; address: string }> };
    creditAccountNumber: { number: string; accountRoutings?: Array<{ scheme: string; address: string }> };
  };
  linkedActivities?: Array<{
    id: string;
    transactionStatus: string;
    status: string;
    uniqueIdentifier?: string | null;
    activityDetails?: Record<string, unknown>;
  }>;
};

export async function creditVirtualAccount(
  virtualAccountNumber: string,
  payload: CreditVirtualAccountPayload,
  options?: { idempotencyKey?: string | null }
): Promise<CreditVirtualAccountResult> {
  const accountNumber = virtualAccountNumber?.trim();
  if (!accountNumber) {
    throw new Error("virtualAccountNumber (accountNumber) is required");
  }
  const debitAccountNumber = String(payload.debitAccountNumber ?? "").trim();
  const debitAmountCurrency = String(payload.debitAmountCurrency ?? "").trim().toUpperCase();
  const creditAmountCurrency = String(payload.creditAmountCurrency ?? "").trim().toUpperCase();
  const debitAmount = String(payload.debitAmount ?? "").trim();
  if (!debitAccountNumber || !debitAmountCurrency || !creditAmountCurrency || !debitAmount) {
    throw new Error("debitAccountNumber, debitAmountCurrency, creditAmountCurrency, and debitAmount are required");
  }
  if (debitAmountCurrency.length !== 3 || creditAmountCurrency.length !== 3) {
    throw new Error("debitAmountCurrency and creditAmountCurrency must be 3-letter ISO 4217 codes");
  }

  const token = await getBcbToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (options?.idempotencyKey?.trim() && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.idempotencyKey.trim())) {
    headers["Idempotency-Key"] = options.idempotencyKey.trim();
  }

  const res = await fetch(
    `${BCB_BASE_URL}/v1/virtual-accounts/${encodeURIComponent(accountNumber)}/transfers/credit`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        debitAccountNumber,
        debitAmountCurrency,
        creditAmountCurrency,
        debitAmount,
      }),
    }
  );
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB credit virtual account failed: ${res.status} ${text}`) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  const raw = (await res.json()) as
    | CreditVirtualAccountResult
    | { data?: CreditVirtualAccountResult };
  if ("data" in raw && raw.data) {
    return raw.data;
  }
  return raw as CreditVirtualAccountResult;
}

/**
 * Debit virtual account (BCB: POST /v1/virtual-accounts/{accountNumber}/transfers/debit).
 * Transfers funds from the virtual account (in URL) to credit (parent/settlement) account. Optional Idempotency-Key (UUID).
 */
export type DebitVirtualAccountPayload = {
  debitAmount: string;
  debitAmountCurrency: string;
  creditAccountNumber: string;
  creditAmountCurrency: string;
};

export async function debitVirtualAccount(
  virtualAccountNumber: string,
  payload: DebitVirtualAccountPayload,
  options?: { idempotencyKey?: string | null }
): Promise<CreditVirtualAccountResult> {
  const accountNumber = virtualAccountNumber?.trim();
  if (!accountNumber) {
    throw new Error("virtualAccountNumber (accountNumber) is required");
  }
  const debitAmount = String(payload.debitAmount ?? "").trim();
  const debitAmountCurrency = String(payload.debitAmountCurrency ?? "").trim().toUpperCase();
  const creditAccountNumber = String(payload.creditAccountNumber ?? "").trim();
  const creditAmountCurrency = String(payload.creditAmountCurrency ?? "").trim().toUpperCase();
  if (!debitAmount || !debitAmountCurrency || !creditAccountNumber || !creditAmountCurrency) {
    throw new Error("debitAmount, debitAmountCurrency, creditAccountNumber, and creditAmountCurrency are required");
  }
  if (debitAmountCurrency.length !== 3 || creditAmountCurrency.length !== 3) {
    throw new Error("debitAmountCurrency and creditAmountCurrency must be 3-letter ISO 4217 codes");
  }

  const token = await getBcbToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (options?.idempotencyKey?.trim() && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.idempotencyKey.trim())) {
    headers["Idempotency-Key"] = options.idempotencyKey.trim();
  }

  const res = await fetch(
    `${BCB_BASE_URL}/v1/virtual-accounts/${encodeURIComponent(accountNumber)}/transfers/debit`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        debitAmount,
        debitAmountCurrency,
        creditAccountNumber,
        creditAmountCurrency,
      }),
    }
  );
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB debit virtual account failed: ${res.status} ${text}`) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  const raw = (await res.json()) as
    | CreditVirtualAccountResult
    | { data?: CreditVirtualAccountResult };
  if ("data" in raw && raw.data) {
    return raw.data;
  }
  return raw as CreditVirtualAccountResult;
}

/**
 * Counter-party settlement transfer (internal) (BCB: POST .../settlements/internal).
 * Debit settlement account, credit internal counterparty account. Optional Idempotency-Key (UUID).
 */
export type SettlementInternalPayload = {
  debitCurrency: string;
  creditAmount: { currency: string; amount: string };
  creditAccountNumber: string;
};

export type SettlementInternalResult = {
  id: string;
  status: string;
  uniqueIdentifier: string;
  details?: {
    creditAmount: { currency: string; amount: string };
    debitAmountCurrency: string;
    debitAccountNumber: { number: string; accountRoutings?: Array<{ scheme: string; address: string }> };
    creditAccountNumber: { number: string; accountRoutings?: Array<{ scheme: string; address: string }> };
    valueDate: string;
  };
  linkedActivities?: Array<{
    id: string;
    transactionStatus: string;
    status: string;
    uniqueIdentifier?: string | null;
    activityDetails?: Record<string, unknown>;
  }>;
};

export async function settlementTransferInternal(
  settlementAccountNumber: string,
  payload: SettlementInternalPayload,
  options?: { idempotencyKey?: string | null }
): Promise<SettlementInternalResult> {
  const accountNumber = settlementAccountNumber?.trim();
  if (!accountNumber) {
    throw new Error("settlementAccountNumber is required");
  }
  const debitCurrency = String(payload.debitCurrency ?? "").trim().toUpperCase();
  const creditAmount = payload.creditAmount;
  const creditAmountCurrency = String(creditAmount?.currency ?? "").trim().toUpperCase();
  const creditAmountAmount = String(creditAmount?.amount ?? "").trim();
  const creditAccountNumber = String(payload.creditAccountNumber ?? "").trim().slice(0, 36);
  if (!debitCurrency || !creditAmountAmount || !creditAccountNumber) {
    throw new Error("debitCurrency, creditAmount (currency, amount), and creditAccountNumber are required");
  }
  if (debitCurrency.length !== 3 || creditAmountCurrency.length !== 3) {
    throw new Error("debitCurrency and creditAmount.currency must be 3-letter ISO 4217 codes");
  }

  const token = await getBcbToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (options?.idempotencyKey?.trim() && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.idempotencyKey.trim())) {
    headers["Idempotency-Key"] = options.idempotencyKey.trim();
  }

  const res = await fetch(
    `${BCB_BASE_URL}/v1/virtual-accounts/${encodeURIComponent(accountNumber)}/settlements/internal`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        debitCurrency,
        creditAmount: { currency: creditAmountCurrency, amount: creditAmountAmount },
        creditAccountNumber,
      }),
    }
  );
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(
      `BCB settlement internal failed: ${res.status} ${text}`
    ) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  const raw = (await res.json()) as
    | SettlementInternalResult
    | { data?: SettlementInternalResult };
  if ("data" in raw && raw.data) {
    return raw.data;
  }
  return raw as SettlementInternalResult;
}

/**
 * Counter-party settlement transfer (external) (BCB: POST .../settlements/external).
 * Debit settlement account, credit external counterparty. Requires debtor, debtorAgent, creditorAccount, chargesType, creditorAgent.
 */
export type SettlementExternalPayload = {
  debitCurrency: string;
  creditAmount: { currency: string; amount: string };
  debtor: string;
  debtorAgent: string;
  creditorAccount: {
    identification: string;
    name?: string | null;
    additionalInformation?: string[] | null;
  };
  chargesType: string;
  creditorAgent: {
    identification?: string | null;
    name?: string | null;
    additionalInformation?: string[] | null;
  };
  intermediaryAgent?: {
    identification?: string | null;
    name?: string | null;
    additionalInformation?: string[] | null;
  } | null;
  remittanceInformation?: string[] | null;
};

export async function settlementTransferExternal(
  settlementAccountNumber: string,
  payload: SettlementExternalPayload,
  options?: { idempotencyKey?: string | null }
): Promise<SettlementInternalResult> {
  const accountNumber = settlementAccountNumber?.trim();
  if (!accountNumber) {
    throw new Error("settlementAccountNumber is required");
  }
  const debitCurrency = String(payload.debitCurrency ?? "").trim().toUpperCase();
  const creditAmount = payload.creditAmount;
  const creditAmountCurrency = String(creditAmount?.currency ?? "").trim().toUpperCase();
  const creditAmountAmount = String(creditAmount?.amount ?? "").trim();
  const debtor = String(payload.debtor ?? "").trim().slice(0, 35);
  const debtorAgent = String(payload.debtorAgent ?? "").trim().slice(0, 35);
  const creditorId = String(payload.creditorAccount?.identification ?? "").trim();
  const chargesType = String(payload.chargesType ?? "").trim().slice(0, 3);

  if (!debitCurrency || !creditAmountAmount || !debtor || !debtorAgent || !creditorId || !chargesType) {
    throw new Error("debitCurrency, creditAmount, debtor, debtorAgent, creditorAccount.identification, and chargesType are required");
  }
  if (debitCurrency.length !== 3 || creditAmountCurrency.length !== 3) {
    throw new Error("debitCurrency and creditAmount.currency must be 3-letter ISO 4217 codes");
  }
  const creditorAgent = payload.creditorAgent;
  if (!creditorAgent || (!creditorAgent.identification && !creditorAgent.name)) {
    throw new Error("creditorAgent must have identification or name");
  }

  const creditorAccount: Record<string, unknown> = {
    identification: creditorId,
  };
  if (payload.creditorAccount?.name) creditorAccount.name = String(payload.creditorAccount.name).slice(0, 35);
  if (payload.creditorAccount?.additionalInformation?.length) {
    creditorAccount.additionalInformation = payload.creditorAccount.additionalInformation.slice(0, 4).map((s) => String(s).slice(0, 35));
  }

  const creditorAgentBody: Record<string, unknown> = {};
  if (creditorAgent.identification) creditorAgentBody.identification = String(creditorAgent.identification);
  if (creditorAgent.name) creditorAgentBody.name = String(creditorAgent.name).slice(0, 35);
  if (creditorAgent.additionalInformation?.length) {
    creditorAgentBody.additionalInformation = creditorAgent.additionalInformation.slice(0, 4).map((s) => String(s).slice(0, 35));
  }

  const body: Record<string, unknown> = {
    debitCurrency,
    creditAmount: { currency: creditAmountCurrency, amount: creditAmountAmount },
    debtor,
    debtorAgent,
    creditorAccount,
    chargesType,
    creditorAgent: creditorAgentBody,
  };
  if (payload.intermediaryAgent) {
    const ia = payload.intermediaryAgent;
    const iaBody: Record<string, unknown> = {};
    if (ia.identification) iaBody.identification = String(ia.identification);
    if (ia.name) iaBody.name = String(ia.name).slice(0, 35);
    if (ia.additionalInformation?.length) iaBody.additionalInformation = ia.additionalInformation.slice(0, 4).map((s) => String(s).slice(0, 35));
    if (Object.keys(iaBody).length) body.intermediaryAgent = iaBody;
  }
  if (payload.remittanceInformation?.length) {
    body.remittanceInformation = payload.remittanceInformation.slice(0, 4).map((s) => String(s).slice(0, 35));
  }

  const token = await getBcbToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (options?.idempotencyKey?.trim() && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.idempotencyKey.trim())) {
    headers["Idempotency-Key"] = options.idempotencyKey.trim();
  }

  const res = await fetch(
    `${BCB_BASE_URL}/v1/virtual-accounts/${encodeURIComponent(accountNumber)}/settlements/external`,
    {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(
      `BCB settlement external failed: ${res.status} ${text}`
    ) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  const raw = (await res.json()) as
    | SettlementInternalResult
    | { data?: SettlementInternalResult };
  if ("data" in raw && raw.data) {
    return raw.data;
  }
  return raw as SettlementInternalResult;
}

/**
 * Withdraw funds (internal) (BCB: POST .../withdrawals/internal).
 * Withdraw from virtual account to internal destination account. Optional Idempotency-Key (UUID).
 */
export type WithdrawInternalPayload = {
  debitCurrency: string;
  creditAmount: { currency: string; amount: string };
  creditAccountNumber: string;
};

export async function withdrawInternal(
  virtualAccountId: string,
  payload: WithdrawInternalPayload,
  options?: { idempotencyKey?: string | null }
): Promise<SettlementInternalResult> {
  const accountId = virtualAccountId?.trim();
  if (!accountId) {
    throw new Error("virtualAccountId is required");
  }
  const debitCurrency = String(payload.debitCurrency ?? "").trim().toUpperCase();
  const creditAmount = payload.creditAmount;
  const creditAmountCurrency = String(creditAmount?.currency ?? "").trim().toUpperCase();
  const creditAmountAmount = String(creditAmount?.amount ?? "").trim();
  const creditAccountNumber = String(payload.creditAccountNumber ?? "").trim().slice(0, 36);
  if (!debitCurrency || !creditAmountAmount || !creditAccountNumber) {
    throw new Error("debitCurrency, creditAmount (currency, amount), and creditAccountNumber are required");
  }
  if (debitCurrency.length !== 3 || creditAmountCurrency.length !== 3) {
    throw new Error("debitCurrency and creditAmount.currency must be 3-letter ISO 4217 codes");
  }

  const token = await getBcbToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (options?.idempotencyKey?.trim() && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.idempotencyKey.trim())) {
    headers["Idempotency-Key"] = options.idempotencyKey.trim();
  }

  const res = await fetch(
    `${BCB_BASE_URL}/v1/virtual-accounts/${encodeURIComponent(accountId)}/withdrawals/internal`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        debitCurrency,
        creditAmount: { currency: creditAmountCurrency, amount: creditAmountAmount },
        creditAccountNumber,
      }),
    }
  );
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB withdraw internal failed: ${res.status} ${text}`) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  const raw = (await res.json()) as
    | SettlementInternalResult
    | { data?: SettlementInternalResult };
  if ("data" in raw && raw.data) {
    return raw.data;
  }
  return raw as SettlementInternalResult;
}

/**
 * Withdraw funds (external) (BCB: POST .../withdrawals/external).
 * Withdraw from virtual account to external beneficiary. Same body shape as settlement external.
 */
export type WithdrawExternalPayload = {
  debitCurrency: string;
  creditAmount: { currency: string; amount: string };
  debtor: string;
  debtorAgent?: string | null;
  creditorAccount: {
    identification: string;
    name?: string | null;
    additionalInformation?: string[] | null;
  };
  chargesType: string;
  creditorAgent: {
    identification?: string | null;
    name?: string | null;
    additionalInformation?: string[] | null;
  };
  intermediaryAgent?: {
    identification?: string | null;
    name?: string | null;
    additionalInformation?: string[] | null;
  } | null;
  remittanceInformation?: string[] | null;
};

export async function withdrawExternal(
  virtualAccountId: string,
  payload: WithdrawExternalPayload,
  options?: { idempotencyKey?: string | null }
): Promise<SettlementInternalResult> {
  const accountId = virtualAccountId?.trim();
  if (!accountId) {
    throw new Error("virtualAccountId is required");
  }
  const debitCurrency = String(payload.debitCurrency ?? "").trim().toUpperCase();
  const creditAmount = payload.creditAmount;
  const creditAmountCurrency = String(creditAmount?.currency ?? "").trim().toUpperCase();
  const creditAmountAmount = String(creditAmount?.amount ?? "").trim();
  const debtor = String(payload.debtor ?? "").trim().slice(0, 35);
  const debtorAgent = payload.debtorAgent != null ? String(payload.debtorAgent).trim().slice(0, 35) : undefined;
  const creditorId = String(payload.creditorAccount?.identification ?? "").trim();
  const chargesType = String(payload.chargesType ?? "").trim().slice(0, 3);

  if (!debitCurrency || !creditAmountAmount || !debtor || !creditorId || !chargesType) {
    throw new Error("debitCurrency, creditAmount, debtor, creditorAccount.identification, and chargesType are required");
  }
  if (debitCurrency.length !== 3 || creditAmountCurrency.length !== 3) {
    throw new Error("debitCurrency and creditAmount.currency must be 3-letter ISO 4217 codes");
  }
  const creditorAgent = payload.creditorAgent;
  if (!creditorAgent || (!creditorAgent.identification && !creditorAgent.name)) {
    throw new Error("creditorAgent must have identification or name");
  }

  const creditorAccount: Record<string, unknown> = {
    identification: creditorId,
  };
  if (payload.creditorAccount?.name) creditorAccount.name = String(payload.creditorAccount.name).slice(0, 35);
  if (payload.creditorAccount?.additionalInformation?.length) {
    creditorAccount.additionalInformation = payload.creditorAccount.additionalInformation.slice(0, 4).map((s) => String(s).slice(0, 35));
  }

  const creditorAgentBody: Record<string, unknown> = {};
  if (creditorAgent.identification) creditorAgentBody.identification = String(creditorAgent.identification);
  if (creditorAgent.name) creditorAgentBody.name = String(creditorAgent.name).slice(0, 35);
  if (creditorAgent.additionalInformation?.length) {
    creditorAgentBody.additionalInformation = creditorAgent.additionalInformation.slice(0, 4).map((s) => String(s).slice(0, 35));
  }

  const body: Record<string, unknown> = {
    debitCurrency,
    creditAmount: { currency: creditAmountCurrency, amount: creditAmountAmount },
    debtor,
    creditorAccount,
    chargesType,
    creditorAgent: creditorAgentBody,
  };
  if (debtorAgent) body.debtorAgent = debtorAgent;
  if (payload.intermediaryAgent) {
    const ia = payload.intermediaryAgent;
    const iaBody: Record<string, unknown> = {};
    if (ia.identification) iaBody.identification = String(ia.identification);
    if (ia.name) iaBody.name = String(ia.name).slice(0, 35);
    if (ia.additionalInformation?.length) iaBody.additionalInformation = ia.additionalInformation.slice(0, 4).map((s) => String(s).slice(0, 35));
    if (Object.keys(iaBody).length) body.intermediaryAgent = iaBody;
  }
  if (payload.remittanceInformation?.length) {
    body.remittanceInformation = payload.remittanceInformation.slice(0, 4).map((s) => String(s).slice(0, 35));
  }

  const token = await getBcbToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (options?.idempotencyKey?.trim() && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.idempotencyKey.trim())) {
    headers["Idempotency-Key"] = options.idempotencyKey.trim();
  }

  const res = await fetch(
    `${BCB_BASE_URL}/v1/virtual-accounts/${encodeURIComponent(accountId)}/withdrawals/external`,
    {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB withdraw external failed: ${res.status} ${text}`) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  const raw = (await res.json()) as
    | SettlementInternalResult
    | { data?: SettlementInternalResult };
  if ("data" in raw && raw.data) {
    return raw.data;
  }
  return raw as SettlementInternalResult;
}

/**
 * Internal transfer (BCB: POST /v1/internal-transfers).
 * Transfers between two accounts within the institution. Same-currency or cross-currency when
 * internal FX is enabled for your API client. Optional Idempotency-Key (UUID). Accept: application/json or text/csv.
 */
export type InternalTransferPayload = {
  debitAccountNumber: string;
  debitAmountCurrency: string;
  creditAccountNumber: string;
  creditAmountCurrency: string;
  debitAmount: string;
  endToEndIdentification?: string | null;
  remittanceInformation?: string | null;
};

export type InternalTransferResult = {
  id: string;
  status: string;
  uniqueIdentifier: string;
  internalTransferDetails: {
    amountCredited: { currency: string; amount: string };
    creditAmountCurrency: string;
    debitAmount: { currency: string; amount: string };
    amountDebited: { currency: string; amount: string };
    chargeAmount: { currency: string; amount: string };
    valueDate: string;
    chargeAnalysisReceiver?: string | null;
    chargeAnalysisSender?: string | null;
    debitAccountNumber: { number: string; accountRoutings: Array<{ scheme: string; address: string }> };
    creditAccountNumber: { number: string; accountRoutings?: Array<{ scheme: string; address: string }> };
    chargeAccountNumber?: { number: string; accountRoutings?: Array<{ scheme: string; address: string }> } | null;
  };
  linkedActivities: Array<{
    id: string;
    transactionStatus: string;
    status: string;
    uniqueIdentifier?: string | null;
    activityDetails: {
      arrangementId: string;
      activityId: string;
      productId: string;
      currencyId: string;
      effectiveDate: string;
    };
  }>;
};

export async function createInternalTransfer(
  payload: InternalTransferPayload,
  options?: { idempotencyKey?: string | null; accept?: "application/json" | "text/csv" }
): Promise<InternalTransferResult | string> {
  const debitAccountNumber = String(payload.debitAccountNumber ?? "").trim();
  const debitAmountCurrency = String(payload.debitAmountCurrency ?? "").trim().toUpperCase();
  const creditAccountNumber = String(payload.creditAccountNumber ?? "").trim();
  const creditAmountCurrency = String(payload.creditAmountCurrency ?? "").trim().toUpperCase();
  const debitAmount = String(payload.debitAmount ?? "").trim();

  if (!debitAccountNumber || !creditAccountNumber || !debitAmount) {
    throw new Error("debitAccountNumber, creditAccountNumber, and debitAmount are required");
  }
  if (debitAmountCurrency.length !== 3 || creditAmountCurrency.length !== 3) {
    throw new Error("debitAmountCurrency and creditAmountCurrency must be 3-letter ISO 4217 codes");
  }
  // When BCB enables internal FX on your client, debit and credit currencies may differ
  // (VA currency -> settlement FX -> destination currency). Same-currency still supported.

  const body: Record<string, unknown> = {
    debitAccountNumber,
    debitAmountCurrency,
    creditAccountNumber,
    creditAmountCurrency,
    debitAmount,
  };
  if (payload.endToEndIdentification != null && String(payload.endToEndIdentification).trim()) {
    body.endToEndIdentification = String(payload.endToEndIdentification).trim();
  }
  if (payload.remittanceInformation != null && String(payload.remittanceInformation).trim()) {
    body.remittanceInformation = String(payload.remittanceInformation).trim();
  }

  const accept = options?.accept ?? "application/json";
  const token = await getBcbToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: accept,
  };
  if (options?.idempotencyKey?.trim() && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.idempotencyKey.trim())) {
    headers["Idempotency-Key"] = options.idempotencyKey.trim();
  }

  const res = await fetch(`${BCB_BASE_URL}/v1/internal-transfers`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB internal transfer failed: ${res.status} ${text}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  if (accept === "text/csv") return res.text();
  return res.json() as Promise<InternalTransferResult>;
}

/** UAT only: simulate inbound SWIFT credit to a virtual account (POST .../test-deposits/swift/simulate). */
export type SimulateSwiftDepositPayload = {
  creditAccountNumber: string;
  instructedAmount: { currency: string; amount: string };
  externalAccountNumber: string;
  orderingBank: string;
  orderingCustomer: string[];
  remittanceInformation: string[];
};

export async function simulateSwiftDeposit(
  payload: SimulateSwiftDepositPayload,
  options?: { idempotencyKey?: string | null }
): Promise<unknown> {
  const creditAccountNumber = String(payload.creditAccountNumber ?? "").trim();
  const currency = String(payload.instructedAmount?.currency ?? "").trim().toUpperCase();
  const amount = String(payload.instructedAmount?.amount ?? "").trim();
  const externalAccountNumber = String(payload.externalAccountNumber ?? "").trim();
  const orderingBank = String(payload.orderingBank ?? "").trim();
  const orderingCustomer = Array.isArray(payload.orderingCustomer)
    ? payload.orderingCustomer.map((s) => String(s).trim()).filter(Boolean).slice(0, 4)
    : [];
  const remittanceInformation = Array.isArray(payload.remittanceInformation)
    ? payload.remittanceInformation.map((s) => String(s).trim()).filter(Boolean).slice(0, 4)
    : [];

  if (!creditAccountNumber || creditAccountNumber.length > 36) {
    throw new Error("creditAccountNumber is required (max 36 characters)");
  }
  if (!currency || currency.length !== 3 || !amount) {
    throw new Error("instructedAmount.currency and .amount are required");
  }
  if (!externalAccountNumber || externalAccountNumber.length > 34) {
    throw new Error("externalAccountNumber is required (max 34 characters)");
  }
  if (!orderingBank || orderingBank.length > 35) {
    throw new Error("orderingBank is required (max 35 characters)");
  }
  if (orderingCustomer.length < 1) {
    throw new Error("orderingCustomer must have 1–4 lines");
  }
  for (const line of orderingCustomer) {
    if (line.length > 35) {
      throw new Error("Each orderingCustomer line must be at most 35 characters");
    }
  }
  if (remittanceInformation.length < 1) {
    throw new Error("remittanceInformation must have at least 1 line (max 4, 35 chars each)");
  }
  for (const line of remittanceInformation) {
    if (line.length > 35) {
      throw new Error("Each remittance line must be at most 35 characters");
    }
  }

  const token = await getBcbToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (
    options?.idempotencyKey?.trim() &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      options.idempotencyKey.trim()
    )
  ) {
    headers["Idempotency-Key"] = options.idempotencyKey.trim();
  }

  const res = await fetch(`${BCB_BASE_URL}/v1/test-deposits/swift/simulate`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      creditAccountNumber,
      instructedAmount: { currency, amount },
      externalAccountNumber,
      orderingBank,
      orderingCustomer,
      remittanceInformation,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB deposit simulation failed: ${res.status} ${text}`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }

  return res.json() as Promise<unknown>;
}

/**
 * SWIFT payment (BCB: POST /v1/payments/swift).
 * Request: debtorAccount, instructedAmount, creditorAccount, creditorAgent (BIC or name+additionalInformation),
 * chargesType (OUR/SHA/BEN), remittanceInformation. Optional: instructionIdentification, intermediaryAgent.
 * Idempotency-Key (UUID) optional. Accept: application/json or text/csv.
 */
export type SwiftPaymentPayload = {
  instructionIdentification?: string | null;
  debtorAccount: { identification: string };
  instructedAmount: { currency: string; amount: string };
  creditorAccount: {
    identification: string;
    name?: string | null;
    additionalInformation?: string[] | null;
  };
  creditorAgent: {
    identification?: string | null;
    name?: string | null;
    additionalInformation?: string[] | null;
  };
  intermediaryAgent?: {
    identification?: string | null;
    name?: string | null;
    additionalInformation?: string[] | null;
  } | null;
  chargesType: string;
  remittanceInformation: string[];
};

export type SwiftPaymentResult = {
  id: string;
  status: string;
  transactionStatus: string;
  uniqueIdentifier: string;
  details: {
    extReference: string;
    instructedAmount: { currency: string; amount: string };
    debtorAccount: { schemeName?: string | null; identification: string; currency?: string; Name?: string };
    beneficiaryAccount: { schemeName?: string | null; identification: string; currency?: string };
    creditorAccount: { schemeName?: string | null; identification: string; currency?: string };
    settlementDetails: {
      amountCredited: { currency: string; amount: string };
      amountDebited: { currency: string; amount: string };
      valueDate: string;
      recordStatus: string;
    };
    chargeDetails: {
      chargesType: string;
      chargeAmount: { currency: string; amount: string };
      chargeAccount: { schemeName?: string | null; identification: string; currency?: string };
      chargeAnalysis?: {
        sender?: { amount?: string; currency?: string };
        receiver?: { amount?: string; currency?: string };
      } | null;
    };
    remittanceInformation?: Array<{ unstructured?: string }> | null;
    beneficiary: {
      identification: string;
      name?: string | null;
      additionalInformation?: string[] | null;
    };
    beneficiaryAgent: {
      identification?: string | null;
      name?: string | null;
      additionalInformation?: string[] | null;
    };
    intermediaryAgent?: {
      identification?: string | null;
      name?: string | null;
      additionalInformation?: string[] | null;
    } | null;
  };
  linkedActivities: Array<{
    id: string;
    transactionStatus: string;
    status: string;
    uniqueIdentifier?: string | null;
    activityDetails?: {
      arrangementId: string;
      activityId: string;
      productId: string;
      currencyId: string;
      effectiveDate: string;
    };
  }>;
};

const REMITTANCE_MAX_LINES = 4;
const REMITTANCE_MAX_LINE_LEN = 35;

export async function createSwiftPayment(
  payload: SwiftPaymentPayload,
  options?: { idempotencyKey?: string | null; accept?: "application/json" | "text/csv" }
): Promise<SwiftPaymentResult | string> {
  const debtorId = String(payload.debtorAccount?.identification ?? "").trim();
  const currency = String(payload.instructedAmount?.currency ?? "").trim().toUpperCase();
  const amount = String(payload.instructedAmount?.amount ?? "").trim();
  const creditorId = String(payload.creditorAccount?.identification ?? "").trim();
  const chargesType = String(payload.chargesType ?? "OUR").trim().toUpperCase().slice(0, 3);
  const remittance = Array.isArray(payload.remittanceInformation)
    ? payload.remittanceInformation.slice(0, REMITTANCE_MAX_LINES).map((s) => String(s).slice(0, REMITTANCE_MAX_LINE_LEN))
    : [];

  if (!debtorId || !currency || !amount || !creditorId) {
    throw new Error("debtorAccount.identification, instructedAmount (currency, amount), and creditorAccount.identification are required");
  }
  if (currency.length !== 3) {
    throw new Error("instructedAmount.currency must be a 3-letter ISO 4217 code");
  }
  if (!["OUR", "SHA", "BEN"].includes(chargesType)) {
    throw new Error("chargesType must be OUR, SHA, or BEN");
  }
  const agent = payload.creditorAgent;
  const hasAgentId = agent?.identification != null && String(agent.identification).trim() !== "";
  const hasAgentName = agent?.name != null && String(agent.name).trim() !== "";
  const hasAgentInfo = Array.isArray(agent?.additionalInformation) && agent.additionalInformation.length > 0;
  if (!hasAgentId && !hasAgentName && !hasAgentInfo) {
    throw new Error("creditorAgent must have identification (BIC) or name and/or additionalInformation");
  }

  const body: Record<string, unknown> = {
    debtorAccount: { identification: debtorId },
    instructedAmount: { currency, amount },
    creditorAccount: {
      identification: creditorId,
      ...(payload.creditorAccount.name != null && { name: String(payload.creditorAccount.name).slice(0, 35) }),
      ...(payload.creditorAccount.additionalInformation?.length && {
        additionalInformation: payload.creditorAccount.additionalInformation
          .slice(0, REMITTANCE_MAX_LINES)
          .map((s) => String(s).slice(0, REMITTANCE_MAX_LINE_LEN)),
      }),
    },
    creditorAgent: {
      ...(agent.identification != null && agent.identification !== "" && { identification: String(agent.identification).trim() }),
      ...(agent.name != null && agent.name !== "" && { name: String(agent.name).slice(0, 35) }),
      ...(agent.additionalInformation?.length && {
        additionalInformation: agent.additionalInformation.slice(0, REMITTANCE_MAX_LINES).map((s) => String(s).slice(0, REMITTANCE_MAX_LINE_LEN)),
      }),
    },
    chargesType,
    remittanceInformation: remittance.length ? remittance : [""],
  };

  if (payload.instructionIdentification != null && String(payload.instructionIdentification).trim()) {
    body.instructionIdentification = String(payload.instructionIdentification).trim();
  }
  if (payload.intermediaryAgent) {
    const ia = payload.intermediaryAgent;
    const iaBody: Record<string, unknown> = {};
    if (ia.identification) iaBody.identification = String(ia.identification);
    if (ia.name) iaBody.name = String(ia.name).slice(0, 35);
    if (ia.additionalInformation?.length) {
      iaBody.additionalInformation = ia.additionalInformation.slice(0, REMITTANCE_MAX_LINES).map((s) => String(s).slice(0, REMITTANCE_MAX_LINE_LEN));
    }
    if (Object.keys(iaBody).length) body.intermediaryAgent = iaBody;
  }

  const accept = options?.accept ?? "application/json";
  const token = await getBcbToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: accept,
  };
  if (options?.idempotencyKey?.trim() && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.idempotencyKey.trim())) {
    headers["Idempotency-Key"] = options.idempotencyKey.trim();
  }

  const res = await fetch(`${BCB_BASE_URL}/v1/payments/swift`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB SWIFT payment failed: ${res.status} ${text}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  if (accept === "text/csv") return res.text();
  return res.json() as Promise<SwiftPaymentResult>;
}

/**
 * Create new API client credentials (BCB: POST /v1/credentials).
 * New credentials inherit roles/permissions from the authenticated client.
 * Optional: allowedIps (comma-separated IPs/CIDR, or omit/"*" for all). Optional Idempotency-Key (UUID).
 * Response: clientId, clientSecret, messageSigningSecret (returned only once), isActive, allowedIps.
 */
export type CreateCredentialsPayload = {
  allowedIps?: string | null;
};

export type CreateCredentialsResult = {
  clientId: string;
  clientSecret: string;
  isActive: boolean;
  allowedIps?: string | null;
  messageSigningSecret: string;
};

export async function createCredentials(
  payload?: CreateCredentialsPayload | null,
  options?: { idempotencyKey?: string | null }
): Promise<CreateCredentialsResult> {
  const token = await getBcbToken();
  const body: Record<string, unknown> = {};
  const allowedIps = payload?.allowedIps != null ? String(payload.allowedIps).trim() : "";
  if (allowedIps && allowedIps !== "*") {
    body.allowedIps = allowedIps;
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (options?.idempotencyKey?.trim() && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.idempotencyKey.trim())) {
    headers["Idempotency-Key"] = options.idempotencyKey.trim();
  }

  const res = await fetch(`${BCB_BASE_URL}/v1/credentials`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB create credentials failed: ${res.status} ${text}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return res.json() as Promise<CreateCredentialsResult>;
}

/**
 * Rotate client secret and message signing secret for an existing API client
 * (BCB: PATCH /v1/credentials/{clientId}). Roles/permissions and other settings
 * remain unchanged; old secrets are invalidated immediately.
 * Optional Idempotency-Key (UUID). Response shape matches CreateCredentialsResult.
 */
export async function rotateCredentials(
  clientId: string,
  options?: { idempotencyKey?: string | null }
): Promise<CreateCredentialsResult> {
  const id = clientId?.trim();
  if (!id) {
    throw new Error("clientId is required");
  }

  const token = await getBcbToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };
  if (
    options?.idempotencyKey?.trim() &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      options.idempotencyKey.trim()
    )
  ) {
    headers["Idempotency-Key"] = options.idempotencyKey.trim();
  }

  const res = await fetch(`${BCB_BASE_URL}/v1/credentials/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers,
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(
      `BCB rotate credentials failed: ${res.status} ${text}`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return res.json() as Promise<CreateCredentialsResult>;
}

/**
 * Disable an existing API client (BCB: DELETE /v1/credentials/{clientId}).
 * Immediately prevents authentication and revokes active tokens. Idempotent when already inactive.
 * Response shape matches CreateCredentialsResult (clientId, clientSecret, isActive, allowedIps, messageSigningSecret).
 */
export async function disableCredentials(clientId: string): Promise<CreateCredentialsResult> {
  const id = clientId?.trim();
  if (!id) {
    throw new Error("clientId is required");
  }

  const token = await getBcbToken();
  const res = await fetch(`${BCB_BASE_URL}/v1/credentials/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(
      `BCB disable credentials failed: ${res.status} ${text}`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return res.json() as Promise<CreateCredentialsResult>;
}

/** Permission item (GET /v1/credentials/{clientId}/permissions) – key and optional description. */
export type ClientPermissionItem = {
  key: string;
  description?: string | null;
};

/**
 * Get permissions for an existing API client (BCB: GET /v1/credentials/{clientId}/permissions).
 * Returns all permissions assigned to the client (key, description), sorted alphabetically by key.
 */
export async function getClientPermissions(clientId: string): Promise<ClientPermissionItem[]> {
  const id = clientId?.trim();
  if (!id) {
    throw new Error("clientId is required");
  }

  const token = await getBcbToken();
  const res = await fetch(`${BCB_BASE_URL}/v1/credentials/${encodeURIComponent(id)}/permissions`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(
      `BCB get client permissions failed: ${res.status} ${text}`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  return Array.isArray(data) ? (data as ClientPermissionItem[]) : [];
}

/** Public key metadata (GET /v1/credentials/{clientId}/keys) – primary/secondary key info and verification status. */
export type ClientKeyMetadata = {
  hasPrimaryKey: boolean;
  hasSecondaryKey: boolean;
  primaryKeyFingerprint?: string | null;
  secondaryKeyFingerprint?: string | null;
  primaryKeyAlgorithm?: string | null;
  secondaryKeyAlgorithm?: string | null;
  primaryKeyUpdatedUtc?: string | null;
  secondaryKeyUpdatedUtc?: string | null;
  secondaryKeyVerified: boolean;
  secondaryKeyVerifiedUtc?: string | null;
};

/**
 * Get public key metadata for an API client (BCB: GET /v1/credentials/{clientId}/keys).
 * Returns primary/secondary key existence, fingerprints, algorithms, last-updated timestamps, and secondary verification status.
 */
export async function getClientKeyMetadata(clientId: string): Promise<ClientKeyMetadata> {
  const id = clientId?.trim();
  if (!id) {
    throw new Error("clientId is required");
  }

  const token = await getBcbToken();
  const res = await fetch(`${BCB_BASE_URL}/v1/credentials/${encodeURIComponent(id)}/keys`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(
      `BCB get client key metadata failed: ${res.status} ${text}`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return res.json() as Promise<ClientKeyMetadata>;
}

/**
 * Upload secondary public key (BCB: PUT /v1/credentials/{clientId}/keys/secondary).
 * Stages an RSA public key (PEM) in the secondary slot for rotation; resets verification status.
 * Returns key metadata (same shape as getClientKeyMetadata).
 */
export async function uploadSecondaryKey(
  clientId: string,
  payload: { publicKeyPem: string }
): Promise<ClientKeyMetadata> {
  const id = clientId?.trim();
  if (!id) {
    throw new Error("clientId is required");
  }
  const publicKeyPem = typeof payload.publicKeyPem === "string" ? payload.publicKeyPem.trim() : "";
  if (!publicKeyPem) {
    throw new Error("publicKeyPem is required");
  }

  const token = await getBcbToken();
  const res = await fetch(`${BCB_BASE_URL}/v1/credentials/${encodeURIComponent(id)}/keys/secondary`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ publicKeyPem }),
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(
      `BCB upload secondary key failed: ${res.status} ${text}`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return res.json() as Promise<ClientKeyMetadata>;
}

/**
 * Delete secondary public key (BCB: DELETE /v1/credentials/{clientId}/keys/secondary).
 * Clears the secondary key slot; idempotent if no secondary key exists. Returns key metadata.
 */
export async function deleteSecondaryKey(clientId: string): Promise<ClientKeyMetadata> {
  const id = clientId?.trim();
  if (!id) {
    throw new Error("clientId is required");
  }

  const token = await getBcbToken();
  const res = await fetch(
    `${BCB_BASE_URL}/v1/credentials/${encodeURIComponent(id)}/keys/secondary`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    }
  );

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(
      `BCB delete secondary key failed: ${res.status} ${text}`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return res.json() as Promise<ClientKeyMetadata>;
}

/**
 * Promote secondary key to primary (BCB: POST /v1/credentials/{clientId}/keys/promote).
 * Makes the current secondary key the new primary and clears the secondary slot.
 * Returns updated key metadata.
 */
export async function promoteSecondaryKey(clientId: string): Promise<ClientKeyMetadata> {
  const id = clientId?.trim();
  if (!id) {
    throw new Error("clientId is required");
  }

  const token = await getBcbToken();
  const res = await fetch(
    `${BCB_BASE_URL}/v1/credentials/${encodeURIComponent(id)}/keys/promote`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    }
  );

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(
      `BCB promote secondary key failed: ${res.status} ${text}`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return res.json() as Promise<ClientKeyMetadata>;
}

/** Secondary key challenge response (GET /v1/credentials/{clientId}/keys/secondary/challenge). */
export type SecondaryKeyChallenge = {
  challenge: string;
  expiresUtc: string;
};

/**
 * Generate secondary key challenge (BCB: POST /v1/credentials/{clientId}/keys/secondary/challenge).
 * Returns a time-limited Base64 challenge bound to the current secondary key.
 */
export async function generateSecondaryKeyChallenge(
  clientId: string
): Promise<SecondaryKeyChallenge> {
  const id = clientId?.trim();
  if (!id) {
    throw new Error("clientId is required");
  }

  const token = await getBcbToken();
  const res = await fetch(
    `${BCB_BASE_URL}/v1/credentials/${encodeURIComponent(id)}/keys/secondary/challenge`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    }
  );

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(
      `BCB generate secondary key challenge failed: ${res.status} ${text}`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return res.json() as Promise<SecondaryKeyChallenge>;
}

/**
 * Verify secondary key ownership (BCB: POST /v1/credentials/{clientId}/keys/secondary/verify).
 * Body: { challenge, signature } – both Base64 strings. On success, marks secondary key as verified
 * and returns updated key metadata.
 */
export async function verifySecondaryKeyOwnership(
  clientId: string,
  payload: { challenge: string; signature: string }
): Promise<ClientKeyMetadata> {
  const id = clientId?.trim();
  if (!id) {
    throw new Error("clientId is required");
  }
  const challenge = typeof payload.challenge === "string" ? payload.challenge.trim() : "";
  const signature = typeof payload.signature === "string" ? payload.signature.trim() : "";
  if (!challenge || !signature) {
    throw new Error("challenge and signature are required");
  }

  const token = await getBcbToken();
  const res = await fetch(
    `${BCB_BASE_URL}/v1/credentials/${encodeURIComponent(id)}/keys/secondary/verify`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ challenge, signature }),
    }
  );

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(
      `BCB verify secondary key failed: ${res.status} ${text}`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return res.json() as Promise<ClientKeyMetadata>;
}

/**
 * Create a webhook subscription for deposits notifications.
 * BCB endpoint: POST /v1/notifications/subscriptions
 *
 * Body:
 * {
 *   topic: "Deposits",
 *   callbackUrl: "<your-callback-url>",
 *   customHeaders?: { [k: string]: string }
 * }
 */
export async function createDepositsWebhookSubscription(params: {
  callbackUrl: string;
  customHeaders?: Record<string, string>;
  topic?: "Deposits";
}): Promise<{
  subscriptionId: string;
  topic: string;
  webhookUrl?: string;
  isActive?: boolean;
  createdUtc?: string;
  updatedUtc?: string | null;
  customHeaders?: Record<string, string>;
}> {
  const callbackUrl = String(params.callbackUrl ?? "").trim();
  if (!callbackUrl) {
    throw new Error("callbackUrl is required");
  }

  const topic = params.topic ?? "Deposits";

  const token = await getBcbToken();
  const res = await fetch(`${BCB_BASE_URL}/v1/notifications/subscriptions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      topic,
      callbackUrl,
      ...(params.customHeaders ? { customHeaders: params.customHeaders } : {}),
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`BCB create deposits subscription failed: ${res.status} ${text}`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }

  return res.json() as Promise<{
    subscriptionId: string;
    topic: string;
    webhookUrl?: string;
    isActive?: boolean;
    createdUtc?: string;
    updatedUtc?: string | null;
    customHeaders?: Record<string, string>;
  }>;
}

/** Check if BCB integration is configured. */
export function isBcbConfigured(): boolean {
  return !!(process.env.BCB_CLIENT_ID && process.env.BCB_CLIENT_SECRET);
}
