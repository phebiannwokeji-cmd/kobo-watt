/**
 * Task 5 Evidence Preparation Helper: Disposable Purge Fixture Seeding Tool
 * 
 * Purpose:
 * Prepares a synthetic expired test fixture for Evidence 13 & 14 (scheduled purge).
 * 
 * Safety Guarantees:
 * - Uses only unique fictional .test domain addresses (RFC 2606 reserved).
 * - Never selects, touches, or alters real customer accounts (e.g. Account ID 20).
 * - Never prints raw secrets: full emails, password hashes, session hashes,
 *   verification codes, reset tokens, or reset token hashes are strictly redacted.
 * - Seeds exactly one expired pending-deletion account with:
 *     * 1 session
 *     * 1 verification code
 *     * 1 password reset token (hash only)
 */

import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../generated/prisma/client.ts";
import crypto from "node:crypto";

const adapter = new PrismaBetterSqlite3({
  url: "file:./data/kobo-watt-05.db",
});
const prisma = new PrismaClient({ adapter });

function sha256(val) {
  return crypto.createHash("sha256").update(val).digest("hex");
}

function redactEmail(email) {
  if (typeof email !== "string" || !email.includes("@")) return "[redacted]";
  const [local, domain] = email.split("@");
  const head = local.length <= 2
    ? local.slice(0, 1)
    : local.slice(0, 1) + "***" + local.slice(-1);
  return `${head}@${domain}`;
}

async function seed() {
  console.log("================================================================================");
  console.log("Kobo Watt Task 5 — Disposable Purge Fixture Seeding Tool");
  console.log("Timestamp:", new Date().toISOString());
  console.log("Purpose: Evidence preparation for scheduled purge verification (Evidence 13/14).");
  console.log("Target: Disposable test record ONLY (never selects or alters real accounts).");
  console.log("================================================================================\n");

  // Generate unique fictional .test fixture
  const fixtureEntropy = crypto.randomBytes(8).toString("hex");
  const fixtureEmail = `disposable-purge-${fixtureEntropy}@purge-test.test`;
  const fixtureFingerprint = sha256(fixtureEmail).slice(0, 12);

  const thirtyOneDaysAgo = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
  const oneDayAgo = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000);

  // Generate safe cryptographic hash values for attached fixtures
  const dummySessionToken = crypto.randomBytes(32).toString("hex");
  const sessionTokenHash = sha256(dummySessionToken);

  const dummyResetToken = crypto.randomBytes(32).toString("hex");
  const resetTokenHash = sha256(dummyResetToken);

  const acc = await prisma.account.create({
    data: {
      email: fixtureEmail,
      fullName: "Disposable Purge Subject",
      phone: "08000000000",
      serviceAddress: "Plot 00 Fictional Test Way, Lagos",
      passwordHash: "$2b$12$DummyPasswordHashForPurgeTestingPurposesOnly123456",
      accountStatus: "PENDING_DELETION",
      scheduledForDeletionAt: thirtyOneDaysAgo,
      deletionGraceUntil: oneDayAgo,
      isVerified: true,
      role: "CUSTOMER",
      termsAcceptedAt: thirtyOneDaysAgo,
    },
  });

  // Attach 1 session, 1 verification code, and 1 PasswordResetToken row
  await prisma.session.create({
    data: {
      accountId: acc.id,
      sessionTokenHash,
      ipAddress: "127.0.0.1",
      userAgent: "TestAgent/PurgeEvidenceFixture",
      expiresAt: new Date(Date.now() + 86400000),
    },
  });

  await prisma.verificationCode.create({
    data: {
      accountId: acc.id,
      code: "888999",
      expiresAt: new Date(Date.now() + 600000),
    },
  });

  await prisma.passwordResetToken.create({
    data: {
      accountId: acc.id,
      tokenHash: resetTokenHash,
      expiresAt: new Date(Date.now() + 900000),
      usedAt: null,
    },
  });

  console.log(`[SEED_SUCCESS] Disposable expired test fixture created:`);
  console.log(`  - Account ID: ${acc.id}`);
  console.log(`  - Account Status: PENDING_DELETION (grace period ended: ${oneDayAgo.toISOString()})`);
  console.log(`  - Domain: .test (RFC 2606 reserved test domain, never real)`);
  console.log(`  - Email Fingerprint: ${fixtureFingerprint}... (full email: ${redactEmail(fixtureEmail)})`);
  console.log(`  - Attached fixtures: 1 session (hash redacted), 1 verification code (value redacted), 1 password reset token (hash redacted)`);
  console.log(`  - Safety confirmation: Real accounts (including real 30-day deletion requests) were not selected or altered.`);
  console.log(`\nReady for Evidence 13 & 14 scheduled purge execution.\n`);

  await prisma.$disconnect();
}

seed().catch(async (e) => {
  console.error("[SEED_ERROR] Seeding failed:", e?.message || e);
  await prisma.$disconnect();
  process.exit(1);
});
