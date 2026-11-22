# Task 5 — Sessions, Compliance & Defence

## 1. What This Is
Kobo Watt is a prepaid solar energy metering and account management platform for residential and commercial customers in Lagos, Nigeria, ensuring authenticated access to power balances, tamper-evident payment audit trails, and compliance-driven account lifecycle handling.

---

## 2. Status
- **Schema & Database:** Isolated SQLite schema is implemented. The payment-log redesign migration (`20261121000000_replace_payment_attempts_with_payment_logs`) has been applied, the Prisma Client regenerated, and the resulting schema verified against the database. Migration output is captured in [`evidence/19-payment-log-migration.txt`](evidence/19-payment-log-migration.txt).
- **Payment-Log Journey:** Application-side flow verified. [`tools/test-payment-journey.mjs`](tools/test-payment-journey.mjs) exercises the real Express routes and Prisma writes against a controlled in-process Flutterwave Test Mode stub: checkout initiation, provider verification, ledger creation, callback/webhook deduplication, amount-mismatch rejection, provider-outage handling, and the authentication boundary. Output is in [`evidence/20-payment-log-journey.txt`](evidence/20-payment-log-journey.txt). A real Flutterwave redirect and webhook run remains unverified locally because no `FLW_*` credentials or public HTTPS tunnel are configured.
- **Session Authentication:** Complete. Cryptographically random 256-bit session tokens hashed with SHA-256 before storage in database, transmitted via HTTP-only, SameSite cookies.
- **Hard Verification Gating:** Complete. Unverified accounts cannot sign in (403 refused).
- **Soft-Gating Comparison:** Complete. An explicit `GATING_MODE=soft` comparison build issues a session before verification and shows an unverified banner. Hard gating remains the default, and soft mode is forced off when `NODE_ENV=production`. A real browser sequence is captured in [`evidence/03-soft-gating-flow.png`](evidence/03-soft-gating-flow.png) and the individual frames plus assertion log sit beside it.
- **Password Reset Revocation:** Complete. Atomic transaction updates password and drops all active sessions.
- **Account Deletion & Grace Period:** Complete. 30-day soft-deletion grace period with automated, idempotent purge script retaining immutable tax ledger records.
- **Role-Based Authorization:** Complete. Role-guarded admin endpoints (`requireRole('ADMIN')`) refusing non-admin users with 403 Forbidden.
- **Front-End State Management:** Complete. Centralized reactive store carrying identifiers across views in browser memory without backend overhead.
- **Handbook:** Complete. [`docs/handbook.md`](docs/handbook.md) covers the seven required topic areas. Each section defines the concept, explains the failure it prevents, tells a Kobo Watt scenario, shows the mechanism, names where it breaks, and records a real personal mistake. The seven mistakes are indexed at the end with verification pointers.
- **Evidence Collection & Viva Defences:** In progress. The owner interview (`docs/interview-with-owner.md`) and the published piece (live URL plus `evidence/17-published-article-screenshot.png`) are not yet delivered. Both require the learner's real conversation and publication, so neither is invented in this repository.

---

## 3. The Stack, with Reasons
- **Runtime:** Node.js (v24 ES Modules) — Native cryptographic primitives (`node:crypto`) and high-performance asynchronous I/O.
- **Web Framework:** Express 5.x — Mature, predictable HTTP middleware ecosystem without framework magic.
- **ORM & Database:** Prisma 7 with SQLite (`@prisma/adapter-better-sqlite3`) — Local, embedded zero-infrastructure database providing type-safe relational integrity without external service dependencies.
- **Password Hashing:** Bcrypt (cost factor 12) — Adaptive, CPU-hard hashing algorithm that forces attacker brute-force timelines to scale astronomically compared to SHA-256.
- **Validation:** Zod — Strict schema validation at the network boundary parsing and discarding malicious input properties before business logic executes.
- **Cookie Parsing:** cookie-parser — Standardized HTTP request cookie decoding.

---

## 4. Getting Started
To run Task 5 from a fresh clone:

1. Navigate to the task directory:
   ```powershell
   cd task-05-sessions-compliance-defence
   ```
2. Install dependencies:
   ```powershell
   npm.cmd install
   ```
3. Generate the Prisma Client:
   ```powershell
   npm.cmd run db:generate
   ```
