# BCB meeting – questions to cover

Use this as a line-by-line checklist during the call. Tick off as you go.

---

## 1. Use case alignment

- We need to use the BCB bank API in our application. Our use case aligns with yours.
- We want to: **create BCB accounts** and **create child virtual accounts from a parent BCB account**, and manage them — similar to parental control: parents create virtual accounts for children, siblings, or managers on their behalf.
- Can you confirm this model is supported (parent account → child VAs, one owner managing multiple VAs)?

---

## 2. Multi-currency virtual IBAN

- We can create virtual IBANs, but we are **only able to create them for USD** right now.
- For EUR, GBP, BMD we get errors (e.g. no parent account with matching currency).
- **Question:** Do we need you to provision parent accounts for EUR, GBP, BMD (and any other currencies we need) so we can create virtual accounts in those currencies?

---

## 3. Withdraw methods – confirmation

- We need to confirm what withdrawal options the BCB Open Banking API supports.
- Our understanding:
  - **Withdraw to another bank:** Supported. User can send to any bank (e.g. Chase, HSBC, any local bank). Recipient does **not** need a BCB account. We need recipient IBAN/account number, full name, and bank BIC/SWIFT. BCB sends via SWIFT and the recipient bank credits the recipient.
  - **PayPal, UPI, crypto:** **Not** available via BCB API. We would need other providers for those.
- **Question:** Is this correct? Anything we are missing (e.g. limits, supported countries, or extra fields)?

---

## 4. Exchange rates when withdrawing in another currency

- If a user holds USD and wants to withdraw in another currency (e.g. EUR), what exchange rates do we show them?
- **Question:** How do we get FX rates for outbound payments (e.g. USD balance → send in EUR)? Is it the same FX quote API we use for the “Exchange rates” page, or a different flow?

---

## 5. FX quote API error (400 / 404)

- On our Exchange rates page we call:  
  `GET /api/bcb/fx-quotes?unitCurrency=USD&currencyOfTransfer=EUR&instructedAmount=100`
- We get: **400** with message:  
  `"Unable to get FX quote. Please check the currencies and amount.; BadRequest: Response status code does not indicate success: 404 (Not Found)."`
- **Question:** Why does this return 400/404? Are USD and EUR supported for FX quotes in sandbox? What are the correct parameters (e.g. currency codes, amount range, or different endpoint)?

---

## 6. Internal transfer (dashboard)

- We try to do an **internal transfer** in the BCB dashboard:  
  **From:** 1000428667 (50K USD) → **To:** 1000432675 or 1000432683  
  We get **400** and cannot move the funds.
- **Question:** Why does this fail? Are internal transfers between these VAs (same client) allowed? What are the correct steps or constraints in the dashboard or via API?

---

## 7. Updating Client Reference (dashboard)

- We try to **update the Client Reference** for virtual account **1000428667** in the BCB dashboard so our app can link this VA to the right user. We get **400**.
- **Question:** Is updating Client Reference supported in the dashboard for this VA? Is there a format/validation (length, characters) we must follow? If not via dashboard, can we do it via API (e.g. PATCH virtual account)?

---

## 8. Receive and send on virtual IBAN (internal + SWIFT)

- We need to confirm what **money movements** are possible on virtual IBANs.
- **Questions:**
  - **Receive:** Can we receive funds from any bank to a virtual IBAN (and see it in balance/transactions)?
  - **Send / withdraw:** Internal transfer (VA → another BCB VA) and SWIFT (VA → external bank) — are both supported via API? Any differences between dashboard and API?
  - Are there any restrictions (e.g. currency, limits, KYC) we should know for receive vs send?

---

## 9. Digital Banking Portal (sandbox) – general errors

- We logged into the new **Digital Banking Portal Sandbox** and tried several operations; many return error responses from the API.
- **Question:** Are there known limitations or broken flows in the current sandbox? Can you share a list of what is working vs not, and an ETA for fixes if any?

---

## Quick recap to close

- **Multi-currency:** Parent accounts for EUR, GBP, BMD (and others we need).
- **Withdrawals:** Confirm bank/SWIFT only; no PayPal/UPI/crypto via BCB.
- **FX:** How to get rates for outbound FX; fix for FX quote 400/404 (USD→EUR).
- **Internal transfer:** Why 400 from 1000428667 to 1000432675/1000432683; correct way to do it.
- **Client Reference:** How to update for 1000428667 (dashboard or API).
- **Receive/Send:** What’s supported on virtual IBAN (internal + SWIFT).
- **Sandbox stability:** What works in the portal today and what’s planned.

---

*Add your own notes below after the call.*
