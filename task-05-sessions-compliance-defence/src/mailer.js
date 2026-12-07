import nodemailer from "nodemailer";

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

/**
 * Redacts email address for safe logging.
 * Example: babatunde@example.com -> b***e@example.com
 */
export function redactEmail(email) {
  if (typeof email !== "string" || !email.includes("@")) return "[redacted]";
  const [local, domain] = email.split("@");
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

/**
 * Creates Nodemailer transporter from .env configuration.
 * - Reads SMTP_CONNECT_HOST if supplied (for direct IP), fallback to SMTP_HOST
 * - Reads SMTP_TLS_SERVERNAME if supplied (for TLS SNI), fallback to SMTP_HOST
 * - Preserves certificate validation (never uses rejectUnauthorized: false)
 * - Enforces secure: true for port 465
 */
export function createTransporter() {
  const host = process.env.SMTP_CONNECT_HOST || process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT) || 465;
  const secure = process.env.SMTP_SECURE === "true" || port === 465;
  const servername = process.env.SMTP_TLS_SERVERNAME || process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host) {
    throw new Error("Missing SMTP host configuration (SMTP_CONNECT_HOST or SMTP_HOST).");
  }
  if (!user || !pass) {
    throw new Error("Missing SMTP authentication credentials.");
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Invalid SMTP port specified.");
  }

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    tls: {
      servername,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}

/**
 * Verifies SMTP connection and authentication handshake without sending email.
 */
export async function verifySmtpConnection() {
  const transporter = createTransporter();
  return transporter.verify();
}

/**
 * Sends a branded verification email to the user with the six-digit code.
 * Logs only safe metadata (messageId, redacted email description).
 */
export async function sendVerificationEmail({ email, name, code }) {
  if (!email || !code) {
    throw new Error("Recipient email and verification code are required.");
  }

  const transporter = createTransporter();
  const from = process.env.SMTP_FROM || process.env.MAIL_FROM || process.env.SMTP_USER;

  const safeCode = escapeHtml(String(code));
  const safeName = name ? escapeHtml(name) : "";
  const greetingLine = safeName ? `Hello ${safeName},` : "Hello,";

  const plainName = name ? String(name).replace(/[\r\n]+/g, " ").trim() : "";
  const plainGreetingLine = plainName ? `Hello ${plainName},` : "Hello,";

  const plainText = [
    plainGreetingLine,
    "",
    "Verify your Kobo Watt email.",
    "",
    `Your verification code is: ${code}`,
    "",
    "This code expires in 7 minutes.",
    "",
    "If you did not create a Kobo Watt account, you can safely ignore this",
    "message. No action is needed.",
    "",
    "The Kobo Watt team",
  ].join("\n");

  const htmlBody = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Verify your Kobo Watt email</title>
</head>
<body style="margin:0;padding:0;background-color:#F8FAF7;font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
         style="background-color:#F8FAF7;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
               style="max-width:600px;background-color:#EFF1EE;border-radius:8px;overflow:hidden;border:1px solid #BEC9C6;">
          <tr>
            <td style="background-color:#006B5E;padding:24px 32px;">
              <p style="margin:0;font-size:22px;font-weight:600;color:#FFFFFF;
                        font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;
                        letter-spacing:0.01em;">
                Kobo Watt
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 32px 24px 32px;">
              <p style="margin:0 0 16px 0;font-size:16px;color:#191C1B;
                        font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;">
                ${greetingLine}
              </p>
              <h1 style="margin:0 0 24px 0;font-size:24px;font-weight:600;color:#191C1B;
                         font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;">
                Verify your email
              </h1>
              <p style="margin:0 0 20px 0;font-size:16px;color:#191C1B;
                        font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;">
                Use this code to complete your Kobo Watt registration:
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
                     style="margin-bottom:20px;">
                <tr>
                  <td align="center"
                      style="background-color:#9FF2E1;border-radius:6px;padding:20px 16px;">
                    <span style="font-size:36px;font-weight:700;letter-spacing:0.18em;
                                 color:#00201B;font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;">
                      ${safeCode}
                    </span>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 24px 0;font-size:14px;color:#3F4947;
                        font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;">
                This code expires in <strong>7 minutes</strong>.
              </p>
              <hr style="border:none;border-top:1px solid #BEC9C6;margin:0 0 24px 0;" aria-hidden="true">
              <p style="margin:0;font-size:14px;color:#3F4947;
                        font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;">
                If you did not create a Kobo Watt account, you can safely ignore
                this message. No action is needed and your information has not
                been shared.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#EFF1EE;padding:16px 32px 24px 32px;
                       border-top:1px solid #BEC9C6;">
              <p style="margin:0;font-size:13px;color:#3F4947;
                        font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;">
                The Kobo Watt team
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const info = await transporter.sendMail({
    from,
    to: email,
    subject: "Verify your Kobo Watt email",
    text: plainText,
    html: htmlBody,
  });

  console.log(`[MAIL] Verification email dispatched. messageId=${info.messageId}, recipient=${redactEmail(email)}`);
  return { messageId: info.messageId, recipient: redactEmail(email) };
}

