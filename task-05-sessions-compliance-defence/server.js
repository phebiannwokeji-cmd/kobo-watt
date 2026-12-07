import express from "express";
import cookieParser from "cookie-parser";
import bcrypt from "bcrypt";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomInt, randomBytes, createHash } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "./generated/prisma/client.ts";
import { normalizeEmail, trimPassword } from "./src/normalization.js";
import {
  registrationBody,
  loginBody,
  verificationBody,
  verificationResendBody,
  resetBody,
  passwordResetConfirmBody,
  deletionRequestBody,
  paymentCheckoutBody,
  validateBody,
} from "./src/validation.js";
import {
  generateSessionToken,
  hashSessionToken,
  setSessionCookie,
  clearSessionCookie,
  SESSION_COOKIE_NAME,
  SESSION_LIFETIME_MS,
} from "./src/auth.js";
import { createAuthMiddleware, requireRole } from "./src/middleware.js";
import { sendVerificationEmail, sendPasswordResetEmail, redactEmail } from "./src/mailer.js";
import {
  FlutterwaveConfigurationError,
  createFlutterwaveTestCheckout,
  getFlutterwaveTestConfig,
  hasValidFlutterwaveWebhookSignature,
  verifyFlutterwaveTestTransaction,
} from "./src/flutterwave.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT) || 3003;
const BCRYPT_COST = 12;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const VERIFICATION_CODE_TTL_MS = 7 * 60 * 1000;
const PASSWORD_RESET_TOKEN_TTL_MS = 15 * 60 * 1000;
const DELETION_GRACE_PERIOD_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

// Hard gating is the shipped posture and remains the default. Soft gating is a
// comparison-only flow used to capture evidence for the gating decision. It is
// deliberately unavailable when NODE_ENV=production.
const GATING_MODE =
  process.env.NODE_ENV !== "production" && process.env.GATING_MODE === "soft"
    ? "soft"
    : "hard";

const adapter = new PrismaBetterSqlite3({
  url: "file:./data/kobo-watt-05.db",
});
const prisma = new PrismaClient({ adapter });
const requireAuth = createAuthMiddleware(prisma);

console.log(`[AUTH] Gating mode: ${GATING_MODE}`);

async function issueSession(account, req, res) {
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);

  await prisma.session.create({
    data: {
      sessionTokenHash: tokenHash,
      accountId: account.id,
      ipAddress: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "unknown",
      expiresAt,
    },
  });

  await prisma.account.update({
    where: { id: account.id },
    data: { lastLoginAt: now },
  });

  setSessionCookie(res, rawToken);

  return { now, expiresAt };
}

const app = express();
app.set("trust proxy", false);
app.use(express.json({ limit: "16kb" }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/config", (_req, res) => {
  return res.status(200).json({ gatingMode: GATING_MODE });
});

// Rate limiters
function createIpLimiter(identifier, limit, message) {
  return rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MS,
    limit,
    identifier,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: message },
  });
}

const registrationLimiter = createIpLimiter(
  "registration-per-ip",
  10,
  "Too many registration requests from this IP. Try again after the 15-minute window."
);
const loginLimiter = createIpLimiter(
  "login-per-ip",
  20,
  "Too many sign-in attempts from this IP. Try again after the 15-minute window."
);
const resetLimiter = createIpLimiter(
  "password-reset-per-ip",
  5,
  "Too many password reset requests from this IP. Try again after the 15-minute window."
);
const verificationLimiter = createIpLimiter(
  "email-verification-per-ip",
  30,
  "Too many verification attempts from this IP. Try again after the 15-minute window."
);
const paymentCheckoutLimiter = createIpLimiter(
  "flutterwave-test-checkout-per-ip",
  5,
  "Too many test-payment checkout requests from this IP. Try again after the 15-minute window."
);
// Resend requests must pass two independent limits: at most 3 per IP and at
// most 3 per normalized email in the same window. A single composite key would
// only limit each IP+email pair, which does not satisfy either requirement.
const resendLimitMessage = {
  error: "Too many verification email requests. Try again after the 15-minute window.",
};

