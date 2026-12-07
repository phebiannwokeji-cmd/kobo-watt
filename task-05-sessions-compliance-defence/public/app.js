/**
 * Kobo Watt Task 5 Frontend SPA
 * 
 * Features:
 * - Real-time state management store carrying user identifiers across views.
 * - Robust logout handling preventing false logout states on network failure.
 * - Role-based navigation for Ordinary Users vs Admins.
 */

// -----------------------------------------------------------------------------
// 1. Front-End State Management Store (Task 5 Step 9)
// -----------------------------------------------------------------------------
class ClientStateStore {
  constructor(initialState = {}) {
    this.state = initialState;
    this.listeners = new Set();
  }

  get(key) {
    return this.state[key];
  }

  set(key, value) {
    this.state[key] = value;
    this.notify();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}

// Global in-memory client state store
const appStore = new ClientStateStore({
  currentView: "login",
  lastAttemptedEmail: "",
  currentUser: null,
  gatingMode: "hard",
  alertMessage: null,
  alertType: null,
});

// Sync store email updates with relevant form inputs automatically
appStore.subscribe((state) => {
  if (state.lastAttemptedEmail) {
    const resetInput = document.getElementById("resetEmail");
    const verifyInput = document.getElementById("verifyEmail");
    if (resetInput && !resetInput.value) resetInput.value = state.lastAttemptedEmail;
    if (verifyInput && !verifyInput.value) verifyInput.value = state.lastAttemptedEmail;
  }
});

// -----------------------------------------------------------------------------
// 2. Navigation & UI View Management
// -----------------------------------------------------------------------------
function navigate(viewName) {
  appStore.set("currentView", viewName);
  clearAlert();

  const views = ["login", "register", "verify", "reset", "dashboard", "admin"];
  views.forEach((v) => {
    const el = document.getElementById(`view${v.charAt(0).toUpperCase() + v.slice(1)}`);
    if (el) {
      if (v === viewName) {
        el.classList.remove("kw-hidden");
      } else {
        el.classList.add("kw-hidden");
      }
    }
  });

  // Prefill email in the active view from state store
  const storedEmail = appStore.get("lastAttemptedEmail");
  if (storedEmail) {
    if (viewName === "reset") {
      document.getElementById("resetEmail").value = storedEmail;
    } else if (viewName === "verify") {
      document.getElementById("verifyEmail").value = storedEmail;
    }
  }
}

function showAlert(message, type = "error") {
  const box = document.getElementById("alertBox");
  box.textContent = message;
  box.className = `kw-alert kw-alert-${type}`;
  box.classList.remove("kw-hidden");
}

function clearAlert() {
  const box = document.getElementById("alertBox");
  box.classList.add("kw-hidden");
}

function applyGatingMode(mode) {
  appStore.set("gatingMode", mode === "soft" ? "soft" : "hard");
  const notice = document.getElementById("gatingModeNotice");
  if (notice) {
    notice.textContent =
      appStore.get("gatingMode") === "soft"
        ? "Soft email-verification gating is active for this comparison build: you are signed in immediately and asked to verify later."
        : "Hard email-verification gating is active: you must verify before signing in.";
  }
  updateVerificationBanner(appStore.get("currentUser"));
}

function updateVerificationBanner(user) {
  const banner = document.getElementById("verificationBanner");
  if (!banner) return;
  const show =
    !!user &&
    appStore.get("gatingMode") === "soft" &&
    user.isVerified === false;
  banner.classList.toggle("kw-hidden", !show);
}

function updateNavForAuth(user) {
  const loggedIn = !!user;
  document.getElementById("navLoginBtn").classList.toggle("kw-hidden", loggedIn);
  document.getElementById("navRegisterBtn").classList.toggle("kw-hidden", loggedIn);
  document.getElementById("navDashboardBtn").classList.toggle("kw-hidden", !loggedIn);
  document.getElementById("navAdminBtn").classList.toggle("kw-hidden", !loggedIn || user?.role !== "ADMIN");
  document.getElementById("navLogoutBtn").classList.toggle("kw-hidden", !loggedIn);

  if (loggedIn) {
    document.getElementById("dashName").textContent = user.fullName;
    document.getElementById("dashEmail").textContent = user.email;
    document.getElementById("dashRole").textContent = user.role;
  }
  updateVerificationBanner(user);
}

// -----------------------------------------------------------------------------
// 3. API Actions
// -----------------------------------------------------------------------------
async function handleLogin(event) {
  event.preventDefault();
  clearAlert();

  const email = document.getElementById("loginEmail").value.trim();
  const password = document.getElementById("loginPassword").value;

  // Store entered email in state management store
  appStore.set("lastAttemptedEmail", email);

  try {
    const res = await fetch("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });

    const data = await res.json();
    if (!res.ok) {
      showAlert(data.error || "Login failed.", "error");
      return;
    }

    appStore.set("currentUser", data.user);
    updateNavForAuth(data.user);
    document.getElementById("dashSessionId").textContent = "Active (HttpOnly Cookie)";
    navigate("dashboard");
    showAlert(`Welcome back, ${data.user.fullName}!`, "success");
  } catch (err) {
    showAlert("Network communication error. Check your connection.", "error");
  }
}

async function handleRegister(event) {
  event.preventDefault();
  clearAlert();

  const name = document.getElementById("regName").value.trim();
  const phone = document.getElementById("regPhone").value.trim();
  const email = document.getElementById("regEmail").value.trim();
  const address = document.getElementById("regAddress").value.trim();
  const password = document.getElementById("regPassword").value;
  const terms = document.getElementById("regTerms").checked;

  try {
    const res = await fetch("/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, phone, email, address, password, terms }),
    });

    const data = await res.json();
    if (!res.ok) {
      showAlert(data.error || "Registration failed.", "error");
      return;
    }

    // Persist email in state store for verification step
    appStore.set("lastAttemptedEmail", email);

    if (data.gatingMode === "soft" && data.user) {
      appStore.set("currentUser", data.user);
      updateNavForAuth(data.user);
      document.getElementById("dashSessionId").textContent = "Active (HttpOnly Cookie)";
      navigate("dashboard");
      showAlert(
        data.message || "Account created and signed in. Verify your email from the dashboard banner.",
        "success"
      );
      return;
    }

    navigate("verify");
    showAlert(data.message || "Account created! Please check your email for your six-digit verification code.", "success");
  } catch (err) {
    showAlert("Network error during registration.", "error");
  }
}

async function handleVerify(event) {
  event.preventDefault();
  clearAlert();

  const email = document.getElementById("verifyEmail").value.trim();
  const code = document.getElementById("verifyCode").value.trim();

  try {
    const res = await fetch("/api/email-verifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, code }),
    });

    const data = await res.json();
    if (!res.ok) {
      showAlert(data.error || "Verification failed.", "error");
      return;
    }

    const currentUser = appStore.get("currentUser");
    if (currentUser) {
      const verifiedUser = { ...currentUser, isVerified: true, accountStatus: "ACTIVE" };
      appStore.set("currentUser", verifiedUser);
      updateNavForAuth(verifiedUser);
      navigate("dashboard");
      showAlert("Email verified successfully. Your account is now fully active.", "success");
      return;
    }

    navigate("login");
    document.getElementById("loginEmail").value = email;
    showAlert("Email verified successfully! You may now sign in.", "success");
  } catch (err) {
    showAlert("Network error during verification.", "error");
  }
}

