/**
 * Allowlist config for MAv2 session key permissions.
 * Used with grantPermissions (contract-access, functions-on-contract).
 */
import { getFunctionSelector } from "viem";

// Nika testing contract: store(uint256), retrieve()
export const NIKA_SELECTORS = {
  store: getFunctionSelector("store(uint256)"),
  retrieve: getFunctionSelector("retrieve()"),
} as const;

// NFT mint: mintTo(address)
export const NFT_MINT_SELECTOR = getFunctionSelector("mintTo(address)");
