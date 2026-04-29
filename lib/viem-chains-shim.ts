/**
 * Re-exports all viem/chains and adds hyperliquid + hyperliquidEvmTestnet stubs.
 * Our app uses EVM (e.g. Arbitrum Sepolia for testing, Base for prod) — we do NOT use Hyperliquid.
 * These stubs exist only because @account-kit/infra imports them from viem/chains; viem 2.30
 * doesn't export them, so the build would fail without this shim. Remove when viem is upgraded.
 */

// Re-export all chains from viem (resolved via alias viem/chains-real -> viem/chains)
export * from "viem/chains-real";

// Stub chains for @account-kit/infra (not in viem 2.30.0)
export const hyperliquid = {
  id: 999,
  name: "Hyperliquid",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://rpc.hyperliquid.xyz/evm"] },
  },
} as const;

export const hyperliquidEvmTestnet = {
  id: 998,
  name: "Hyperliquid EVM Testnet",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://rpc.hyperliquid-testnet.xyz/evm"] },
  },
  testnet: true,
} as const;
