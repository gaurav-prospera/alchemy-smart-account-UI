# BCB Integration Handoff (for Real Frontend App)

This document summarizes the confirmed BCB behaviors, current working flows, endpoint contracts, and known limitations discovered while integrating in the `alchemy-smart-account-UI` test project.

Use this as the source of truth when implementing BCB in the real app with different UX.

---

## 1) Confirmed Product Behavior from BCB

1. Multi-currency support means **one virtual account per currency** (USD, EUR, etc.).
2. Same-currency internal VA->VA works as **two legs via parent mapping**.
3. Internal cross-currency via `POST /v1/internal-transfers` is **not supported yet** (roadmap item; no date).
4. For SWIFT cross-currency:
   - source account remains the VA currency,
   - `instructedAmount.currency` is the currency beneficiary should receive,
   - BCB handles conversion.
5. `GET /v1/fx-quotes` is expected to be deprecated (per BCB email). Do not build hard dependency on it for UX.
6. UAT and production are mostly like-for-like, but BCB must provision parent/settlement accounts per currency.

---

## 2) Auth + Headers Contract

### App auth
- Frontend gets session token from: `POST /api/auth/session` with wallet address.
- All BCB proxy routes require:
  - `Authorization: Bearer <session-jwt>` (app-level JWT)

### BCB auth (server side)
- Backend gets BCB bearer token from `POST /auth/token` using `BCB_CLIENT_ID` + `BCB_CLIENT_SECRET`.

### Headers to always use for transfer/payment routes
- `Content-Type: application/json`
- `Accept: application/json`
- `Idempotency-Key: <uuid>` (recommended per call)

---

## 2.1 Environment Variables (required)

Add these in both `.env.local` (real values) and `.env.example` (placeholders):

```bash
# BCB Open Banking
BCB_API_BASE_URL=https://api-uat.bcb.bm
BCB_CLIENT_ID=your_bcb_client_id
BCB_CLIENT_SECRET=your_bcb_client_secret

# App session signing (used by /api/auth/session and protected /api/bcb/* routes)
JWT_SECRET=replace_with_min_16_chars_random_secret
```

### Environment values by stage

| Variable | UAT/Sandbox | Production |
|---|---|---|
| `BCB_API_BASE_URL` | `https://api-uat.bcb.bm` | `https://api.bcb.bm` |
| `BCB_CLIENT_ID` | UAT credential from BCB | Prod credential from BCB |
| `BCB_CLIENT_SECRET` | UAT secret from BCB | Prod secret from BCB |
| `JWT_SECRET` | Long random secret | Long random secret (different from UAT) |

### Notes

1. `BCB_CLIENT_ID` + `BCB_CLIENT_SECRET` are mandatory; missing values disable BCB routes with 503.
2. Keep BCB secrets server-side only (never `NEXT_PUBLIC_*`).
3. Rotate credentials per BCB policy and keep UAT/prod fully separated.
4. Do not commit `.env.local` to git.

---

## 3) Endpoint Map (App API -> BCB API)

### Virtual accounts
- List user VAs:
  - App: `GET /api/bcb/virtual-accounts`
  - BCB: `GET /v1/virtual-accounts` (filtered by `clientReference` in app backend)

- Create single/batch VAs:
  - App: `POST /api/bcb/virtual-accounts`
  - BCB: `POST /v1/virtual-accounts`

### Internal same-currency VA->VA (2-step)
- Step 1 debit source VA:
  - App: `POST /api/bcb/virtual-accounts/{sourceVa}/transfers/debit`
  - BCB: `POST /v1/virtual-accounts/{sourceVa}/transfers/debit`

- Step 2 credit destination VA:
  - App: `POST /api/bcb/virtual-accounts/{destinationVa}/transfers/credit`
  - BCB: `POST /v1/virtual-accounts/{destinationVa}/transfers/credit`

### Internal one-step transfer (same-currency only for now)
- App: `POST /api/bcb/internal-transfers`
- BCB: `POST /v1/internal-transfers`

