# Task 5 — Interview Defence & Technical Answers

All twenty-two questions answered under 200 words each, cross-checked against actual repository implementations and verified benchmark values.

---

## On Sessions

### 1. What should a secure browser session look like? Name every property and what each one prevents.
A secure browser session should be an opaque, high-entropy cryptographic token issued over HTTPS and stored inside an HTTP-only cookie. 
Its essential properties are:
- `HttpOnly`: Prevents client-side JavaScript execution from reading or exfiltrating the token via Cross-Site Scripting (XSS).
- `Secure`: Ensures the browser transmits the cookie exclusively across encrypted TLS/HTTPS connections, preventing cleartext wire-sniffing on public or untrusted networks.
- `SameSite=Lax` (or `Strict`): Restricts cross-site request inclusion, blocking Cross-Site Request Forgery (CSRF) exploits.
- `Path=/`: Binds the cookie to the application scope.
- `Max-Age / Expires`: Enforces absolute session expiration (e.g. 24 hours), bounding the attacker's window if stolen.
- `Server-side hash storage`: Storing only `SHA-256(token)` in the database prevents offline impersonation if the database leaks.

---

### 2. What is session fixation, and what prevents it?
Session fixation occurs when an attacker forces a known session identifier onto a victim's browser (e.g. via URL parameter or cookie injection before login). When the victim subsequently authenticates, the server elevates the privileges of that existing session rather than issuing a new one. The attacker then uses the pre-set identifier to access the victim's authenticated account.

It is prevented by strictly invalidating any existing pre-authentication session and issuing a brand-new, cryptographically random session token immediately upon successful login. In Kobo Watt, `generateSessionToken()` generates a fresh 256-bit token on every sign-in.

---

### 3. Are tokens better than server-side sessions? Answer for your own application, not in general.
No. For Kobo Watt, server-side stateful sessions stored in SQLite are significantly better than stateless JWTs. Kobo Watt manages electricity meter access, payment records, and compliance-driven 30-day deletion grace periods. 

When a user initiates account deletion, resets their password, or is suspended by compliance, we must immediately and reliably revoke all active access tokens. Stateless JWTs cannot be revoked instantly without maintaining a centralized revocation denylist, which re-introduces statefulness while keeping JWT complexity. Stateful sessions with database-backed token hashes give Kobo Watt complete, instant revocation control.

---

### 4. How would you implement log out of all devices?
In Kobo Watt, each session record links foreign-key `accountId` to the `accounts` table. 

To implement "Log out of all devices":
1. The server executes: `prisma.session.deleteMany({ where: { accountId: userId } })`.
2. This atomic database query deletes every active session token hash associated with that account across all laptops, phones, and tablets.
3. The server clears the session cookie on the current calling client with `res.clearCookie("kw_session")`.
4. Any subsequent HTTP request from any device fails database lookup and receives `401 Unauthorized`.

---

### 5. How do you invalidate existing sessions on a password change?
A password change represents an explicit boundary of trust—often triggered when a user suspects account compromise. In Kobo Watt, password updates are wrapped in an atomic database transaction:
```javascript
await prisma.$transaction([
  prisma.account.update({ where: { id: accountId }, data: { passwordHash: newHash } }),
  prisma.session.deleteMany({ where: { accountId } }),
]);
```
Deleting all active session rows immediately renders every previously issued token dead. The user must sign in anew with their updated password.

---

### 6. What do the HttpOnly, Secure and SameSite cookie flags protect against, and what does each one fail to protect against?
- `HttpOnly`: Protects against token theft via XSS DOM access (`document.cookie`). Fails to protect against Cross-Site Request Forgery (CSRF) or direct malware executing in the browser process.
- `Secure`: Protects against unencrypted transmission and network sniffing on plain HTTP. Fails to protect against attacks once the packet reaches the browser or server endpoints.
- `SameSite`: Protects against CSRF attacks by withholding cookies on cross-origin requests. Fails to protect against Same-Site attacks (e.g. vulnerabilities on subdomains) or XSS on the same origin.

---

### 7. What is the difference between a 401 and a 403, and how should the interface treat them differently?
- `401 Unauthorized`: Means *unauthenticated*—the server does not know who you are because the session token is missing, invalid, or expired. The UI must redirect the user to the login form, preserving the intended destination URL.
- `403 Forbidden`: Means *unauthorized*—the server knows who you are, but you do not possess permission for this specific resource (e.g. an ordinary customer accessing `/api/admin/audit-summary` or an unverified user under hard gating). The UI should not redirect to login; it must display an access denied message explaining why the action was refused.

