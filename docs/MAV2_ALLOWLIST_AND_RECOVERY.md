# MAv2 Allowlist & Recovery – Implementation Summary

Based on Alchemy’s replies and the current repo setup, here’s what is clear and how to implement it.

---

## What’s clear

- **MAv2** is configured entirely in **code** via Account Kit (`useSmartAccountClient({ type: "ModularAccountV2" })`). No dashboard setup needed for the account type.
- **AllowlistModule** is deployed at `0x00000000003e826473a313e600b5b9b791f5a59a` on all supported networks. You do **not** deploy it; you only reference this address when installing/using it.
- **Allowlist is applied via session keys**: you create a session key, then call **`grantPermissions`** with allowlist-style permissions. The AllowlistModule is installed as part of that permission-grant flow (handled by the wallet API / SDK).
- **Library**: Use **`@account-kit/react`** only. The client from `useSmartAccountClient` is used with **`useGrantPermissions`**; the underlying wallet client exposes `grantPermissions`, which the hook calls.
- **Session key flow**:
  1. User authenticates via Account Kit (email/social).
  2. App creates a **session key signer** (separate keypair, e.g. `LocalAccountSigner` from `@aa-sdk/core`).
  3. App calls **`grantPermissions`** with that key’s public key and permissions (e.g. `contract-access`, `functions-on-contract`). Gas Manager sponsorship applies (it’s a user op).
  4. AllowlistModule is installed as part of this process with your allowlist configuration.
- **Sending restricted transactions**: Use **prepareCalls** (with `capabilities.permissions` = the context from `grantPermissions`) → sign with the **session key** → **sendPreparedCalls**. Transactions that violate the allowlist will fail onchain.
- **Ownership change**: Use **`updateFallbackSignerData`** for an immediate owner change. No built-in 48h timelock; that requires a **custom module** or TimeRangeModule-based design.
- **Batching**: Module operations (e.g. install + grant) can be batched with **`executeBatch`** where the API supports it.

---

## Implementation in this repo

### 1. Allowlist (session key + grantPermissions)

- **Hooks**: `useSmartAccountClient`, **`useGrantPermissions`** (from `@account-kit/react`).
- **Steps in code**:
  1. **Create session key**: e.g. `LocalAccountSigner.generatePrivateKeySigner()` (or reuse a stored one). Keep the signer in memory or secure storage for the session.
  2. **Grant permissions**: Call `grantPermissionsAsync` from `useGrantPermissions({ client })` with:
     - `key`: `{ publicKey: await sessionKey.getAddress(), type: "secp256k1" }`
     - `expirySec`: e.g. `Math.floor(Date.now() / 1000) + 86400` (24h)
     - `permissions`: e.g.
       - `{ type: "contract-access", data: { address: "<NFT_CONTRACT>" } }`
       - `{ type: "functions-on-contract", data: { address: "<NIKA_CONTRACT>", functions: [selector("store"), selector("retrieve")] } }`
  3. **Store** the returned `context` (and session key for signing) so you can use it with **prepareCalls** / **sendPreparedCalls**.
  4. **Send restricted tx**: Use **usePrepareCalls** with `capabilities: { permissions: context }`, then **useSignAndSendPreparedCalls** (or equivalent) with the **session key** as the signer for the prepared calls. The signer used when sending must be the session key, not the owner, so that the allowlist is enforced.
- **Permission types** (from `@alchemy/wallet-api-types` / wallet API):
  - `contract-access`: all functions on one contract (`data.address`).
  - `functions-on-contract`: specific selectors on one contract (`data.address`, `data.functions` as `Hex[]`).
  - `functions-on-all-contracts`: specific selectors on any contract (`data.functions`).
  - `root`: full access (no allowlist).

### 2. Where things live

- **Dashboard**: Only for Gas Manager policy (policy ID, optional webhook). No MAv2 or Allowlist “switch” in the dashboard.
- **Code**: All MAv2 + allowlist logic: Account Kit config, `useSmartAccountClient`, `useGrantPermissions`, session key creation, prepareCalls/sendPreparedCalls with permissions.
- **Smart contract dev**: Not needed for allowlist-only. For **48h timelock + cancel** recovery, they implement and deploy a **custom ERC-6900 module**; the app then calls that module (propose/cancel/execute) via user ops.

### 3. 48h recovery timelock

- **Not built into MAv2.** Options:
  - **Custom module**: Your smart contract dev deploys a module that implements propose/cancel/execute with a delay; app calls it via MAv2.
  - **TimeRangeModule**: Only gives time-bounded validity for session keys, not a “pending owner change + cancel” flow. So for true 48h recovery + cancel, a **custom module is required**.

---

## Next steps in this repo

1. Add an **“Enable allowlist”** (or “Setup session permissions”) flow: create session key → `grantPermissions` with your allowed contracts/selectors → store context + session key for the session.
2. Add a **restricted send path**: when a session with permissions exists, use **usePrepareCalls** + **useSignAndSendPreparedCalls** (or the appropriate signer path) with the session key and the granted permissions context so all txs go through the allowlist.
3. Optionally add a small **admin/debug** section to show “allowlist active” and “session key address” (no private key).
4. For **recovery**: after your dev deploys the custom timelock module, add UI/API to call propose/cancel/execute and wire `updateFallbackSignerData` or the module’s execute function as needed.

This keeps everything consistent with Alchemy’s answers: MAv2 + allowlist via session keys and `grantPermissions`, entirely in code, with no custom smart account deployment and no dashboard config for MAv2 itself.