const verificationResendIpLimiter = rateLimit({
  windowMs: RATE_LIMIT_WINDOW_MS,
  limit: 3,
  identifier: "email-verification-resend-per-ip",
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: resendLimitMessage,
});

const verificationResendEmailLimiter = rateLimit({
  windowMs: RATE_LIMIT_WINDOW_MS,
  limit: 3,
  identifier: "email-verification-resend-per-email",
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => {
    const emailKey = normalizeEmail(req.body?.email) || "<invalid>";
    return `email-verification-resend:${emailKey}`;
  },
  message: resendLimitMessage,
});

function createVerificationCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

function generatePasswordResetToken() {
  return randomBytes(32).toString("hex");
}

function hashPasswordResetToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

const FLUTTERWAVE_PROVIDER = "FLUTTERWAVE";

function createPaymentReference(accountId) {
  return `kwt_${accountId}_${Date.now()}_${randomBytes(12).toString("hex")}`;
}

function isPaymentReference(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{16,128}$/.test(value);
}

function paymentLogMetadata(value) {
  return JSON.stringify(value);
}

async function appendPaymentLog(entry) {
  try {
    return await prisma.paymentLog.create({ data: entry });
  } catch (error) {
    // A repeated provider event is safe to ignore after the first append.
    if (error?.code === "P2002" && entry.providerEventId) return null;
    throw error;
  }
}

function paymentStateFromLogs(logs) {
  if (logs.some((log) => log.eventType === "PROVIDER_VERIFIED" && log.outcome === "SUCCESS")) {
    return "VERIFIED";
  }
  if (logs.some((log) => log.eventType === "PROVIDER_VERIFICATION_REJECTED")) {
    return "FAILED";
  }
  return "PENDING";
}

async function reconcileFlutterwaveTransaction({ paymentReference, transactionId, source }) {
  const latestLog = await prisma.paymentLog.findFirst({
    where: { paymentReference, provider: FLUTTERWAVE_PROVIDER },
    orderBy: { recordedAt: "desc" },
  });

  if (!latestLog || !Number.isInteger(latestLog.accountId)) return { state: "UNKNOWN" };

  const receivedAt = new Date();
  await appendPaymentLog({
    accountId: latestLog.accountId,
    paymentReference,
    amountKobo: latestLog.amountKobo,
    currency: latestLog.currency,
    serviceType: latestLog.serviceType,
    provider: FLUTTERWAVE_PROVIDER,
    providerEventId: `${source}:${transactionId}`,
    eventType: source === "WEBHOOK" ? "WEBHOOK_RECEIVED" : "CALLBACK_RECEIVED",
    outcome: "PENDING",
    occurredAt: receivedAt,
    metadataJson: paymentLogMetadata({ mode: "test", source }),
  });

  let transaction;
  try {
    transaction = await verifyFlutterwaveTestTransaction(transactionId);
  } catch (error) {
    await appendPaymentLog({
      accountId: latestLog.accountId,
      paymentReference,
      amountKobo: latestLog.amountKobo,
      currency: latestLog.currency,
      serviceType: latestLog.serviceType,
      provider: FLUTTERWAVE_PROVIDER,
      providerEventId: `verification-error:${transactionId}`,
      eventType: "PROVIDER_VERIFICATION_UNAVAILABLE",
      outcome: "PENDING",
      failureReason: "provider_verification_unavailable",
      occurredAt: new Date(),
      metadataJson: paymentLogMetadata({ mode: "test" }),
    });
    throw error;
  }

  const amountMatches = Number(transaction.amount) * 100 === latestLog.amountKobo;
  const isVerified =
    transaction.status === "successful" &&
    transaction.tx_ref === paymentReference &&
    transaction.currency === latestLog.currency &&
    amountMatches;

  if (!isVerified) {
    await appendPaymentLog({
      accountId: latestLog.accountId,
      paymentReference,
      amountKobo: latestLog.amountKobo,
      currency: latestLog.currency,
      serviceType: latestLog.serviceType,
      provider: FLUTTERWAVE_PROVIDER,
      providerEventId: `verification-rejected:${transactionId}`,
      eventType: "PROVIDER_VERIFICATION_REJECTED",
      outcome: "FAILED",
      failureReason: "provider_verification_mismatch",
      occurredAt: new Date(),
      metadataJson: paymentLogMetadata({ mode: "test" }),
    });
    return { state: "FAILED" };
  }

  await prisma.$transaction(async (tx) => {
    const settledPayment = await tx.payment.findUnique({
      where: { reference: paymentReference },
      select: { id: true },
    });

    if (!settledPayment) {
      await tx.payment.create({
        data: {
          accountId: latestLog.accountId,
          reference: paymentReference,
          amountKobo: latestLog.amountKobo,
          currency: latestLog.currency,
          serviceType: latestLog.serviceType,
          status: "VERIFIED",
          paidAt: new Date(),
        },
      });
    }

    try {
      await tx.paymentLog.create({
        data: {
          accountId: latestLog.accountId,
          paymentReference,
          amountKobo: latestLog.amountKobo,
          currency: latestLog.currency,
          serviceType: latestLog.serviceType,
          provider: FLUTTERWAVE_PROVIDER,
          providerEventId: `verified:${transactionId}`,
          eventType: "PROVIDER_VERIFIED",
          outcome: "SUCCESS",
          occurredAt: new Date(),
          metadataJson: paymentLogMetadata({ mode: "test" }),
        },
      });
    } catch (error) {
      if (error?.code !== "P2002") throw error;
    }
  });

  return { state: "VERIFIED" };
}

