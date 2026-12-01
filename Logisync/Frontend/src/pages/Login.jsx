import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, saveSession, clearSession, homePathForRole } from "../api.js";
import TermsModal from "../components/TermsModal.jsx";
import ContactUsModal from "../components/auth/ContactUsModal.jsx";
import ForgotPasswordModal from "../components/auth/ForgotPasswordModal.jsx";
import ResetPasswordModal from "../components/auth/ResetPasswordModal.jsx";
import FirstLoginModal from "../components/auth/FirstLoginModal.jsx";
import WelcomeIntro from "../components/auth/WelcomeIntro.jsx";
import { SPX_LOGO_DATA_URL } from "../data/spxLogo.js";
import {
  COPYRIGHT_OWNER,
  POLICY_VERSION,
  clearTermsRecord,
  getTermsRecord,
  saveTermsRecord,
} from "../data/terms.js";
import { scrubLegacyRememberedSecrets } from "../utils/rememberMe.js";
import Icon from "../components/Icon.jsx";

const REMEMBER_ACCOUNTS_KEY = "logisync_remembered_accounts";

function getRememberRoleStorageKey(role) {
  return `logisync_remember_${String(role || "").trim().toLowerCase()}`;
}

function getAccountLookupKey(role, emailStr) {
  const r = String(role || "").trim().toLowerCase();
  const e = String(emailStr || "").trim().toLowerCase();
  return r && e ? `${r}:${e}` : "";
}

