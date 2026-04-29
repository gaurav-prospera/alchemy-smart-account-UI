# Email to Alchemy – Call Prep & Use Case Summary

---

## Draft email (copy-paste ready)

**To:** [Alchemy team]  
**Subject:** Call prep – use case & topics we’d like to cover

---

Hi,

Thanks for scheduling the call. As requested, here’s a bit more context on what we’re building with Smart Wallets and what we’d like to discuss.

**Context:** We're building a fintech product where many of our users are Web2 users who sign in with social login (e.g. Gmail/Google). We use Alchemy Smart Wallets so a smart account is created and tied to that social identity—no seed phrase, no MetaMask.

**1. Admin control (allowlist/blacklist)**  
We need admin-side control so that these Web2 users—whose wallet is created via social login—can only interact with our app’s contracts, and not with arbitrary external contracts. So we need allowlisting/blacklisting: only our app’s contract(s) are allowed (or we can block specific wallets). We’re planning to use Gas Manager policy (e.g. senderAllowlist / senderBlocklist via your Admin API) and would like to confirm the right pattern and best practices for this use case on the call.

**2. Recovery when a user loses access to Gmail**  
If a user loses access to their Gmail (or other social account), we understand that recovering the Gmail account itself is with Google, not something we or Alchemy can do. On our side we’ve enabled passkey and MFA so users can add a second sign-in method—if they set that up, they can still access their wallet without Gmail. If they never set up passkey/MFA and lose Gmail, our understanding is they’d need to go through Google’s account recovery; we can’t recover the social account for them. We’d like to confirm this on the call and hear any recommendations for onboarding so users don’t get locked out.

Happy to share more context or a short deck if helpful.

Thanks,  
Vinayak

---

## Longer version (if you need more detail)

**Subject:** Call prep – use case & outstanding topics

Hi [Alchemy contact],

Thanks for scheduling the call. Here’s a short summary of what we’re building and what we’d like to align on:

**Who we are & what we’re building**

We're building a fintech product. A large part of our users are Web2 users who sign in with social login (e.g. Gmail/Google). For them, we use Alchemy Smart Wallets so that a smart account (wallet address) is created and tied to that social identity—no seed phrase, no MetaMask required.

**1. Admin control: restrict which contracts Web2 users can call**

We need admin-side control so that these Web2 users (whose wallet is created via social login) can only interact with our app’s contracts, and not with arbitrary external contracts. We want allowlisting/blacklisting so that only our app’s contract(s) are allowed for gas‑sponsored (or otherwise permitted) interactions, or we can block specific wallets/addresses. We’ve already moved ahead with Gas Manager policy (e.g. senderAllowlist / senderBlocklist via your Admin API) for this. We’d like to confirm the right pattern (e.g. policy design, webhooks if we use them) and any best practices for this use case during the call.

**2. Recovery when a user loses access to Gmail**

We understand that Gmail/Google account recovery itself is handled by Google, not by us or Alchemy. We’ve enabled passkey and MFA (TOTP) so users can add a second way to sign in. If they had already set that up, they can still log in to their wallet without Gmail. If they never set up passkey or MFA and then lose Gmail, our understanding is there is no way for us to recover that Google account—the user would need to go through Google’s account recovery. Once they have Gmail back, they can sign in to our app again. We’d like to confirm this on the call: wallet recovery is (a) users who added passkey/MFA (they can use that to sign in), and (b) users who recover their social account via the provider (e.g. Google). We’re not expecting a separate app-side recovery of the social account itself.

**What we’d like from the call**

1. Allowlist/blacklist: Validate our approach using Gas Manager policies and any webhook/API best practices so Web2 users can only call our app’s contracts / we can enforce blocklists.
2. Recovery: Confirm the above understanding (passkey/MFA = wallet access recovery; social account recovery = with the provider only), and any recommendations for our onboarding so users don’t get locked out.

Happy to add more context or a short deck if that would help.

Thanks,  
Vinayak
