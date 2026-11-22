/**
 * Task 5 — Payment-log journey verification with a controlled Flutterwave stub.
 *
 * What this proves:
 * - An authenticated checkout appends INITIATED and CHECKOUT_LINK_ISSUED events.
 * - The provider request carries the internal reference, NGN amount, HTTPS
 *   redirect URL, and customer identity.
 * - A callback never trusts query-string status. The server calls the provider,
 *   compares tx_ref, amount, currency, and status before creating the ledger row.
 * - A successful verification creates exactly one payments row and one
 *   PROVIDER_VERIFIED event.
 * - Replayed callbacks and signed webhooks are deduplicated.
 * - Amount mismatches and failed provider statuses leave no payment row.
 * - A provider-verification outage leaves the journey PENDING with an explicit
 *   PROVIDER_VERIFICATION_UNAVAILABLE event.
 * - Unauthenticated checkout and status requests return 401.
 * - Payment logs carry only allow-listed metadata.
 *
 * Safety:
 * - No real Flutterwave request is made. globalThis.fetch is intercepted only
 *   for the https://api.flutterwave.com/v3 origin.
 * - Dummy FLW_* values are set for this process only and are never printed.
 * - The fixture uses the RFC 2606 reserved .test domain.
 * - All fixture rows are deleted in a finally block.
 */

import crypto from "node:crypto";
import bcrypt from "bcrypt";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../generated/prisma/client.ts";

const MOCK_CHECKOUT_URL =
  "https://checkout.flutterwave.com/v3/hosted/pay/task5-local-stub-checkout";
const MOCK_SECRET = "FLWSECK_TEST-task5-local-stub-not-real";
const MOCK_WEBHOOK_HASH = "task5-local-stub-webhook-hash";
const MOCK_REDIRECT_URL =
  "https://kobo-watt-test.example/api/payments/flutterwave/callback";

process.env.NODE_ENV = "test";
process.env.FLW_MODE = "test";
process.env.FLW_SECRET_KEY = MOCK_SECRET;
process.env.FLW_WEBHOOK_SECRET_HASH = MOCK_WEBHOOK_HASH;
process.env.FLW_TEST_REDIRECT_URL = MOCK_REDIRECT_URL;

const realFetch = globalThis.fetch.bind(globalThis);
const providerState = {
  mode: "normal",
  transactions: new Map(),
  requests: [],
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === "string" ? input : input.url;
  if (!url.startsWith("https://api.flutterwave.com/v3/")) {
    return realFetch(input, init);
  }

  const { pathname } = new URL(url);

  if (init.method === "POST" && pathname === "/v3/payments") {
    const body = JSON.parse(String(init.body || "{}"));
    providerState.requests.push({ kind: "checkout", body });
    return jsonResponse({ status: "success", data: { link: MOCK_CHECKOUT_URL } });
  }

  const verifyMatch = pathname.match(/^\/v3\/transactions\/(\d{1,20})\/verify$/);
  if (verifyMatch) {
    const transactionId = verifyMatch[1];
    providerState.requests.push({ kind: "verify", transactionId });
    if (providerState.mode === "unavailable") {
      return jsonResponse({ status: "error", message: "stub unavailable" }, 503);
    }
    const transaction = providerState.transactions.get(transactionId);
    if (!transaction) {
      return jsonResponse({ status: "error", message: "not found" }, 404);
    }
    return jsonResponse({ status: "success", data: transaction });
  }

  return jsonResponse({ status: "error", message: "unexpected stub path" }, 404);
};

const { app } = await import("../server.js");

const adapter = new PrismaBetterSqlite3({
  url: "file:./data/kobo-watt-05.db",
});
const prisma = new PrismaClient({ adapter });

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function redactEmail(email) {
  if (typeof email !== "string" || !email.includes("@")) return "[redacted]";
  const [local, domain] = email.split("@");
  const head = local.length <= 2 ? local.slice(0, 1) : `${local.slice(0, 1)}***${local.slice(-1)}`;
  return `${head}@${domain}`;
}

