# Session Architecture, Threat Model & Damage Limitation

## 1. What Session Hijacking Is

Session hijacking occurs when an attacker obtains a legitimate user's active session token and presents it to the server in subsequent requests. Because HTTP is stateless and relies on session credentials (typically transmitted via cookies or bearer headers) to identify the caller, the application cannot distinguish between the real account holder and the attacker who holds the token.

In the physical world, this is equivalent to stealing an employee’s RFID security badge: anyone tapping the badge at the door enters with the badge holder's identity and privileges, and the access log records that the legitimate badge holder entered.

---

## 2. How a Stolen Identifier is Used

An attacker who acquires a raw session token injects it into their own browser or automated HTTP client (e.g. setting `Cookie: kw_session=<stolen_token>`). 

Once set, the attacker can:
- Impersonate the customer on every authenticated endpoint.
- Query solar meter balances, consumption histories, and service addresses.
- Request account deletion or initiate fraudulent purchases.
- Bypass password checks unless re-authentication (sudo mode) is explicitly enforced for sensitive actions.

Because the token is already authenticated, the attacker never needs to know the victim's email or password.

---

## 3. What Logging Out Does to a Session

A properly built logout flow destroys the session in two separate locations:
1. **Server-Side Destruction:** The server deletes the session record from the `sessions` table (or marks it permanently revoked). Once deleted, any subsequent request bearing that token fails the database hash lookup and receives `401 Unauthorized`.
2. **Client-Side Cookie Clearance:** The server issues an expired cookie header (`Set-Cookie: kw_session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax`), instructing the client browser to drop the stored credential from disk and memory.

If an application only removes the cookie from the browser without deleting the server record, the token remains live on the server. If an eavesdropper or malicious extension copied the token prior to logout, they can continue using it until absolute expiry. Kobo Watt enforces server-side database row deletion on every logout.

---

## 4. What Kobo Watt Does to Limit Damage if a Token is Stolen

Kobo Watt employs multiple defense-in-depth controls to mitigate the likelihood and impact of token theft:

1. **Hashed Session Tokens in the Database:**
   The raw 256-bit token issued to the browser is never written to disk in plaintext. The database stores only `SHA-256(raw_token)`. If the database is compromised via an SQL injection or backup leak, the attacker obtains only un-invertible hashes that cannot be used to forge session cookies.

2. **Strict Cookie Hardening:**
   - `HttpOnly`: Prevents JavaScript execution (XSS) from reading the token via `document.cookie`.
   - `SameSite=Lax`: Restricts cookie transmission on cross-site requests, mitigating Cross-Site Request Forgery (CSRF).
   - `Secure` (in production): Ensures the cookie is only transmitted over TLS/HTTPS, preventing plaintext network eavesdropping on open Wi-Fi.

3. **Absolute Expiration, With a Declared But Unenforced Idle Timeout:**
   Sessions have an absolute maximum lifespan of 24 hours (`SESSION_LIFETIME_MS` in `src/auth.js`). The code also declares a 30-minute idle timeout (`IDLE_TIMEOUT_MS`), but `src/middleware.js` only compares `session.expiresAt` with the current time. It never updates a last-activity timestamp, so inactivity alone does not end a session. This is recorded as Defect 2 in [`defects.md`](defects.md). A stolen token is therefore bounded by the 24-hour absolute expiry, not by 30 minutes of inactivity.

4. **Session Invalidation on Password Reset:**
   Resetting an account password executes an atomic transaction that deletes *all* active sessions for that account across all devices. If an account holder suspects compromise and changes their password, any attacker holding an existing token is immediately severed.

5. **Client IP and User-Agent Audit Trails:**
   Each session record logs the issuing IP address and user-agent string, enabling detection of anomalous concurrent requests from disparate geographic locations.