function readRememberedAccountsMap() {
  try {
    const parsed = JSON.parse(localStorage.getItem(REMEMBER_ACCOUNTS_KEY));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveRememberedAccount(role, emailStr, termsAccepted = true) {
  const cleanRole = String(role || "").trim().toLowerCase();
  const cleanEmail = String(emailStr || "").trim();
  if (!cleanRole || !cleanEmail) return;

  const entry = {
    remember: true,
    email: cleanEmail,
    role: cleanRole,
    termsAccepted: Boolean(termsAccepted),
    policyVersion: POLICY_VERSION,
    acceptedAt: new Date().toISOString(),
  };

  try {
    localStorage.setItem(getRememberRoleStorageKey(cleanRole), JSON.stringify(entry));
    const map = readRememberedAccountsMap();
    const lookupKey = getAccountLookupKey(cleanRole, cleanEmail);
    if (lookupKey) {
      map[lookupKey] = entry;
      localStorage.setItem(REMEMBER_ACCOUNTS_KEY, JSON.stringify(map));
    }
  } catch {
    /* ignore storage errors */
  }
}

function clearRememberedAccount(role, emailStr) {
  const cleanRole = String(role || "").trim().toLowerCase();
  const cleanEmail = String(emailStr || "").trim();
  try {
    if (cleanRole) {
      localStorage.removeItem(getRememberRoleStorageKey(cleanRole));
    }
    if (cleanRole && cleanEmail) {
      const map = readRememberedAccountsMap();
      const lookupKey = getAccountLookupKey(cleanRole, cleanEmail);
      if (lookupKey && map[lookupKey]) {
        delete map[lookupKey];
        localStorage.setItem(REMEMBER_ACCOUNTS_KEY, JSON.stringify(map));
      }
    }
  } catch {
    /* ignore storage errors */
  }
}

function findRememberedAccount(role, emailStr) {
  const cleanRole = String(role || "").trim().toLowerCase();
  const cleanEmail = String(emailStr || "").trim();
  if (!cleanRole || !cleanEmail) return null;

  const lookupKey = getAccountLookupKey(cleanRole, cleanEmail);
  const map = readRememberedAccountsMap();
  if (lookupKey && map[lookupKey]?.remember) {
    return map[lookupKey];
  }

  try {
    const savedRole = JSON.parse(localStorage.getItem(getRememberRoleStorageKey(cleanRole)));
    if (
      savedRole &&
      savedRole.remember &&
      savedRole.email &&
      String(savedRole.email).trim().toLowerCase() === cleanEmail.toLowerCase()
    ) {
      const accepted = savedRole.termsAccepted !== false;
      return {
        ...savedRole,
        email: String(savedRole.email).trim(),
        role: cleanRole,
        remember: true,
        termsAccepted: accepted,
      };
    }
  } catch {
    /* ignore */
  }
  return null;
}

function getRememberedStateForRole(role) {
  const cleanRole = String(role || "").trim().toLowerCase();
  try {
    const saved = JSON.parse(localStorage.getItem(getRememberRoleStorageKey(cleanRole)));
    if (saved && saved.remember && saved.email) {
      const cleanEmail = String(saved.email).trim();
      const matchedAccount = findRememberedAccount(cleanRole, cleanEmail);
      const termsAccepted =
        saved.termsAccepted === true ||
        matchedAccount?.termsAccepted === true ||
        saved.termsAccepted === undefined;

      if (termsAccepted && saved.termsAccepted !== true) {
        saveRememberedAccount(cleanRole, cleanEmail, true);
      }

      return {
        email: cleanEmail,
        rememberMe: true,
        agreed: Boolean(termsAccepted),
      };
    }
  } catch {
    /* ignore */
  }
  return {
    email: "",
    rememberMe: false,
    agreed: false,
  };
}

/**
 * Subtle graphic & icon background inspired by the LogiSync Welcome Page
 * (Airship Express floating status cards + Haulx PH curved route lines + soft orange ambient glows).
 * No background photographs are used.
 */
function LogisticsGraphicBackground() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#f8fafc]" aria-hidden="true">
      {/* Soft warm orange & slate ambient glows */}
      <div className="absolute -left-32 -top-32 h-[420px] w-[420px] rounded-full bg-orange-500/10 blur-3xl" />
      <div className="absolute -bottom-36 -right-32 h-[460px] w-[460px] rounded-full bg-orange-400/10 blur-3xl" />
      <div className="absolute left-1/2 top-1/3 h-[520px] w-[720px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-gradient-to-tr from-orange-100/60 via-white to-amber-50/50 blur-2xl" />

      {/* Subtle technical dot grid pattern */}
      <div
        className="absolute inset-0 opacity-[0.45]"
        style={{
          backgroundImage: "radial-gradient(#cbd5e1 1px, transparent 1px)",
          backgroundSize: "24px 24px",
        }}
      />

      {/* Haulx PH–inspired curved logistics route SVG lines */}
      <svg
        className="absolute inset-0 h-full w-full text-orange-500/15"
        viewBox="0 0 1440 900"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
      >
        <path
          d="M-80 180 H320 C410 180 450 240 450 320 V580 C450 660 500 720 590 720 H1520"
          stroke="currentColor"
          strokeWidth="3"
          strokeDasharray="10 10"
        />
        <path
          d="M-60 740 H280 C370 740 420 680 420 600 V300 C420 220 480 160 570 160 H1500"
          stroke="currentColor"
          strokeWidth="2"
        />
        <circle cx="320" cy="180" r="6" className="fill-orange-400/40" />
        <circle cx="450" cy="450" r="8" className="fill-orange-500/35" />
        <circle cx="1120" cy="160" r="6" className="fill-orange-400/40" />
        <circle cx="1080" cy="720" r="7" className="fill-orange-500/35" />
      </svg>

      {/* Subtle watermark logistics icons in corners */}
      <div className="hidden xl:flex absolute left-[6%] top-[18%] flex-col gap-5">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white/90 px-4 py-3 shadow-lg shadow-slate-900/5 backdrop-blur-sm">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <Icon name="clipboard-check" className="text-base" />
          </span>
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Hub Verification</p>
            <p className="text-xs font-extrabold text-slate-800">Picked Up & Verified</p>
          </div>
        </div>

        <div className="ml-6 flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white/90 px-4 py-3 shadow-lg shadow-slate-900/5 backdrop-blur-sm">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-[#d9482b]">
            <Icon name="qr-code" className="text-base" />
          </span>
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Smart Dispatch</p>
            <p className="text-xs font-extrabold text-slate-800">QR Tracking Synced</p>
          </div>
        </div>
      </div>

      <div className="hidden xl:flex absolute bottom-[16%] left-[7%] items-center gap-3 rounded-2xl border border-slate-200/80 bg-white/90 px-4 py-3 shadow-lg shadow-slate-900/5 backdrop-blur-sm">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
          <Icon name="truck" className="text-base" />
        </span>
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Live Fleet</p>
          <p className="text-xs font-extrabold text-slate-800">Coordinator & Rider Sync</p>
        </div>
      </div>

      <div className="hidden xl:flex absolute right-[6%] top-[20%] items-center gap-3 rounded-2xl border border-slate-200/80 bg-white/90 px-4 py-3 shadow-lg shadow-slate-900/5 backdrop-blur-sm">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
          <Icon name="calendar-check" className="text-base" />
        </span>
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Retry Protection</p>
          <p className="text-xs font-extrabold text-slate-800">3-Day Reschedule Guard</p>
        </div>
      </div>

      <div className="hidden xl:flex absolute bottom-[18%] right-[6%] flex-col gap-4">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white/90 px-4 py-3 shadow-lg shadow-slate-900/5 backdrop-blur-sm">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-[#d9482b]">
            <Icon name="shield-check" className="text-base" />
          </span>
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Proof of Handoff</p>
            <p className="text-xs font-extrabold text-slate-800">Verified Parcel Records</p>
          </div>
        </div>
      </div>
    </div>
  );
}

const VALID_PORTAL_ROLES = ["coordinator", "seller", "rider"];

function determineInitialRole(paramRole, searchParams) {
  const cleanParam = String(paramRole || "").trim().toLowerCase();
  if (VALID_PORTAL_ROLES.includes(cleanParam)) {
    return cleanParam;
  }

  const queryRole = String(
    searchParams?.get?.("role") || searchParams?.get?.("portal") || ""
  ).trim().toLowerCase();
  if (VALID_PORTAL_ROLES.includes(queryRole)) {
    return queryRole;
  }

  try {
    const activeStored = String(localStorage.getItem("logisync_active_portal") || "").trim().toLowerCase();
    if (VALID_PORTAL_ROLES.includes(activeStored)) {
      return activeStored;
    }

    const accountsMap = readRememberedAccountsMap();
    for (const key of Object.keys(accountsMap)) {
      const entry = accountsMap[key];
      if (entry?.remember && entry?.role && VALID_PORTAL_ROLES.includes(entry.role)) {
        return entry.role;
      }
    }

    for (const r of VALID_PORTAL_ROLES) {
      const raw = localStorage.getItem(getRememberRoleStorageKey(r));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.remember && parsed?.email) {
          return r;
        }
      }
    }
  } catch {
    /* ignore storage read errors */
  }

  return "coordinator";
}