### SWIFT external payment
- App: `POST /api/bcb/payments/swift`
- BCB: `POST /v1/payments/swift`

### SWIFT payment status
- App: `GET /api/bcb/payments/{paymentId}/status`
- BCB: `GET /v1/payments/{paymentId}/status`

### UAT test deposit simulation (optional)
- App: `POST /api/bcb/testing/deposit-simulation`
- BCB: `POST /v1/test-deposits/swift/simulate`

---

## 4) Payload Contracts Used in App

## 4.1 Create virtual accounts (single or batch)

### App request (single)
```json
{
  "currency": "USD",
  "accountHolderName": "Prospera Global"
}
```

### App request (batch)
```json
{
  "items": [
    { "currency": "USD", "accountHolderName": "Prospera Global", "accountName": "Prospera Global" },
    { "currency": "EUR", "accountHolderName": "Prospera Global", "accountName": "Prospera Global" }
  ]
}
```

### Notes
- Backend injects deterministic `clientReference` derived from wallet.
- `clientReference` must remain <= 35 chars.

---

## 4.2 Internal same-currency VA->VA (2-step via parent mapping)

### Step 1: Debit source VA -> parent account
```json
{
  "debitAmount": "100.00",
  "debitAmountCurrency": "USD",
  "creditAccountNumber": "<PARENT_ACCOUNT>",
  "creditAmountCurrency": "USD"
}
```

### Step 2: Credit destination VA from same parent
```json
{
  "debitAccountNumber": "<PARENT_ACCOUNT>",
  "debitAmountCurrency": "USD",
  "creditAmountCurrency": "USD",
  "debitAmount": "100.00"
}
```

### Critical rule
- **Do not use settlement account as step-1 credit account** for this flow.
- Use the **parent account** BCB gives for those VAs.

---

## 4.3 Internal one-step transfer (`/internal-transfers`)

```json
{
  "debitAccountNumber": "1000428667",
  "debitAmountCurrency": "USD",
  "creditAccountNumber": "1000438948",
  "creditAmountCurrency": "USD",
  "debitAmount": "100"
}
```

Optional fields:
- `endToEndIdentification`
- `remittanceInformation`

### Current limitation
- Cross-currency (USD -> EUR) currently fails with validation and is not enabled by BCB.

---

## 4.4 SWIFT payment (legacy flat body accepted by app)

### App request body (legacy flat)
```json
{
  "debtorAccount": "1000408178",
  "currency": "USD",
  "amount": "50.00",
  "creditorIban": "DE89370400440532013000",
  "creditorName": "John Doe",
  "creditorBic": "COBADEFFXXX",
  "chargesType": "OUR"
}
```

### App backend maps to BCB payload
```json
{
  "debtorAccount": { "identification": "1000408178" },
  "instructedAmount": { "currency": "USD", "amount": "50.00" },
  "creditorAccount": { "identification": "DE89370400440532013000", "name": "John Doe" },
  "creditorAgent": { "identification": "COBADEFFXXX" },
  "chargesType": "OUR",
  "remittanceInformation": []
}
```

### SWIFT cross-currency interpretation
- `instructedAmount.currency` = currency beneficiary should receive.
- Source VA can be another currency; BCB handles conversion.

---

## 5) Real Error Cases Observed (and Meaning)

### A) Parent account mapping error
```json
{
  "error": "BAD_REQUEST",
  "message": "... Parent Account Not Found"
}
```
Meaning:
- Wrong account used in leg-1 debit path (used settlement instead of required parent mapping).

### B) Internal transfer authorization error
```json
{
  "error": "BAD_REQUEST",
  "message": "... TGVCP-002: Not an Authorized CMS transaction"
}
```
Meaning:
- Internal transfer/CMS capability issue for that path in UAT at that time.

### C) Cross-currency internal transfer validation
```json
{
  "error": "VALIDATION_FAILED",
  "message": "Transfers between accounts with different currencies are not allowed. Debit and credit currencies must match."
}
```
Meaning:
- Confirms internal cross-currency not enabled yet on `/v1/internal-transfers`.

---

## 6) SWIFT Status Example (Observed)