async function handleResendCode() {
  clearAlert();
  const emailInput = document.getElementById("verifyEmail");
  const email = emailInput ? emailInput.value.trim() : "";

  if (!email) {
    showAlert("Enter your email address first to receive a new verification code.", "error");
    if (emailInput) emailInput.focus();
    return;
  }

  const resendBtn = document.getElementById("btnResendVerification");
  if (resendBtn) resendBtn.disabled = true;

  try {
    const res = await fetch("/api/email-verifications/resend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });

    const data = await res.json();
    if (res.status === 202) {
      showAlert(data.message || "If that address needs verification, a new code is on its way.", "success");
    } else {
      showAlert(data.error || "Unable to resend verification email. Please try again later.", "error");
    }
  } catch (err) {
    showAlert("Network error while requesting verification email resend.", "error");
  } finally {
    if (resendBtn) resendBtn.disabled = false;
  }
}

async function handleRequestResetToken() {
  clearAlert();
  const emailInput = document.getElementById("resetEmail");
  const email = emailInput ? emailInput.value.trim() : "";

  if (!email) {
    showAlert("Enter your email address first to receive a password reset token.", "error");
    if (emailInput) emailInput.focus();
    return;
  }

  const reqBtn = document.getElementById("btnRequestResetToken");
  if (reqBtn) reqBtn.disabled = true;

  try {
    const res = await fetch("/api/password-resets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });

    const data = await res.json();
    if (res.status === 202) {
      showAlert(data.message || "If an eligible account can receive a reset email, follow the instructions in your inbox. If no email arrives, try again later.", "success");
    } else {
      showAlert(data.error || "Unable to send password reset email. Please try again later.", "error");
    }
  } catch (err) {
    showAlert("Network error while requesting password reset.", "error");
  } finally {
    if (reqBtn) reqBtn.disabled = false;
  }
}

async function handlePasswordReset(event) {
  event.preventDefault();
  clearAlert();

  const email = document.getElementById("resetEmail").value.trim();
  const token = document.getElementById("resetToken").value.trim();
  const newPassword = document.getElementById("resetNewPassword").value;

  if (!token) {
    showAlert("Enter the password reset token from your email.", "error");
    document.getElementById("resetToken").focus();
    return;
  }

  try {
    const res = await fetch("/api/password-resets/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, token, newPassword }),
    });

    const data = await res.json();
    if (!res.ok) {
      showAlert(data.error || "Password reset failed.", "error");
      return;
    }

    // Sessions are wiped on server: reset local auth state
    appStore.set("currentUser", null);
    updateNavForAuth(null);
    navigate("login");
    document.getElementById("loginEmail").value = email;
    document.getElementById("resetToken").value = "";
    document.getElementById("resetNewPassword").value = "";
    showAlert("Password updated! All active sessions have been invalidated. Please sign in with your new password.", "success");
  } catch (err) {
    showAlert("Network error during password reset.", "error");
  }
}

/**
 * Task 5 Step 4 Logout Edge Case Protection:
 * Ensures the interface only transitions to the logged-out view AFTER
 * the server has confirmed session revocation.
 */
async function handleLogout() {
  clearAlert();
  try {
    const res = await fetch("/api/sessions/logout", {
      method: "POST",
    });

    if (!res.ok) {
      showAlert("Logout request failed on server. Your session is still active.", "error");
      return;
    }

    appStore.set("currentUser", null);
    updateNavForAuth(null);
    navigate("login");
    showAlert("You have been signed out cleanly.", "success");
  } catch (err) {
    // Crucial edge case fix: If network failure occurs, DO NOT fake logout!
    showAlert("Network failure during logout. Session could not be verified deleted on server. You remain logged in.", "error");
  }
}

async function handleAccountDeletion(event) {
  event.preventDefault();
  clearAlert();

  const password = document.getElementById("delPassword").value;
  if (!confirm("Are you sure? This initiates a 30-day grace period, immediately revoking all sessions and locking your account.")) {
    return;
  }

  try {
    const res = await fetch("/api/accounts/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });

    const data = await res.json();
    if (!res.ok) {
      showAlert(data.error || "Deletion request failed.", "error");
      return;
    }

    appStore.set("currentUser", null);
    updateNavForAuth(null);
    navigate("login");
    showAlert(`Deletion initiated: ${data.message}`, "success");
  } catch (err) {
    showAlert("Network error during deletion request.", "error");
  }
}

async function handleTestPayment(event) {
  event.preventDefault();
  clearAlert();

  const amountNaira = Number(document.getElementById("paymentAmountNaira").value);
  const serviceType = document.getElementById("paymentServiceType").value;

  try {
    const res = await fetch("/api/payment-checkouts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amountNaira, serviceType }),
    });
    const data = await res.json();

    if (!res.ok || typeof data.checkoutUrl !== "string") {
      showAlert(data.error || "Unable to start the Flutterwave Test Mode checkout.", "error");
      return;
    }

    window.location.assign(data.checkoutUrl);
  } catch {
    showAlert("Network error while preparing the Flutterwave Test Mode checkout.", "error");
  }
}

async function loadAdminAuditSummary() {
  const outputEl = document.getElementById("adminOutput");
  outputEl.textContent = "Fetching audit summary from /api/admin/audit-summary...";

  try {
    const res = await fetch("/api/admin/audit-summary");
    const data = await res.json();
    outputEl.textContent = JSON.stringify(data, null, 2);
    if (!res.ok) {
      showAlert(`Admin access refused (${res.status}): ${data.error}`, "error");
    }
  } catch (err) {
    outputEl.textContent = "Network error fetching admin audit summary.";
  }
}

// Check session on startup
window.addEventListener("DOMContentLoaded", async () => {
  const paymentResult = new URLSearchParams(window.location.search).get("payment");

  try {
    const configRes = await fetch("/api/config");
    if (configRes.ok) {
      const config = await configRes.json();
      applyGatingMode(config.gatingMode);
    }
  } catch {
    applyGatingMode("hard");
  }

  try {
    const res = await fetch("/api/me");
    if (res.ok) {
      const data = await res.json();
      appStore.set("currentUser", data.user);
      updateNavForAuth(data.user);
      document.getElementById("dashSessionId").textContent = `Active Session #${data.session.id}`;
      navigate("dashboard");
      if (paymentResult === "verified") {
        showAlert("Payment was verified by Kobo Watt. Your receipt is recorded in the payment ledger.", "success");
      } else if (paymentResult === "unconfirmed") {
        showAlert("Payment was not confirmed. No payment value was applied.", "error");
      }
    } else {
      updateNavForAuth(null);
      navigate("login");
    }
  } catch {
    updateNavForAuth(null);
    navigate("login");
  }
});