4. Run database migrations:
   ```powershell
   npm.cmd run db:migrate
   ```
5. Start the application server:
   ```powershell
   npm.cmd start
   ```
6. Open your browser and navigate to:
   ```text
   http://127.0.0.1:3003
   ```
7. To run the 30-day deletion cleanup job:
   ```powershell
   npm.cmd run purge:expired
   ```
8. To verify the payment-log journey against the controlled provider stub:
   ```powershell
   node --use-system-ca tools/test-payment-journey.mjs
   ```
   This makes no real Flutterwave request and deletes its disposable fixture rows afterwards.
9. To recapture the soft-gating comparison evidence:
   ```powershell
   node --use-system-ca --env-file-if-exists=.env tools/capture-soft-gating-flow.mjs
   ```
   The script starts an isolated soft-mode server on port 3011, drives a real registration through Edge, captures all four steps, writes the assertion log, and deletes the `.test` fixture account.

---

## 5. Environment Variables
- `HOST`: The network interface address to bind (defaults to `127.0.0.1`).
- `PORT`: The TCP port for the HTTP server listener (defaults to `3003`).
- `NODE_ENV`: Set to `production` to activate the `Secure` flag on session cookies over HTTPS. Production also forces hard gating regardless of `GATING_MODE`.
- `GATING_MODE`: `hard` by default. Set `soft` only for the comparison evidence run; the server refuses soft gating when `NODE_ENV=production`.
- `SMTP_HOST`: Hostname of the outbound SMTP relay.
- `SMTP_PORT`: Port for SMTP connection (e.g. 465 for SMTPS).
- `SMTP_SECURE`: Boolean flag indicating TLS connection at socket start (`true` for port 465).
- `SMTP_USER`: Authentication username / account address for the SMTP relay.
- `SMTP_PASS`: Application-specific authentication credential.
- `SMTP_FROM`: Sender address display name and email.
- `SMTP_CONNECT_HOST`: Optional IP override for direct TCP socket routing (local workaround).
- `SMTP_TLS_SERVERNAME`: Server Name Indication (SNI) hostname for TLS certificate validation.
- `FLW_MODE`: Must be `test`; the application rejects any other mode.
- `FLW_SECRET_KEY`: Flutterwave **Test Mode** secret key, kept only in the ignored `.env` file.
- `FLW_WEBHOOK_SECRET_HASH`: Random Test Mode webhook secret hash, kept only in `.env`.
- `FLW_TEST_REDIRECT_URL`: Public HTTPS callback URL ending in `/api/payments/flutterwave/callback`.

---

## 6. What This Deliberately Does Not Do
- **Does not implement stateless JWTs:** Stateless tokens cannot be instantly revoked upon password reset or account deletion without maintaining a stateful server-side denylist. Kobo Watt prioritizes compliance control over statelessness.
- **Does not immediately wipe accounts on deletion request:** An immediate database drop destroys audit logs and violates CAMA/FIRS financial accounting laws. Kobo Watt enforces a 30-day grace period followed by pseudonymisation.
- **Does not use a third-party frontend framework:** The interface uses vanilla JavaScript with an in-memory state store, avoiding unnecessary bundle bloat and build complexity for a focused single-page application.
- **External cloud dependencies:** Core account storage, session handling, and token hashing run locally in this assessment. Verification and password-reset email delivery uses Gmail SMTP in the local test configuration. The local direct-IP SMTP workaround is temporary and documented in `docs/smtp-workaround.md`. Production requires a stable hostname-resolving environment rather than a pinned Gmail IP.
- **Does not enable live payment collection:** The Flutterwave integration is Test Mode only. It records a verified payment journey but does not issue a meter token or service entitlement. See `docs/flutterwave-test-mode.md`.
- **Does not implement the production backup policy:** The 60-minute WAL sync, 24-hour full snapshot, 35-day rotation, and encrypted off-site storage described in [`docs/retention-matrix.md`](docs/retention-matrix.md) are production requirements, not a running system in this assessment. No backup or restore drill has been performed.

---