---

### 8. Why must logout be handled on the server rather than the front end, and what exactly stays alive if it is not?
If logout is handled solely on the frontend (e.g. clearing local UI state or deleting the cookie client-side), the server-side session token record remains valid in the database until its expiration timestamp. 

If an attacker, proxy logger, or malicious browser extension intercepted or copied that token prior to logout, they can continue using it to query private endpoints. Server-side logout ensures the database row is deleted, destroying the authorization source of truth permanently.

---

### 9. What is the difference between authentication and authorisation, and which one does a protected route need?
- *Authentication* verifies identity: "Who are you?" (e.g. verifying email and password, validating a session token).
- *Authorisation* verifies permissions: "What are you permitted to do?" (e.g. checking whether an authenticated user holds the `ADMIN` role).

A protected route requires **both**: it must first authenticate the caller to establish identity, then evaluate authorisation rules before granting access to the endpoint.

---

## On Compliance

### 10. A user asks you to delete their account. Walk me through what happens, from the request to the data being gone.
1. Customer enters their password to confirm deletion on the dashboard.
2. Server verifies password, sets `accountStatus = 'PENDING_DELETION'`, records `scheduledForDeletionAt = now()` and `deletionGraceUntil = now() + 30 days`.
3. All active sessions are purged immediately, locking the user out.
4. During the 30-day grace period, the record remains in an inactive hold.
5. On day 31, the scheduled cleanup job executes an atomic transaction:
   - Deletes verification codes and session remnants.
   - Irreversibly scrubs personal fields (`fullName`, `phone`, `serviceAddress`, `email`).
   - Retains anonymized financial transaction rows in `payments`.

---

### 11. Which data would you refuse to delete on a deletion request, and on what basis?
Kobo Watt strictly refuses to delete rows in the `payments` and `payment_logs` tables. 

**Basis:** Under the Nigerian Companies and Allied Matters Act (CAMA 2020) and Federal Inland Revenue Service (FIRS) regulations, commercial entities must retain financial records and books of account for a minimum of 6 to 7 years. NDPA Section 34(2) and GDPR Article 17(3)(b) explicitly exempt data processing necessary for compliance with legal obligations from the right to erasure. Personal identity is anonymised, but ledger rows are never dropped.

---

### 12. What happens to your backups when a user is deleted?
Personal data purged from the live database is not immediately overwritten inside existing immutable backup archives. 

Instead, Kobo Watt enforces a **35-day backup rotation lifecycle**:
1. Encrypted snapshots and WAL logs expire and are purged by storage lifecycle rules after 35 days.
2. Because the live database purges data after the 30-day grace period, all copies of the deleted customer's data age out of backups within 35 days.
3. In a disaster recovery restore, the startup cleanup job detects expired grace periods and re-purges any restored records automatically.

---

### 13. What is the difference between anonymising and deleting, and when is anonymising sufficient?
- *Deleting* physically drops the database row.
- *Anonymising* permanently removes all identifying information (names, emails, phone numbers, addresses) and replaces them with random synthetic tokens while preserving the numeric foreign key and non-identifiable numerical metrics.

Anonymising is legally sufficient under NDPA and GDPR when the retained data can no longer be linked to an identifiable living person, allowing businesses to retain balanced accounting books and statistical metrics without violating privacy.

---

## On the Role

### 14. Why do you want to work as a forward deployed engineer specifically, rather than as a software engineer?
A software engineer often builds against static internal specifications behind organizational layers. A forward-deployed engineer operates directly at the intersection of business reality, customer constraints, and technical architecture. In environments like Nigeria, software must withstand unstable cellular connections, local compliance (NDPA/CAMA), and real customer behavior. I want to build systems that work under operational friction and be accountable for the deployment end to end.

---

### 15. A customer says they want to use AI to improve their operations. How do you respond?
I respond by asking what specific operational bottleneck or metric they are trying to improve, rather than jumping to model selection. AI is an optimization tool, not a strategy. We map out their existing data quality, operational workflows, and baseline error rates. If a deterministic script, database index, or form validation solves the issue in three days, we do that first. If an LLM or RAG pipeline is genuinely needed, we define measurable accuracy benchmarks before writing code.

---

