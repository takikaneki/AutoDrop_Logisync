const STANDARD_SHOP_CATEGORIES = [
  "Clothes",
  "Shoes",
  "Accessories",
  "Electronics",
];

const DISCREET_CATEGORY = "Discreet";

const VALID_SHOP_CATEGORIES = [
  ...STANDARD_SHOP_CATEGORIES,
  DISCREET_CATEGORY,
];

// Map case-insensitively to canonical label
const CANONICAL_MAP = new Map(
  VALID_SHOP_CATEGORIES.map((c) => [c.toLowerCase(), c])
);

function parseRawCategories(input) {
  if (Array.isArray(input)) return input;
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return trimmed
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * Normalizes a stored DB value (JSONB array / string / null) into a deduplicated array
 * of valid canonical shop category names.
 */
function normalizeShopCategories(input) {
  const raw = parseRawCategories(input);
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const canonical = CANONICAL_MAP.get(String(item || "").trim().toLowerCase());
    if (canonical && !seen.has(canonical)) {
      seen.add(canonical);
      out.push(canonical);
    }
  }
  return out;
}

/**
 * Strictly validates Coordinator-submitted shop categories for a Seller account.
 * Enforces:
 *  - Every category must be in VALID_SHOP_CATEGORIES (Clothes, Shoes, Accessories, Electronics, Discreet)
 *  - At least one category is required (when required=true)
 *  - "Discreet" is strictly exclusive and CANNOT be combined with any other category
 */
function validateShopCategories(input, { required = true } = {}) {
  const raw = parseRawCategories(input);
  const cleaned = [];
  const seen = new Set();

  for (const item of raw) {
    const str = String(item || "").trim();
    if (!str) continue;
    const canonical = CANONICAL_MAP.get(str.toLowerCase());
    if (!canonical) {
      return {
        valid: false,
        code: "INVALID_SHOP_CATEGORY",
        message: `Invalid shop category "${str}". Allowed categories: ${VALID_SHOP_CATEGORIES.join(", ")}.`,
      };
    }
    if (!seen.has(canonical)) {
      seen.add(canonical);
      cleaned.push(canonical);
    }
  }

  if (required && cleaned.length === 0) {
    return {
      valid: false,
      code: "SHOP_CATEGORY_REQUIRED",
      message: "Please assign at least one shop category for this seller account.",
    };
  }

  if (cleaned.includes(DISCREET_CATEGORY) && cleaned.length > 1) {
    return {
      valid: false,
      code: "INVALID_CATEGORY_COMBINATION",
      message: "The Discreet category is exclusive and cannot be combined with other shop categories.",
    };
  }

  return {
    valid: true,
    categories: cleaned,
    isDiscreetShop: cleaned.length === 1 && cleaned[0] === DISCREET_CATEGORY,
  };
}

function isDiscreetShopCategories(input) {
  const normalized = normalizeShopCategories(input);
  return normalized.length === 1 && normalized[0] === DISCREET_CATEGORY;
}

module.exports = {
  STANDARD_SHOP_CATEGORIES,
  DISCREET_CATEGORY,
  VALID_SHOP_CATEGORIES,
  normalizeShopCategories,
  validateShopCategories,
  isDiscreetShopCategories,
};
