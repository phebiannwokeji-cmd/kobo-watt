# Flutterwave Test Mode Payment Design

## Scope

This integration is deliberately limited to Flutterwave **Test Mode**. `FLW_MODE` must equal `test`; the server rejects any other value. No live key, live payment, or real customer charge belongs in this assessment environment.

## Configuration

The local ignored `.env` file needs these values, obtained from the Flutterwave Test Mode dashboard:

- `FLW_MODE=test`
- `FLW_SECRET_KEY` — a Test Mode secret key only.
- `FLW_WEBHOOK_SECRET_HASH` — the random secret hash configured for the Test Mode webhook.
- `FLW_TEST_REDIRECT_URL` — a public HTTPS URL ending in `/api/payments/flutterwave/callback`.

Never commit any of those values. `127.0.0.1` cannot receive a public Flutterwave redirect or webhook, so local end-to-end testing requires a controlled HTTPS tunnel or a test deployment.

## Payment Log Is the Verification Record

`payment_logs` replaces the former failure-only `payment_attempts` table. It records the payment journey as append-only events such as `INITIATED`, `CHECKOUT_LINK_ISSUED`, `CALLBACK_RECEIVED`, `WEBHOOK_RECEIVED`, `PROVIDER_VERIFIED`, and `PROVIDER_VERIFICATION_REJECTED`.

The browser redirect status is never trusted. Kobo Watt verifies the Flutterwave transaction on the server and compares its status, `tx_ref`, amount, and currency with the internally recorded payment log. Only then does it create the immutable `payments` ledger row with status `VERIFIED`. Duplicate callbacks and webhooks are deduplicated through the provider event identifier.

The log deliberately excludes raw webhook payloads, card data, API keys, and full provider responses. It stores only allow-listed operational data needed for payment reconciliation.

## Migration

The forward migration `20261121000000_replace_payment_attempts_with_payment_logs` retains existing failed attempts as `LEGACY_FAILURE` events. It removes the old unique attempt-reference constraint because one payment reference needs multiple journey events.

The learner runs the migration manually and captures its complete output; no agent runs it automatically. It was applied on 21 November 2026 and the Prisma Client was regenerated afterwards. The migration output is in [`evidence/19-payment-log-migration.txt`](../evidence/19-payment-log-migration.txt). Verification against `data/kobo-watt-05.db` confirmed that `payment_attempts` is gone, `payment_logs` has the columns above, all three migrations are recorded as finished, and the regenerated client can query `payment_logs`.

## Automated Journey Verification

`tools/test-payment-journey.mjs` exercises the real Express routes and Prisma writes against a controlled in-process stub for `https://api.flutterwave.com/v3`. It verifies that:

- an authenticated checkout appends `INITIATED` and `CHECKOUT_LINK_ISSUED` events with the internal reference, amount in Kobo, NGN currency, and allow-listed metadata;
- the outbound provider request carries the matching `tx_ref`, whole-Naira amount, HTTPS redirect URL, and customer identity;
- a successful provider verification creates exactly one `VERIFIED` payments row and one `PROVIDER_VERIFIED` event;
- replayed callbacks and signed webhooks are deduplicated, while a wrong `verif-hash` is refused with 401;
- an amount mismatch, a failed provider status, and a query-string claim of success all leave no payments row;
- a provider outage leaves the journey `PENDING` with an explicit `PROVIDER_VERIFICATION_UNAVAILABLE` event;
- unauthenticated checkout and status requests are refused with 401;
- payment logs contain no email, password, cookie, secret, card data, or raw provider payload.

Run it with:

```powershell
node --use-system-ca tools/test-payment-journey.mjs
```

Output is captured in [`evidence/20-payment-log-journey.txt`](../evidence/20-payment-log-journey.txt). The tool makes no real Flutterwave request, uses dummy `FLW_*` values for its own process, and deletes its disposable `.test` fixture rows in a `finally` block.

This is not a substitute for a real provider run. It does not prove Flutterwave's hosted-checkout rendering, the real browser redirect, real webhook delivery, TLS/network behaviour, or that the configured Test Mode credentials are valid. Those require Test Mode keys and a public HTTPS tunnel or test deployment.

## Operational Limits

This is not yet a production billing system. It does not issue a meter token or service entitlement after a verified payment, has no durable background queue for webhook reconciliation (recorded as Defect 4 in [`docs/defects.md`](defects.md)), and needs a production-grade secure deployment before live activation.