### 16. What is the difference between a RAG system and a fine-tuned model for an enterprise deployment?
- *RAG (Retrieval-Augmented Generation)* injects authoritative external documentation into the model's context window at inference time. It is dynamic, updates instantly when documents change, cites sources, and enforces document-level access control.
- *Fine-tuning* updates model weights to adapt tone, output syntax, or specialized vocabulary. It cannot reliably memorize fast-changing factual knowledge, is prone to hallucination, and cannot easily enforce permissions. 

For enterprise compliance and technical manuals, RAG is the correct choice.

---

### 17. How do you evaluate whether an AI agent is working correctly in production?
You evaluate agents using deterministic evaluation harnesses against real-world trajectories:
1. Tool-call precision: Did the agent call the correct API tool with validated schema arguments?
2. Guardrail adherence: Did it respect permission boundaries and refuse prohibited actions?
3. Task completion rate: Did the final database or application state match the verified success criteria?
4. Latency and token consumption metrics.
Subjective inspection of text output is insufficient; agent validation requires machine-verifiable assertions.

---

## On State Management

### 18. How do you decide between local component state, context, and an external state manager?
- *Local component state:* For UI state confined to a single component (e.g. password visibility toggle, active dropdown).
- *Context / Props:* For sharing configuration across a subtree without frequent mutations (e.g. theme tokens, localization strings).
- *External state manager:* For high-frequency, complex cross-tree state mutations where multiple independent components read and write shared data without parent-child hierarchy (e.g. real-time IoT feeds, cart totals). 

Default to the simplest local state until proven inadequate.

---

### 19. How do you handle server state, as distinct from client state?
- *Client state* is ephemeral UI data owned entirely by the browser (e.g. active tab, draft input, uncommitted modal state).
- *Server state* is remote, asynchronous, shared across clients, and can be modified by third parties (e.g. account balances, verified statuses).

Server state should never be treated as static client variables; it requires caching, background revalidation, optimistic mutation handling, and deduping, with the server remaining the ultimate source of truth.

---

## On Own Work & Cross-Task Consistency

### 20. Cite three specific numbers from your own tasks one to four: one from your type scale, one timing figure from your hashing comparison, and one from your rate limit configuration. Explain what each number means and why you chose it.
1. **Type Scale:** Display Large letter spacing of **−3.5%** (at 64px size, 96px line height). Chosen to tighten large headers, improving visual compactness and scannability on web viewports.
2. **Hashing Comparison:** Bcrypt cost 12 required **231.649 ms** per hash (4.317 guesses/sec on local machine), compared to SHA-256 taking **0.00151089 ms** (661,861 guesses/sec). The 232 ms delay costs legitimate users nothing perceptible on login while handicapping brute-force attackers by a factor of 153,320.
3. **Rate Limit Configuration:** Login limiter window of **15 minutes** with a threshold of **20 attempts per IP** (`login-per-ip`). Chosen to thwart automated credential-stuffing dictionaries without locking out shared office IP connections.

---

### 21. Across all five tasks, name the decision you are least confident about. Say what you would need to find out to settle it, and what you would do if the answer went against you.
I am least confident about relying on an IP-based rate limiter in an emerging market like Lagos. Mobile internet users frequently share dynamic IP gateways across cell towers (CGNAT). A strict 20-request threshold per IP could penalize innocent neighbors sharing the same telecom subnet. 

To settle this, I would need production telemetry measuring IP collision rates across MTN and Airtel subscribers. If collisions are high, I would switch to a composite key combining IP subnet, user-agent fingerprint, and normalized email hash.

---

### 22. Wrong-answer analysis. A candidate says: "For GDPR compliance we added a delete account button that removes the user's row from the database immediately, so we are fully compliant with the right to be forgotten. We also keep backups for a year in case anyone needs their data restored." Two sentences, several problems. Identify each, say which is a legal exposure rather than a technical one, and say what the correct design is.
**Problems Identified:**
1. *Immediate wipe is illegal and disastrous:* Dropping the account row deletes financial transaction references, violating statutory tax audit retention (CAMA/FIRS/HMRC). This is a legal exposure.
2. *Keeping backups for a year contradicts immediate erasure:* If an individual's personal data sits in restorable backups for 12 months, the company has not complied with the right to be forgotten. This is a severe legal exposure.
3. *Restoring deleted users:* Restoring a "forgotten" user from backup re-activates data they requested destroyed.

**Correct Design:** Enforce a soft-deletion grace period (30 days), purge personal identity into irreversibly pseudonymised tokens, retain immutable financial ledgers for statutory audit periods, and enforce automated backup rotation (e.g. 35 days).

