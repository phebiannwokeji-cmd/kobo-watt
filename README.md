# Kobo Watt — Five-Task Submission

This submission uses one repository with five top-level task folders. Each task folder holds its own runnable implementation (where applicable), `README.md`, `docs/`, and `evidence/`.

## 1. What this is

Kobo Watt is a fictional solar metering, access, and customer account application for Ikeja, Lagos—designed around customers such as Adaobi, a salon owner on a mid-range Android phone—whose core job is to verify identity, manage sessions securely, and let users check recorded access and payment status without losing financial audit records.

## 2. Status

**Completed**

- **Task 1 ([`task-01-design-system/`](task-01-design-system/README.md)):** Design tokens exported from Figma JSON and converted deterministically into CSS custom properties and typography classes (`120` primitives, `50` light and `50` dark colour roles, `15` typography styles, `3` shadows), static account-summary prototype, contrast checks, broken-reference branch experiment, docs, and evidence (`01`–`12`). Merged on `main`.
- **Task 2 ([`task-02-repository-and-scaffold/`](task-02-repository-and-scaffold/README.md)):** Loopback Express scaffold, Task 1 token integration, breakage/recovery drills, SQLite enquiry persistence and read-only failure proof, independent README test (`docs/readme-test.md`), hand-drawn working tree (`evidence/14-working-tree-drawing.jpg`), responsive typography (`clamp()`), docs, and PR #1 merged into `main`.
- **Task 3 ([`task-03-client-validation/`](task-03-client-validation/README.md)):** Single-page authentication form (`/auth`), field justifications, four client-side validation categories, `<input type="text">` numeric drill, accessibility audit with Windows Narrator transcripts (`docs/accessibility-audit.md`), direct-request bypass proof (`evidence/16-direct-request-command-and-response.txt`), commit-hash revert (`ef7f409` reverting `41d9728`), docs, and PR #2 merged into `main`.
- **Task 4 ([`task-04-server-security/`](task-04-server-security/README.md)):** Prisma 7 + SQLite schema and deliberate forward-only migrations (including 3-step backfill and drift recovery), Zod request validation, email normalization and outer-whitespace password trimming, `bcrypt` cost-12 hashing with local benchmark timing (`231.649 ms` vs SHA-256 `0.001511 ms`), per-IP rate limiting (and local IP-change bypass), Have I Been Pwned k-anonymity breach check, cryptographic 6-digit email verification with background SMTP delivery, docs, and PR #3 merged into `main`.
- **Task 5 ([`task-05-sessions-compliance-defence/`](task-05-sessions-compliance-defence/README.md)) — Application, Compliance, Docs, Owner Interview & Published Article:** Server-side `SHA-256`-hashed 256-bit `HttpOnly`/`SameSite=Lax` sessions, hard email-verification gating (plus captured `GATING_MODE=soft` comparison flow), race-safe SHA-256 password-reset tokens wiping all sessions, role-guarded admin routes (`requireRole("ADMIN")`), 30-day soft deletion with idempotent purge job (`src/cleanup-job.js`), `payment_logs` schema migration and stub-verified Flutterwave Test Mode journey, privacy notice and removed-promise record, retention matrix, 7-section handbook (`docs/handbook.md`), self-audit (`docs/what-i-do-not-know.md`), 22 viva answers (`docs/interview-answers.md`), primary research interview with Adekunle Opeyemi of Higher Ground Solar Inc. (`docs/interview-with-owner.md`), and the published article [*Why a Logout Button Can Lie*](https://www.linkedin.com/pulse/why-logout-button-can-lie-phebian-nwokeji-rw1pe) (`evidence/17-published-article-screenshot.png`).

**In progress / Remaining**

- **Task 5 Git commit, merge & remote push:** Current Task 5 work sits on local branch `task-05/sessions-compliance-defence` (with uncommitted `docs/interview-with-owner.md`, `evidence/17-published-article-screenshot.png`, and final documentation/test-script updates) and has not yet been merged into `main` or pushed to GitHub.
- **External integrations:** Task 5 payment verification is proven locally against an in-process Flutterwave Test Mode stub (`evidence/20-payment-log-journey.txt`); no live `FLW_*` keys or public HTTPS webhook tunnel are configured.

## 3. The stack, with reasons

- **Figma Variables exported as JSON:** Keeps design decisions inspectable and machine-convertible rather than reading values from screenshots.
- **Python 3 (standard library only):** Powers deterministic token conversion, contrast checking, and raw-colour searches in Task 1 with zero dependency or build overhead.
- **Static HTML, CSS custom properties, and vanilla JavaScript:** Keeps the design-system prototype and Task 3/5 SPAs transparent, lightweight for low-end mobile devices, and free of framework build pipelines.
- **Self-hosted Source Sans Pro WOFF2 (`latin` + `latin-ext`):** Bundles weight 600 (including the Naira sign `₦`, U+20A6) directly in the repository without depending on CDN availability.
- **Node.js (>=22) and Express 5.3.0:** Provides a predictable loopback HTTP server and explicit route/middleware pipeline across Tasks 2–5.
- **`better-sqlite3` 13.0.3 (Tasks 2–3) and Prisma 7.10.1 + `@prisma/adapter-better-sqlite3` (Tasks 4–5):** Gives embedded local SQLite persistence with explicit `db:init` or forward-only Prisma migrations, avoiding external database setup while enforcing relational constraints.
- **`bcrypt` 6.0.0:** Adaptive cost-12 password hashing with per-hash salts; deliberately slow against offline brute-force cracking compared to SHA-256.
- **`zod` 4.6.7:** Strict boundary schema parsing in Tasks 4–5 before normalization, hashing, or database queries run.
- **`express-rate-limit` 8.7.3:** Enforces endpoint request quotas before validation in Tasks 4–5 (in-memory for single-process assessment runs).
- **`nodemailer` 10.3.1:** Outbound SMTP verification and password-reset delivery in Tasks 4–5 using explicit TLS rather than disabling certificate verification.
- **`puppeteer-core` / headless Chromium or Edge (dev/tools only):** Automates repeatable browser evidence capture and viewport overflow measurements without adding runtime overhead.

## 4. Getting started

### Prerequisites
- **Node.js >= 22** (`node -v`; verified on `v24.19.0`)
- **Python 3** (`python --version`, or `py --version` on Windows)
- **Git**

Repository URL: <https://github.com/phebiannwokeji-cmd/kobo-watt>

```bash
git clone https://github.com/phebiannwokeji-cmd/kobo-watt.git kobo-watt
cd kobo-watt
```

*(Note: Task 5 work currently resides on branch `task-05/sessions-compliance-defence` until merged into `main`.)*

### Task 1 (Design system tokens & static prototype)
```bash
cd task-01-design-system
python tools/verify-tokens.py
python -m http.server 4173 --bind 127.0.0.1
```
Open <http://127.0.0.1:4173/prototype/>.

### Task 2 (Express scaffold & enquiry demonstration)
```powershell
cd task-02-repository-and-scaffold
npm.cmd ci --ignore-scripts
npm.cmd run db:init
npm.cmd start
```
*(Use `npm` instead of `npm.cmd` on macOS/Linux. `--ignore-scripts` uses `better-sqlite3`'s prebuilt binary when C++ build tools are absent.)* Open <http://127.0.0.1:3000/>.

### Task 3 (Single-page auth & client-side validation)
```powershell
cd task-03-client-validation
npm.cmd install --ignore-scripts
npm.cmd run db:init
npm.cmd start
```
Open <http://127.0.0.1:3001/auth?form=signup>.

### Task 4 (Server-side validation, hashing & verification)
```powershell
cd task-04-server-security
npm.cmd install --ignore-scripts
npm.cmd run db:generate
npm.cmd run db:migrate
npm.cmd start
```
Copy `.env.example` to `.env` and supply local SMTP settings before testing email delivery. Server listens on <http://127.0.0.1:3002/>.

### Task 5 (Sessions, compliance, deletion & payment-log verification)
```powershell
cd task-05-sessions-compliance-defence
npm.cmd install
npm.cmd run db:generate
npm.cmd run db:migrate
npm.cmd start
```
Copy `.env.example` to `.env` for local SMTP/Test Mode variables. Open <http://127.0.0.1:3003/>.
- Run the scheduled 30-day purge job: `npm.cmd run purge:expired`
- Run the non-sending automated checks:
  - `node --use-system-ca --env-file-if-exists=.env tools/test-password-reset-security.mjs`
  - `node --use-system-ca --env-file-if-exists=.env tools/test-resend-recovery.mjs`
  - `node --use-system-ca --env-file-if-exists=.env tools/test-purge-safeguards.mjs`
  - `node --use-system-ca tools/test-payment-journey.mjs`

## 5. Environment variables

No real secret values are stored in the repository; keep credentials only in ignored local `.env` files.

- **Task 1:** `CHROME_PATH` (optional path to Chrome/Edge for screenshot capture).
- **Task 2:** `PORT` (default `3000`), `DATABASE_PATH` (default `data/enquiries.db`), `DB_READONLY` (`1` to reject writes), `NODE_USE_SYSTEM_CA` (`1` for OS certificate trust).
- **Task 3:** `PORT` (default `3001`).
- **Task 4:** `HOST` (default `127.0.0.1`), `PORT` (default `3002`), `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `EMAIL_DELIVERY_MODE` (`background` default or `inline` for timing tests).
- **Task 5:** `HOST` (default `127.0.0.1`), `PORT` (default `3003`), `NODE_ENV` (enables `Secure` cookie flag and forces hard gating when `production`), `GATING_MODE` (`hard` default; `soft` only for comparison capture), `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_CONNECT_HOST`, `SMTP_TLS_SERVERNAME`, `FLW_MODE` (must be `test`), `FLW_SECRET_KEY`, `FLW_WEBHOOK_SECRET_HASH`, `FLW_TEST_REDIRECT_URL`, plus manual evidence runner variables (`KW_TEST_EMAIL`, `KW_TEST_PASSWORD`, `KW_TEST_LOGOUT_EMAIL`, `KW_TEST_LOGOUT_PASSWORD`, `KW_TEST_USER_A_EMAIL`, `KW_TEST_USER_A_PASSWORD`, `KW_TEST_USER_B_EMAIL`, `KW_TEST_USER_B_PASSWORD`).

## 6. What this deliberately does not do

- **No live hardware metering or electricity control:** Power-access indicators and meter entitlements are simulated; primary research in [`task-05-sessions-compliance-defence/docs/interview-with-owner.md`](task-05-sessions-compliance-defence/docs/interview-with-owner.md) also established that real deployment would require agent cash-receipt reconciliation, per-customer agreed plans and device serial numbers, an auditable mistake-correction workflow, verified backups, and direct human support before ever trusting automated power switching.
- **No live payment settlement:** Flutterwave integration in Task 5 is Test Mode only and does not move real funds.
- **No stateless JWT authentication:** Task 5 uses database-backed session hashes so password resets, bans, and deletion requests revoke access immediately.
- **No immediate row deletion on user erasure requests:** Task 5 enforces a 30-day grace period followed by identity pseudonymisation while retaining `payments` and `payment_logs` for statutory tax/audit compliance (CAMA/FIRS).
- **No implemented backup/restore pipeline:** The 60-minute WAL sync, 24-hour snapshot, and 35-day backup rotation in [`task-05-sessions-compliance-defence/docs/retention-matrix.md`](task-05-sessions-compliance-defence/docs/retention-matrix.md) are documented production requirements, not running infrastructure.
- **No production rate-limit store or durable background queue:** Tasks 4–5 use in-memory `express-rate-limit` counters and in-process async email sending for single-node local execution.

## 7. Known defects

Every task retains and documents real defects rather than omitting them:

- **Task 1 ([`task-01-design-system/docs/defects.md`](task-01-design-system/docs/defects.md)):** Preserved broken-reference experiment on tagged commit `d820faa523f498cd32b74a4c2d190adfa655d129` (not an ancestor of `main`); contrast checks cover 56 listed pairs rather than whole-screen WCAG coverage, and readability/3-second load targets were not user-tested.
- **Task 2 ([`task-02-repository-and-scaffold/docs/defects.md`](task-02-repository-and-scaffold/docs/defects.md)):** `POST /api/enquiries` has no rate limiting (`task-02-repository-and-scaffold/server.js`, lines `87–90`) or idempotency key (`lines 104–105`), opens SQLite synchronously at module load (`lines 8–9`), and executes synchronous writes on the Node event loop.
- **Task 3 ([`task-03-client-validation/docs/defects.md`](task-03-client-validation/docs/defects.md)):** Intentionally stores plaintext passwords (`task-03-client-validation/server.js`, lines `76–82`), omits server-side constraint validation (`lines 69–72`), has no endpoint rate limiting, and blocks mononymous users via the two-token full-name rule in `public/assets/auth.js`.
- **Task 4 ([`task-04-server-security/docs/defects.md`](task-04-server-security/docs/defects.md)):** Verification codes are stored in plaintext in `verification_codes.code` (`task-04-server-security/server.js`, lines `72–105`), `EMAIL_DELIVERY_MODE=inline` catches mail delivery failures and still returns HTTP 201, and the background email sender uses a non-durable in-process queue.
- **Task 5 ([`task-05-sessions-compliance-defence/docs/defects.md`](task-05-sessions-compliance-defence/docs/defects.md)):**
  1. Unpaginated scheduled purge query loads all expired accounts into memory at once (`task-05-sessions-compliance-defence/src/cleanup-job.js`, lines `28–34`).
  2. Declared 30-minute idle timeout (`IDLE_TIMEOUT_MS`) is not enforced in middleware; only 24-hour `expiresAt` is checked (`task-05-sessions-compliance-defence/src/middleware.js`, lines `38–43`).
  3. On network failure during logout, the client refuses to fake logout, leaving the `HttpOnly` cookie in the browser until expiry or restart (`task-05-sessions-compliance-defence/public/app.js`, lines `373–393`).
  4. Webhook reconciliation runs synchronously inside the HTTP handler without a durable local retry queue (`task-05-sessions-compliance-defence/server.js`, lines `768–792` and `215–326`).
