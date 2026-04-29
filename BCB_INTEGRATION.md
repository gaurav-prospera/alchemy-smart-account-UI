# Bermuda Commercial Bank (BCB) API Integration Guide

Integration with [Bermuda Commercial Bank](https://www.bcb.bm/) Open Banking API for IBAN/Virtual Account functionality.

## Quick Reference

| Feature | Endpoint | Method |
|---------|----------|--------|
| 1. Generate IBAN (Virtual Account) | `/v1/virtual-accounts` | POST |
| 2. View received money | `/v1/virtual-accounts/{id}/deposits` | GET |
| 2b. All transactions | `/v1/virtual-accounts/{id}/transactions` | GET |
| 3. Send money to IBAN | `/v1/payments/swift` | POST |
| 4. Sandbox testing | `https://api-uat.bcb.bm` | UAT |

---

## 1. Generate IBAN / Virtual Account

BCB uses **Virtual Account Solution (VAS)** — unique account numbers that function as IBAN equivalents for receiving funds.

**Endpoint:** `POST /v1/virtual-accounts`

**Request:**
```json
{
  "items": [{
    "currency": "USD",
    "accountHolderName": "Customer Name"
  }]
}
```

**Response:** Async — returns `jobId` and `statusUrl`. Poll or use webhook to get `virtualAccountNumber` + `bicCode` for deposit instructions.

**Notes:** Up to 1,000 accounts per batch. Use `unallocated: true` for placeholder accounts.

---

## 2. Show Received Money

**Deposits (inbound only):** `GET /v1/virtual-accounts/{virtualAccountNumber}/deposits`

**All transactions:** `GET /v1/virtual-accounts/{virtualAccountNumber}/transactions`

**Pagination:** Cursor-based — use `pageToken` from response for "load more".

**Key fields:**
- `bookingDate` — when recorded
- `valueDate` — when funds are available (use for "Available Balance")
- `amount` — credit/debit value
- `status` — COMPLETED, PENDING, etc.

---

## 3. Send Money to External IBAN

**Endpoint:** `POST /v1/payments/swift`

**Required payload:**
```json
{
  "debtorAccount": { "identification": "source-account-number" },
  "instructedAmount": { "currency": "USD", "amount": "100.00" },
  "creditorAccount": { "identification": "IBAN", "name": "Recipient Name" },
  "creditorAgent": { "identification": "BIC/SWIFT" },
  "chargesType": "OUR"
}
```

**chargesType:** `OUR` (remitter pays), `SHA` (shared), `BEN` (beneficiary pays)

**Cross-currency SWIFT (per BCB):** The **source** is the VA in **its** currency. **`instructedAmount.currency`** is the currency the **beneficiary should receive**; BCB handles conversion as applicable. (Do not assume instructed currency must always match the VA currency when paying out in another currency.)

**UAT SWIFT:** No special restrictions — use any valid test beneficiary/BIC. Client has full SWIFT permissions per BCB.

**Idempotency:** Send `Idempotency-Key: <uuid>` header to prevent duplicate payments on retry.

**Cut-offs:** USD same-day ~2:30 PM AST. EUR/GBP ~2 business days. **SWIFT timing:** International transfers typically complete in ~45 minutes (per BCB). Incoming funds to a VA appear in balance/transactions once processed.

### Internal transfer cross-currency (`POST /v1/internal-transfers`)

**Per BCB (2026):** Cross-currency internal transfers on this API (e.g. USD debit / EUR credit) are **not enabled yet** — intended future functionality, no committed date. **USD VA → EUR VA** internal is **not currently supported** via API. Use **same-currency** debit/credit on `/v1/internal-transfers`, or **same-currency VA→VA via parent** (two steps), or **SWIFT** for cross-currency payouts externally.

---

## 4. Sandbox / Testing

| Environment | URL | Use |
|-------------|-----|-----|
| **UAT (Sandbox API)** | `https://api-uat.bcb.bm` | Fake money, full lifecycle testing |
| **Digital Banking Portal (Sandbox)** | [https://bcb-apps-web-test.azurewebsites.net/](https://bcb-apps-web-test.azurewebsites.net/) | Web UI for VAs, transfers, SWIFT, reports |
| **Mock Server** | `https://developers.bcb.bm/_mock/apis/open-banking-api/open-banking-api/` | UI prototyping, no credentials |
| **Production** | `https://api.bcb.bm` | Live transactions |

---

## 5. Digital Banking Portal – Step-by-Step Guides

BCB provides a [sandbox portal](https://bcb-apps-web-test.azurewebsites.net/) for manual testing. Key flows:

| Task | Steps (in portal) |
|------|-------------------|
| **Add funds to VA** | Virtual Accounts → select VA → **Make Transfer** → **Credit Account** → amount → Credit Account (from Settlement) |
| **Withdraw from VA** | Virtual Accounts → select VA → **Make Transfer** → **Withdrawal (SWIFT)** → amount → Debit to Settlement, or **Make Withdrawal** for external SWIFT |
| **Create VA** | Virtual Accounts → select currency → **Open Account** → Account Holder Name, Account Name, optional Client Reference |
| **Edit VA** | Virtual Accounts → select VA → **Edit** (pencil) → update Client Reference, Native Language Name, etc. (Holder/Account Name immutable after first update). *Portal Edit had 400 bugs; use API `PATCH /v1/virtual-accounts/{virtualAccountNumber}` with `{ "clientReference": "..." }` if needed.* |
| **SWIFT payment** | Settlement/Operational account → **Make Transfer** → **External Payment (SWIFT)** → recipient BIC/IBAN, name, address, amount, fee (OUR/SHA/BEN) |
| **Refund via SWIFT** | Same as SWIFT payment; use original sender's bank details, select **OUR** so recipient gets full amount |
| **Internal transfer** | Go to source account → **Make Transfer** → **Internal Transfer** → destination account number, amount. *Note: VA→VA direct is **not** allowed by VAS rules; use Settlement as hub (see §6).* |
| **Approve/Reject payment** | Payment Requests → pending list → Approve or Reject (maker-checker; cannot approve own request) |
| **Export transactions** | Virtual Accounts → Reports → Daily Reports → download by date |

**Key glossary terms (from BCB):**

| Term | Definition |
|------|------------|
| **Settlement Account** | Top-level master account for bulk payments and liquidity; interfaces with external counterparties |
| **Parent Account** | Intermediate control between Settlement and VAs; groups sub-accounts for internal routing |
| **Virtual Account (Sub Account)** | Individual customer account; one per end-customer per currency; segregated funds |
| **Credit Transfer (Internal)** | Settlement → Parent → VA (add funds to VA) |
| **Debit Transfer (Internal)** | VA → Parent → Settlement (remove funds from VA) |
| **Withdrawal Transfer** | VA → external bank via SWIFT; recipient must be same-name as VA holder (same-name control) |
| **Maker-Checker** | One user creates; another must approve before execution |
| **OUR / SHA / BEN** | Fee codes: OUR = sender pays all; SHA = shared; BEN = beneficiary pays all |
| **Value Date** | When funds become available; may be 1–3 business days for international |
| **Available Balance** | Amount usable immediately; may differ from ledger due to pending/holds |

See [BCB API Flows](https://developers.bcb.bm/guides/virtual-accounts/1-1-diagram) for allowed vs prohibited fund flows.

---

## FAQ: Virtual Accounts, vIBAN, Currency & Settlement

*(Answers from [BCB Developer Docs](https://developers.bcb.bm/) and [Virtual Accounts Guide](https://developers.bcb.bm/guides/virtual-accounts/1-overview). Confirm with BCB for your contract.)*

### 1. vIBAN (Virtual IBAN)

BCB does not use the term “IBAN” for these; they use **Virtual Account Solution (VAS)**. Each virtual account has:

- **`virtualAccountNumber`** — unique account number for receiving funds
- **`bicCode`** — e.g. `BPBKBMHMXXX` for deposit instructions

Functionally these act like vIBANs: unique identifiers per customer/sub-account, used to receive and track funds. There is no separate “vIBAN” product; the virtual account number + BIC is what you give to payers.

### 2. Do virtual accounts accept multiple currencies?

**No.** Each virtual account has **one currency** set at creation.

- In `POST /v1/virtual-accounts`, each item has a required **`currency`** (e.g. `USD`, `EUR`, `BMD`).
- The created account’s `balance` is in that same currency.
- To receive in several currencies, you need **one virtual account per currency** (e.g. one USD, one EUR).

### 3. Currency acceptance — which currencies?

- **API rule:** `currency` must be a **supported currency of the bank** (ISO 4217).
- **Docs mention:** USD, EUR, BMD; FX Quotes also reference GBP.
- **Full list:** Not published in the public API docs; confirm with BCB which currencies are enabled for **virtual accounts** and for your agreement (e.g. USD, BMD, EUR, GBP, etc.).

### 4. Account model: no parent → child hierarchy (app-level only)

BCB confirmed that, at API level, there is **no first‑class \"parent → child\" account hierarchy** that you can control. You **cannot**:

- Create a \"parent\" virtual account and then create \"child\" virtual accounts attached to it, or
- Express parental control relationships (e.g. parent managing children’s VAs) directly in BCB.

Instead, the model is:

- **BCB settlement / master accounts** (owned by you as a client, configured by BCB), and
- **Virtual accounts (VAS)** that all sit under that structure.

If you need parent/child or team hierarchies (parent account, children, managers, etc.), model those **in your own database** and simply map each logical sub‑account to one or more BCB virtual accounts. Treat BCB as providing flat VAs per currency; your app provides the hierarchy.

### 5. Different vIBAN (virtual account) per currency?

**Yes.** To support multiple currencies you create **multiple virtual accounts**, each with a different `currency` in the same batch or in separate calls, e.g.:

```json
"items": [
  { "currency": "USD", "accountHolderName": "Customer A", "accountName": "Customer A USD" },
  { "currency": "EUR", "accountHolderName": "Customer A", "accountName": "Customer A EUR" }
]
```

Each will get its own `virtualAccountNumber` and (typically) the same `bicCode`.

### 6. Currency conversion

- **Holding balance:** A virtual account holds only its single currency; there is no “multi-currency virtual account” in one number.
- **Conversion:** Use **FX Quotes** (`GET /v1/fx-quotes`) for rates. The same quote is applied automatically to **internal transfers** and **SWIFT payments** when source and destination currencies differ, if used within the quote expiry.
- **Large amounts:** For equivalents over **100,000 BMD**, the system routes to BCB’s treasury desk for a manual quote instead of returning an automatic rate.

### 7. vIBAN money settlement and allowed fund flows

Funds in virtual accounts sit in BCB’s **account hierarchy** and are linked to a **single settlement account**:

- **Settlement account** — external-facing “main” account for bulk payments and liquidity.
- **Virtual (sub) accounts** — segregated per customer; funds are “tracked” there but remain part of the same structure.

**Key constraints from BCB (Virtual Account Solution rules):**

- Fund flows are **restricted**; arbitrary VA → VA transfers are **not allowed**.
- Only the flows in the official VAS diagram are permitted: see [Virtual Accounts – Fund Flow Diagram](https://developers.bcb.bm/guides/virtual-accounts/1-1-diagram).

**Allowed vs prohibited flows** (from [BCB API Flows](https://developers.bcb.bm/guides/virtual-accounts/1-1-diagram)):

| Flow | Allowed |
|------|---------|
| External bank → Sub Account | Yes |
| Settlement → Parent → Sub | Yes |
| Sub → Parent → Settlement | Yes |
| Sub → same-name external beneficiary (SWIFT) | Yes |
| Settlement → external counterparty | Yes |
| **Sub → Sub** (direct VA to VA) | **No** |
| Settlement → Sub (direct bypass) | No |
| Sub → Settlement (direct bypass) | No |

**Moving funds between VAs (confirmed by BCB for our UAT): use the same *parent* account on both legs — not the settlement account on step 1.**

Each VA is linked to a **parent** account and a **settlement** account. For VA→VA internal moves, BCB instructed us to:

1. **Debit VA A → credit parent** — `POST /v1/virtual-accounts/{vaA}/transfers/debit` with `creditAccountNumber` = **parent** (e.g. `1000408197` for VAs `1000428667` and `1000438948` in UAT).
2. **Debit parent → credit VA B** — `POST /v1/virtual-accounts/{vaB}/transfers/credit` with `debitAccountNumber` = **same parent**, `creditAccountNumber` = VA B.

Using the **settlement** account (e.g. `1000408189`) as `creditAccountNumber` on step 1 caused **“Parent Account Not Found”**.

**Same-currency VA → VA:** use the two-step parent flow above.

**Cross-currency VA → VA:** Not available on **`POST /v1/internal-transfers`** until BCB enables internal FX on the API (see section *Internal transfer cross-currency* above). Until then, use **SWIFT** for cross-currency payouts or only **same-currency** internal moves.

There is **no single one-step VA A → VA B** via only the VA debit/credit pair for cross-currency; confirm future flows with BCB when internal FX ships.

Exact field names are in the [Virtual Accounts transfers](https://developers.bcb.bm/apis/open-banking-api/open-banking-api/virtual-accounts) docs and [Internal Transfers](https://developers.bcb.bm/apis/open-banking-api/open-banking-api/internal-transfers) where applicable.

---

## Flow: UI display & receiving multiple currencies

### How payers send money (what to share)

**Payers need both the virtual account number and the BIC** — not one or the other:

| What | Purpose |
|------|--------|
| **Virtual account number** | Identifies *which* account at the bank (your user’s account for that currency). |
| **BIC** (e.g. BPBKBMHMXXX) | **Bank Identifier Code** (same as SWIFT code). Identifies *the bank* (BCB) for international/SWIFT routing. |

So when you tell someone to send you money, you give them: **BIC + virtual account number** (and usually account holder name and bank name).

So when a user “shares their virtual account” for receiving funds, they must share **both**:

- **Account number** = the `virtualAccountNumber` for that currency  
- **BIC** = `bicCode` (same for all BCB virtual accounts)  
- **Account holder name** = as shown on the account (e.g. your app’s or user’s name)  
- **Bank name** = Bermuda Commercial Bank (and optionally address)

If they share only the BIC, the payer cannot credit the right account. If they share only the account number, the payer’s bank may not know which bank to send to. Both are required.

### Multiple currencies per user (one virtual account per currency)

BCB does not support multiple currencies in a single virtual account. To let one user accept **all BCB-supported currencies** (e.g. USD, EUR, GBP, BMD — confirm list with BCB), use **one virtual account per currency per user**.

**Backend flow:**

1. When a user is onboarded (or when they first need multi-currency), call `POST /v1/virtual-accounts` with one item per currency you support, e.g.:
   ```json
   {
     "items": [
       { "currency": "USD", "accountHolderName": "John Doe", "accountName": "John Doe - USD" },
       { "currency": "EUR", "accountHolderName": "John Doe", "accountName": "John Doe - EUR" },
       { "currency": "GBP", "accountHolderName": "John Doe", "accountName": "John Doe - GBP" }
     ]
   }
   ```
2. Poll `statusUrl` or use the completion webhook; then GET the job result to obtain each `virtualAccountNumber` and `bicCode` (BIC is usually the same for all).
3. Store in your DB: `userId` → list of `{ currency, virtualAccountNumber, bicCode, accountHolderName }`.

**UI flow:**

1. **Show “Your virtual accounts” (or “Receive money”)**  
   For each currency the user has, show one card/section with:
   - Currency (e.g. USD, EUR)
   - Account number (copyable): `virtualAccountNumber`
   - BIC / SWIFT (copyable): `bicCode`
   - Account holder name
   - Bank name (and optional address)
   - Optional: “Share” or “Copy details” that copies all of the above in a payer-friendly format.

2. **When the user shares with a payer**  
   They share the details **for the currency they want to receive** (e.g. USD). The payer uses:
   - **Beneficiary account number** = that currency’s `virtualAccountNumber`
   - **BIC/SWIFT** = `bicCode`
   - Beneficiary name, bank name, etc.

3. **When you show balances/transactions**  
   Per currency: call `GET /v1/virtual-accounts/{virtualAccountNumber}/transactions` (and optionally balances) for each of the user’s virtual account numbers, and display per-currency balance and history.

**Summary:**

- One user → many virtual accounts (one per currency).  
- Each virtual account has one `virtualAccountNumber` and one `bicCode`.  
- On UI: show each currency with its account number + BIC; user shares **both** for the chosen currency so payers can send in that currency.  
- **Same account number for every currency?** No. BCB does not support multi-currency on a single virtual account — so you must show a list of account numbers (one per currency). The BIC is typically the same; the account number is different per currency.

---

## Authentication

- **Flow:** OAuth 2.0 Client Credentials
- **JWT validity:** 40 minutes (no refresh tokens)
- **Headers:** IP whitelisting, optional message signing (`Bcb-Signature`)

---

## Onboarding

1. Submit company info to BCB
2. Complete due diligence
3. Receive `clientId`, `clientSecret`, message signing secret
4. Whitelist IPs
5. Promote from UAT to Production