// -----------------------------------------------------------------------------
// 1. Account Registration (Hard Gating: starts in PENDING_VERIFICATION)
// -----------------------------------------------------------------------------
app.post("/api/accounts", registrationLimiter, validateBody(registrationBody), async (req, res) => {
  const { name, phone, email, address, password } = req.body;
  const normalizedEmail = normalizeEmail(email);
  const trimmedPassword = trimPassword(password);

  try {
    const passwordHash = await bcrypt.hash(trimmedPassword, BCRYPT_COST);
    const code = createVerificationCode();
    const now = new Date();

    const account = await prisma.$transaction(async (tx) => {
      const created = await tx.account.create({
        data: {
          email: normalizedEmail,
          passwordHash,
          fullName: name,
          phone,
          serviceAddress: address,
          accountStatus: "PENDING_VERIFICATION",
          role: "CUSTOMER",
          isVerified: false,
          termsAcceptedAt: now,
        },
        select: { id: true, email: true, fullName: true, role: true, isVerified: true },
      });

      await tx.verificationCode.create({
        data: {
          accountId: created.id,
          code,
          expiresAt: new Date(now.getTime() + VERIFICATION_CODE_TTL_MS),
        },
      });

      return created;
    });

    try {
      await sendVerificationEmail({ email: account.email, name: account.fullName, code });
    } catch (mailError) {
      console.error("[MAIL_ERROR] Verification delivery failed:", mailError?.message || mailError);
      return res.status(502).json({
        error: "Unable to send verification email. Please try again later or contact support.",
      });
    }

    if (GATING_MODE === "soft") {
      await issueSession(account, req, res);
      return res.status(201).json({
        id: account.id,
        email: account.email,
        gatingMode: "soft",
        message: "Account created and signed in. Verify your email from the dashboard banner.",
        user: {
          id: account.id,
          email: account.email,
          fullName: account.fullName,
          role: account.role,
          isVerified: account.isVerified,
        },
      });
    }

    return res.status(201).json({
      id: account.id,
      email: account.email,
      gatingMode: "hard",
      message: "Account created. A verification code has been sent to your email address.",
    });
  } catch (error) {
    if (error?.code === "P2002") {
      return res.status(409).json({ error: "An account with that email already exists." });
    }
    console.error("Registration error:", error);
    return res.status(500).json({ error: "Server error." });
  }
});