/**
 * Sends a branded password-reset email to the user with their reset token.
 * Logs only safe metadata (messageId, redacted email description).
 */
export async function sendPasswordResetEmail({ email, name, resetToken }) {
  if (!email || !resetToken) {
    throw new Error("Recipient email and reset token are required.");
  }

  const transporter = createTransporter();
  const from = process.env.SMTP_FROM || process.env.MAIL_FROM || process.env.SMTP_USER;

  const safeToken = escapeHtml(String(resetToken));
  const safeName = name ? escapeHtml(name) : "";
  const greetingLine = safeName ? `Hello ${safeName},` : "Hello,";

  const plainName = name ? String(name).replace(/[\r\n]+/g, " ").trim() : "";
  const plainGreetingLine = plainName ? `Hello ${plainName},` : "Hello,";

  const plainText = [
    plainGreetingLine,
    "",
    "Reset your Kobo Watt password.",
    "",
    `Your password reset token is: ${resetToken}`,
    "",
    "This token expires in 15 minutes.",
    "",
    "If you did not request a password reset, you can safely ignore this",
    "message. Your password will remain unchanged and no action is needed.",
    "",
    "The Kobo Watt team",
  ].join("\n");

  const htmlBody = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reset your Kobo Watt password</title>
</head>
<body style="margin:0;padding:0;background-color:#F8FAF7;font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
         style="background-color:#F8FAF7;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
               style="max-width:600px;background-color:#EFF1EE;border-radius:8px;overflow:hidden;border:1px solid #BEC9C6;">
          <tr>
            <td style="background-color:#006B5E;padding:24px 32px;">
              <p style="margin:0;font-size:22px;font-weight:600;color:#FFFFFF;
                        font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;
                        letter-spacing:0.01em;">
                Kobo Watt
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 32px 24px 32px;">
              <p style="margin:0 0 16px 0;font-size:16px;color:#191C1B;
                        font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;">
                ${greetingLine}
              </p>
              <h1 style="margin:0 0 24px 0;font-size:24px;font-weight:600;color:#191C1B;
                         font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;">
                Reset your password
              </h1>
              <p style="margin:0 0 20px 0;font-size:16px;color:#191C1B;
                        font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;">
                We received a request to reset your Kobo Watt password. Enter this reset token on the password reset page:
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
                     style="margin-bottom:20px;">
                <tr>
                  <td align="center"
                      style="background-color:#9FF2E1;border-radius:6px;padding:16px;word-break:break-all;">
                    <span style="font-size:16px;font-weight:600;letter-spacing:0.05em;
                                 color:#00201B;font-family:'Courier New',Courier,monospace;">
                      ${safeToken}
                    </span>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 24px 0;font-size:14px;color:#3F4947;
                        font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;">
                This reset token expires in <strong>15 minutes</strong>.
              </p>
              <hr style="border:none;border-top:1px solid #BEC9C6;margin:0 0 24px 0;" aria-hidden="true">
              <p style="margin:0;font-size:14px;color:#3F4947;
                        font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;">
                If you did not request a password reset, you can safely ignore
                this message. Your account remains secure and your password will
                not change.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#EFF1EE;padding:16px 32px 24px 32px;
                       border-top:1px solid #BEC9C6;">
              <p style="margin:0;font-size:13px;color:#3F4947;
                        font-family:'Source Sans Pro',Arial,Helvetica,sans-serif;">
                The Kobo Watt team
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const info = await transporter.sendMail({
    from,
    to: email,
    subject: "Reset your Kobo Watt password",
    text: plainText,
    html: htmlBody,
  });

  console.log(`[MAIL] Password reset email dispatched. messageId=${info.messageId}, recipient=${redactEmail(email)}`);
  return { messageId: info.messageId, recipient: redactEmail(email) };
}

