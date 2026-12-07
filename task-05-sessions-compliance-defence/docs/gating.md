# Authentication Gating: Hard Gating vs Soft Gating

## 1. What Was Shipped and Why

For Kobo Watt, I shipped **Hard Email-Verification Gating**.

Under hard gating, when a customer submits the registration form:
1. The account is created with `account_status = 'PENDING_VERIFICATION'` and `is_verified = false`.
2. A cryptographic 6-digit verification code is generated and dispatched to the email address.
3. The user is **not** logged in automatically. Any immediate sign-in attempt returns `403 Forbidden` (`"Verify your email before signing in."`).
4. The user must navigate to the verification view, enter the code, and achieve `account_status = 'ACTIVE'` before an authenticated session can be issued.

### Why This Fits Kobo Watt
Kobo Watt is an energy infrastructure and utility billing platform in Lagos, Nigeria. Accounts control physical electricity meters, inverter leases, and real monetary top-ups (transacting in Naira and Kobo). 

Allowing an unverified user to log in immediately creates severe operational risks:
- **Typo-Squatting & Account Hijacking:** A user who misspells their email (e.g. `gmial.com`) would initiate token purchases and tie their physical meter number to an address they do not own. If the real owner later registers, they are locked out.
- **Financial Chargebacks:** If an unverified user makes payments and later abandons the account or disputes the charge, Kobo Watt has no verified communication channel to deliver invoices, receipts, or legal notices.
- **Bot/Spam Accounts:** Unverified accounts pollute meter allocation tables and degrade database performance.

---

## 2. What Soft Gating Costs in Completed Registrations

In soft gating, a newly registered user is granted an active session immediately, with a banner prompting them to verify their email later.

- **Drop-off Analysis:** Hard gating introduces substantial friction. In consumer internet products, requiring immediate email verification typically causes a **20% to 35% drop-off** in completed signups. Users on mobile devices on congested cellular networks may experience delayed verification emails, switch away from the browser, get distracted, and never return.
- **Growth Penalty:** For growth-focused consumer apps (social networks, media, low-stakes tools), soft gating maximizes initial activation and user momentum. The penalty of hard gating is measured directly in lost customer acquisition.

---

## 3. The Specific Regulatory or Trust Condition That Would Make Me Switch

I would only switch Kobo Watt to soft gating if **SMS/WhatsApp One-Time Passwords (OTPs)** or **Hardware NFC Meter Pairing** became the primary authentication factor at registration.

Specifically:
1. If Nigerian customer onboarding shifted to instant mobile phone verification via verified telecom SIM registration (NIN-linked mobile numbers), phone ownership would be proven synchronously in seconds.
2. In that architecture, the email address becomes a secondary channel for monthly PDF invoices rather than the identity anchor. Soft-gating the email would then be safe because account ownership, meter pairing, and customer identity are already locked by the primary mobile credential.

Until a secondary verified channel exists, hard email verification remains the only defensible barrier protecting physical meter control and financial audit trails.

---

## 4. The Comparison Flow I Actually Built

I did not want the unchosen option to exist only as prose. I added a branch-scoped soft-gating mode so the trade-off could be inspected and captured without changing the shipped posture.

- **Default:** `GATING_MODE` is unset or `hard`, which preserves the shipped registration and login behaviour.
- **Comparison:** `GATING_MODE=soft` creates the account in `PENDING_VERIFICATION`, sends the same six-digit code, then issues an authenticated session immediately. The dashboard shows an "Email not verified" banner with a link to the verification form. Verification still updates the account to `ACTIVE` and removes the banner.
- **Production guard:** the server forces `hard` whenever `NODE_ENV=production`, even if `GATING_MODE=soft` is present. Soft gating is not a deployable configuration.
- **Config surface:** `GET /api/config` exposes only the active mode so the registration copy can match the behaviour.

### Evidence

[`evidence/03-soft-gating-flow.png`](../evidence/03-soft-gating-flow.png) is a four-panel contact sheet from a real browser run:

1. Registration page with the soft-gating notice.
2. Dashboard immediately after registration, with an active session while the database row is still `PENDING_VERIFICATION`.
3. Verification form reached from the banner and prefilled with the registration email.
4. Dashboard after the real six-digit code was accepted, with the banner gone.

The individual frames and the assertion log are in `evidence/03-soft-gating-flow-01-register.png` through `-04-verified-dashboard.png` and `evidence/03-soft-gating-flow.txt`. The capture script is [`tools/capture-soft-gating-flow.mjs`](../tools/capture-soft-gating-flow.mjs); it starts an isolated server on port 3011, uses a reserved `.test` address, asserts the database state, and deletes the fixture account afterwards.

This evidence does not change the decision. It shows exactly what the product would gain (an immediate session) and what it would expose (an unverified account with access to meter and billing surfaces).