// -----------------------------------------------------------------------------
// 2. Email Verification (Completes Hard Gating -> ACTIVE)
// -----------------------------------------------------------------------------
app.post("/api/email-verifications", verificationLimiter, validateBody(verificationBody), async (req, res) => {
  const normalizedEmail = normalizeEmail(req.body.email);
  const { code } = req.body;
  const now = new Date();

  try {
    const result = await prisma.$transaction(async (tx) => {
      const account = await tx.account.findUnique({
        where: { email: normalizedEmail },
        select: { id: true, isVerified: true, accountStatus: true },
      });

      if (!account || account.isVerified || account.accountStatus !== "PENDING_VERIFICATION") {
        return "invalid";
      }

      const challenge = await tx.verificationCode.findFirst({
        where: { accountId: account.id, usedAt: null },
        orderBy: { createdAt: "desc" },
      });

      if (!challenge || challenge.expiresAt <= now || challenge.attemptCount >= 5) {
        return "invalid";
      }

      if (challenge.code !== code) {
        await tx.verificationCode.update({
          where: { id: challenge.id },
          data: { attemptCount: { increment: 1 } },
        });
        return "invalid";
      }

      await tx.verificationCode.update({
        where: { id: challenge.id },
        data: { usedAt: now },
      });

      await tx.account.update({
        where: { id: account.id },
        data: { isVerified: true, accountStatus: "ACTIVE" },
      });

      return "verified";
    });

    if (result === "verified") {
      return res.status(200).json({ message: "Email verified. Your account is now fully active." });
    }
    return res.status(400).json({ error: "Verification code is invalid or expired." });
  } catch (error) {
    console.error("Verification error:", error);
    return res.status(500).json({ error: "Server error." });
  }
});

// -----------------------------------------------------------------------------
// 2b. Resend Verification Email (Anti-Enumeration & Fresh Code Replacement)
// -----------------------------------------------------------------------------
app.post(
  "/api/email-verifications/resend",
  verificationResendIpLimiter,
  verificationResendEmailLimiter,
  validateBody(verificationResendBody),
  async (req, res) => {
    const normalizedEmail = normalizeEmail(req.body.email);
    const genericResponse = {
      message: "If that address needs verification, a new code is on its way.",
    };

    try {
      const account = await prisma.account.findUnique({
        where: { email: normalizedEmail },
        select: {
          id: true,
          email: true,
          fullName: true,
          isVerified: true,
          accountStatus: true,
          isBanned: true,
        },
      });

      // Anti-enumeration: return identical HTTP 202 for unknown, verified, locked, deleted
      if (
        !account ||
        account.isVerified ||
        account.accountStatus !== "PENDING_VERIFICATION" ||
        account.isBanned
      ) {
        return res.status(202).json(genericResponse);
      }

      const now = new Date();
      const code = createVerificationCode();

      // Invalidate earlier unused verification codes and create fresh code
      await prisma.$transaction(async (tx) => {
        await tx.verificationCode.updateMany({
          where: {
            accountId: account.id,
            usedAt: null,
          },
          data: {
            usedAt: now,
          },
        });

        await tx.verificationCode.create({
          data: {
            accountId: account.id,
            code,
            expiresAt: new Date(now.getTime() + VERIFICATION_CODE_TTL_MS),
          },
        });
      });

      try {
        await sendVerificationEmail({
          email: account.email,
          name: account.fullName,
          code,
        });
      } catch {
        // Anti-enumeration: delivery failure must be indistinguishable from
        // the unknown/verified response. Log only a fixed reason and a
        // redacted recipient; never SMTP details, raw codes, or credentials.
        console.error(
          `[MAIL_ERROR] Verification resend delivery failed (reason=smtp_delivery_failed, recipient=${redactEmail(account.email)})`
        );
        return res.status(202).json(genericResponse);
      }

      return res.status(202).json(genericResponse);
    } catch (error) {
      console.error("Verification resend error:", error);
      return res.status(500).json({ error: "Server error." });
    }
  }
);

