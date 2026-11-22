import { timingSafeEqual } from "node:crypto";

const FLUTTERWAVE_API_BASE = "https://api.flutterwave.com/v3";
const REQUEST_TIMEOUT_MS = 12_000;

export class FlutterwaveConfigurationError extends Error {}
export class FlutterwaveProviderError extends Error {}

/**
 * This assessment deliberately permits Flutterwave Test Mode only. Keeping the
 * mode explicit prevents a local configuration mistake from sending a live
 * payment request.
 */
export function getFlutterwaveTestConfig({ requireRedirectUrl = false } = {}) {
  const mode = process.env.FLW_MODE?.trim().toLowerCase();
  const secretKey = process.env.FLW_SECRET_KEY?.trim();
  const webhookSecretHash = process.env.FLW_WEBHOOK_SECRET_HASH?.trim();
  const redirectUrl = process.env.FLW_TEST_REDIRECT_URL?.trim();

  if (mode !== "test") {
    throw new FlutterwaveConfigurationError("flutterwave_test_mode_required");
  }
  if (!secretKey || !secretKey.startsWith("FLWSECK_TEST-")) {
    throw new FlutterwaveConfigurationError("flutterwave_test_secret_required");
  }
  if (!webhookSecretHash) {
    throw new FlutterwaveConfigurationError("flutterwave_webhook_secret_required");
  }
  if (requireRedirectUrl && (!redirectUrl || !redirectUrl.startsWith("https://"))) {
    throw new FlutterwaveConfigurationError("flutterwave_https_redirect_required");
  }

  return { mode, secretKey, webhookSecretHash, redirectUrl };
}

async function requestFlutterwave(path, options = {}) {
  const { secretKey } = getFlutterwaveTestConfig();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${FLUTTERWAVE_API_BASE}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });

    let body;
    try {
      body = await response.json();
    } catch {
      throw new FlutterwaveProviderError("flutterwave_invalid_response");
    }

    if (!response.ok) {
      throw new FlutterwaveProviderError("flutterwave_request_rejected");
    }

    return body;
  } catch (error) {
    if (error instanceof FlutterwaveProviderError) throw error;
    throw new FlutterwaveProviderError("flutterwave_connection_failed");
  } finally {
    clearTimeout(timeout);
  }
}

export async function createFlutterwaveTestCheckout({
  reference,
  amountNaira,
  customer,
  serviceType,
}) {
  const { redirectUrl } = getFlutterwaveTestConfig({ requireRedirectUrl: true });
  const body = await requestFlutterwave("/payments", {
    method: "POST",
    body: JSON.stringify({
      tx_ref: reference,
      amount: amountNaira,
      currency: "NGN",
      redirect_url: redirectUrl,
      customer: {
        email: customer.email,
        name: customer.fullName,
        phone_number: customer.phone,
      },
      customizations: {
        title: "Kobo Watt Test Payment",
        description: serviceType,
      },
      configuration: {
        session_duration: 10,
        max_retry_attempt: 3,
      },
      meta: {
        kobo_watt_service_type: serviceType,
        kobo_watt_mode: "test",
      },
    }),
  });

  const checkoutUrl = body?.data?.link;
  if (typeof checkoutUrl !== "string" || !checkoutUrl.startsWith("https://")) {
    throw new FlutterwaveProviderError("flutterwave_checkout_link_missing");
  }

  return checkoutUrl;
}

export async function verifyFlutterwaveTestTransaction(transactionId) {
  if (!/^\d{1,20}$/.test(String(transactionId))) {
    throw new FlutterwaveProviderError("flutterwave_transaction_id_invalid");
  }

  const body = await requestFlutterwave(`/transactions/${encodeURIComponent(transactionId)}/verify`, {
    method: "GET",
  });
  if (!body?.data || typeof body.data !== "object") {
    throw new FlutterwaveProviderError("flutterwave_transaction_missing");
  }

  return body.data;
}

/** Flutterwave v3 Standard uses the dashboard secret hash in `verif-hash`. */
export function hasValidFlutterwaveWebhookSignature(signature) {
  try {
    const { webhookSecretHash } = getFlutterwaveTestConfig();
    if (typeof signature !== "string") return false;
    const provided = Buffer.from(signature);
    const expected = Buffer.from(webhookSecretHash);
    return provided.length === expected.length && timingSafeEqual(provided, expected);
  } catch {
    return false;
  }
}
