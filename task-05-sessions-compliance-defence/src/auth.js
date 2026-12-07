import crypto from "node:crypto";

export const SESSION_COOKIE_NAME = "kw_session";
export const SESSION_LIFETIME_MS = 24 * 60 * 60 * 1000; // 24 hours absolute
export const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes idle

/**
 * Generates a 256-bit cryptographically secure raw token.
 * This raw token is sent to the client in the cookie only.
 */
export function generateSessionToken() {
  return crypto.randomBytes(32).toString("hex");
}

/**
 * Computes the SHA-256 hash of a session token for server-side database storage.
 * The database never stores the raw token, only this hash.
 */
export function hashSessionToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Standard cookie configuration for local dev vs production.
 */
export function getSessionCookieOptions() {
  const isProduction = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction,
    path: "/",
    maxAge: SESSION_LIFETIME_MS,
  };
}

/**
 * Sets the session cookie on an Express response.
 */
export function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE_NAME, token, getSessionCookieOptions());
}

/**
 * Clears the session cookie on an Express response.
 */
export function clearSessionCookie(res) {
  const isProduction = process.env.NODE_ENV === "production";
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction,
    path: "/",
  });
}