Example status response:
```json
{
  "type": "Outward Swift Payment MT103 API",
  "status": "Completed",
  "transactionId": "FT2609853SXX",
  "debitAmount": { "currency": "USD", "amount": "0.00" },
  "creditAmount": { "currency": "USD", "amount": "50.00" },
  "valueDate": "2026-04-08",
  "exchangeRate": null
}
```

Note:
- UAT status fields may not always mirror ledger movement exactly (e.g., debit shown as `0.00` while account statements show debits/charges). Treat account transactions/balances as source of truth.

---

## 7) UX Rules to Carry into Real App

1. Internal same-currency VA->VA:
   - Use 2-step parent flow.
2. Internal cross-currency VA->VA:
   - Do not promise support yet.
   - Show user guidance/fallback (e.g., SWIFT path) instead of firing unsupported call.
3. SWIFT:
   - Allow cross-currency instructed amount.
   - Show final applied FX from response/status when available.
4. Amount handling:
   - Enforce 2 decimal places for fiat.
5. Idempotency:
   - New UUID per transfer/payment request.
6. Exchange rate screen:
   - Avoid hard dependency on `/v1/fx-quotes` due to deprecation notice.

---

## 8) Known Account Mapping Example from UAT (for reference only)

BCB shared mapping for one test set:
- VA `1000428667` -> parent `1000408197`, settlement `1000408189`
- VA `1000438948` -> same parent `1000408197`, settlement `1000408189`

Do not hardcode these in production logic. Persist mapping per client/currency as configured by BCB.

---

## 9) Open Questions for Production Readiness

1. Timeline and migration guidance once internal cross-currency API support is released.
2. Official replacement for `GET /v1/fx-quotes` and how to present pre-trade FX in UI.
3. Canonical reconciliation fields for SWIFT status vs ledger entries.

---

## 10) Implementation Instructions for the Real Frontend Chat

Use this section as a direct brief for the next Cursor chat on the real app repo.

### 10.1 Context to provide to the next chat

1. Attach this file: `BCB_HANDOFF.md`.
2. Tell the agent the real app has a different send-flow UX than the dummy app.
3. **Our real app transfer UX is different; reuse existing components and only adapt logic.**
4. Ask the agent to map BCB logic to existing real-app UX with minimal disruption.

Suggested prompt:

```text
Read BCB_HANDOFF.md first, then implement BCB integration in this real frontend app.
Do not copy dummy UI. Reuse our current transfer UX and wire BCB logic correctly.
Follow the constraints in section 10.2 and complete the checklist in 10.4.
```

### 10.2 Non-negotiable implementation rules

1. **Do not implement internal cross-currency VA->VA** (not supported by BCB API yet).
2. Internal same-currency VA->VA must use **two-step parent flow**.
3. For cross-currency user intent, route to **SWIFT-compatible flow** and show clear guidance.
4. Do not hard-depend on `GET /v1/fx-quotes` for user-facing rate quote UX.
5. Use `Idempotency-Key` (UUID) for each transfer/payment request.
6. Enforce **2 decimal places** for fiat amounts.
7. Keep all BCB credentials server-side; frontend only uses session JWT -> app API.

### 10.3 What to implement in the real app

1. **Virtual account lifecycle**
   - list VAs by wallet clientReference scope
   - create single/batch VA
   - show VA details useful for receiving money (VA number + BIC)

2. **Internal same-currency transfer**
   - implement two-step transfer action:
     - step1 `.../transfers/debit` (creditAccountNumber = parent)
     - step2 `.../transfers/credit` (debitAccountNumber = same parent)
   - surface step-level failures with BCB message.

3. **Cross-currency internal attempt handling**
   - if debit currency != credit currency for VA->VA intent:
     - block internal API call,
     - show user guidance modal/banner,
     - provide destination bank details for SWIFT-compatible path.

4. **SWIFT payment**
   - support current app UX inputs and map to BCB payload.
   - include payment status polling UI.
   - show final FX values only if present in response/status payload.

