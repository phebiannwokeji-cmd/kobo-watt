# Task 5 — Known Defects & Production Risk Analysis

Under assessment rules (Section 8, page 2 and automatic fail conditions, page 4), each task requires naming real defects in the code by file and line number, explaining what they are, and calculating their cost in production.

---

## Defect 1: Unpaginated Scheduled Purge Loading All Expired Accounts into Memory

- **File:** `src/cleanup-job.js`
- **Lines:** 24–30
- **Code:**
  ```javascript
  const expiredAccounts = await prisma.account.findMany({
    where: {
      accountStatus: "PENDING_DELETION",
      deletionGraceUntil: { lte: startTime },
    },
    select: { id: true, email: true },
  });
  ```

### Failure Mechanism:
The scheduled cleanup job queries all eligible accounts awaiting purge in a single unbounded `findMany` call without batching (`take` / `skip` or cursor pagination). 

### Production Cost:
If Kobo Watt grows to scale and executes a purge following a marketing churn event where thousands of accounts expire on the same day, this query loads thousands of database objects into memory simultaneously. In a production Node.js container with standard memory limits (e.g. 512MB RAM), this will trigger an Out-of-Memory (`ERR_WORKER_OUT_OF_MEMORY`) crash. The job would fail halfway, logging a start line with no finish line, leaving remaining accounts unpurged and violating statutory deletion deadlines under NDPA.

---

## Defect 2: Session Middleware Does Not Implement Sliding Idle Expiration in Database

- **File:** `src/middleware.js`
- **Lines:** 38–43
- **Code:**
  ```javascript
  // Check absolute expiration
  if (session.expiresAt <= now) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    clearSessionCookie(res);
    return res.status(401).json({ error: "Session has expired. Please sign in again." });
  }
  ```

### Failure Mechanism:
The application defines an idle timeout requirement (`IDLE_TIMEOUT_MS = 30 * 60 * 1000`), but the auth middleware only validates the static `expiresAt` timestamp set at initial login. It does not update a `lastActivityAt` column in the database on subsequent user interactions to enforce a sliding 30-minute inactivity cutoff.

### Production Cost:
If an authorized employee or customer signs into Kobo Watt on a workstation in a commercial business and walks away after 5 minutes, the session remains fully valid for the entire 24-hour absolute lifespan rather than terminating after 30 minutes of inactivity. Any unauthorized person walking up to the unattended computer can view customer metering records and issue unauthorized requests.

---

## Defect 3: Local Cookie Retained When Network Fails During Logout

- **File:** `public/app.js`
- **Lines:** 225–234
- **Code:**
  ```javascript
  async function handleLogout() {
    clearAlert();
    try {
      const res = await fetch("/api/sessions/logout", { method: "POST" });
      if (!res.ok) { ... return; }
      ...
    } catch (err) {
      showAlert("Network failure during logout. Session could not be verified deleted on server. You remain logged in.", "error");
    }
  }
  ```

### Failure Mechanism:
To avoid the false-logout vulnerability (where UI fakes logout while server session remains active), the client halts logout on network failure. However, on shared computers (e.g. cybercafés in Lagos), if the user's connection drops and they close the browser tab, the `HttpOnly` cookie remains valid in the browser cache until expiration.

### Production Cost:
The next person who opens the browser on that shared terminal can reconnect once the network restores and immediately access the previous user's account without logging in.

---

## Defect 4: Webhook Reconciliation Has No Durable Queue or Retry State

- **File:** `server.js`
- **Lines:** 725–748 (webhook handler), calling `reconcileFlutterwaveTransaction` at lines 175–286
- **Code:**
  ```javascript
  app.post("/api/payments/flutterwave/webhook", async (req, res) => {
    if (!hasValidFlutterwaveWebhookSignature(req.get("verif-hash"))) {
      return res.status(401).end();
    }
    // ...
    try {
      await reconcileFlutterwaveTransaction({
        paymentReference,
        transactionId: String(transactionId),
        source: "WEBHOOK",
      });
      return res.status(200).end();
    } catch {
      // A non-200 lets Flutterwave retry according to its webhook policy.
      return res.status(500).end();
    }
  });
  ```

### Failure Mechanism:
Provider verification runs synchronously inside the HTTP webhook request. If Flutterwave's verification endpoint is slow or unavailable, the handler returns 500 and relies entirely on Flutterwave's retry policy. There is no durable local queue, no persisted "received but unverified" work item, and no bounded retry/backoff state owned by Kobo Watt. A process restart, a retry-policy exhaustion, or a provider outage longer than the retry window leaves the local journey permanently `PENDING` even though the customer may have paid.

### Production Cost:
A customer can be charged while Kobo Watt never creates the `payments` row or credits the account. Support then has to reconcile by hand from provider statements. Under a burst of retries, synchronous 12-second verification timeouts also consume request capacity. The correct mitigation is to persist the signed event first, acknowledge quickly, and process it through an idempotent background worker with exponential backoff and an alert for journeys stuck in `PENDING`.

