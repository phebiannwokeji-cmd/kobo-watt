import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../generated/prisma/client.ts";
import crypto from "node:crypto";

const adapter = new PrismaBetterSqlite3({
  url: "file:./data/kobo-watt-05.db",
});
const prisma = new PrismaClient({ adapter });

/**
 * Scheduled deletion purge script:
 * 1. Logs start line with timestamp.
 * 2. Scans for accounts where accountStatus === 'PENDING_DELETION' and deletionGraceUntil <= now.
 * 3. In a single atomic transaction:
 *    - Deletes all sessions, verification codes, and password reset tokens.
 *    - Anonymizes personal details (full_name, phone, service_address, email hash).
 *    - Preserves payment and payment_logs records for statutory financial tax audit.
 *    - Sets accountStatus = 'PURGED'.
 * 4. Logs finish line with processed counts.
 * 5. Safe to run twice (idempotent).
 */
export async function runPurgeJob(customPrisma = null) {
  const db = customPrisma || prisma;
  const startTime = new Date();
  console.log(`[PURGE_START] Purge started at ${startTime.toISOString()}. Scanning expired accounts...`);

  try {
    const expiredAccounts = await db.account.findMany({
      where: {
        accountStatus: "PENDING_DELETION",
        deletionGraceUntil: { lte: startTime },
      },
      select: { id: true, email: true },
    });

    let purgedCount = 0;
    let sessionsPurged = 0;
    let codesPurged = 0;
    let resetTokensPurged = 0;

    if (expiredAccounts.length > 0) {
      await db.$transaction(async (tx) => {
        for (const acc of expiredAccounts) {
          // Delete any lingering sessions
          const deletedSessions = await tx.session.deleteMany({
            where: { accountId: acc.id },
          });
          sessionsPurged += deletedSessions.count;

          // Delete verification codes
          const deletedCodes = await tx.verificationCode.deleteMany({
            where: { accountId: acc.id },
          });
          codesPurged += deletedCodes.count;

          // Delete password reset tokens
          const deletedResetTokens = await tx.passwordResetToken.deleteMany({
            where: { accountId: acc.id },
          });
          resetTokensPurged += deletedResetTokens.count;

          // Generate irreversible pseudonym for email to preserve UNIQUE constraint while erasing identity
          const anonHash = crypto.createHash("sha256").update(`${acc.id}-${startTime.getTime()}`).digest("hex").slice(0, 16);
          const anonymizedEmail = `deleted_${acc.id}_${anonHash}@erased.local`;

          await tx.account.update({
            where: { id: acc.id },
            data: {
              email: anonymizedEmail,
              fullName: "Deleted Customer",
              phone: "0000000000",
              serviceAddress: "REDACTED",
              passwordHash: "DELETED",
              accountStatus: "PURGED",
              isBanned: true,
            },
          });
          purgedCount++;
        }
      });
    }

    const endTime = new Date();
    const durationMs = endTime.getTime() - startTime.getTime();
    console.log(
      `[PURGE_COMPLETE] Purge completed at ${endTime.toISOString()}. Eligible: ${expiredAccounts.length}, Accounts anonymized: ${purgedCount}, Sessions removed: ${sessionsPurged}, Codes removed: ${codesPurged}, Reset tokens removed: ${resetTokensPurged}. Duration: ${durationMs}ms.`
    );

    return {
      eligible: expiredAccounts.length,
      purgedCount,
      sessionsPurged,
      codesPurged,
      resetTokensPurged,
    };
  } catch (error) {
    console.error(`[PURGE_ERROR] Purge failed:`, error);
    throw error;
  } finally {
    if (!customPrisma) {
      await db.$disconnect();
    }
  }
}

// Execute directly if run as CLI script
if (process.argv[1]?.endsWith("cleanup-job.js")) {
  runPurgeJob()
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
}