export default function Login({ portalRole: propPortalRole } = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const routeParams = useParams();
  const [searchParams, setSearchParams] = useSearchParams();

  const portalRole = propPortalRole || routeParams?.portalRole;
  const initialRole = determineInitialRole(portalRole, searchParams);

  // Welcome screen muna; kung galing sa logout o may direct param, deretso sa sign-in
  const [showIntro, setShowIntro] = useState(() => {
    try {
      if (location.state?.fromLogout || sessionStorage.getItem("logisync_intro_seen") === "true") {
        return false;
      }
    } catch {
      /* ignore */
    }
    const hasParam = Boolean(
      portalRole ||
      searchParams.get("role") ||
      searchParams.get("portal") ||
      searchParams.get("resetToken") ||
      searchParams.get("token")
    );
    return !hasParam;
  });

  const [selectedRole, setSelectedRole] = useState(initialRole);

  useEffect(() => {
    const cleanParam = String(portalRole || "").trim().toLowerCase();
    const queryRole = String(
      searchParams.get("role") || searchParams.get("portal") || ""
    ).trim().toLowerCase();

    const targetRole = VALID_PORTAL_ROLES.includes(cleanParam)
      ? cleanParam
      : VALID_PORTAL_ROLES.includes(queryRole)
        ? queryRole
        : null;

    if (targetRole && targetRole !== selectedRole) {
      setSelectedRole(targetRole);
    }
  }, [portalRole, searchParams, selectedRole]);

  const initialRemembered = getRememberedStateForRole(initialRole);

  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState(initialRemembered.email);
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(initialRemembered.rememberMe);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [agreed, setAgreed] = useState(initialRemembered.agreed);
  const [legalDocModal, setLegalDocModal] = useState(null); // "terms" | "privacy" | null
  const [contactOpen, setContactOpen] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [firstLoginModalData, setFirstLoginModalData] = useState(null);

  // Detect password reset token from URL
  const resetTokenFromUrl = searchParams.get("resetToken") || searchParams.get("token") || "";
  const [resetToken, setResetToken] = useState(resetTokenFromUrl);
  const [resetOpen, setResetOpen] = useState(Boolean(resetTokenFromUrl));

  useEffect(() => {
    const tokenInUrl = searchParams.get("resetToken") || searchParams.get("token") || "";
    if (tokenInUrl) {
      setResetToken(tokenInUrl);
      setResetOpen(true);
      setShowIntro(false); // open sign-in view directly when visiting reset link
    }
  }, [searchParams]);

  // Scrub any legacy stored password ciphertexts from localStorage on login page mount
  useEffect(() => {
    scrubLegacyRememberedSecrets();
  }, []);

  // Load saved Remember Me preference & Terms acceptance whenever active portal (selectedRole) changes
  useEffect(() => {
    try {
      localStorage.setItem("logisync_active_portal", selectedRole);
    } catch {
      /* ignore */
    }
    const remembered = getRememberedStateForRole(selectedRole);
    setEmail(remembered.email);
    setRememberMe(remembered.rememberMe);
    setAgreed(remembered.agreed);
    setLegalDocModal(null);
    try {
      const revokedMsg = sessionStorage.getItem("pt-session-revoked-msg");
      if (revokedMsg) {
        sessionStorage.removeItem("pt-session-revoked-msg");
        setError(revokedMsg);
        return;
      }
    } catch {
      /* ignore */
    }
    setError("");
  }, [selectedRole]);

  const handleRememberMeChange = (e) => {
    const checked = e.target.checked;
    setRememberMe(checked);
    if (!checked) {
      clearRememberedAccount(selectedRole, email);
    }
  };

  const handleResetSuccess = (msg) => {
    setResetOpen(false);
    setResetToken("");
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("resetToken");
    nextParams.delete("token");
    setSearchParams(nextParams, { replace: true });
    setSuccessMessage(msg || "Your password has been reset successfully. Please sign in with your new password.");
    setError("");
  };

  const handleCheckboxChange = (e) => {
    const checked = e.target.checked;
    setAgreed(checked);
    if (checked) {
      saveTermsRecord();
      setError("");
    } else {
      clearTermsRecord();
    }
  };

  const confirmAgree = () => {
    saveTermsRecord();
    setAgreed(true);
    setLegalDocModal(null);
    setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMessage("");
    if (!agreed) {
      setError("Please agree to our Terms and Conditions and Privacy Policy before signing in.");
      return;
    }
    setLoading(true);
    try {
      const data = await api("/auth/login", {
        method: "POST",
        body: {
          email: email.trim(),
          password,
          termsAccepted: true,
          policyVersion: POLICY_VERSION,
        },
      });

      // FIRST-TIME LOGIN PASSWORD SETUP DETECTION:
      if (data?.requireFirstLoginPasswordChange) {
        setFirstLoginModalData(data);
        return;
      }

      // AUTOMATIC ROLE DETECTION:
      // The backend detects the verified account role from the database.
      const actualRole = String(data?.user?.role || "").toLowerCase();
      const home = data?.redirectUrl || homePathForRole(actualRole);
      if (!home) {
        clearSession();
        setError("Your account does not have an authorized role. Please contact support.");
        return;
      }

      // Persist or remove Remember Me credentials + Terms acceptance upon successful login
      if (rememberMe) {
        saveTermsRecord();
        saveRememberedAccount(selectedRole, email.trim(), true);
      } else {
        clearRememberedAccount(selectedRole, email.trim());
      }

      saveSession(data);
      navigate(home, { replace: true });
    } catch (err) {
      clearSession();
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (showIntro) {
    return (
      <WelcomeIntro
        onComplete={() => {
          try {
            sessionStorage.setItem("logisync_intro_seen", "true");
          } catch {
            /* ignore */
          }
          setShowIntro(false);
        }}
      />
    );
  }

  const inputWrap =
    "flex items-center gap-2.5 sm:gap-3 border border-slate-200 rounded-xl px-3.5 sm:px-4 h-11 sm:h-12 bg-slate-50/60 transition duration-150 focus-within:bg-white focus-within:border-brand focus-within:ring-4 focus-within:ring-brand/15 hover:border-slate-300";

  return (
    <div className="relative flex min-h-[100dvh] w-full flex-col justify-between overflow-x-hidden">
      <LogisticsGraphicBackground />

      {/* Top Navigation Header matching the Welcome Page */}
      <header className="relative z-10 w-full border-b border-slate-200/70 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:gap-4 sm:px-6 sm:py-3 lg:px-8">
          <button
            type="button"
            onClick={() => setShowIntro(true)}
            className="flex min-w-0 shrink-0 items-center gap-2 text-left group sm:gap-3"
          >
            <img
              src={SPX_LOGO_DATA_URL}
              alt="SPX Express"
              draggable={false}
              className="h-5 w-auto shrink-0 object-contain transition-transform group-hover:scale-105 sm:h-9"
            />
            <span className="h-4 w-px shrink-0 bg-slate-200 sm:h-6" aria-hidden="true" />
            <div className="shrink-0 leading-none">
              <span className="block whitespace-nowrap text-[13.5px] font-extrabold tracking-tight text-slate-900 sm:text-lg">
                LogiSync
              </span>
              <span className="hidden text-[9px] font-bold uppercase tracking-widest text-brand sm:block">
                Verify &amp; Deliver
              </span>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setContactOpen(true)}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 transition hover:border-orange-200 hover:bg-orange-50 hover:text-[#d9482b] sm:px-3.5 sm:py-1.5 sm:text-xs"
            >
              <Icon name="headset" className="text-[10.5px] text-[#d9482b] sm:text-xs" />
              <span className="sm:hidden">Contact</span>
              <span className="hidden sm:inline">Contact Us</span>
            </button>
            <button
              type="button"
              onClick={() => setShowIntro(true)}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 transition hover:bg-slate-200 sm:px-3.5 sm:py-1.5 sm:text-xs"
            >
              <Icon name="arrow-left" className="text-[10px]" />
              <span className="sm:hidden">Back</span>
              <span className="hidden sm:inline">Back to Website</span>
            </button>
          </div>
        </div>
      </header>

      {/* Centered Sign-In Form */}
      <main className="relative z-10 mx-auto my-auto flex w-full max-w-[560px] flex-1 items-center justify-center px-4 py-5 sm:px-6 sm:py-10">
        <div className="w-full animate-popup overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-[0_24px_70px_rgba(15,23,42,0.08)]">
          {/* Top orange brand accent strip */}
          <div className="h-1.5 w-full bg-gradient-to-r from-[#d9482b] via-amber-500 to-[#c84227]" />

          <div className="px-5 py-5 sm:px-10 sm:py-8">
            {/* Logo + title */}
            <div className="mb-5 text-center sm:mb-6">
              <img
                src={SPX_LOGO_DATA_URL}
                alt="SPX Express"
                draggable={false}
                className="mx-auto mb-2.5 h-9 w-auto object-contain sm:mb-3 sm:h-12"
              />
              <h1 className="text-[20px] font-extrabold tracking-tight text-slate-900 sm:text-2xl">LogiSync</h1>
              <p className="mt-1 text-[12.5px] text-slate-500 sm:text-sm">Sign in to access your LogiSync account</p>
            </div>

            <form onSubmit={handleSubmit} noValidate name="login" method="POST" action="#">
              {/* Email / Username field */}
              <div className="mb-3.5 sm:mb-4">
                <label htmlFor="email" className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-600 sm:text-xs">
                  Email / Username
                </label>
                <div className={inputWrap}>
                  <Icon name="mail" className="shrink-0 text-[15px] text-slate-400 sm:text-base" />
                  <input
                    id="email"
                    name="email"
                    type="text"
                    inputMode="email"
                    autoComplete="username"
                    required
                    value={email}
                    onChange={(e) => {
                      const v = e.target.value;
                      setEmail(v);
                      const matched = findRememberedAccount(selectedRole, v);
                      if (matched && matched.remember && matched.termsAccepted) {
                        setRememberMe(true);
                        setAgreed(true);
                      } else {
                        setAgreed(false);
                      }
                    }}
                    placeholder="Enter your email or username"
                    className="min-w-0 flex-1 bg-transparent text-[13px] text-slate-800 outline-none placeholder:text-slate-400 sm:text-[15px]"
                  />
                </div>
              </div>

              {/* Password field */}
              <div className="mb-3.5 sm:mb-4">
                <label htmlFor="password" className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-600 sm:text-xs">
                  Password
                </label>
                <div className={inputWrap}>
                  <Icon name="lock" className="shrink-0 text-[15px] text-slate-400 sm:text-base" />
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                    }}
                    placeholder="Enter your password"
                    className="min-w-0 flex-1 bg-transparent text-[13px] text-slate-800 outline-none placeholder:text-slate-400 sm:text-[15px]"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((v) => !v)}
                    className="p-1 text-[15px] text-slate-400 transition-colors hover:text-slate-700 focus:outline-none sm:text-base"
                  >
                    <Icon name={showPassword ? "eye-off" : "eye"} />
                  </button>
                </div>

                {/* Remember me */}
                <div className="mt-2.5 flex items-center text-[11.5px] sm:text-xs">
                  <label className="flex cursor-pointer select-none items-center gap-2 text-slate-600 transition-colors hover:text-slate-800">
                    <input
                      id="remember-me"
                      name="rememberMe"
                      type="checkbox"
                      checked={rememberMe}
                      onChange={handleRememberMeChange}
                      className="h-3.5 w-3.5 cursor-pointer rounded border-slate-300 accent-brand sm:h-4 sm:w-4"
                    />
                    <span className="font-medium">Remember me</span>
                  </label>
                </div>
              </div>

              {/* Success message (e.g. after password reset) */}
              {successMessage && (
                <div
                  role="status"
                  className="mb-4 flex animate-popup items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-700"
                >
                  <Icon name="circle-check" className="mt-0.5 shrink-0 text-sm text-emerald-600" />
                  <span className="leading-snug">{successMessage}</span>
                </div>
              )}

              {/* Error message */}
              {error && (
                <div
                  role="alert"
                  className="mb-4 flex animate-popup items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-600"
                >
                  <Icon name="circle-alert" className="mt-0.5 shrink-0 text-sm" />
                  <span className="leading-snug">{error}</span>
                </div>
              )}

              {/* Terms and Conditions & Privacy Policy agreement checkbox */}
              <div className="mb-4 flex items-start gap-2 text-[11.5px] leading-relaxed text-slate-600 sm:mb-5 sm:gap-2.5 sm:text-xs">
                <input
                  id="legal-agreement-checkbox"
                  type="checkbox"
                  checked={agreed}
                  onChange={handleCheckboxChange}
                  aria-describedby="terms-hint"
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-slate-300 accent-brand sm:h-4 sm:w-4"
                />
                <label
                  htmlFor="legal-agreement-checkbox"
                  id="terms-hint"
                  className="cursor-pointer select-none"
                >
                  By signing in, you agree to our{" "}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setLegalDocModal("terms");
                    }}
                    className="font-bold text-brand underline underline-offset-2 transition-colors hover:text-brand-dark"
                  >
                    Terms and Conditions
                  </button>{" "}
                  and{" "}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setLegalDocModal("privacy");
                    }}
                    className="font-bold text-brand underline underline-offset-2 transition-colors hover:text-brand-dark"
                  >
                    Privacy Policy
                  </button>
                  .
                </label>
              </div>

              {/* Submit button */}
              <button
                type="submit"
                disabled={loading || !agreed}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3 text-[14px] font-extrabold text-white shadow-lg shadow-orange-500/25 transition duration-150 hover:bg-brand-dark active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none disabled:active:scale-100 sm:gap-2.5 sm:py-3.5 sm:text-base"
              >
                {loading ? (
                  <>
                    <Icon name="loader-2" className="text-sm animate-spin sm:text-base" />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <>
                    <span>Sign In</span>
                    <Icon name="arrow-right" className="text-xs" />
                  </>
                )}
              </button>

              {/* Forgot password */}
              <div className="mt-3.5 flex justify-end sm:mt-4">
                <button
                  type="button"
                  onClick={() => {
                    const trimmed = email.trim();
                    if (!trimmed || !/^\S+@\S+\.\S+$/.test(trimmed)) {
                      setError("Please enter your registered email address first before resetting your password.");
                      return;
                    }
                    setError("");
                    setForgotOpen(true);
                  }}
                  className="text-[11.5px] font-bold text-brand transition-colors hover:text-brand-dark sm:text-xs"
                >
                  Forgot password?
                </button>
              </div>
            </form>

            {/* Information notice + SPX Express Branding + Footer */}
            <div className="mt-5 border-t border-slate-100 pt-3.5 sm:mt-6 sm:pt-4">
              <p className="mb-3 flex items-start gap-2 text-[11px] leading-snug text-slate-500 sm:text-xs">
                <Icon name="info" className="mt-0.5 shrink-0 text-[13px] text-brand sm:text-sm" />
                <span>Seller and Rider accounts are created and managed by the Hub Coordinator.</span>
              </p>

              {/* "Developed for: SPX Express" branding below the sign-in form */}
              <div className="mb-2.5 flex items-center justify-center gap-2 rounded-xl border border-slate-100 bg-slate-50/90 px-4 py-1.5 sm:mb-3 sm:gap-2.5 sm:py-2">
                <span className="text-[11px] font-semibold tracking-wide text-slate-500 sm:text-xs">
                  Developed for:
                </span>
                <img
                  src={SPX_LOGO_DATA_URL}
                  alt="SPX Express"
                  draggable={false}
                  className="h-5 w-auto object-contain sm:h-6"
                />
              </div>

              <footer className="text-center text-[10px] font-medium text-slate-400 sm:text-[11px]">
                © 2026 {COPYRIGHT_OWNER}. All rights reserved.
              </footer>
            </div>
          </div>
        </div>
      </main>

      {/* Modals */}
      <TermsModal
        open={Boolean(legalDocModal)}
        initialTab={legalDocModal || "terms"}
        alreadyAccepted={agreed}
        onAgree={confirmAgree}
        onClose={() => setLegalDocModal(null)}
      />
      <ContactUsModal open={contactOpen} onClose={() => setContactOpen(false)} />
      <ForgotPasswordModal
        open={forgotOpen}
        defaultEmail={email}
        onClose={() => setForgotOpen(false)}
      />
      <FirstLoginModal
        open={Boolean(firstLoginModalData)}
        firstLoginData={firstLoginModalData}
        onClose={() => setFirstLoginModalData(null)}
        onSuccess={(authData) => {
          setFirstLoginModalData(null);
          if (rememberMe) {
            saveTermsRecord();
            saveRememberedAccount(selectedRole, email.trim(), true);
          } else {
            clearRememberedAccount(selectedRole, email.trim());
          }
          const actualRole = String(authData?.user?.role || "").toLowerCase();
          const home = authData?.redirectUrl || homePathForRole(actualRole);
          navigate(home || "/dashboard", { replace: true });
        }}
      />
      <ResetPasswordModal
        open={resetOpen}
        token={resetToken}
        onClose={() => {
          setResetOpen(false);
          setResetToken("");
          const nextParams = new URLSearchParams(searchParams);
          nextParams.delete("resetToken");
          nextParams.delete("token");
          setSearchParams(nextParams, { replace: true });
        }}
        onSuccess={handleResetSuccess}
        onRequestNewLink={() => {
          setResetOpen(false);
          setForgotOpen(true);
        }}
      />
    </div>
  );
}
