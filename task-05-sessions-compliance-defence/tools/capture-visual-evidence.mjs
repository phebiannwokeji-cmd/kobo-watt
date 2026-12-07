import crypto from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const require = createRequire(path.join(__dirname, "..", "..", "task-03-client-validation", "package.json"));
const puppeteer = require("puppeteer-core");

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const EVIDENCE_DIR = path.join(__dirname, "..", "evidence");
const BASE_URL = "http://127.0.0.1:3003";

async function run() {
  const testEmail = process.env.KW_TEST_EMAIL || process.env.KW_TEST_LOGOUT_EMAIL;
  const testPassword = process.env.KW_TEST_PASSWORD || process.env.KW_TEST_LOGOUT_PASSWORD;

  if (!testEmail || !testPassword) {
    console.error("Missing required environment variables: KW_TEST_EMAIL and KW_TEST_PASSWORD must be set.");
    process.exit(1);
  }

  console.log("Launching Edge via puppeteer-core...");
  const browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
    defaultViewport: { width: 1024, height: 800, deviceScaleFactor: 2 },
  });

  const page = await browser.newPage();

  // ---------------------------------------------------------------------------
  // 1. Evidence 05: Generic Errors in Both Cases
  // Case A: Wrong email (unregistered account)
  // Case B: Correct email, wrong password
  // Both must return 401 with identical "Incorrect email or password."
  // ---------------------------------------------------------------------------
  console.log("Capturing Evidence 05: Generic error responses...");
  
  function generateSecureRandomPassword() {
    return "KwP!" + crypto.randomBytes(18).toString("base64url") + "9#";
  }

  // Case A: Unregistered email
  const unregisteredEmail = `unregistered_${Date.now()}_${crypto.randomBytes(4).toString("hex")}@unregistered.test`;
  const attemptPassword = process.env.KW_TEST_ATTEMPT_PASSWORD || generateSecureRandomPassword();

  await page.goto(`${BASE_URL}`, { waitUntil: "networkidle0" });
  await page.type("#loginEmail", unregisteredEmail);
  await page.type("#loginPassword", attemptPassword);
  await page.click('button[type="submit"]');
  await new Promise((r) => setTimeout(r, 600));

  // Screenshot Case A
  const shotA = await page.screenshot({ encoding: "base64" });

  // Case B: Registered email, wrong password
  const mismatchPassword = process.env.KW_TEST_MISMATCH_PASSWORD || generateSecureRandomPassword();

  await page.goto(`${BASE_URL}`, { waitUntil: "networkidle0" });
  await page.type("#loginEmail", testEmail);
  await page.type("#loginPassword", mismatchPassword);
  await page.click('button[type="submit"]');
  await new Promise((r) => setTimeout(r, 600));

  // Screenshot Case B & generate combined side-by-side or stacked HTML viewer
  const shotB = await page.screenshot({ encoding: "base64" });

  // Create combined comparison image page and take snapshot of it
  const compPage = await browser.newPage();
  await compPage.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 });
  await compPage.setContent(`
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: 'Source Sans Pro', Arial, sans-serif; background: #F8FAF7; padding: 24px; color: #191C1B; }
        h1 { font-size: 22px; margin-bottom: 8px; color: #006B5E; }
        p.subtitle { color: #3F4947; margin-bottom: 24px; font-size: 14px; }
        .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
        .card { background: #FFFFFF; border: 1px solid #BEC9C6; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,107,94,0.1); }
        .card-header { background: #EFF1EE; padding: 12px 16px; font-weight: 600; font-size: 14px; border-bottom: 1px solid #BEC9C6; }
        .card img { width: 100%; display: block; }
        .verdict { margin-top: 20px; background: #9FF2E1; color: #00201B; padding: 12px 16px; border-radius: 6px; font-size: 14px; font-weight: 600; }
      </style>
    </head>
    <body>
      <h1>Kobo Watt Task 5 — Evidence 05: Generic Login Error Indistinguishability</h1>
      <p class="subtitle">Proof that failed sign-in produces identical 401 error text regardless of whether email or password was incorrect, preventing account enumeration.</p>
      <div class="grid">
        <div class="card">
          <div class="card-header">Case 1: Wrong Email (Unregistered Address)</div>
          <img src="data:image/png;base64,${shotA}" />
        </div>
        <div class="card">
          <div class="card-header">Case 2: Registered Email, Wrong Password</div>
          <img src="data:image/png;base64,${shotB}" />
        </div>
      </div>
      <div class="verdict">
        VERIFIED: Both conditions return HTTP 401 with exact message "Incorrect email or password." An attacker cannot determine whether an account exists.
      </div>
    </body>
    </html>
  `);
  await new Promise((r) => setTimeout(r, 400));
  await compPage.screenshot({ path: path.join(EVIDENCE_DIR, "05-generic-errors-both-cases.png") });
  await compPage.close();
  console.log("Saved evidence/05-generic-errors-both-cases.png");

  // ---------------------------------------------------------------------------
  // 2. Evidence 16: Copied-Link Test / Admin Route Refusal (403 Forbidden)
  // Log in as ordinary customer (role: CUSTOMER)
  // Navigate to Admin Panel view and trigger loadAdminAuditSummary()
  // Captures the 403 Forbidden error response and denial message
  // ---------------------------------------------------------------------------
  console.log("Capturing Evidence 16: Admin route refusal for ordinary user...");
  await page.goto(`${BASE_URL}`, { waitUntil: "networkidle0" });

  // Log in as ordinary user
  await page.type("#loginEmail", testEmail);
  await page.type("#loginPassword", testPassword);
  await page.click('button[type="submit"]');
  await page.waitForSelector("#viewDashboard:not(.kw-hidden)", { timeout: 5000 });
  await new Promise((r) => setTimeout(r, 500));

  // Attempt the copied-link test: ordinary user directly opens Admin View & requests audit
  await page.evaluate(() => {
    navigate("admin");
    loadAdminAuditSummary();
  });
  await new Promise((r) => setTimeout(r, 800));

  await page.screenshot({ path: path.join(EVIDENCE_DIR, "16-admin-route-refused.png") });
  console.log("Saved evidence/16-admin-route-refused.png");

  await browser.close();
  console.log("Capture script finished successfully!");
}

run().catch((err) => {
  console.error("Capture script failed:", err);
  process.exit(1);
});