5. **Operational UX safeguards**
   - robust response parsing for non-JSON error bodies.
   - explicit “same-currency only” copy for internal transfer path.
   - avoid stale button states after failed requests.

### 10.4 Verification checklist (must pass before merge)

1. **VA create/list**
   - create USD + EUR VAs
   - verify both appear for same wallet scope.

2. **Internal same-currency (happy path)**
   - run VA1 USD -> VA2 USD via parent 2-step
   - verify both API calls succeed.

3. **Internal cross-currency guard**
   - attempt USD VA -> EUR VA via internal path
   - verify app does not call unsupported path and shows fallback guidance.

4. **SWIFT**
   - send test payment in UAT with valid details
   - verify payment status endpoint works.

5. **Error handling**
   - simulate API 400/502 and verify user-facing errors remain readable and UI does not crash.

### 10.5 Known pitfalls to avoid

1. Using settlement account in step1 of VA->VA (causes Parent Account errors).
2. Assuming `/v1/internal-transfers` supports currency mismatch today.
3. Showing “guaranteed pre-quote FX” based on deprecated `fx-quotes`.
4. Assuming payment status `debitAmount` always equals ledger debit.
5. Calling chain-dependent wallet hooks on unauthenticated pages without guard rails.

### 10.6 Done definition

Implementation is complete only when:

1. Core flows above are wired to real app UX.
2. Cross-currency internal is gracefully blocked with guidance.
3. SWIFT path is fully testable (initiate + status).
4. No runtime crashes on login/home/transfer views.
5. QA checklist in 10.4 is executed and recorded.

---

## 11) Temporary Auth Bridge (until User Service is ready)

This section is critical for near-term UAT integration.

The real app currently uses Alchemy auth modal (web2/web3), but backend user service is not ready yet.  
To keep BCB testing moving now and avoid rework later, implement a **temporary app JWT bridge** with a migration-safe contract.

### 11.1 What to do now (temporary mode)

1. Keep a temporary endpoint (or equivalent) such as:
   - `POST /api/auth/session`
2. Issue a short-lived backend JWT signed by app secret (`JWT_SECRET`).
3. Require this JWT on all `/api/bcb/*` routes.
4. Verify JWT server-side and extract identity claims for:
   - ownership checks
   - wallet -> `clientReference` derivation/mapping
5. Continue calling BCB APIs server-to-server only (never from browser with BCB secrets).

### 11.2 Claims contract to use now (must match future user service shape)

Use these claims so migration is low-friction:

- `sub` (stable user id; temporary value now, user-service id later)
- `walletAddress` (if available)
- `email` (if available)
- `authProvider` (`wallet`, `google`, etc.)
- `iat`
- `exp` (short TTL, e.g. 15–60 min)

This allows swapping token issuer later without rewriting BCB route logic.

### 11.3 Migration plan when user service is delivered

1. Replace temporary JWT issuance with user-service token issuance.
2. Replace JWT verification in BCB routes to trust user-service keys/secrets.
3. Keep the same claim names (`sub`, `walletAddress`, etc.) where possible.
4. Keep BCB business logic unchanged:
   - VA ownership checks
   - parent-flow transfer logic
   - SWIFT flow
   - idempotency handling
5. **Client reference migration:**
   - **Now (temporary):** derive `clientReference` from connected wallet address (deterministic, <=35 chars).
   - **Later (user service):** use stable user-service `userId` as `clientReference` for new accounts.
   - Keep backward compatibility by supporting lookup/filter for both legacy wallet-derived refs and new userId-derived refs during migration.

### 11.4 Suggested feature flag

Introduce an auth mode switch in backend config:

- `AUTH_MODE=temp_jwt` (current)
- `AUTH_MODE=user_service` (future)

This enables controlled rollout and easy rollback.

### 11.5 Security guardrails for temporary mode

1. UAT-only usage for temporary auth path.
2. Short token TTL.
3. Rotate `JWT_SECRET` periodically.
4. Basic rate limiting on auth/session endpoint.
5. Log request correlation fields (`sub`, `walletAddress`, request id, endpoint, timestamp).


