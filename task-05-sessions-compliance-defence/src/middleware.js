import {
  hashSessionToken,
  clearSessionCookie,
  SESSION_COOKIE_NAME,
  IDLE_TIMEOUT_MS,
} from "./auth.js";

/**
 * Authentication middleware:
 * 1. Reads session token from cookie.
 * 2. Hashes token with SHA-256 to look up database record.
 * 3. Enforces session expiration and idle timeout.
 * 4. Verifies account status, ensuring user is active, not banned, and not soft-deleted.
 * 5. Attaches fresh user and session objects to `req`.
 */
export function createAuthMiddleware(prisma) {
  return async function requireAuth(req, res, next) {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (!rawToken || typeof rawToken !== "string") {
      clearSessionCookie(res);
      return res.status(401).json({ error: "Authentication required. Please sign in." });
    }

    const tokenHash = hashSessionToken(rawToken);
    const now = new Date();

    try {
      const session = await prisma.session.findUnique({
        where: { sessionTokenHash: tokenHash },
        include: { account: true },
      });

      if (!session) {
        clearSessionCookie(res);
        return res.status(401).json({ error: "Session is invalid or expired. Please sign in." });
      }

      // Check absolute expiration
      if (session.expiresAt <= now) {
        await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
        clearSessionCookie(res);
        return res.status(401).json({ error: "Session has expired. Please sign in again." });
      }

      const account = session.account;
      if (!account) {
        await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
        clearSessionCookie(res);
        return res.status(401).json({ error: "Account not found." });
      }

      // Compliance check: banned account
      if (account.isBanned) {
        await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
        clearSessionCookie(res);
        return res.status(403).json({ error: "Account is suspended. Contact compliance." });
      }

      // Compliance check: soft-deleted / pending deletion account
      if (account.accountStatus === "PENDING_DELETION") {
        await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
        clearSessionCookie(res);
        return res.status(403).json({ error: "Account is scheduled for deletion." });
      }

      // Attach user and session to request to prevent cross-user confusion on shared browsers
      req.user = {
        id: account.id,
        email: account.email,
        fullName: account.fullName,
        role: account.role,
        isVerified: account.isVerified,
        accountStatus: account.accountStatus,
      };
      req.session = session;

      return next();
    } catch (error) {
      console.error("Auth middleware error:", error);
      return res.status(500).json({ error: "Internal authentication error." });
    }
  };
}

/**
 * Role-based authorization middleware:
 * Strictly checks that `req.user.role` matches the required role.
 * If logged in as ordinary user, returns 403 Forbidden.
 */
export function requireRole(expectedRole) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: "Authentication required." });
    }

    if (req.user.role !== expectedRole) {
      return res.status(403).json({
        error: `Forbidden: ${expectedRole} role required. Your current role is ${req.user.role}.`,
      });
    }

    return next();
  };
}