// -----------------------------------------------------------------------------
// 3. Login Flow (Session Issuance, Hashing & Hard Gating Enforcement)
// -----------------------------------------------------------------------------
app.post("/api/sessions", loginLimiter, validateBody(loginBody), async (req, res) => {
  const { email, password } = req.body;
  const normalizedEmail = normalizeEmail(email);
  const trimmedPassword = trimPassword(password);

  try {
    const account = await prisma.account.findUnique({
      where: { email: normalizedEmail },
    });

    const passwordMatches = account
      ? await bcrypt.compare(trimmedPassword, account.passwordHash)
      : false;

    // Item 6: Generic error message — identical for wrong email and wrong password
    if (!account || !passwordMatches) {
      return res.status(401).json({ error: "Incorrect email or password." });
    }

    // Item 7: Gating status check. Hard gating refuses the session; the
    // comparison-only soft mode issues a session with an unverified banner.
    if (
      GATING_MODE === "hard" &&
      (!account.isVerified || account.accountStatus === "PENDING_VERIFICATION")
    ) {
      return res.status(403).json({ error: "Verify your email before signing in." });
    }

    // Compliance checks
    if (account.isBanned) {
      return res.status(403).json({ error: "Account is suspended. Contact compliance." });
    }
    if (account.accountStatus === "PENDING_DELETION") {
      return res.status(403).json({
        error: "Account is scheduled for deletion. Sign-in is locked during the grace period.",
      });
    }

    // Item 8: Fresh random cryptographic session token
    await issueSession(account, req, res);

    return res.status(200).json({
      message: "Signed in.",
      gatingMode: GATING_MODE,
      user: {
        id: account.id,
        email: account.email,
        fullName: account.fullName,
        role: account.role,
        isVerified: account.isVerified,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ error: "Server error." });
  }
});

// -----------------------------------------------------------------------------
// 4. Current User Session Inspection (Protected Route)
// -----------------------------------------------------------------------------
app.get("/api/me", requireAuth, (req, res) => {
  return res.status(200).json({
    user: req.user,
    session: {
      id: req.session.id,
      expiresAt: req.session.expiresAt,
      createdAt: req.session.createdAt,
    },
  });
});

// -----------------------------------------------------------------------------
// 4b. Flutterwave Test Mode Checkout and Payment Reconciliation
// -----------------------------------------------------------------------------
app.post(
  "/api/payment-checkouts",
  requireAuth,
  paymentCheckoutLimiter,
  validateBody(paymentCheckoutBody),
  async (req, res) => {
    let config;
    try {
      config = getFlutterwaveTestConfig({ requireRedirectUrl: true });
    } catch (error) {
      if (error instanceof FlutterwaveConfigurationError) {
        return res.status(503).json({
          error: "Test payments are not configured yet. Please try again later.",
        });
      }
      return res.status(500).json({ error: "Unable to prepare test payment." });
    }

    const paymentReference = createPaymentReference(req.user.id);
    const amountKobo = req.body.amountNaira * 100;
    const occurredAt = new Date();
    const checkoutAccount = await prisma.account.findUnique({
      where: { id: req.user.id },
      select: { email: true, fullName: true, phone: true },
    });
    if (!checkoutAccount) {
      return res.status(401).json({ error: "Authentication required. Please sign in." });
    }
    const commonLogFields = {
      accountId: req.user.id,
      paymentReference,
      amountKobo,
      currency: "NGN",
      serviceType: req.body.serviceType,
      provider: FLUTTERWAVE_PROVIDER,
    };

    try {
      await appendPaymentLog({
        ...commonLogFields,
        eventType: "INITIATED",
        outcome: "PENDING",
        occurredAt,
        metadataJson: paymentLogMetadata({ mode: config.mode, source: "server_checkout" }),
      });

      const checkoutUrl = await createFlutterwaveTestCheckout({
        reference: paymentReference,
        amountNaira: req.body.amountNaira,
        customer: checkoutAccount,
        serviceType: req.body.serviceType,
      });

      await appendPaymentLog({
        ...commonLogFields,
        providerEventId: `checkout:${paymentReference}`,
        eventType: "CHECKOUT_LINK_ISSUED",
        outcome: "PENDING",
        occurredAt: new Date(),
        metadataJson: paymentLogMetadata({ mode: config.mode }),
      });

      return res.status(201).json({
        reference: paymentReference,
        checkoutUrl,
        message: "Opening Flutterwave Test Mode checkout.",
      });
    } catch (error) {
      await appendPaymentLog({
        ...commonLogFields,
        providerEventId: `checkout-failed:${paymentReference}`,
        eventType: "CHECKOUT_CREATION_FAILED",
        outcome: "FAILED",
        failureReason: "provider_checkout_unavailable",
        occurredAt: new Date(),
        metadataJson: paymentLogMetadata({ mode: config.mode }),
      }).catch(() => {});
      console.error("[PAYMENT_ERROR] Flutterwave Test Mode checkout was unavailable.");
      return res.status(502).json({
        error: "Unable to start the test checkout. No payment has been verified.",
      });
    }
  }
);

app.get("/api/payments/:reference/status", requireAuth, async (req, res) => {
  const paymentReference = req.params.reference;
  if (!isPaymentReference(paymentReference)) {
    return res.status(400).json({ error: "Invalid payment reference." });
  }

  const logs = await prisma.paymentLog.findMany({
    where: {
      paymentReference,
      accountId: req.user.id,
    },
    select: {
      eventType: true,
      outcome: true,
      occurredAt: true,
      recordedAt: true,
    },
    orderBy: { recordedAt: "asc" },
  });

  if (!logs.length) return res.status(404).json({ error: "Payment was not found." });

  return res.status(200).json({
    reference: paymentReference,
    status: paymentStateFromLogs(logs),
    events: logs,
  });
});

app.get("/api/payments/flutterwave/callback", async (req, res) => {
  const paymentReference = req.query.tx_ref;
  const transactionId = req.query.transaction_id;

  // Query-string status is intentionally ignored. The server verifies the
  // transaction directly with Flutterwave before it creates a Payment row.
  if (!isPaymentReference(paymentReference) || !/^\d{1,20}$/.test(String(transactionId || ""))) {
    return res.redirect(303, "/?payment=unconfirmed");
  }

  try {
    const result = await reconcileFlutterwaveTransaction({
      paymentReference,
      transactionId: String(transactionId),
      source: "CALLBACK",
    });
    return res.redirect(303, result.state === "VERIFIED" ? "/?payment=verified" : "/?payment=unconfirmed");
  } catch {
    console.error("[PAYMENT_ERROR] Flutterwave callback reconciliation was unavailable.");
    return res.redirect(303, "/?payment=unconfirmed");
  }
});

app.post("/api/payments/flutterwave/webhook", async (req, res) => {
  if (!hasValidFlutterwaveWebhookSignature(req.get("verif-hash"))) {
    return res.status(401).end();
  }

  const paymentReference = req.body?.data?.tx_ref;
  const transactionId = req.body?.data?.id;
  if (!isPaymentReference(paymentReference) || !/^\d{1,20}$/.test(String(transactionId || ""))) {
    // Acknowledge a signed but irrelevant event without retaining its payload.
    return res.status(200).end();
  }

  try {
    await reconcileFlutterwaveTransaction({
      paymentReference,
      transactionId: String(transactionId),
      source: "WEBHOOK",
    });
    return res.status(200).end();
  } catch {
    // A non-200 lets Flutterwave retry according to its webhook policy.
    console.error("[PAYMENT_ERROR] Flutterwave webhook reconciliation was unavailable.");
    return res.status(500).end();
  }
});

// -----------------------------------------------------------------------------
// 5. Logout Flow (Deletes Server Session Row and Clears Cookie)
// -----------------------------------------------------------------------------
app.post("/api/sessions/logout", async (req, res) => {
  const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (rawToken) {
    const tokenHash = hashSessionToken(rawToken);
    await prisma.session.deleteMany({
      where: { sessionTokenHash: tokenHash },
    }).catch(() => {});
  }
  clearSessionCookie(res);
  return res.status(200).json({ message: "Logged out." });
});

// -----------------------------------------------------------------------------
// 6. Password Reset (Kills All Existing Sessions)
// -----------------------------------------------------------------------------
const RESET_GENERIC_MESSAGE =
  "If an eligible account can receive a reset email, follow the instructions in your inbox. If no email arrives, try again later.";

app.post("/api/password-resets", resetLimiter, validateBody(resetBody), async (req, res) => {
  const genericResponse = {
    message: RESET_GENERIC_MESSAGE,
  };

  try {
    const normalizedEmail = normalizeEmail(req.body.email);
    const account = await prisma.account.findUnique({
      where: { email: normalizedEmail },
    });

    // Anti-enumeration: Return 202 without creating tokens or sending email
    // if account doesn't exist, is unverified, is not active, or is banned.
    if (
      !account ||
      !account.isVerified ||
      account.accountStatus !== "ACTIVE" ||
      account.isBanned
    ) {
      return res.status(202).json(genericResponse);
    }

    const now = new Date();
    const rawToken = generatePasswordResetToken();
    const tokenHash = hashPasswordResetToken(rawToken);
    const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TOKEN_TTL_MS);

    // Invalidate earlier unused reset tokens for this account and store fresh token hash
    await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: {
          accountId: account.id,
          usedAt: null,
        },
        data: {
          usedAt: now,
        },
      });

      await tx.passwordResetToken.create({
        data: {
          accountId: account.id,
          tokenHash,
          expiresAt,
        },
      });
    });

    try {
      await sendPasswordResetEmail({
        email: account.email,
        name: account.fullName,
        resetToken: rawToken,
      });
    } catch {
      // Anti-enumeration: Return identical 202 and wording on delivery failure.
      // Log only fixed reason and redacted recipient; never credentials, SMTP details, or raw tokens.
      console.error(
        `[MAIL_ERROR] Password reset delivery failed (reason=smtp_delivery_failed, recipient=${redactEmail(account.email)})`
      );

      // Delivery failure state: immediately invalidate the undelivered token
      // so it cannot later be used, leaving no active usable reset token in the database.
      await prisma.passwordResetToken.updateMany({
        where: {
          tokenHash,
          usedAt: null,
        },
        data: {
          usedAt: new Date(),
        },
      }).catch(() => {});

      return res.status(202).json(genericResponse);
    }

    return res.status(202).json(genericResponse);
  } catch (error) {
    console.error("Password reset error:", error);
    return res.status(500).json({ error: "Server error." });
  }
});

