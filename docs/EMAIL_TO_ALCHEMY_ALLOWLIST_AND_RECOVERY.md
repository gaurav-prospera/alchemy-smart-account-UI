Subject: Questions on MAv2 Allowlist Dashboard Control & Account Recovery / 2FA

Hi Alchemy Team,

Thank you for the previous clarifications on MAv2 and allowlist implementation. We've integrated the session key + `grantPermissions` flow in our React app, but we have two important questions before we proceed further:

---

## 1. Allowlist Dashboard Control (Backend/Admin Control)

**Our Requirement:**
We need to restrict which wallet addresses can call our smart contracts from our backend/dashboard, not from the user's side. We require an admin-controlled allowlist/blacklist where:
- We (the dApp) can add/remove wallet addresses that are allowed to interact with our contracts
- Users don't need to click "Enable allowlist" or trigger any UI action
- The restriction should be enforced onchain (via MAv2 modules) or at least at the Gas Manager / Paymaster level so unauthorized wallets can't get gas sponsorship

**Current Implementation Concern:**
The session key + `grantPermissions` flow we implemented requires the user to click a button and grant permissions to their own session key. This doesn't meet our use case because:
- We want our backend to control which wallets are allowed, not the user
- We want to blacklist specific addresses if needed (e.g., if a wallet is flagged for suspicious activity)
- The allowlist should be enforced automatically for all transactions, not user-initiated

**Questions:**
1. Is there a way to set up an allowlist/blacklist at the account level (MAv2) that is controlled by our backend/dApp, not by the user? For example:
   - Can we install an AllowlistModule on a user's MAv2 account via our backend (using our admin key) that restricts which contracts they can call?
   - Or is there a Gas Manager webhook/policy approach where we can reject sponsorship for specific wallet addresses in real-time?

2. If session keys are the only way, can we:
   - Create and manage session keys from our backend (server-side) and install them on user accounts without user interaction?
   - Have our backend act as a "guardian" that can add/remove allowlist rules on user accounts?

3. What's the recommended pattern for dApps that need to enforce contract-level restrictions (allowlist/blacklist) controlled by the dApp admin, not the end user?

---

## 2. Account Recovery / 2FA / MFA

**Our Concern:**
If a user authenticates via Gmail/social login (OAuth) and loses access to that account (e.g., Gmail account is compromised, deleted, or they forget the password), they would lose access to their smart wallet permanently since Alchemy's embedded wallet is tied to that social account.

**Questions:**
1. What recovery options exist for users who lose access to their social login account (Gmail, Google, Facebook, etc.)?
   - Is there a backup recovery method (e.g., email recovery, passkey backup, seed phrase)?
   - Can users add multiple authentication methods (e.g., both Gmail + email, or Gmail + passkey) so losing one doesn't lock them out?

2. 2FA / MFA Support:
   - Does Account Kit support two-factor authentication (2FA) or multi-factor authentication (MFA)?
   - Can users enable additional security layers (e.g., SMS, authenticator app, passkey) on top of social login?

3. Account Recovery Flow:
   - If a user loses their social account, can they recover their wallet using:
     - A recovery email they set up separately?
     - A passkey they added as a backup?
     - A seed phrase / recovery phrase (if Account Kit provides one)?
   - What's the recommended recovery best practice for production apps using Account Kit?

4. Multi-owner / Guardian Setup for Recovery:
   - You mentioned multi-owner support in MAv2. Can we set up a recovery guardian (our backend or a trusted third party) that can help users recover access if they lose their primary authentication method?
   - How would this work in practice?

---

## Summary

We need:
1. Admin-controlled allowlist/blacklist (backend-controlled, not user-initiated) to restrict which wallets can call our contracts
2. Account recovery options and 2FA/MFA support so users don't permanently lose access if they lose their social login account

Could you please clarify these points? If there are docs or examples for admin-controlled allowlists and account recovery flows, that would be very helpful.

Thank you,
[Your Name]
[Your Company]
[Your Contact Information]
