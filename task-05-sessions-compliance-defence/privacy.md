# Kobo Watt Privacy Notice

Last updated: 9 November 2026.

This privacy notice explains what information Kobo Watt collects, what we keep, what we delete, and how we handle account deletion under the Nigeria Data Protection Act (NDPA 2023).

---

## 1. What Information We Collect

When you create a Kobo Watt account, we collect:
- **Your contact information:** Your full name, mobile telephone number, and email address.
- **Your service location:** Your physical home or business address in Lagos where the solar/meter hardware is installed.
- **Your credentials:** A salted bcrypt hash of your password. We never see or store your plaintext password.
- **Your transactions:** Records of every electricity token purchase or solar lease payment, including the amount in Kobo, payment reference, and timestamp.

---

## 2. The 30-Day Deletion Grace Period

If you decide to leave Kobo Watt and delete your account, we enforce a **30-day grace period**:

1. **Immediate Lockout:** The instant you confirm deletion using your password on your dashboard, your account status changes to `PENDING_DELETION`. All active sessions across all your devices are immediately terminated. You can no longer log in.
2. **The 30-Day Window:** For 30 calendar days, your account record remains in our database in an inactive, locked state. This window exists to protect you against accidental deletion requests, fraudulent account tampering, or pending electricity chargeback disputes.
3. **The Automated Purge:** Once the 30-day countdown expires, an automated scheduled job permanently scrubs your personal data.

---

## 3. What We Purge vs. What We Retain

### What is Purged:
- Your active sessions are revoked immediately when deletion is requested. Any remaining session records are removed during the final scheduled purge.
- Your email verification codes and password-reset tokens.
- Your password hash (overwritten with `DELETED`).
- Your personal identity: your name is replaced with `Deleted Customer`, your phone number is replaced with `0000000000`, your address is replaced with `REDACTED`, and your email is replaced with an un-linkable scrambled pseudonym.

### What is Retained Permanently, and Why:
- **Payment and Ledger Records:** Under Nigerian tax regulations (Federal Inland Revenue Service) and the Companies and Allied Matters Act (CAMA 2020), businesses must retain commercial transaction records for a minimum of six to seven years. We retain payment amounts, payment switch references, and timestamps down to the exact kobo.
- Because your personal details are stripped from your account, retained financial records are linked only to an anonymous numeric account ID. Your privacy is protected while our corporate accounting ledgers remain mathematically balanced.

---

## 4. How to Request Account Deletion

To ensure that only the genuine account owner can delete an account:
1. Sign in to your Kobo Watt account dashboard.
2. Scroll to the **Account Privacy & Deletion** section.
3. Enter your current password and click **Request Account Deletion**.

We **do not** accept deletion requests over phone calls, SMS, WhatsApp, or through field technicians, because those channels cannot verify your cryptographic password and would expose your account to unauthorized deletion by third parties.

