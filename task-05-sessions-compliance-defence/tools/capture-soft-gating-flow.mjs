/**
 * Task 5 - Soft-gating comparison evidence.
 *
 * The shipped posture remains hard gating. This script starts the application
 * with GATING_MODE=soft on an isolated port, drives a real registration through
 * the browser, and captures the four-step comparison flow:
 *
 *   1. Registration page with the soft-gating notice.
 *   2. Dashboard with an active session and an unverified-email banner.
 *   3. Verification form reached from that banner.
 *   4. Dashboard after verification, with the banner gone.
 *
 * It also writes a contact sheet to evidence/03-soft-gating-flow.png and a
 * text assertion log. The fixture account uses the RFC 2606 reserved .test
 * domain and is deleted in a finally block.
 */

import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../generated/prisma/client.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.join(__dirname, "..");
const EVIDENCE_DIR = path.join(ROOT, "evidence");
const PORT = 3011;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

const require = createRequire(path.join(ROOT, "..", "task-03-client-validation", "package.json"));
const puppeteer = require("puppeteer-core");

const adapter = new PrismaBetterSqlite3({
  url: "file:./data/kobo-watt-05.db",
});
const prisma = new PrismaClient({ adapter });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function redactEmail(email) {
  const [local, domain] = email.split("@");
  const head = local.length <= 2 ? local[0] : `${local[0]}***${local.at(-1)}`;
  return `${head}@${domain}`;
}

function generatedPassword() {
  return `KwP!${crypto.randomBytes(15).toString("base64url")}9#`;
}

async function waitForServer(deadlineMs = 25_000) {
  const started = Date.now();
  while (Date.now() - started < deadlineMs) {
    try {
      const response = await fetch(`${BASE_URL}/api/config`);
      if (response.ok) {
        const config = await response.json();
        if (config.gatingMode === "soft") return config;
        throw new Error(`Server started with unexpected gating mode: ${config.gatingMode}`);
      }
    } catch (error) {
      if (error.message?.startsWith("Server started")) throw error;
    }
    await sleep(250);
  }
  throw new Error(`Server did not become ready at ${BASE_URL} within ${deadlineMs}ms`);
}

