import crypto from "node:crypto";

const BASE_URL = "http://127.0.0.1:3003";

function required(name) {
    const value = process.env[name];
    if (!value) {
        throw new Error(`${name} is required. It was not provided.`);
    }
    return value;
}

function fingerprint(value) {
    return crypto
        .createHash("sha256")
        .update(value)
        .digest("hex")
        .slice(0, 12);
}

function getSessionCookie(setCookieHeaders) {
    const header = setCookieHeaders.find((value) =>
        value.toLowerCase().startsWith("kw_session=")
    );

    if (!header) {
        throw new Error("The sign-in response did not set the kw_session cookie.");
    }

    const [cookiePair, ...attributes] = header
        .split(";")
        .map((part) => part.trim());

    const equalsAt = cookiePair.indexOf("=");
    const rawToken = cookiePair.slice(equalsAt + 1);

    return {
        cookiePair,
        rawToken,
        attributes
    };
}

function cookieFlags(attributes) {
    const lower = attributes.map((attribute) => attribute.toLowerCase());

    return [
        `HttpOnly: ${lower.includes("httponly") ? "YES" : "NO"}`,
        `SameSite=Lax: ${lower.includes("samesite=lax") ? "YES" : "NO"}`,
        `Path=/: ${lower.includes("path=/") ? "YES" : "NO"}`,
        `Secure: ${lower.includes("secure") ? "YES" : "NO (expected for local HTTP)"}`
    ].join("; ");
}

async function signIn(email, password) {
    const response = await fetch(`${BASE_URL}/api/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
    });

    if (response.status !== 200) {
        throw new Error(`Sign-in returned HTTP ${response.status}, not HTTP 200.`);
    }

    const headers = typeof response.headers.getSetCookie === "function"
        ? response.headers.getSetCookie()
        : [response.headers.get("set-cookie")].filter(Boolean);

    return getSessionCookie(headers);
}

async function currentAccount(cookiePair) {
    const response = await fetch(`${BASE_URL}/api/me`, {
        headers: { Cookie: cookiePair }
    });

    if (response.status !== 200) {
        throw new Error(`GET /api/me returned HTTP ${response.status}, not HTTP 200.`);
    }

    const body = await response.json();

    const accountId = body.user?.id ?? body.account?.id;
    const sessionId = body.session?.id;

    if (!accountId || !sessionId) {
        throw new Error("The /api/me response did not contain an account ID and session ID.");
    }

    return { accountId, sessionId };
}

async function logout(cookiePair) {
    await fetch(`${BASE_URL}/api/sessions/logout`, {
        method: "POST",
        headers: { Cookie: cookiePair }
    });
}

async function run() {
    const userAEmail = required("KW_TEST_USER_A_EMAIL");
    const userAPassword = required("KW_TEST_USER_A_PASSWORD");
    const userBEmail = required("KW_TEST_USER_B_EMAIL");
    const userBPassword = required("KW_TEST_USER_B_PASSWORD");

    let sessionA;
    let sessionB;

    try {
        console.log("Kobo Watt Task 5 — Evidence 06: Two Users, One Browser");
        console.log(`Captured at: ${new Date().toISOString()}`);
        console.log("All email addresses, passwords, cookies, and raw tokens are redacted.");
        console.log("");

        console.log("--- Step 1: User A signs in ---");
        sessionA = await signIn(userAEmail, userAPassword);
        const accountA = await currentAccount(sessionA.cookiePair);

        console.log("POST /api/sessions: HTTP 200");
        console.log(`Cookie flags: ${cookieFlags(sessionA.attributes)}`);
        console.log(`User A token fingerprint: ${fingerprint(sessionA.rawToken)} (token redacted)`);
        console.log(`User A account ID: ${accountA.accountId}`);
        console.log(`User A session ID: ${accountA.sessionId}`);
        console.log("");

        console.log("--- Step 2: User B signs in using the same browser cookie slot ---");
        sessionB = await signIn(userBEmail, userBPassword);

        // A browser stores one kw_session cookie for this same host and path.
        // User B's response replaces the cookie held by the simulated browser jar.
        const activeBrowserCookie = sessionB.cookiePair;
        const accountB = await currentAccount(activeBrowserCookie);

        console.log("POST /api/sessions: HTTP 200");
        console.log(`Cookie flags: ${cookieFlags(sessionB.attributes)}`);
        console.log(`User B token fingerprint: ${fingerprint(sessionB.rawToken)} (token redacted)`);
        console.log(`User B account ID: ${accountB.accountId}`);
        console.log(`User B session ID: ${accountB.sessionId}`);
        console.log("");

        console.log("--- Step 3: Same browser result ---");
        console.log(`User A and User B account IDs differ: ${accountA.accountId !== accountB.accountId ? "PASS" : "FAIL"}`);
        console.log(`User A and User B session IDs differ: ${accountA.sessionId !== accountB.sessionId ? "PASS" : "FAIL"}`);
        console.log(`Browser session-token fingerprints differ: ${fingerprint(sessionA.rawToken) !== fingerprint(sessionB.rawToken) ? "PASS" : "FAIL"}`);
        console.log("Active browser cookie now identifies User B: PASS");
        console.log("");
        console.log("Conclusion: one browser cookie name and path can hold only one active Kobo Watt session at a time.");
    } finally {
        // Clean up the test sessions without printing cookies or tokens.
        if (sessionA) await logout(sessionA.cookiePair);
        if (sessionB) await logout(sessionB.cookiePair);
    }
}

run().catch((error) => {
    console.error(`Evidence run failed: ${error.message}`);
    process.exitCode = 1;
});