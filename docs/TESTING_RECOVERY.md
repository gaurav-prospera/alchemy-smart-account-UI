# Testing Recovery Flow (Passkey & MFA)

This guide explains how to test that users can recover their wallet when they lose access to Gmail/social login, using passkey and/or MFA as backup.

---

## Prerequisites

- App running (`npm run dev`)
- A test Google account (or use incognito for a fresh signup)
- An authenticator app (Google Authenticator, Authy, or 1Password) for MFA testing

---

## Recovery Flow Overview

1. **Sign up** with Gmail → creates smart wallet
2. **Add recovery** (passkey and/or MFA) while logged in
3. **Sign out**
4. **Sign in with passkey** (simulating “lost Gmail”) → should land in the **same wallet**

---

## Step-by-Step Testing

### Part A: Sign Up & Add Recovery

1. **Open the app** and click **Login**.
2. **Sign up with Google** (or sign in if you already have an account).
   - If `addPasskeyOnSignup: true` is set in config, the auth modal may prompt you to add a passkey during signup. Accept it if prompted.
3. **Note your wallet address** (User Profile card). You’ll use this to confirm recovery.
   - Example: `0x1234...5678`
4. **Open the “Security & Recovery” card** (left sidebar, below User Profile).
5. **Add passkey** (if not already added):
   - Click **Add passkey**
   - Use Face ID, fingerprint, or device PIN when prompted
6. **Add MFA (optional, for extra testing)**:
   - Click **Set up authenticator app**
   - Scan the QR code with Google Authenticator / Authy
   - Enter the 6-digit code and click **Verify**

---

### Part B: Test Passkey Recovery (Simulate Lost Gmail)

1. **Sign out** (click Logout in the header).
2. **Click Login** to open the auth modal.
3. **Choose “Passkey”** instead of Google.
   - Use the same passkey you created (Face ID / fingerprint / PIN).
4. **Verify** you’re logged in to the **same wallet**:
   - Compare the wallet address in the User Profile card with the one you noted earlier.
   - It should match.

---

### Part C: Test MFA (Second Factor)

MFA (TOTP) is typically used as a second factor **after** primary auth (email, social, or passkey). It is not usually a standalone sign-in method.

- If you sign in with **Gmail** and MFA is enabled, you may be prompted for the 6-digit code.
- If you sign in with **passkey** only, MFA may not be prompted (passkey is already strong auth).

For recovery from lost Gmail, the main path is **passkey**. MFA adds an extra layer when using Gmail.

---

## What’s Configured in Code

| Feature | Location | Description |
|--------|----------|-------------|
| `addPasskeyOnSignup` | `config.ts` | Prompts new users to add passkey during signup |
| Passkey login option | `config.ts` → auth sections | Users can sign in with passkey (backup) |
| Security & Recovery card | `security-recovery-card.tsx` | Add passkey and MFA after login |
| Auth modal | `useAuthModal` from LoginCard | Pre-built Alchemy auth UI with all login options |

---

## Troubleshooting

- **Security & Recovery card not showing**  
  - Ensure you’re logged in.  
  - The card requires `isConnected` and (for MFA) `mfaReady`. If MFA isn’t ready, the passkey section should still show.

- **Passkey option not in login modal**  
  - Check `config.ts` auth sections include `{ type: "passkey" }`.

- **Different wallet after passkey login**  
  - Passkey and Gmail must be linked to the same Alchemy user. If you created a separate account with passkey, it would be a different wallet. Use the same browser/profile and ensure both methods were added to the same account.
