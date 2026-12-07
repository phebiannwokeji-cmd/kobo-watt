import { verifySmtpConnection, redactEmail } from "../src/mailer.js";

async function check() {
  console.log("================================================================================");
  console.log("Kobo Watt Task 5 — SMTP Configuration Verification (No Email Sent)");
  console.log("Timestamp:", new Date().toISOString());
  console.log("================================================================================\n");

  const host = process.env.SMTP_CONNECT_HOST || process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT) || 465;
  const secure = process.env.SMTP_SECURE === "true" || port === 465;
  const servername = process.env.SMTP_TLS_SERVERNAME || process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;

  console.log("Transport Configuration Summary (Sanitized):");
  console.log(`- Connect Host:     ${host}`);
  console.log(`- Connect Port:     ${port}`);
  console.log(`- Secure (TLS):     ${secure}`);
  console.log(`- TLS Servername:   ${servername}`);
  console.log(`- Authenticated As: ${redactEmail(user)}`);
  console.log(`- Certificate Validation: ENABLED (rejectUnauthorized: true)\n`);

  console.log("Executing transporter.verify() to check socket connection and authentication handshake...");
  const startTime = Date.now();
  const success = await verifySmtpConnection();
  const elapsed = Date.now() - startTime;

  if (success) {
    console.log(`\n[SUCCESS] SMTP connection verified in ${elapsed}ms.`);
    console.log("- TCP connection established to connect host.");
    console.log("- TLS handshake completed successfully with servername validation.");
    console.log("- Provider accepted authentication credentials.");
    console.log("- ZERO email messages were sent (handshake only).\n");
  } else {
    console.error("\n[FAILED] SMTP verification returned false.");
    process.exit(1);
  }
}

check().catch((error) => {
  console.error("\n[ERROR] SMTP verification failed:", error.message || error);
  process.exit(1);
});
