import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../generated/prisma/client.ts";
import crypto from "node:crypto";

const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:3003";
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

async function run() {
  const email = process.env.KW_TEST_LOGOUT_EMAIL;
  const password = process.env.KW_TEST_LOGOUT_PASSWORD;

  if (!email || !password) {
    console.error("Missing required environment variables.");
    console.error("Please set KW_TEST_LOGOUT_EMAIL and KW_TEST_LOGOUT_PASSWORD before running this script.");
    process.exit(1);
  }

  console.log("================================================================================");
  console.log("Kobo Watt Task 5 — Simulated Logout Network Failure Comparison (The Flaw)");
  console.log("Timestamp:", new Date().toISOString());
  console.log("================================================================================\n");

  // 1. Sign in to obtain an active session in memory only
  const loginRes = await fetch(`${BASE_URL}/api/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });

  console.log(`Sign-in HTTP Status: ${loginRes.status}`);
  if (!loginRes.ok) {
    throw new Error(`Sign-in failed with HTTP status ${loginRes.status}`);
  }

  const setCookieHeader = loginRes.headers.get("set-cookie");
  if (!setCookieHeader) {
    throw new Error("No Set-Cookie header received from sign-in response.");
  }

  const cookiePair = setCookieHeader.split(";")[0].trim();
  const equalsIndex = cookiePair.indexOf("=");
  const cookieName = equalsIndex !== -1 ? cookiePair.slice(0, equalsIndex) : "";
  const rawToken = equalsIndex !== -1 ? cookiePair.slice(equalsIndex + 1) : "";

  if (cookieName !== "kw_session" || !rawToken) {
    throw new Error("Expected 'kw_session' cookie was not found in sign-in response.");
  }

  // Derive fingerprints and database lookup hash in memory
  const rawTokenFingerprint = fingerprint(rawToken);
  const tokenHash = sha256(rawToken);
  const dbHashFingerprint = fingerprint(tokenHash);

  // Look up session row in database using token hash
  const sessionRow = await prisma.session.findUnique({
    where: { sessionTokenHash: tokenHash },
    select: {
      id: true,
      accountId: true,
      createdAt: true,
      expiresAt: true,
    },
  });

  if (!sessionRow) {
    throw new Error("Session row not found in database after successful sign-in.");
  }

  console.log("\n--- SIMULATED LOGOUT NETWORK FAILURE COMPARISON ---");
  console.log("Scenario: Demonstrating the client edge-case flaw where a network interruption prevents");
  console.log("the client's logout request from reaching the server.");
  console.log("Note: This is a simulated comparison (no actual network timeout was generated; the logout request was simply omitted).\n");

  console.log("[Naive Client Behavior (The Flaw)]:");
  console.log("1. The user initiates a logout action.");
  console.log("2. An unhandled network failure prevents the logout request from completing.");
  console.log("3. A naive client catches the network error, optimistically discards in-memory session state,");
  console.log("   and transitions the UI to the logged-out view.");
  console.log("4. The user walks away believing their session has been revoked.\n");

  console.log("[Server Database Reality]:");
  console.log(`- Session Row ID:             ${sessionRow.id}`);
  console.log(`- Account ID:                 ${sessionRow.accountId}`);
  console.log(`- Created At (UTC):           ${sessionRow.createdAt.toISOString()}`);
  console.log(`- Expires At (UTC):           ${sessionRow.expiresAt.toISOString()}`);
  console.log(`- Raw Token Fingerprint:      ${rawTokenFingerprint}`);
  console.log(`- Database Hash Fingerprint:  ${dbHashFingerprint}`);
  console.log(`- Session Active in Database: YES`);
  console.log("- Confirmation: Raw session token and full hash are NOT printed.");
  console.log("- Confirmation: Session row remains present in database because no logout request was sent.\n");

  console.log("Security Flaw Summary: Under naive client handling, a network failure leaves the server session fully active");
  console.log("while the UI falsely indicates a successful logout, leaving the account vulnerable on shared devices.");
}

let exitCode = 0;
try {
  await run();
} catch (err) {
  console.error("Test execution failed:", err?.message || "Unknown error");
  exitCode = 1;
} finally {
  await prisma.$disconnect();
  if (exitCode !== 0) {
    process.exit(exitCode);
  }
}