async function latestVerificationCode(accountId) {
  const challenge = await prisma.verificationCode.findFirst({
    where: { accountId, usedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (!challenge) throw new Error("No unused verification code found for the fixture account.");
  return challenge.code;
}

async function cleanupFixture(email) {
  const account = await prisma.account.findUnique({
    where: { email },
    select: { id: true },
  });
  if (!account) return "fixture already absent";
  await prisma.account.delete({ where: { id: account.id } });
  return `deleted fixture account #${account.id}`;
}

async function buildContactSheet(browser, shots) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1320, height: 1400, deviceScaleFactor: 1.5 });
  const cards = shots
    .map((shot) => {
      return `
        <figure class="card">
          <figcaption>
            <span class="step">${shot.step}</span>
            <strong>${shot.title}</strong>
            <span class="note">${shot.note}</span>
          </figcaption>
          <img src="data:image/png;base64,${shot.base64}" alt="${shot.alt}" />
        </figure>`;
    })
    .join("");

  await page.setContent(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <style>
        body { font-family: Arial, Helvetica, sans-serif; background: #F8FAF7; color: #191C1B; padding: 28px; }
        h1 { color: #006B5E; font-size: 24px; margin: 0 0 6px; }
        p.subtitle { color: #3F4947; font-size: 14px; margin: 0 0 22px; line-height: 1.5; }
        .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
        .card { margin: 0; background: #FFFFFF; border: 1px solid #BEC9C6; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,107,94,0.08); }
        figcaption { padding: 12px 14px; background: #EFF1EE; border-bottom: 1px solid #BEC9C6; font-size: 13px; line-height: 1.45; }
        figcaption .step { display: inline-block; background: #006B5E; color: #FFFFFF; border-radius: 999px; padding: 2px 8px; margin-right: 6px; font-size: 11px; font-weight: 700; }
        figcaption .note { display: block; color: #3F4947; margin-top: 4px; }
        .card img { display: block; width: 100%; }
        .verdict { margin-top: 20px; background: #9FF2E1; color: #00201B; border: 1px solid #006B5E; border-radius: 6px; padding: 14px 16px; font-size: 14px; line-height: 1.5; font-weight: 600; }
      </style>
    </head>
    <body>
      <h1>Kobo Watt Task 5 - Evidence 03: Soft-Gating Comparison Flow</h1>
      <p class="subtitle">
        Captured from a real browser against the application running with
        <code>GATING_MODE=soft</code> on port ${PORT}. Hard gating remains the default shipped posture.
        The fixture account was deleted immediately after capture.
      </p>
      <div class="grid">${cards}</div>
      <div class="verdict">
        VERIFIED: registration issued an authenticated session before email verification, the dashboard
        exposed the unverified state in a banner, the verification form was reachable from that banner,
        and the banner disappeared after the real code was accepted.
      </div>
    </body>
    </html>
  `);

  const outputPath = path.join(EVIDENCE_DIR, "03-soft-gating-flow.png");
  await page.screenshot({ path: outputPath, fullPage: true });
  await page.close();
  return outputPath;
}

async function run() {
  const testEmail = `softgate_${Date.now()}_${crypto.randomBytes(3).toString("hex")}@soft-gating.test`;
  const testPassword = generatedPassword();
  const assertions = [];
  let accountId = null;
  let server = null;
  let browser = null;
  let exitCode = 0;

  const record = (name, condition, detail = "") => {
    assertions.push({ name, passed: Boolean(condition), detail });
    if (!condition) throw new Error(`Assertion failed: ${name}${detail ? ` (${detail})` : ""}`);
  };

  try {
    console.log("Starting the application with GATING_MODE=soft...");
    server = spawn(
      process.execPath,
      ["--use-system-ca", "--env-file-if-exists=.env", "server.js"],
      {
        cwd: ROOT,
        env: {
          ...process.env,
          NODE_ENV: "development",
          GATING_MODE: "soft",
          PORT: String(PORT),
          HOST: "127.0.0.1",
        },
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      }
    );

    let serverOutput = "";
    server.stdout.on("data", (chunk) => {
      serverOutput += chunk.toString();
    });
    server.stderr.on("data", (chunk) => {
      serverOutput += chunk.toString();
    });
    server.on("exit", (code) => {
      if (code !== 0 && code !== null) {
        console.error(`Server exited early with code ${code}.\n${serverOutput}`);
      }
    });

    const config = await waitForServer();
    record("server reports soft gating", config.gatingMode === "soft", config.gatingMode);

    console.log("Launching Edge via puppeteer-core...");
    browser = await puppeteer.launch({
      executablePath: EDGE_PATH,
      headless: "new",
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
      defaultViewport: { width: 1100, height: 1000, deviceScaleFactor: 2 },
    });
    const page = await browser.newPage();

    console.log("Step 1: opening the registration page...");
    await page.goto(BASE_URL, { waitUntil: "networkidle0" });
    await page.click("#navRegisterBtn");
    await page.waitForSelector("#viewRegister:not(.kw-hidden)", { timeout: 5000 });
    const notice = await page.$eval("#gatingModeNotice", (el) => el.textContent.trim());
    record("registration page shows soft-gating notice", notice.includes("Soft email-verification gating"), notice);

    await page.type("#regName", "Soft Gate Tester");
    await page.type("#regPhone", "08012345678");
    await page.type("#regEmail", testEmail);
    await page.type("#regAddress", "14 Commercial Avenue, Ikeja, Lagos");
    await page.type("#regPassword", testPassword);
    await page.click("#regTerms");

    const step1 = await page.screenshot({ encoding: "base64" });
    await writeFile(
      path.join(EVIDENCE_DIR, "03-soft-gating-flow-01-register.png"),
      Buffer.from(step1, "base64")
    );

    console.log("Step 2: submitting registration and checking the immediate session...");
    await page.click('#registerForm button[type="submit"]');
    await page.waitForSelector("#viewDashboard:not(.kw-hidden)", { timeout: 10_000 });
    await page.waitForSelector("#verificationBanner:not(.kw-hidden)", { timeout: 5000 });

    const dashboardState = await page.evaluate(() => ({
      bannerVisible: !document.getElementById("verificationBanner").classList.contains("kw-hidden"),
      bannerText: document.getElementById("verificationBanner").textContent.trim(),
      dashEmail: document.getElementById("dashEmail").textContent.trim(),
      sessionLabel: document.getElementById("dashSessionId").textContent.trim(),
    }));
    record("dashboard opened before verification", dashboardState.bannerVisible, dashboardState.bannerText);
    record("dashboard shows fixture email", dashboardState.dashEmail === testEmail, dashboardState.dashEmail);
    record("session is active", dashboardState.sessionLabel.includes("Active"), dashboardState.sessionLabel);

    const account = await prisma.account.findUnique({
      where: { email: testEmail },
      select: { id: true, isVerified: true, accountStatus: true },
    });
    record("fixture account was created", Boolean(account));
    accountId = account.id;
    record("account is still unverified", account.isVerified === false && account.accountStatus === "PENDING_VERIFICATION");
    const sessionCount = await prisma.session.count({ where: { accountId } });
    record("database holds the issued session", sessionCount === 1, `sessions=${sessionCount}`);

    const step2 = await page.screenshot({ encoding: "base64" });
    await writeFile(
      path.join(EVIDENCE_DIR, "03-soft-gating-flow-02-dashboard-unverified.png"),
      Buffer.from(step2, "base64")
    );

    console.log("Step 3: following the banner to the verification form...");
    await page.click("#verificationBanner button");
    await page.waitForSelector("#viewVerify:not(.kw-hidden)", { timeout: 5000 });
    const prefilledEmail = await page.$eval("#verifyEmail", (el) => el.value);
    record("verification form is prefilled with the account email", prefilledEmail === testEmail, prefilledEmail);

    const step3 = await page.screenshot({ encoding: "base64" });
    await writeFile(
      path.join(EVIDENCE_DIR, "03-soft-gating-flow-03-verify-form.png"),
      Buffer.from(step3, "base64")
    );

    const code = await latestVerificationCode(accountId);
    await page.type("#verifyCode", code);
    await page.click('#verifyForm button[type="submit"]');
    await page.waitForSelector("#viewDashboard:not(.kw-hidden)", { timeout: 10_000 });
    await page.waitForFunction(
      () => document.getElementById("verificationBanner").classList.contains("kw-hidden"),
      { timeout: 5000 }
    );

    const verifiedState = await page.evaluate(() => ({
      bannerHidden: document.getElementById("verificationBanner").classList.contains("kw-hidden"),
      alert: document.getElementById("alertBox").textContent.trim(),
    }));
    record("banner is gone after verification", verifiedState.bannerHidden);
    record("success message confirms activation", verifiedState.alert.includes("fully active"), verifiedState.alert);

    const verifiedAccount = await prisma.account.findUnique({
      where: { id: accountId },
      select: { isVerified: true, accountStatus: true },
    });
    record(
      "database reflects verification",
      verifiedAccount.isVerified === true && verifiedAccount.accountStatus === "ACTIVE",
      JSON.stringify(verifiedAccount)
    );

    const step4 = await page.screenshot({ encoding: "base64" });
    await writeFile(
      path.join(EVIDENCE_DIR, "03-soft-gating-flow-04-verified-dashboard.png"),
      Buffer.from(step4, "base64")
    );

    console.log("Building the four-panel contact sheet...");
    const contactSheetPath = await buildContactSheet(browser, [
      {
        step: "1",
        title: "Registration before submit",
        note: "Soft-gating notice is visible. The account does not exist yet.",
        alt: "Registration form with soft-gating notice",
        base64: step1,
      },
      {
        step: "2",
        title: "Dashboard immediately after registration",
        note: "Session is already active while the account is still PENDING_VERIFICATION.",
        alt: "Dashboard with unverified email banner",
        base64: step2,
      },
      {
        step: "3",
        title: "Verification reached from the banner",
        note: "The form is prefilled with the address captured during registration.",
        alt: "Verification form prefilled with account email",
        base64: step3,
      },
      {
        step: "4",
        title: "Dashboard after real code verification",
        note: "The banner is gone and the database row is ACTIVE with is_verified = true.",
        alt: "Verified dashboard without banner",
        base64: step4,
      },
    ]);

    const logLines = [
      "Kobo Watt Task 5 - Evidence 03: Soft-Gating Comparison Flow",
      `Timestamp: ${new Date().toISOString()}`,
      `Server: ${BASE_URL} with GATING_MODE=soft`,
      `Fixture: ${redactEmail(testEmail)} (deleted after capture)`,
      "",
      "Assertions:",
      ...assertions.map((entry) => `[PASS] ${entry.name}${entry.detail ? `: ${entry.detail}` : ""}`),
      "",
      "Evidence files:",
      "  03-soft-gating-flow-01-register.png",
      "  03-soft-gating-flow-02-dashboard-unverified.png",
      "  03-soft-gating-flow-03-verify-form.png",
      "  03-soft-gating-flow-04-verified-dashboard.png",
      "  03-soft-gating-flow.png (four-panel contact sheet)",
      "",
      "Cleanup:",
    ];

    const cleanupResult = await cleanupFixture(testEmail);
    accountId = null;
    logLines.push(`  ${cleanupResult}`);
    await writeFile(path.join(EVIDENCE_DIR, "03-soft-gating-flow.txt"), `${logLines.join("\n")}\n`);

    console.log(`Saved ${contactSheetPath}`);
    console.log("All soft-gating assertions passed.");
  } catch (error) {
    exitCode = 1;
    console.error("Soft-gating capture failed:", error);
    if (accountId) {
      try {
        const cleanupResult = await cleanupFixture(testEmail);
        console.error(`Cleanup after failure: ${cleanupResult}`);
      } catch (cleanupError) {
        console.error("Cleanup after failure also failed:", cleanupError);
      }
    }
  } finally {
    if (browser) await browser.close();
    if (server) {
      server.kill();
      await Promise.race([once(server, "exit").catch(() => {}), sleep(3000)]);
      if (server.exitCode === null) server.kill("SIGKILL");
    }
    await prisma.$disconnect();
  }

  process.exit(exitCode);
}

run();
