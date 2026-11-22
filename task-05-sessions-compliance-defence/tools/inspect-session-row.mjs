/**
 * Safe Session Row Inspection Tool for Task 5 (Evidence 07 and 08)
 * 
 * Read-only inspection utility:
 * - Queries Session rows by account-id or session-id
 * - Outputs strictly safe fields: Session ID, Account ID, Created At UTC, Expires At UTC,
 *   and a 12-character SHA-256 fingerprint of sessionTokenHash
 * - Never prints full tokens, raw hashes, IP addresses, user-agents, cookies, or secrets
 * - Supports --expect-missing for logout validation
 */

import crypto from "node:crypto";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../generated/prisma/client.ts";

const adapter = new PrismaBetterSqlite3({
  url: "file:./data/kobo-watt-05.db",
});
const prisma = new PrismaClient({ adapter });

function sha256(str) {
  return crypto.createHash("sha256").update(str).digest("hex");
}

function fingerprint(value) {
  return sha256(value).slice(0, 12);
}

function printUsage() {
  console.log(`Usage:
  node tools/inspect-session-row.mjs --account-id <positive-integer>
  node tools/inspect-session-row.mjs --session-id <positive-integer> [--expect-missing]

Options:
  --account-id <id>     Inspect all sessions for the given account (ordered newest first).
  --session-id <id>     Inspect exactly one session row by its primary key ID.
  --expect-missing      Used with --session-id: exits 0 if row is missing (expected after logout),
                        or exits non-zero if row still exists.
  --help, -h            Show this help message.`);
}

function showError(msg) {
  console.error(`Error: ${msg}\n`);
  printUsage();
  process.exit(1);
}

function parsePositiveInt(val, flagName) {
  if (!val || !/^[1-9][0-9]*$/.test(val)) {
    showError(`Value for ${flagName} must be a positive integer (received: ${val || "<empty>"}).`);
  }
  const num = Number(val);
  if (!Number.isSafeInteger(num) || num <= 0) {
    showError(`Value for ${flagName} must be a valid positive integer.`);
  }
  return num;
}

function parseArgs(args) {
  let accountId = null;
  let sessionId = null;
  let expectMissing = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    } else if (arg === "--expect-missing") {
      expectMissing = true;
    } else if (arg === "--account-id") {
      i++;
      if (i >= args.length) {
        showError("Missing value for --account-id");
      }
      accountId = parsePositiveInt(args[i], "--account-id");
    } else if (arg.startsWith("--account-id=")) {
      accountId = parsePositiveInt(arg.slice("--account-id=".length), "--account-id");
    } else if (arg === "--session-id") {
      i++;
      if (i >= args.length) {
        showError("Missing value for --session-id");
      }
      sessionId = parsePositiveInt(args[i], "--session-id");
    } else if (arg.startsWith("--session-id=")) {
      sessionId = parsePositiveInt(arg.slice("--session-id=".length), "--session-id");
    } else {
      showError(`Unknown option: ${arg}`);
    }
  }

  if (accountId !== null && sessionId !== null) {
    showError("Specify either --account-id or --session-id, not both.");
  }

  if (accountId === null && sessionId === null) {
    showError("Either --account-id or --session-id must be provided.");
  }

  if (expectMissing && sessionId === null) {
    showError("--expect-missing can only be used with --session-id.");
  }

  return { accountId, sessionId, expectMissing };
}

function printTable(rows) {
  const headers = [
    "Session ID",
    "Account ID",
    "Created At (UTC)",
    "Expires At (UTC)",
    "Token Hash Fingerprint",
  ];

  const data = rows.map((r) => [
    String(r.id),
    String(r.accountId),
    r.createdAt.toISOString(),
    r.expiresAt.toISOString(),
    fingerprint(r.sessionTokenHash),
  ]);

  const colWidths = headers.map((h, i) =>
    Math.max(h.length, ...data.map((row) => row[i].length))
  );

  const headerLine = headers.map((h, i) => h.padEnd(colWidths[i])).join(" | ");
  const sepLine = colWidths.map((w) => "-".repeat(w)).join("-+-");

  console.log(headerLine);
  console.log(sepLine);
  for (const row of data) {
    console.log(row.map((cell, i) => cell.padEnd(colWidths[i])).join(" | "));
  }
}

async function main() {
  let exitCode = 0;
  try {
    const { accountId, sessionId, expectMissing } = parseArgs(process.argv.slice(2));

    if (sessionId !== null) {
      const row = await prisma.session.findUnique({
        where: { id: sessionId },
        select: {
          id: true,
          accountId: true,
          createdAt: true,
          expiresAt: true,
          sessionTokenHash: true,
        },
      });

      if (!row) {
        if (expectMissing) {
          console.log("NO SESSION ROW FOUND \u2014 expected after logout.");
          exitCode = 0;
          return;
        }
        console.log(`No session row found for Session ID: ${sessionId}`);
        exitCode = 0;
        return;
      }

      if (expectMissing) {
        console.error(
          `SESSION ROW STILL EXISTS for Session ID: ${sessionId} \u2014 unexpected when expecting missing.`
        );
        printTable([row]);
        exitCode = 1;
        return;
      }

      printTable([row]);
      exitCode = 0;
      return;
    }

    if (accountId !== null) {
      const rows = await prisma.session.findMany({
        where: { accountId },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          accountId: true,
          createdAt: true,
          expiresAt: true,
          sessionTokenHash: true,
        },
      });

      if (rows.length === 0) {
        console.log(`No session rows found for Account ID: ${accountId}`);
        exitCode = 0;
        return;
      }

      printTable(rows);
      exitCode = 0;
      return;
    }
  } catch (err) {
    console.error("Database query error:", err?.message || err);
    exitCode = 1;
  } finally {
    await prisma.$disconnect();
    if (exitCode !== 0) {
      process.exit(exitCode);
    }
  }
}

main();