function cookieFrom(response) {
  const cookies =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [response.headers.get("set-cookie")].filter(Boolean);
  return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function run() {
  console.log("================================================================================");
  console.log("Kobo Watt Task 5 — Payment-Log Journey Verification");
  console.log("Timestamp:", new Date().toISOString());
  console.log("Provider: controlled in-process Flutterwave Test Mode stub");
  console.log("Network: no request leaves this process for api.flutterwave.com");
  console.log("================================================================================\n");

  const listener = await new Promise((resolve, reject) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
    server.on("error", reject);
  });
  const baseUrl = `http://127.0.0.1:${listener.address().port}`;
  const local = (pathname, options = {}) => realFetch(`${baseUrl}${pathname}`, options);

  let account = null;

  try {
    const fixtureId = crypto.randomBytes(6).toString("hex");
    const email = `payment-journey-${fixtureId}@payment-test.test`;
    const password = "TaskFivePaymentJourney2026!";

    // Cost 4 keeps the disposable fixture fast; production login hashes use 12.
    const passwordHash = await bcrypt.hash(password, 4);
    account = await prisma.account.create({
      data: {
        email,
        passwordHash,
        fullName: "Payment Journey Test User",
        phone: "08000000000",
        serviceAddress: "Plot 00 Reserved Test Way, Lagos",
        isVerified: true,
        accountStatus: "ACTIVE",
        role: "CUSTOMER",
        termsAcceptedAt: new Date(),
      },
    });
    console.log(`[Fixture] Account ID ${account.id}; email ${redactEmail(email)}; reserved .test domain.`);

    // -------------------------------------------------------------------------
    // Phase 1: Authenticated checkout and append-only initiation events
    // -------------------------------------------------------------------------
    console.log("\n[Phase 1] Authenticated checkout creation");
    const loginRes = await local("/api/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    assert(loginRes.status === 200, `login expected 200, got ${loginRes.status}`);
    const sessionCookie = cookieFrom(loginRes);
    assert(sessionCookie.startsWith("kw_session="), "session cookie was not issued");
    console.log("  - POST /api/sessions -> 200; HTTP-only session cookie issued (value redacted).");

    async function createCheckout(amountNaira, serviceType) {
      const response = await local("/api/payment-checkouts", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: sessionCookie },
        body: JSON.stringify({ amountNaira, serviceType }),
      });
      return { response, body: await readJson(response) };
    }

    const firstCheckout = await createCheckout(1500, "METER_TOKEN_TOP_UP");
    assert(firstCheckout.response.status === 201, `checkout expected 201, got ${firstCheckout.response.status}`);
    assert(typeof firstCheckout.body?.reference === "string", "checkout reference missing");
    assert(firstCheckout.body.checkoutUrl === MOCK_CHECKOUT_URL, "checkout URL did not come from the provider stub");
    const referenceOne = firstCheckout.body.reference;
    console.log(`  - POST /api/payment-checkouts -> 201; reference fingerprint ${referenceOne.slice(0, 12)}...`);

    const checkoutCall = providerState.requests.filter((entry) => entry.kind === "checkout").at(-1);
    assert(checkoutCall, "provider stub never received a checkout request");
    assert(checkoutCall.body.tx_ref === referenceOne, "provider tx_ref does not match the internal reference");
    assert(checkoutCall.body.amount === 1500, "provider amount is not the requested whole-Naira amount");
    assert(checkoutCall.body.currency === "NGN", "provider currency is not NGN");
    assert(checkoutCall.body.redirect_url === MOCK_REDIRECT_URL, "provider redirect URL mismatch");
    assert(checkoutCall.body.customer?.email === email, "provider customer email mismatch");
    console.log("  - Stub request carried matching tx_ref, amount, NGN currency, HTTPS redirect, and customer identity: PASS");

    const initiationLogs = await prisma.paymentLog.findMany({
      where: { paymentReference: referenceOne },
      orderBy: { id: "asc" },
    });
    const initiationEvents = initiationLogs.map((log) => log.eventType);
    assert(initiationEvents.includes("INITIATED"), "INITIATED event missing");
    assert(initiationEvents.includes("CHECKOUT_LINK_ISSUED"), "CHECKOUT_LINK_ISSUED event missing");
    assert(initiationLogs.every((log) => log.amountKobo === 150000), "logged amount is not 150000 Kobo");
    assert(initiationLogs.every((log) => log.currency === "NGN"), "logged currency is not NGN");
    assert(initiationLogs.every((log) => log.provider === "FLUTTERWAVE"), "logged provider is not FLUTTERWAVE");
    console.log(`  - payment_logs contains ${initiationEvents.join(" -> ")} at 150000 Kobo: PASS`);

    const pendingRes = await local(`/api/payments/${encodeURIComponent(referenceOne)}/status`, {
      headers: { cookie: sessionCookie },
    });
    const pendingBody = await readJson(pendingRes);
    assert(pendingRes.status === 200, `status expected 200, got ${pendingRes.status}`);
    assert(pendingBody?.status === "PENDING", `status expected PENDING, got ${pendingBody?.status}`);
    console.log("  - GET /api/payments/:reference/status -> 200 PENDING: PASS");

    // -------------------------------------------------------------------------
    // Phase 2: Provider verification creates the immutable ledger row
    // -------------------------------------------------------------------------
    console.log("\n[Phase 2] Successful callback verification");
    providerState.transactions.set("700001", {
      id: 700001,
      tx_ref: referenceOne,
      status: "successful",
      amount: 1500,
      currency: "NGN",
    });
    const successCallback = await local(
      `/api/payments/flutterwave/callback?tx_ref=${encodeURIComponent(referenceOne)}&transaction_id=700001`,
      { redirect: "manual" }
    );
    assert(successCallback.status === 303, `callback expected 303, got ${successCallback.status}`);
    assert(
      successCallback.headers.get("location")?.endsWith("/?payment=verified"),
      "callback did not redirect to the verified outcome"
    );

    const ledgerRow = await prisma.payment.findUnique({ where: { reference: referenceOne } });
    assert(ledgerRow, "verified payment row was not created");
    assert(ledgerRow.status === "VERIFIED", "ledger row is not VERIFIED");
    assert(ledgerRow.amountKobo === 150000, "ledger amount is not 150000 Kobo");
    assert(ledgerRow.currency === "NGN", "ledger currency is not NGN");
    console.log("  - Callback -> 303 /?payment=verified; exactly one VERIFIED payments row at 150000 Kobo: PASS");

    const verifiedLogs = await prisma.paymentLog.findMany({
      where: { paymentReference: referenceOne },
      orderBy: { id: "asc" },
    });
    const verifiedEvents = verifiedLogs.map((log) => log.eventType);
    assert(verifiedEvents.includes("CALLBACK_RECEIVED"), "CALLBACK_RECEIVED event missing");
    assert(verifiedEvents.includes("PROVIDER_VERIFIED"), "PROVIDER_VERIFIED event missing");
    console.log(`  - payment_logs journey now includes ${verifiedEvents.join(" -> ")}: PASS`);

    const verifiedRes = await local(`/api/payments/${encodeURIComponent(referenceOne)}/status`, {
      headers: { cookie: sessionCookie },
    });
    const verifiedBody = await readJson(verifiedRes);
    assert(verifiedBody?.status === "VERIFIED", `status expected VERIFIED, got ${verifiedBody?.status}`);
    console.log("  - GET /api/payments/:reference/status -> 200 VERIFIED: PASS");

    // -------------------------------------------------------------------------
    // Phase 3: Replay and webhook deduplication
    // -------------------------------------------------------------------------
    console.log("\n[Phase 3] Callback replay and signed webhook deduplication");
    const replayCallback = await local(
      `/api/payments/flutterwave/callback?tx_ref=${encodeURIComponent(referenceOne)}&transaction_id=700001`,
      { redirect: "manual" }
    );
    assert(replayCallback.status === 303, "replayed callback did not return 303");

    const badWebhook = await local("/api/payments/flutterwave/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "verif-hash": "wrong-hash" },
      body: JSON.stringify({ data: { tx_ref: referenceOne, id: 700001 } }),
    });
    assert(badWebhook.status === 401, `bad webhook expected 401, got ${badWebhook.status}`);

    const goodWebhook = await local("/api/payments/flutterwave/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "verif-hash": MOCK_WEBHOOK_HASH },
      body: JSON.stringify({ data: { tx_ref: referenceOne, id: 700001 } }),
    });
    assert(goodWebhook.status === 200, `signed webhook expected 200, got ${goodWebhook.status}`);

    const dedupeCounts = {
      payments: await prisma.payment.count({ where: { reference: referenceOne } }),
      callbackEvents: await prisma.paymentLog.count({
        where: { paymentReference: referenceOne, eventType: "CALLBACK_RECEIVED" },
      }),
      webhookEvents: await prisma.paymentLog.count({
        where: { paymentReference: referenceOne, eventType: "WEBHOOK_RECEIVED" },
      }),
      verifiedEvents: await prisma.paymentLog.count({
        where: { paymentReference: referenceOne, eventType: "PROVIDER_VERIFIED" },
      }),
    };
    assert(dedupeCounts.payments === 1, "replay created a duplicate payments row");
    assert(dedupeCounts.callbackEvents === 1, "replay created a duplicate CALLBACK_RECEIVED event");
    assert(dedupeCounts.webhookEvents === 1, "webhook created an unexpected event count");
    assert(dedupeCounts.verifiedEvents === 1, "replay or webhook created a duplicate PROVIDER_VERIFIED event");
    console.log("  - Replay callback + signed webhook -> 1 payments row, 1 callback event, 1 webhook event, 1 verified event: PASS");
    console.log("  - Webhook with a wrong verif-hash -> 401 and no write: PASS");

    // -------------------------------------------------------------------------
    // Phase 4: Amount mismatch is rejected
    // -------------------------------------------------------------------------
    console.log("\n[Phase 4] Provider amount mismatch");
    const secondCheckout = await createCheckout(2000, "SOLAR_LEASE");
    assert(secondCheckout.response.status === 201, "second checkout failed");
    const referenceTwo = secondCheckout.body.reference;
    providerState.transactions.set("700002", {
      id: 700002,
      tx_ref: referenceTwo,
      status: "successful",
      amount: 2500,
      currency: "NGN",
    });
    const mismatchCallback = await local(
      `/api/payments/flutterwave/callback?tx_ref=${encodeURIComponent(referenceTwo)}&transaction_id=700002`,
      { redirect: "manual" }
    );
    assert(mismatchCallback.status === 303, "mismatch callback did not return 303");
    assert(
      mismatchCallback.headers.get("location")?.endsWith("/?payment=unconfirmed"),
      "mismatch callback did not redirect to the unconfirmed outcome"
    );
    const mismatchLedger = await prisma.payment.findUnique({ where: { reference: referenceTwo } });
    assert(!mismatchLedger, "amount mismatch created a payments row");
    const mismatchRejected = await prisma.paymentLog.count({
      where: { paymentReference: referenceTwo, eventType: "PROVIDER_VERIFICATION_REJECTED" },
    });
    assert(mismatchRejected === 1, "mismatch did not append exactly one rejection event");
    const mismatchStatusRes = await local(`/api/payments/${encodeURIComponent(referenceTwo)}/status`, {
      headers: { cookie: sessionCookie },
    });
    const mismatchStatus = await readJson(mismatchStatusRes);
    assert(mismatchStatus?.status === "FAILED", `mismatch status expected FAILED, got ${mismatchStatus?.status}`);
    console.log("  - ₦2,000 expected vs ₦2,500 provider amount -> 303 unconfirmed, FAILED status, no ledger row: PASS");

    // -------------------------------------------------------------------------
    // Phase 5: Query-string status is never trusted
    // -------------------------------------------------------------------------
    console.log("\n[Phase 5] Query-string status is ignored");
    const thirdCheckout = await createCheckout(1000, "METER_TOKEN_TOP_UP");
    assert(thirdCheckout.response.status === 201, "third checkout failed");
    const referenceThree = thirdCheckout.body.reference;
    providerState.transactions.set("700003", {
      id: 700003,
      tx_ref: referenceThree,
      status: "failed",
      amount: 1000,
      currency: "NGN",
    });
    const failedProviderCallback = await local(
      `/api/payments/flutterwave/callback?tx_ref=${encodeURIComponent(referenceThree)}&transaction_id=700003&status=successful`,
      { redirect: "manual" }
    );
    assert(failedProviderCallback.status === 303, "failed-provider callback did not return 303");
    assert(
      failedProviderCallback.headers.get("location")?.endsWith("/?payment=unconfirmed"),
      "query-string status was trusted by the callback"
    );
    const failedProviderLedger = await prisma.payment.findUnique({ where: { reference: referenceThree } });
    assert(!failedProviderLedger, "failed provider status created a payments row");
    const failedProviderStatusRes = await local(
      `/api/payments/${encodeURIComponent(referenceThree)}/status`,
      { headers: { cookie: sessionCookie } }
    );
    const failedProviderStatus = await readJson(failedProviderStatusRes);
    assert(
      failedProviderStatus?.status === "FAILED",
      `failed provider status expected FAILED, got ${failedProviderStatus?.status}`
    );
    console.log("  - Provider status=failed with query status=successful -> 303 unconfirmed, FAILED, no ledger row: PASS");

    // -------------------------------------------------------------------------
    // Phase 6: Provider outage stays pending and is visible in the log
    // -------------------------------------------------------------------------
    console.log("\n[Phase 6] Provider verification outage");
    const fourthCheckout = await createCheckout(1000, "METER_TOKEN_TOP_UP");
    assert(fourthCheckout.response.status === 201, "fourth checkout failed");
    const referenceFour = fourthCheckout.body.reference;
    providerState.mode = "unavailable";
    const outageCallback = await local(
      `/api/payments/flutterwave/callback?tx_ref=${encodeURIComponent(referenceFour)}&transaction_id=700004`,
      { redirect: "manual" }
    );
    providerState.mode = "normal";
    assert(outageCallback.status === 303, "outage callback did not return 303");
    assert(
      outageCallback.headers.get("location")?.endsWith("/?payment=unconfirmed"),
      "provider outage did not redirect to the unconfirmed outcome"
    );
    const outageLedger = await prisma.payment.findUnique({ where: { reference: referenceFour } });
    assert(!outageLedger, "provider outage created a payments row");
    const outageEvents = await prisma.paymentLog.count({
      where: {
        paymentReference: referenceFour,
        eventType: "PROVIDER_VERIFICATION_UNAVAILABLE",
      },
    });
    assert(outageEvents === 1, "provider outage did not append exactly one unavailable event");
    const outageStatusRes = await local(`/api/payments/${encodeURIComponent(referenceFour)}/status`, {
      headers: { cookie: sessionCookie },
    });
    const outageStatus = await readJson(outageStatusRes);
    assert(outageStatus?.status === "PENDING", `outage status expected PENDING, got ${outageStatus?.status}`);
    console.log("  - Provider 503 -> 303 unconfirmed, PENDING status, explicit unavailable event, no ledger row: PASS");

    // -------------------------------------------------------------------------
    // Phase 7: Authentication is required
    // -------------------------------------------------------------------------
    console.log("\n[Phase 7] Authentication boundary");
    const unauthenticatedCheckout = await local("/api/payment-checkouts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ amountNaira: 100, serviceType: "METER_TOKEN_TOP_UP" }),
    });
    assert(unauthenticatedCheckout.status === 401, "unauthenticated checkout was not refused");
    const unauthenticatedStatus = await local(
      `/api/payments/${encodeURIComponent(referenceOne)}/status`
    );
    assert(unauthenticatedStatus.status === 401, "unauthenticated status request was not refused");
    console.log("  - POST /api/payment-checkouts without a session -> 401: PASS");
    console.log("  - GET /api/payments/:reference/status without a session -> 401: PASS");

    // -------------------------------------------------------------------------
    // Phase 8: Allow-listed metadata only
    // -------------------------------------------------------------------------
    console.log("\n[Phase 8] Payment-log privacy");
    const allFixtureLogs = await prisma.paymentLog.findMany({ where: { accountId: account.id } });
    const serializedLogs = JSON.stringify(allFixtureLogs);
    assert(!serializedLogs.includes(email), "payment log leaked the full email address");
    assert(!serializedLogs.includes(password), "payment log leaked the password");
    assert(!serializedLogs.includes(sessionCookie), "payment log leaked the session cookie");
    assert(!serializedLogs.includes(MOCK_SECRET), "payment log leaked the provider secret");
    assert(!serializedLogs.includes(MOCK_WEBHOOK_HASH), "payment log leaked the webhook hash");
    assert(!/card|authorization|raw[_ -]?payload/i.test(serializedLogs), "payment log contains prohibited provider payload fields");
    console.log("  - No full email, password, cookie, secret, webhook hash, card data, or raw payload in payment_logs: PASS");

    console.log("\n================================================================================");
    console.log("ALL 8 PAYMENT-JOURNEY PHASES PASSED");
    console.log("================================================================================");
  } finally {
    console.log("\n[Cleanup] Removing disposable payment-journey fixtures...");
    if (account?.id) {
      await prisma.$transaction(async (tx) => {
        await tx.paymentLog.deleteMany({ where: { accountId: account.id } });
        await tx.payment.deleteMany({ where: { accountId: account.id } });
        await tx.session.deleteMany({ where: { accountId: account.id } });
        await tx.verificationCode.deleteMany({ where: { accountId: account.id } });
        await tx.passwordResetToken.deleteMany({ where: { accountId: account.id } });
        await tx.account.delete({ where: { id: account.id } });
      });
      const leftovers = {
        payments: await prisma.payment.count({ where: { accountId: account.id } }),
        paymentLogs: await prisma.paymentLog.count({ where: { accountId: account.id } }),
        sessions: await prisma.session.count({ where: { accountId: account.id } }),
        account: await prisma.account.count({ where: { id: account.id } }),
      };
      assert(
        Object.values(leftovers).every((count) => count === 0),
        `fixture cleanup left rows behind: ${JSON.stringify(leftovers)}`
      );
      console.log(`  - Fixture account ID ${account.id} and associated payment, log, and session rows deleted.`);
    }
    await new Promise((resolve) => listener.close(resolve));
    await prisma.$disconnect();
  }
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("\nFATAL PAYMENT-JOURNEY FAILURE:", error?.message || error);
    process.exit(1);
  });