app.post("/api/password-resets/confirm", resetLimiter, validateBody(passwordResetConfirmBody), async (req, res) => {
  const genericError = "Invalid or expired reset token.";
  const normalizedEmail = normalizeEmail(req.body.email);
  const rawToken = req.body.token.trim();
  const trimmedPassword = trimPassword(req.body.newPassword);

  try {
    const account = await prisma.account.findUnique({
      where: { email: normalizedEmail },
    });

    if (!account) {
      return res.status(400).json({ error: genericError });
    }

    const tokenHash = hashPasswordResetToken(rawToken);
    const now = new Date();
    const passwordHash = await bcrypt.hash(trimmedPassword, BCRYPT_COST);

    // Race-safe atomic transaction:
    // Claim the token atomically using a conditional update matching tokenHash,
    // accountId, usedAt === null, and expiresAt > now.
    // If and only if exactly one row was claimed, update password and revoke sessions.
    try {
      await prisma.$transaction(async (tx) => {
        const claimResult = await tx.passwordResetToken.updateMany({
          where: {
            tokenHash,
            accountId: account.id,
            usedAt: null,
            expiresAt: { gt: now },
          },
          data: {
            usedAt: now,
          },
        });

        if (claimResult.count !== 1) {
          throw new Error("INVALID_OR_EXPIRED_TOKEN");
        }

        // Token claimed successfully: update password hash
        await tx.account.update({
          where: { id: account.id },
          data: { passwordHash },
        });

        // Wipe EVERY active session for this account across all devices
        await tx.session.deleteMany({
          where: { accountId: account.id },
        });
      });
    } catch (txError) {
      if (txError.message === "INVALID_OR_EXPIRED_TOKEN") {
        return res.status(400).json({ error: genericError });
      }
      throw txError;
    }

    clearSessionCookie(res);
    return res.status(200).json({
      message: "Password updated successfully. All active sessions have been invalidated.",
    });
  } catch (error) {
    console.error("Password reset confirmation error:", error);
    return res.status(500).json({ error: "Server error." });
  }
});

