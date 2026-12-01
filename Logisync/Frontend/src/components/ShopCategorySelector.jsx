import Icon from "./Icon.jsx";
import {
  DISCREET_CATEGORY,
  SHOP_CATEGORY_META,
  STANDARD_SHOP_CATEGORIES,
  normalizeShopCategories,
  toggleShopCategory,
} from "../utils/shopCategories.js";

export function ShopCategoryBadges({ categories, emptyText = "Unassigned" }) {
  const list = normalizeShopCategories(categories);
  if (!list.length) {
    return (
      <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500 dark:bg-night-head dark:text-[#a8a098]">
        {emptyText}
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {list.map((cat) => {
        const isDiscreet = cat === DISCREET_CATEGORY;
        return (
          <span
            key={cat}
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
              isDiscreet
                ? "bg-purple-100 text-purple-800 dark:bg-purple-950/50 dark:text-purple-300"
                : "bg-[#fff1e9] text-brand dark:bg-brand/15 dark:text-[#ffb58a]"
            }`}
          >
            {isDiscreet && <Icon name="shield-check" className="text-[10px]" />}
            {cat}
          </span>
        );
      })}
    </span>
  );
}

/**
 * Reusable Shop Categories picker enforcing the exclusive Discreet rule:
 * - Standard categories (Clothes, Shoes, Accessories, Electronics) can be combined.
 * - Discreet is exclusive and cannot be combined with any other category.
 */
export default function ShopCategorySelector({
  value = [],
  onChange,
  error = "",
  showFutureNote = false,
}) {
  const selected = normalizeShopCategories(value);
  const discreetActive = selected.includes(DISCREET_CATEGORY);
  const hasStandard = selected.some((c) => c !== DISCREET_CATEGORY);

  const handleToggle = (cat) => {
    onChange?.(toggleShopCategory(selected, cat));
  };

  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-[#555] dark:text-[#d1c9c2]">
          Shop categories <span className="text-brand">*</span>
        </span>
        <span className="text-[11px] text-[#888] dark:text-[#a8a098]">
          {discreetActive
            ? "Exclusive Discreet shop selected"
            : "Select one or more standard categories, or Discreet only"}
        </span>
      </div>

      {/* Standard combinable categories */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STANDARD_SHOP_CATEGORIES.map((cat) => {
          const active = selected.includes(cat);
          const meta = SHOP_CATEGORY_META[cat] || {};
          return (
            <button
              key={cat}
              type="button"
              onClick={() => handleToggle(cat)}
              aria-pressed={active}
              className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-[12.5px] font-bold transition ${
                active
                  ? "border-brand bg-[#fff2ea] text-brand shadow-xs dark:border-brand dark:bg-brand/15 dark:text-[#ffb58a]"
                  : discreetActive
                    ? "border-[#e5e8ee] bg-slate-50/70 text-[#94a3b8] hover:border-brand/50 hover:text-brand dark:border-night-line dark:bg-night-head/40 dark:text-[#7c746e]"
                    : "border-[#e5e8ee] bg-white text-[#475569] hover:border-brand/60 hover:text-brand dark:border-night-line dark:bg-night-panel dark:text-[#d1c9c2]"
              }`}
            >
              <Icon name={meta.icon || "tag"} className="text-[13px]" />
              <span>{cat}</span>
            </button>
          );
        })}
      </div>

      {/* Exclusive Discreet category */}
      <button
        type="button"
        onClick={() => handleToggle(DISCREET_CATEGORY)}
        aria-pressed={discreetActive}
        className={`mt-2 flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
          discreetActive
            ? "border-purple-500 bg-purple-50 text-purple-900 shadow-xs dark:border-purple-400 dark:bg-purple-950/40 dark:text-purple-200"
            : hasStandard
              ? "border-dashed border-[#e2e8f0] bg-slate-50/60 text-[#64748b] hover:border-purple-400 hover:text-purple-700 dark:border-night-line dark:bg-night-head/40 dark:text-[#a8a098]"
              : "border-[#e5e8ee] bg-white text-[#475569] hover:border-purple-400 hover:text-purple-700 dark:border-night-line dark:bg-night-panel dark:text-[#d1c9c2]"
        }`}
      >
        <span className="flex items-center gap-2.5">
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[13px] ${
              discreetActive
                ? "bg-purple-600 text-white"
                : "bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300"
            }`}
          >
            <Icon name="shield-check" />
          </span>
          <span>
            <strong className="block text-[12.5px]">Discreet (Exclusive Category)</strong>
            <span className="block text-[11px] opacity-80">
              Cannot be combined with other categories. Parcels use general descriptions and packaging-only sealing videos.
            </span>
          </span>
        </span>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
            discreetActive
              ? "bg-purple-600 text-white"
              : "bg-slate-100 text-slate-500 dark:bg-night-head dark:text-[#a8a098]"
          }`}
        >
          {discreetActive ? "Selected" : "Exclusive"}
        </span>
      </button>

      {showFutureNote && (
        <p className="mt-1.5 text-[11.5px] text-[#64748b] dark:text-[#a8a098]">
          <Icon name="info" className="mr-1 text-brand" />
          Changes to assigned shop categories only affect future parcel registrations. Existing parcel records retain their original category.
        </p>
      )}

      {error && (
        <p role="alert" className="mt-1 text-[12px] text-[#d94747]">
          {error}
        </p>
      )}
    </div>
  );
}
