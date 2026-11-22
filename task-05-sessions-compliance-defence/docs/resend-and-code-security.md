# Verification Resend Recovery & Code Storage Security

## 1. Problem Context & Recovery Architecture

### The Post-Registration Delivery Failure Problem
In the initial registration flow (`POST /api/accounts`), account creation and initial verification-code generation are committed inside a database transaction to ensure transactional consistency. The mailer (`sendVerificationEmail`) is subsequently invoked. If SMTP delivery fails (e.g., transient network partition, DNS glitch, or SMTP provider downtime):
1. The server returns `502 Bad Gateway`.
2. The `Account` row already exists with `accountStatus = 'PENDING_VERIFICATION'` and `isVerified = false`.
3. If the user attempts to re-register with the same email, the server returns `409 Conflict` because the email unique index is already populated.
4. If the user attempts to sign in, hard gating blocks access with `403 Forbidden` (`"Verify your email before signing in."`).
5. A similar lockout occurs if the customer does not enter their verification code within the 7-minute expiration window (`VERIFICATION_CODE_TTL_MS = 7 * 60 * 1000`).

Without an authenticated session, the user cannot access dashboard settings, creating a permanent account lockout unless an unauthenticated recovery path exists.

---

## 2. Recovery Endpoint: `POST /api/email-verifications/resend`

To resolve this lockout safely, Task 5 implements `POST /api/email-verifications/resend`.

### Anti-Enumeration Design
To prevent attackers from using the resend endpoint to discover registered user accounts (account enumeration), the endpoint responds with an identical **HTTP 202 Accepted** status and identical generic payload for every syntactically valid email address, regardless of whether the account:
- Does not exist in the database;
- Is already verified (`isVerified: true`, `accountStatus: 'ACTIVE'`);
- Is suspended or banned (`isBanned: true`);
- Is scheduled for deletion (`accountStatus: 'PENDING_DELETION'`);
- Is an eligible, pending-verification account; or
- Is a pending-verification account whose SMTP delivery subsequently fails.

**Generic Response Body (all of the above cases):**
```json
{
  "message": "If that address needs verification, a new code is on its way."
}
```

This wording deliberately does not promise that an email was delivered, so it remains truthful during an SMTP outage without revealing account state.

### Invalidation & Code Replacement
When the submitted email belongs to an active account pending verification:
1. All prior unused verification codes for the account are invalidated (`usedAt: new Date()`).
2. A single fresh, cryptographically random 6-digit code is created with a 7-minute TTL.
3. Delivery is attempted using `sendVerificationEmail`.

### Failure Handling & Anti-Enumeration
If mail delivery fails during a resend attempt:
- The endpoint still responds with **HTTP 202 Accepted** and the exact same generic body used for unknown, verified, banned, and deleted addresses (`"If that address needs verification, a new code is on its way."`). It does not return a status or message that distinguishes delivery failure from any other case.
- The failure is logged internally with a fixed reason and a redacted recipient description (for example `r***t@example.com`). The log does not include SMTP details, account state, raw verification codes, or credentials.
- The account remains `PENDING_VERIFICATION`; delivery failure does not change account state.
- The undelivered code remains unusable by the customer because it was never delivered. A later successful resend invalidates it and creates a new code. The customer is never stranded.

---

## 3. Rate Limiting Policy

### Two Independent Limits
Two separate limits both apply to `POST /api/email-verifications/resend`, and a request must pass both:
- **IP limit:** maximum 3 requests per client IP per 15-minute window (identifier `email-verification-resend-per-ip`).
- **Email limit:** maximum 3 requests per normalized email address per 15-minute window (key `email-verification-resend:<normalizedEmail>`).

These are independent counters. An attacker changing the email on every request is still stopped by the IP limit, and an attacker rotating IPs is still stopped by the email limit. A single composite `IP:email` key would enforce neither rule.

- **Header Standard:** Draft-8 rate-limit headers (`RateLimit`, `RateLimit-Policy`, plus `Retry-After` on rejection).
- **Response on Breach:** `429 Too Many Requests` with the generic message `{"error": "Too many verification email requests. Try again after the 15-minute window."}`. The rejection does not reveal whether the submitted address exists.

This ensures that automated scripts cannot abuse Gmail SMTP quotas or flood a victim's inbox, while giving legitimate users enough retries to overcome transient errors.

---

## 4. Verification Code Storage Format Inspection & Architectural Limitation

### Inspection Findings
- **Prisma Schema (`prisma/schema.prisma`):**
  ```prisma
  model VerificationCode {
    id           Int       @id @default(autoincrement())
    accountId    Int       @map("account_id")
    code         String
    expiresAt    DateTime  @map("expires_at")
    usedAt       DateTime? @map("used_at")
    attemptCount Int       @default(0) @map("attempt_count")
    createdAt    DateTime  @default(now()) @map("created_at")
    ...
  }
  ```
- **Application Logic (`server.js`):**
  - Generation: `String(randomInt(0, 1_000_000)).padStart(6, "0")` produces a raw 6-digit string.
  - Storage: Saved directly as plaintext in the `code` column of the SQLite `verification_codes` table.
  - Verification: Checked via direct plaintext string comparison (`challenge.code !== code`).

### Logging Behaviour
Real verification codes are **not printed in normal application logs**.
- The mailer logs only a message ID and a redacted recipient description.
- The resend delivery-failure path logs only a fixed failure reason and a redacted recipient description; it never logs SMTP details, account state, raw codes, or credentials.
- The automated resend test stores fixture code values internally for assertions, but replaces them in its output with neutral text such as `old test code redacted` and `new test code redacted`. It does not print raw fixture codes.
- A handler-level integration check in the same runner creates a temporary pending account in the ignored local database, replaces the mailer module with a test-only no-send stub, and calls the real resend handler. The first stub call throws: the response must still be the generic 202, the account must remain `PENDING_VERIFICATION`, and the old code must be invalidated. A second stub call succeeds and must leave exactly one fresh unused code. The stub records only call counts, never addresses or codes. The production mailer is not modified.

### Recorded Limitation
**Real verification codes are currently stored as plaintext in SQLite.** The `code` column holds the raw six-digit value for both initial registration codes and replacement resend codes; no hash or encryption is applied at rest.
- While session tokens are securely hashed using SHA-256 (`session_token_hash`) and passwords with bcrypt (cost factor 12), the short-lived 6-digit verification code is not hashed or encrypted at rest in the database.
- **Risk Assessment:** A party with read access to the SQLite database file during an active 7-minute verification window could inspect the unexpired code and verify an account without receiving the email.
- **Recommended Future Hardening:** In a subsequent architectural revision, verification codes should be stored as one-way cryptographic hashes (e.g. `HMAC-SHA-256(code, secret)` or `argon2/bcrypt`), with verification performed by comparing the hash of the user-submitted code against the stored hash.