// -----------------------------------------------------------------------------
// 7. Account Soft Deletion (Initiates 30-Day Grace Period & Revokes Sessions)
// -----------------------------------------------------------------------------
app.post("/api/accounts/delete", requireAuth, validateBody(deletionRequestBody), async (req, res) => {
  const trimmedPassword = trimPassword(req.body.password);

  try {
    const account = await prisma.account.findUnique({
      where: { id: req.user.id },
    });

    if (!account) {
      return res.status(404).json({ error: "Account not found." });
    }

    const passwordMatches = await bcrypt.compare(trimmedPassword, account.passwordHash);
    if (!passwordMatches) {
      return res.status(401).json({ error: "Password confirmation failed." });
    }

    const now = new Date();
    const graceUntil = new Date(now.getTime() + DELETION_GRACE_PERIOD_MS);

    await prisma.$transaction(async (tx) => {
      // 1. Lock account into PENDING_DELETION state
      await tx.account.update({
        where: { id: account.id },
        data: {
          accountStatus: "PENDING_DELETION",
          scheduledForDeletionAt: now,
          deletionGraceUntil: graceUntil,
        },
      });

      // 2. Revoke all active sessions immediately
      await tx.session.deleteMany({
        where: { accountId: account.id },
      });
    });

    clearSessionCookie(res);
    return res.status(200).json({
      message: "Account scheduled for deletion. All sessions have been revoked. A 30-day grace period is active.",
      scheduledForDeletionAt: now,
      deletionGraceUntil: graceUntil,
    });
  } catch (error) {
    console.error("Account deletion request error:", error);
    return res.status(500).json({ error: "Server error." });
  }
});

