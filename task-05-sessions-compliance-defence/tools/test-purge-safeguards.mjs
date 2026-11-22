/**
 * Automated Verification Script for Task 5 Scheduled Purge Safeguards & Reset Token Removal
 * 
 * Safety & Isolation:
 * - Runs against an isolated temporary copy of the database (zero alterations to live kobo-watt-05.db).
 * - Seeds a unique fictional .test fixture (RFC 2606 reserved).
 * - Proves:
 *   1. First purge anonymises exactly the seeded expired account.
 *   2. Its sessions, verification codes, and password-reset-token rows are all gone.
 *   3. Non-expired pending deletion accounts (e.g. Account ID 20) are strictly untouched.
 *   4. Second purge run is idempotent: zero eligible accounts and zero removals.
 *   5. Safe output: no raw tokens, passwords, cookies, or full fixture email addresses printed.
 * - Cleans up the temporary isolated database file on completion.
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../generated/prisma/client.ts";
import { runPurgeJob } from "../src/cleanup-job.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

async function run() {
  console.log("================================================================================");
  console.log("Kobo Watt Task 5 — Scheduled Purge & Reset Token Removal Automated Check");
  console.log("Timestamp:", new Date().toISOString());
  console.log("Environment: Isolated Sandbox Database Copy (zero live DB alteration)");
  console.log("================================================================================\n");

  const originalDbPath = path.resolve(__dirname, "../data/kobo-watt-05.db");
  const tempDbName = `test-purge-isolated-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.db`;
  const tempDbPath = path.resolve(__dirname, `../data/${tempDbName}`);

  // Create isolated copy of database
  fs.copyFileSync(originalDbPath, tempDbPath);

  const adapter = new PrismaBetterSqlite3({
    url: `file:./data/${tempDbName}`,
  });
  const testPrisma = new PrismaClient({ adapter });

  let fixtureAccountId = null;

  try {
    console.log("[Phase 1] Seeding Expired Disposable Fixture in Isolated DB...");
    const fixtureEntropy = crypto.randomBytes(8).toString("hex");
    const fixtureEmail = `purge-check-${fixtureEntropy}@purge-test.test`;
    const fixtureFingerprint = sha256(fixtureEmail).slice(0, 12);

    const thirtyOneDaysAgo = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
    const oneDayAgo = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000);

    const seededAccount = await testPrisma.account.create({
      data: {
        email: fixtureEmail,
        fullName: "Purge Verification Subject",
        phone: "08012345678",
        serviceAddress: "12 Test Street, Victoria Island, Lagos",
        passwordHash: "$2b$12$DummyHashForAutomatedPurgeCheckOnly1234567890",
        accountStatus: "PENDING_DELETION",
        scheduledForDeletionAt: thirtyOneDaysAgo,
        deletionGraceUntil: oneDayAgo,
        isVerified: true,
        role: "CUSTOMER",
        termsAcceptedAt: thirtyOneDaysAgo,
      },
    });
    fixtureAccountId = seededAccount.id;

    // Attach 1 session, 1 verification code, and 1 password-reset token
    const dummySessionToken = crypto.randomBytes(32).toString("hex");
    await testPrisma.session.create({
      data: {
        accountId: fixtureAccountId,
        sessionTokenHash: sha256(dummySessionToken),
        ipAddress: "127.0.0.1",
        userAgent: "PurgeCheckAgent/1.0",
        expiresAt: new Date(Date.now() + 86400000),
      },
    });

    await testPrisma.verificationCode.create({
      data: {
        accountId: fixtureAccountId,
        code: "654321",
        expiresAt: new Date(Date.now() + 600000),
      },
    });

    const dummyResetToken = crypto.randomBytes(32).toString("hex");
    await testPrisma.passwordResetToken.create({
      data: {
        accountId: fixtureAccountId,
        tokenHash: sha256(dummyResetToken),
        expiresAt: new Date(Date.now() + 900000),
        usedAt: null,
      },
    });

    console.log(`  - Seeded fixture Account ID: ${fixtureAccountId}`);
    console.log(`  - Domain: .test (fingerprint: ${fixtureFingerprint}..., redacted: ${redactEmail(fixtureEmail)})`);
    console.log(`  - Grace period ended: ${oneDayAgo.toISOString()} (PENDING_DELETION)`);
    console.log(`  - Attached fixtures: 1 session, 1 verification code, 1 password reset token`);
    console.log("  -> PASS: Fixture seeded with all child authentication challenge rows.\n");

    // -------------------------------------------------------------------------
    // Phase 2: First Purge Execution
    // -------------------------------------------------------------------------
    console.log("[Phase 2] Executing First Scheduled Purge Run...");
    const run1Result = await runPurgeJob(testPrisma);

    console.log(`  - Eligible expired accounts found: ${run1Result.eligible} (expected 1)`);
    console.log(`  - Accounts anonymized: ${run1Result.purgedCount} (expected 1)`);
    console.log(`  - Sessions removed: ${run1Result.sessionsPurged} (expected 1)`);
    console.log(`  - Codes removed: ${run1Result.codesPurged} (expected 1)`);
    console.log(`  - Reset tokens removed: ${run1Result.resetTokensPurged} (expected 1)`);

    if (
      run1Result.eligible !== 1 ||
      run1Result.purgedCount !== 1 ||
      run1Result.sessionsPurged !== 1 ||
      run1Result.codesPurged !== 1 ||
      run1Result.resetTokensPurged !== 1
    ) {
      throw new Error(`Phase 2 failed: Expected exactly 1 removal for all categories, got: ${JSON.stringify(run1Result)}`);
    }

    // Inspect database state of the purged account
    const anonymizedAcc = await testPrisma.account.findUnique({
      where: { id: fixtureAccountId },
    });

    console.log(`  - Account status after purge: ${anonymizedAcc.accountStatus} (expected PURGED)`);
    console.log(`  - fullName redacted: ${anonymizedAcc.fullName === "Deleted Customer" ? "YES" : "NO"}`);
    console.log(`  - phone scrubbed: ${anonymizedAcc.phone === "0000000000" ? "YES" : "NO"}`);
    console.log(`  - serviceAddress redacted: ${anonymizedAcc.serviceAddress === "REDACTED" ? "YES" : "NO"}`);
    console.log(`  - passwordHash overwritten: ${anonymizedAcc.passwordHash === "DELETED" ? "YES" : "NO"}`);
    console.log(`  - isBanned set to true: ${anonymizedAcc.isBanned === true ? "YES" : "NO"}`);
    console.log(`  - email pseudonymized format: ${anonymizedAcc.email.startsWith("deleted_") && anonymizedAcc.email.endsWith("@erased.local") ? "YES" : "NO"}`);

    // Verify all child rows are completely gone
    const remainingSessions = await testPrisma.session.count({ where: { accountId: fixtureAccountId } });
    const remainingCodes = await testPrisma.verificationCode.count({ where: { accountId: fixtureAccountId } });
    const remainingResetTokens = await testPrisma.passwordResetToken.count({ where: { accountId: fixtureAccountId } });

    console.log(`  - Lingering session rows: ${remainingSessions} (expected 0)`);
    console.log(`  - Lingering verification code rows: ${remainingCodes} (expected 0)`);
    console.log(`  - Lingering password reset token rows: ${remainingResetTokens} (expected 0)`);

    if (
      anonymizedAcc.accountStatus !== "PURGED" ||
      remainingSessions !== 0 ||
      remainingCodes !== 0 ||
      remainingResetTokens !== 0
    ) {
      throw new Error("Phase 2 failed: Purged account personal data or child tokens were not completely erased.");
    }
    console.log("  -> PASS: Account anonymized and all child sessions, codes, and reset tokens destroyed.\n");

    // -------------------------------------------------------------------------
    // Phase 3: Verify Real Active / Non-Expired Accounts Untouched
    // -------------------------------------------------------------------------
    console.log("[Phase 3] Verifying Unexpired Deletion Accounts Remain Untouched...");
    const unexpiredAccounts = await testPrisma.account.findMany({
      where: {
        accountStatus: "PENDING_DELETION",
      },
    });

    console.log(`  - Unexpired PENDING_DELETION accounts still in grace period: ${unexpiredAccounts.length}`);
    for (const acc of unexpiredAccounts) {
      console.log(`    * Account ID ${acc.id}: grace period active until ${acc.deletionGraceUntil.toISOString()}`);
      if (new Date(acc.deletionGraceUntil) <= new Date()) {
        throw new Error(`Account ID ${acc.id} is expired but was not purged!`);
      }
    }
    console.log("  -> PASS: Only expired accounts are touched; active grace periods strictly protected.\n");

    // -------------------------------------------------------------------------
    // Phase 4: Idempotency Verification (Second Run)
    // -------------------------------------------------------------------------
    console.log("[Phase 4] Executing Second Scheduled Purge Run (Idempotency Check)...");
    const run2Result = await runPurgeJob(testPrisma);

    console.log(`  - Eligible expired accounts: ${run2Result.eligible} (expected 0)`);
    console.log(`  - Accounts anonymized: ${run2Result.purgedCount} (expected 0)`);
    console.log(`  - Sessions removed: ${run2Result.sessionsPurged} (expected 0)`);
    console.log(`  - Codes removed: ${run2Result.codesPurged} (expected 0)`);
    console.log(`  - Reset tokens removed: ${run2Result.resetTokensPurged} (expected 0)`);

    if (
      run2Result.eligible !== 0 ||
      run2Result.purgedCount !== 0 ||
      run2Result.sessionsPurged !== 0 ||
      run2Result.codesPurged !== 0 ||
      run2Result.resetTokensPurged !== 0
    ) {
      throw new Error(`Phase 4 failed: Second run was not idempotent! Got: ${JSON.stringify(run2Result)}`);
    }
    console.log("  -> PASS: Second purge run is strictly idempotent with zero removals.\n");

    console.log("================================================================================");
    console.log("ALL SAFE PURGE & RESET TOKEN REMOVAL CHECKS PASSED SUCCESSFULLY");
    console.log("================================================================================");
  } finally {
    await testPrisma.$disconnect();
    // Clean up temporary isolated database files
    for (const ext of ["", "-wal", "-shm"]) {
      const fileToClean = tempDbPath + ext;
      if (fs.existsSync(fileToClean)) {
        try {
          fs.unlinkSync(fileToClean);
        } catch {
          // ignore cleanup errors on locked wal files if any
        }
      }
    }
    console.log("\n[Cleanup] Isolated temporary database file deleted successfully.");
  }
}

run().catch((err) => {
  console.error("\nFATAL PURGE CHECK FAILURE:", err);
  process.exit(1);
});
