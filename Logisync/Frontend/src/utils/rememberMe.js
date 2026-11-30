/**
 * LogiSync Remember-Me Store (Email / Identifier Only)
 *
 * Security policy (SEC-10):
 * - Passwords are NEVER stored in localStorage or sessionStorage in plaintext,
 *   obfuscated, or client-side encrypted form.
 * - Only the user's non-sensitive login identifier (email/username) and
 *   Remember-Me preference are persisted. Password autofill is delegated
 *   exclusively to the browser/OS password manager via standard autocomplete
 *   attributes (`autoComplete="username"` / `autoComplete="current-password"`).
 * - Automatically scrubs any legacy password/cipher properties from existing
 *   localStorage entries on read or mount.
 */

const STORAGE_PREFIX = "logisync_remember_";
const UNIFIED_KEY = "logisync_remember_user";
const ACCOUNTS_MAP_KEY = "logisync_remembered_accounts";
const KNOWN_ROLES = ["coordinator", "seller", "rider"];

function stripSensitiveFields(obj) {
  if (!obj || typeof obj !== "object") return { cleaned: obj, hadSecret: false };
  const hasSecret =
    Object.prototype.hasOwnProperty.call(obj, "cipher") ||
    Object.prototype.hasOwnProperty.call(obj, "password") ||
    Object.prototype.hasOwnProperty.call(obj, "encryptedPassword");
  if (!hasSecret) return { cleaned: obj, hadSecret: false };

  const cleaned = { ...obj };
  delete cleaned.cipher;
  delete cleaned.password;
  delete cleaned.encryptedPassword;
  return { cleaned, hadSecret: true };
}

/**
 * Scrub any legacy stored password/cipher fields from all Remember-Me keys.
 */
export function scrubLegacyRememberedSecrets() {
  if (typeof localStorage === "undefined") return;

  const singleKeys = [
    UNIFIED_KEY,
    ...KNOWN_ROLES.map((role) => `${STORAGE_PREFIX}${role}`),
  ];

  for (const key of singleKeys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const { cleaned, hadSecret } = stripSensitiveFields(parsed);
      if (hadSecret) {
        if (cleaned?.remember && cleaned?.email) {
          localStorage.setItem(key, JSON.stringify(cleaned));
        } else {
          localStorage.removeItem(key);
        }
      }
    } catch {
      /* ignore malformed entries */
    }
  }

  try {
    const rawMap = localStorage.getItem(ACCOUNTS_MAP_KEY);
    if (rawMap) {
      const parsedMap = JSON.parse(rawMap);
      if (parsedMap && typeof parsedMap === "object") {
        let modified = false;
        for (const k of Object.keys(parsedMap)) {
          const { cleaned, hadSecret } = stripSensitiveFields(parsedMap[k]);
          if (hadSecret) {
            parsedMap[k] = cleaned;
            modified = true;
          }
        }
        if (modified) {
          localStorage.setItem(ACCOUNTS_MAP_KEY, JSON.stringify(parsedMap));
        }
      }
    }
  } catch {
    /* ignore */
  }
}

/**
 * Save remembered login identifier (email/username ONLY — never password).
 */
export async function saveRememberedCredentials(arg1, arg2, _arg3) {
  let role = "unified";
  let email = "";

  if (arguments.length >= 3) {
    role = arg1 || "unified";
    email = arg2;
  } else {
    email = arg1;
  }

  const cleanEmail = String(email || "").trim();
  if (!cleanEmail) {
    clearRememberedCredentials();
    return;
  }

  try {
    const record = {
      remember: true,
      email: cleanEmail,
      savedAt: Date.now(),
    };
    localStorage.setItem(UNIFIED_KEY, JSON.stringify(record));
    if (role && role !== "unified") {
      localStorage.setItem(`${STORAGE_PREFIX}${role}`, JSON.stringify(record));
    }
  } catch {
    /* ignore storage write failures in private browsing */
  }
}

/**
 * Retrieve remembered login identifier (email only; password is always "").
 * Automatically scrubs any legacy cipher/password property if encountered.
 */
export async function getRememberedCredentials(preferredRole) {
  const keysToTry = [];
  if (preferredRole && preferredRole !== "unified" && preferredRole !== "user") {
    keysToTry.push(`${STORAGE_PREFIX}${preferredRole}`);
  }
  keysToTry.push(UNIFIED_KEY);
  for (const r of KNOWN_ROLES) {
    keysToTry.push(`${STORAGE_PREFIX}${r}`);
  }

  for (const key of keysToTry) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.remember || !parsed.email) continue;

      const { cleaned, hadSecret } = stripSensitiveFields(parsed);
      if (hadSecret) {
        localStorage.setItem(key, JSON.stringify(cleaned));
      }

      return {
        remember: true,
        email: String(cleaned.email).trim(),
        password: "",
      };
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * Remove remembered login identifiers.
 */
export function clearRememberedCredentials(role) {
  try {
    localStorage.removeItem(UNIFIED_KEY);
    for (const r of KNOWN_ROLES) {
      localStorage.removeItem(`${STORAGE_PREFIX}${r}`);
    }
    if (role) {
      localStorage.removeItem(`${STORAGE_PREFIX}${role}`);
    }
  } catch {
    /* ignore */
  }
}