// -----------------------------------------------------------------------------
// 8. Role-Protected Admin Routes (Step 10: Second Kind of User)
// -----------------------------------------------------------------------------
app.get("/api/admin/audit-summary", requireAuth, requireRole("ADMIN"), async (_req, res) => {
  try {
    const totalAccounts = await prisma.account.count();
    const activeSessions = await prisma.session.count();
    const pendingDeletions = await prisma.account.count({
      where: { accountStatus: "PENDING_DELETION" },
    });
    const verifiedAccounts = await prisma.account.count({
      where: { isVerified: true },
    });

    return res.status(200).json({
      service: "Kobo Watt Admin Operations",
      totalAccounts,
      activeSessions,
      pendingDeletions,
      verifiedAccounts,
      auditTimestamp: new Date(),
    });
  } catch (error) {
    console.error("Admin summary error:", error);
    return res.status(500).json({ error: "Server error." });
  }
});

app.post("/api/admin/accounts/:id/lock", requireAuth, requireRole("ADMIN"), async (req, res) => {
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId)) {
    return res.status(400).json({ error: "Invalid account ID." });
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.account.update({
        where: { id: targetId },
        data: { isBanned: true, accountStatus: "SUSPENDED" },
      });
      await tx.session.deleteMany({
        where: { accountId: targetId },
      });
    });

    return res.status(200).json({ message: `Account ${targetId} suspended and sessions revoked.` });
  } catch (error) {
    console.error("Admin lock error:", error);
    return res.status(500).json({ error: "Server error." });
  }
});

// -----------------------------------------------------------------------------
// Error Handlers & Server Startup
// -----------------------------------------------------------------------------
app.use((error, _req, res, _next) => {
  if (error instanceof SyntaxError && "body" in error) {
    return res.status(400).json({ error: "Request body must be valid JSON." });
  }
  console.error("Server error:", error);
  return res.status(500).json({ error: "Server error." });
});

let server = null;
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  server = app.listen(PORT, HOST, () => {
    console.log(`Task 5 server listening at http://${HOST}:${PORT}`);
    console.log("Database: data/kobo-watt-05.db");
  });

  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      console.error(`[PORT CONFLICT] Port ${PORT} is already in use on ${HOST}.`);
      console.error(`Check occupying process: Get-NetTCPConnection -LocalPort ${PORT} | Select-Object OwningProcess`);
      process.exit(1);
    }
    console.error("Server listener error:", error);
    process.exit(1);
  });

  async function shutdown(signal) {
    console.log(`${signal} received; shutting down Task 5 server.`);
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  }

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

export { app, server };

