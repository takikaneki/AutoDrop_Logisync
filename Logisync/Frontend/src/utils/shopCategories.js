export const STANDARD_SHOP_CATEGORIES = [
  "Clothes",
  "Shoes",
  "Accessories",
  "Electronics",
];

export const DISCREET_CATEGORY = "Discreet";

export const VALID_SHOP_CATEGORIES = [
  ...STANDARD_SHOP_CATEGORIES,
  DISCREET_CATEGORY,
];

export const SHOP_CATEGORY_META = {
  Clothes: { icon: "shirt", desc: "Apparel, garments, and wearables" },
  Shoes: { icon: "tag", desc: "Footwear and sneakers" },
  Accessories: { icon: "sparkles", desc: "Bags, watches, jewelry, and accessories" },
  Electronics: { icon: "smartphone", desc: "Gadgets, devices, and tech accessories" },
  Discreet: {
    icon: "shield-check",
    desc: "Exclusive privacy category — cannot be combined with other categories",
    exclusive: true,
  },
};

export function normalizeShopCategories(input) {
  let list = [];
  if (Array.isArray(input)) {
    list = input;
  } else if (typeof input === "string" && input.trim()) {
    try {
      const parsed = JSON.parse(input);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = input.split(",").map((s) => s.trim());
    }
  }
  const map = new Map(VALID_SHOP_CATEGORIES.map((c) => [c.toLowerCase(), c]));
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const canonical = map.get(String(item || "").trim().toLowerCase());
    if (canonical && !seen.has(canonical)) {
      seen.add(canonical);
      out.push(canonical);
    }
  }
  return out;
}

export function isDiscreetShop(categories) {
  const norm = normalizeShopCategories(categories);
  return norm.length === 1 && norm[0] === DISCREET_CATEGORY;
}

/**
 * Toggles a shop category while strictly enforcing the exclusive Discreet rule:
 * - Selecting "Discreet" deselects all other categories and sets ["Discreet"].
 * - Selecting any standard category removes "Discreet" if it was previously selected.
 */
export function toggleShopCategory(current, category) {
  const norm = normalizeShopCategories(current);
  if (category === DISCREET_CATEGORY) {
    return norm.includes(DISCREET_CATEGORY) ? [] : [DISCREET_CATEGORY];
  }
  const withoutDiscreet = norm.filter((c) => c !== DISCREET_CATEGORY);
  if (withoutDiscreet.includes(category)) {
    return withoutDiscreet.filter((c) => c !== category);
  }
  return [...withoutDiscreet, category];
}
