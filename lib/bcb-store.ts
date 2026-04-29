/**
 * In-memory store for BCB virtual accounts by wallet address and job metadata.
 * For production, replace with a real DB if needed.
 * @see BCB_INTEGRATION.md
 */

export type StoredVirtualAccount = {
  virtualAccountNumber: string;
  bicCode: string;
  currency: string;
  accountHolderName?: string;
  accountName?: string;
  balance?: { currency: string; amount: string };
  category?: string;
};

type JobMeta = {
  resultUrl: string;
  walletAddress: string;
};

// walletAddress -> list of virtual accounts (created and linked to this user)
const walletToAccounts = new Map<string, StoredVirtualAccount[]>();
// jobId -> meta so we can associate job result with wallet and persist accounts
const jobIdToMeta = new Map<string, JobMeta>();
// walletAddress (normalized) -> short clientReference (max 35 chars, deterministic)
const walletToClientRef = new Map<string, string>();

export function setJobMeta(
  jobId: string,
  meta: { resultUrl: string; walletAddress: string }
): void {
  jobIdToMeta.set(jobId, meta);
}

export function getJobMeta(jobId: string): JobMeta | undefined {
  return jobIdToMeta.get(jobId);
}

export function getAccountsForWallet(walletAddress: string): StoredVirtualAccount[] {
  return walletToAccounts.get(walletAddress) ?? [];
}

export function appendAccountsForWallet(
  walletAddress: string,
  accounts: StoredVirtualAccount[]
): void {
  const existing = walletToAccounts.get(walletAddress) ?? [];
  const byNumber = new Map(existing.map((a) => [a.virtualAccountNumber, a]));
  for (const a of accounts) {
    byNumber.set(a.virtualAccountNumber, a);
  }
  walletToAccounts.set(walletAddress, Array.from(byNumber.values()));
}

/**
 * Get (or lazily create) a short, stable clientReference for a wallet.
 *
 * - Must be < 35 chars to satisfy BCB constraint.
 * - Random-looking but deterministic for the life of this process.
 * - In production, persist this mapping in a real DB keyed by user/wallet.
 */
const deriveClientRefFromWallet = (walletAddress: string): string => {
  const key = walletAddress.trim().toLowerCase();
  const base = key.replace(/^0x/, "");
  const prefix = base.slice(0, 8);
  const suffix = base.slice(-8);
  const candidate = `${prefix}-${suffix || prefix}`;
  return candidate.slice(0, 32); // well under 35-char limit and < 35
};

export function getOrCreateClientReferenceForWallet(walletAddress: string): string {
  const key = walletAddress.trim().toLowerCase();
  if (!key) return "anon-client-ref";

  const cached = walletToClientRef.get(key);
  if (cached) return cached;

  const clientReference = deriveClientRefFromWallet(key);
  walletToClientRef.set(key, clientReference);
  return clientReference;
}

export function getClientReferenceForWallet(walletAddress: string): string | undefined {
  const key = walletAddress.trim().toLowerCase();
  const cached = walletToClientRef.get(key);
  if (cached) return cached;

  return undefined;
}
