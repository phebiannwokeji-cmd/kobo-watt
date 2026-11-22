# Password Reset Security & Token Handling Architecture

## 1. Token Generation & Entropy
- **Entropy Standard:** Reset tokens are generated using `crypto.randomBytes(32)` (256 bits of cryptographically secure random entropy), hex-encoded to a 64-character string.
- **In-Memory Lifetime:** The raw token exists in application memory only long enough to construct and dispatch the reset email. It is never logged, printed, or exposed in error traces.

## 2. Hash-Only Database Storage
- **Cryptographic Storage:** The SQLite database stores only the SHA-256 digest (`tokenHash = sha256(rawToken)`) in the `password_reset_tokens` table.
- **Database Breach Defense:** If the database file is compromised or inspected, an attacker obtains only one-way cryptographic hashes from which raw tokens cannot be reversed.

## 3. Expiry, One-Time Use & Race Safety
- **15-Minute Expiry:** Tokens carry an `expires_at` timestamp set to `now + 15 minutes`.
- **Pre-Emptive Invalidation:** Requesting a new reset token automatically marks any earlier unused tokens for that account as used (`usedAt: now`).
- **Race-Safe Atomic Claim:** To prevent concurrent replay or double-spending, `POST /api/password-resets/confirm` claims the token within a Prisma transaction using a conditional update:
  `WHERE token_hash = ? AND account_id = ? AND used_at IS NULL AND expires_at > now`.
  The transaction continues only if exactly one row was updated (`count === 1`). If the token was already claimed, expired, or invalid, the transaction aborts and returns generic HTTP 400.

## 4. Immediate Session Revocation & Scheduled Purge
- **Atomic Termination:** Inside the exact same database transaction that updates `account.password_hash` and marks the token `used_at`, all active sessions are deleted:
  `tx.session.deleteMany({ where: { accountId: account.id } })`.
- **Cross-Device Logout:** Every active cookie-bound session across all browsers and devices is revoked immediately upon password change. The current client's session cookie is also cleared.
- **Scheduled Purge Removal:** Any remaining `PasswordResetToken` rows associated with an expired account are permanently deleted during the scheduled deletion purge job inside the same transaction that anonymizes account details and transitions the account status to `PURGED`.

## 5. Anti-Enumeration & Delivery Failure State
- **Uniform Outward Response:** `POST /api/password-resets` returns HTTP 202 with an identical message for every syntactically valid email:
  `"If an eligible account can receive a reset email, follow the instructions in your inbox. If no email arrives, try again later."`
- **Zero Account Discovery:** Non-existent, unverified, banned, and eligible accounts receive the identical HTTP 202 status and body.
- **Undelivered Token Invalidation:** If SMTP delivery fails, the application catches the error, logs a safe redacted message (`[MAIL_ERROR] Password reset delivery failed (reason=smtp_delivery_failed, recipient=...)`), immediately invalidates the newly generated token (`usedAt = now`), and returns the same HTTP 202 response. The customer is not falsely informed that an email was sent, an attacker cannot probe account existence via HTTP 502, and no undelivered token remains usable.

## 6. Local SMTP Direct-IP Workaround Limitation
- **Environment Context:** Local Node.js / Nodemailer lookups for `smtp.gmail.com` may encounter `EDNS` DNS failures.
- **Workaround:** When enabled, `SMTP_CONNECT_HOST` connects directly to a verified Google IP on port 465, while `SMTP_TLS_SERVERNAME` preserves full TLS certificate validation (`rejectUnauthorized: false` is never used).
- **Limitation:** Google SMTP IP addresses are dynamic and change without notice. This configuration is strictly a local development workaround; production deployments must rely on standard DNS resolution with `SMTP_HOST=smtp.gmail.com`.