## 7. Known Defects
1. **Unpaginated scheduled purge query** in [`src/cleanup-job.js`](file:///c:/Users/LENOVO%20PC/Documents/kobo-watt/task-05-sessions-compliance-defence/src/cleanup-job.js#L24-L30): Loads all expired accounts into memory simultaneously without cursor pagination, risking heap exhaustion at high volumes.
2. **Missing sliding idle timeout update** in [`src/middleware.js`](file:///c:/Users/LENOVO%20PC/Documents/kobo-watt/task-05-sessions-compliance-defence/src/middleware.js#L38-L43): Sessions are checked against absolute expiration rather than actively sliding an inactivity timestamp on intermediate requests.
3. **Local session cookie retained on network failure during logout** in [`public/app.js`](file:///c:/Users/LENOVO%20PC/Documents/kobo-watt/task-05-sessions-compliance-defence/public/app.js#L373-L393): If connectivity drops while logging out, the browser UI refuses to fake a logout, leaving the local cookie intact until connection restores or browser restarts.
4. **No durable queue for webhook reconciliation** in [`server.js`](file:///c:/Users/LENOVO%20PC/Documents/kobo-watt/task-05-sessions-compliance-defence/server.js#L768-L792): Provider verification runs synchronously inside the webhook request and relies on Flutterwave retries. An extended outage, retry exhaustion, or process restart can leave a paid journey at `PENDING` with no local retry state. See [`docs/defects.md`](docs/defects.md).

---

## 8. Documentation Index

- [`docs/handbook.md`](docs/handbook.md) — seven-section engineering handbook, including seven real mistakes with verification pointers.
- [`docs/sessions.md`](docs/sessions.md) — session hijacking, token storage, logout, and damage limitation. The idle-timeout claim is corrected to match `src/middleware.js`.
- [`docs/gating.md`](docs/gating.md) — hard versus soft email verification, the choice shipped, the condition that would reverse it, and the captured comparison flow.
- [`docs/retention-matrix.md`](docs/retention-matrix.md) — per-column retention, the erasure-versus-tax conflict, anonymisation, and the backup policy (explicitly marked not implemented).
- [`privacy.md`](privacy.md) — customer-facing privacy notice.
- [`privacy-draft-with-broken-promise.md`](privacy-draft-with-broken-promise.md) — the earlier draft and the promise the system could not keep.
- [`docs/state-management.md`](docs/state-management.md) — the client store, why no third-party library was used, and when one would be justified.
- [`docs/what-i-do-not-know.md`](docs/what-i-do-not-know.md) — eight unresolved mechanisms, each with what it is and how I would learn it.
- [`docs/defects.md`](docs/defects.md) — four production defects with file and line references and cost.
- [`docs/interview-answers.md`](docs/interview-answers.md) — all twenty-two viva answers.
- [`docs/flutterwave-test-mode.md`](docs/flutterwave-test-mode.md) — Test Mode design, the payment-log migration, and the stub-based journey verification.
- [`docs/schema.md`](docs/schema.md), [`docs/password-reset-security.md`](docs/password-reset-security.md), [`docs/resend-and-code-security.md`](docs/resend-and-code-security.md), and [`docs/smtp-workaround.md`](docs/smtp-workaround.md) — supporting design and security notes.

---

## 9. Outstanding Deliverables and Honest Gaps

The following items are required by the Task 5 brief but are not yet delivered. They are listed here rather than hidden or invented.

1. **Primary research:** `docs/interview-with-owner.md` is missing. It requires one real conversation with a named business owner, including at least one answer that contradicts the design. It cannot be generated from the repository.
2. **Published piece:** no live public URL is linked from this README, and `evidence/17-published-article-screenshot.png` is missing. The article must tell one decision as a story, show the prompts as evidence, and include at least one thing that went wrong.
3. **Real Flutterwave end-to-end run:** the application-side journey is verified against a controlled stub (`evidence/20-payment-log-journey.txt`). A real Test Mode checkout, browser redirect, and webhook delivery remain unverified because no `FLW_*` credentials or public HTTPS tunnel are configured.
4. **Optional walkthrough:** `evidence/18-walkthrough.mp4` has not been recorded. It is bonus marks only, not a required deliverable.
5. **Commit spread:** the Task 5 commits (`ebbb2fb`, `8632c19`, `165f340`, and the soft-gating comparison commits) were all made on 2026-11-22, so the general brief's requirement for commits spread across at least three different days is not yet met. The owner interview and published piece require separate days of real work; those commits should be made when the work is actually done, not back-dated to manufacture a history.
