const crypto = require("crypto");
let cloudinary = null;
try {
  cloudinary = require("cloudinary").v2;
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
  });
} catch {
  // Cloudinary package optional/fallback if not yet installed
}
const { pool, rawPool } = require("../config/database");
const { logAudit } = require("../utils/audit");
const {
  ensureDuplicateClaimSchema,
  recordDuplicateClaimAlert
} = require("../utils/duplicateClaimAlerts");
const {
  validateVideoBuffer,
  validateDeliveryProofImage
} = require("../middleware/upload");
const {
  STANDARD_SHOP_CATEGORIES,
  DISCREET_CATEGORY,
  VALID_SHOP_CATEGORIES,
  normalizeShopCategories,
  isDiscreetShopCategories
} = require("../utils/shopCategories");

const VALID_CONTENT_CATEGORIES = [
  ...VALID_SHOP_CATEGORIES,
  // Legacy categories preserved for existing/historical records
  "Clothing and Accessories",
  "Beauty and Personal Care",
  "Health and Wellness Products",
  "Personal or Intimate Products",
  "Electronics and Gadgets",
  "Household Items",
  "Other"
];

const DISCREET_ELIGIBLE_CATEGORIES = new Set([DISCREET_CATEGORY]);

async function resolveSellerCategoryPolicy(sellerId, requestedCategory, requestedDiscrete = false) {
  const [rows] = await pool.query(
    "SELECT shop_categories FROM users WHERE user_id = ? LIMIT 1",
    [sellerId]
  );
  const assignedCategories = normalizeShopCategories(rows[0]?.shop_categories);
  const isDiscreetShop = isDiscreetShopCategories(assignedCategories);
  const rawCat = String(requestedCategory || "").trim();

  // 1. Exclusive Discreet Shop Seller
  if (isDiscreetShop) {
    if (rawCat && rawCat.toLowerCase() !== DISCREET_CATEGORY.toLowerCase()) {
      return {
        valid: false,
        status: 400,
        code: "CATEGORY_NOT_ALLOWED_FOR_SHOP",
        message: "Your shop is exclusively assigned to the Discreet category. Parcels must be registered under Discreet."
      };
    }
    return {
      valid: true,
      contentCategory: DISCREET_CATEGORY,
      isDiscrete: true,
      discreetStatus: "APPROVED",
      discreetReason: "Exclusive Discreet shop category",
      assignedCategories
    };
  }

  // 2. Non-Discreet Seller cannot register Discreet parcels
  if (rawCat.toLowerCase() === DISCREET_CATEGORY.toLowerCase() || Boolean(requestedDiscrete)) {
    return {
      valid: false,
      status: 403,
      code: "DISCREET_CATEGORY_FORBIDDEN",
      message: "Your shop is not assigned to the Discreet category. Only exclusively Discreet shops may register discreet parcels."
    };
  }

  // 3. Standard Seller with explicit assigned shop categories
  if (assignedCategories.length > 0) {
    const matched = assignedCategories.find((c) => c.toLowerCase() === rawCat.toLowerCase());
    if (!matched) {
      return {
        valid: false,
        status: 400,
        code: "CATEGORY_NOT_ALLOWED_FOR_SHOP",
        message: `Please select a category assigned to your shop (${assignedCategories.join(", ")}).`
      };
    }
    return {
      valid: true,
      contentCategory: matched,
      isDiscrete: false,
      discreetStatus: "NOT_REQUESTED",
      discreetReason: "",
      assignedCategories
    };
  }

  // 4. Legacy Seller with no shop_categories assigned yet: allow standard/legacy categories (never Discreet)
  const legacyAllowed = VALID_CONTENT_CATEGORIES.filter((c) => c !== DISCREET_CATEGORY);
  const matchedLegacy = legacyAllowed.find((c) => c.toLowerCase() === rawCat.toLowerCase());
  if (!matchedLegacy) {
    return {
      valid: false,
      status: 400,
      code: "INVALID_CONTENT_CATEGORY",
      message: `Please select a valid parcel content category (${STANDARD_SHOP_CATEGORIES.join(", ")}).`
    };
  }
  return {
    valid: true,
    contentCategory: matchedLegacy,
    isDiscrete: false,
    discreetStatus: "NOT_REQUESTED",
    discreetReason: "",
    assignedCategories: []
  };
}

const PROHIBITED_OR_HIGH_RISK_KEYWORDS = [
  "weapon",
  "gun",
  "firearm",
  "ammo",
  "ammunition",
  "explosive",
  "firework",
  "flammable",
  "acid",
  "poison",
  "toxic",
  "narcotic",
  "marijuana",
  "weed",
  "cocaine",
  "meth",
  "illegal",
  "contraband",
  "counterfeit",
  "fake id",
  "passport",
  "cash",
  "banknote",
  "live animal",
  "lighter fluid",
  "butane",
  "knife",
  "blade",
  "taser"
];

const EVASIVE_DISCREET_PHRASES = [
  "none of your business",
  "dont look",
  "don't look",
  "no video",
  "skip verification",
  "bypass",
  "secret item",
  "just approve",
  "confidential do not open",
  "nothing to see"
];

let customerSchemaReady = false;
let customerSchemaPromise = null;

async function ensureCustomerSchema() {
  if (customerSchemaReady) return;
  if (customerSchemaPromise) return customerSchemaPromise;
  customerSchemaPromise = (async () => {
    try {
      await rawPool.query(`
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS receiver_address VARCHAR(500);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS receiver_house_number VARCHAR(100);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS receiver_street VARCHAR(150);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS receiver_barangay VARCHAR(150);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS receiver_city VARCHAR(150);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS receiver_province VARCHAR(150);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS content_category VARCHAR(100);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS other_category_description VARCHAR(255);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS discrete_item BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS discreet_reason VARCHAR(500);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS discreet_status VARCHAR(30) NOT NULL DEFAULT 'NOT_REQUESTED';
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS discreet_review_remarks VARCHAR(500);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS discreet_reviewed_at TIMESTAMPTZ;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS discreet_reviewed_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL ON UPDATE CASCADE;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS declaration_flagged BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS declaration_flag_reason VARCHAR(500);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS delivery_proof TEXT;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS scheduled_for VARCHAR(20);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS rescheduled BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS reschedule_count INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS return_to_hub BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS return_to_hub_at TIMESTAMPTZ;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS return_coordinated BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS return_note VARCHAR(500);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS last_failure VARCHAR(500);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS delivery_attempts TEXT;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS is_cod BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS payment_method VARCHAR(30) NOT NULL DEFAULT 'NON_COD';
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS delivery_hold BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS delivery_hold_reason VARCHAR(255);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS delivery_hold_until TIMESTAMPTZ;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS delivery_hold_at TIMESTAMPTZ;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS rth_status VARCHAR(50);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS rth_requested_at TIMESTAMPTZ;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS rth_requested_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL ON UPDATE CASCADE;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS rth_reason VARCHAR(500);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS rth_confirmed_at TIMESTAMPTZ;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS rth_confirmed_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL ON UPDATE CASCADE;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS rth_confirmed_notes VARCHAR(500);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS next_day_attempt_count INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS last_attempt_at TIMESTAMPTZ;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(100);
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS archived_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL ON UPDATE CASCADE;
        ALTER TABLE parcels ADD COLUMN IF NOT EXISTS archived_by_name VARCHAR(100);
        CREATE INDEX IF NOT EXISTS idx_parcels_is_archived ON parcels(is_archived, archived_at DESC);

        ALTER TABLE parcels DROP CONSTRAINT IF EXISTS parcels_status_check;
        ALTER TABLE parcels DROP CONSTRAINT IF EXISTS parcels_delivery_status_check;

        CREATE TABLE IF NOT EXISTS parcel_history (
          history_id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          parcel_id VARCHAR(50) NOT NULL REFERENCES parcels(parcel_id) ON DELETE CASCADE,
          transaction_number VARCHAR(100),
          previous_status VARCHAR(50),
          new_status VARCHAR(50) NOT NULL,
          actor_id INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
          actor_name VARCHAR(100) NOT NULL,
          actor_role VARCHAR(30) NOT NULL,
          reason VARCHAR(500),
          notes TEXT,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_parcel_history_parcel_id ON parcel_history(parcel_id);

        CREATE TABLE IF NOT EXISTS rider_incidents (
          incident_id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          rider_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE ON UPDATE CASCADE,
          incident_type VARCHAR(100) NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          status VARCHAR(30) NOT NULL DEFAULT 'REPORTED' CHECK (status IN ('REPORTED', 'CONFIRMED', 'RESOLVED')),
          hold_active BOOLEAN NOT NULL DEFAULT TRUE,
          hold_until TIMESTAMPTZ,
          coordinator_id INTEGER REFERENCES users(user_id) ON DELETE SET NULL ON UPDATE CASCADE,
          coordinator_action VARCHAR(50),
          coordinator_notes TEXT,
          action_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_rider_incidents_rider ON rider_incidents(rider_id);
        CREATE INDEX IF NOT EXISTS idx_rider_incidents_status ON rider_incidents(status);

        CREATE TABLE IF NOT EXISTS seller_parcel_drafts (
          seller_id INTEGER PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE ON UPDATE CASCADE,
          draft_id VARCHAR(80) NOT NULL,
          client_updated_at BIGINT NOT NULL DEFAULT 0,
          draft_data JSONB NOT NULL DEFAULT '{}'::jsonb,
          photo_meta JSONB,
          photo_data_url TEXT,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS seller_customers (
          customer_id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
          seller_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE ON UPDATE CASCADE,
          normalized_name VARCHAR(150) NOT NULL,
          receiver_name VARCHAR(150) NOT NULL,
          receiver_contact VARCHAR(50) NOT NULL DEFAULT '',
          receiver_address VARCHAR(500) NOT NULL DEFAULT '',
          receiver_house_number VARCHAR(100) NOT NULL DEFAULT '',
          receiver_street VARCHAR(150) NOT NULL DEFAULT '',
          receiver_barangay VARCHAR(150) NOT NULL DEFAULT '',
          receiver_city VARCHAR(150) NOT NULL DEFAULT '',
          receiver_province VARCHAR(150) NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT uq_seller_customer_name UNIQUE (seller_id, normalized_name)
        );

        ALTER TABLE seller_customers ADD COLUMN IF NOT EXISTS receiver_house_number VARCHAR(100) NOT NULL DEFAULT '';
        ALTER TABLE seller_customers ADD COLUMN IF NOT EXISTS receiver_street VARCHAR(150) NOT NULL DEFAULT '';
        ALTER TABLE seller_customers ADD COLUMN IF NOT EXISTS receiver_barangay VARCHAR(150) NOT NULL DEFAULT '';
        ALTER TABLE seller_customers ADD COLUMN IF NOT EXISTS receiver_city VARCHAR(150) NOT NULL DEFAULT '';
        ALTER TABLE seller_customers ADD COLUMN IF NOT EXISTS receiver_province VARCHAR(150) NOT NULL DEFAULT '';

        CREATE INDEX IF NOT EXISTS idx_seller_customers_seller ON seller_customers(seller_id);
      `);
      customerSchemaReady = true;
    } catch (err) {
      console.warn("ensureCustomerSchema warning:", err.message);
    } finally {
      customerSchemaPromise = null;
    }
  })();
  return customerSchemaPromise;
}

async function recordParcelHistory(dbOrPool, {
  parcelId,
  transactionNumber = null,
  previousStatus = null,
  newStatus,
  actorId = null,
  actorName = "System",
  actorRole = "system",
  reason = null,
  notes = null
}) {
  try {
    await dbOrPool.query(
      `INSERT INTO parcel_history
       (parcel_id, transaction_number, previous_status, new_status, actor_id, actor_name, actor_role, reason, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        parcelId,
        transactionNumber,
        previousStatus,
        newStatus,
        actorId,
        actorName,
        actorRole,
        reason,
        notes
      ]
    );
  } catch (err) {
    console.warn("Failed to record parcel history:", err.message);
  }
}

function evaluateDeclarationRisk({
  content_category,
  other_category_description,
  contents,
  discrete_item,
  discreet_reason
}) {
  const reasons = [];
  const combinedText = `${contents || ""} ${other_category_description || ""} ${discreet_reason || ""}`.toLowerCase();

  // 1. Check prohibited / high-risk keywords
  const matchedProhibited = PROHIBITED_OR_HIGH_RISK_KEYWORDS.filter((kw) =>
    combinedText.includes(kw)
  );
  if (matchedProhibited.length > 0) {
    reasons.push(
      `Declaration contains high-risk or restricted keywords (${matchedProhibited.slice(0, 3).join(", ")}) requiring strict video inspection.`
    );
  }

  // 2. Check category vs. item description consistency
  const lowerContents = `${contents || ""} ${other_category_description || ""}`.toLowerCase();
  if (
    content_category === "Clothing and Accessories" &&
    /\b(laptop|phone|tablet|medicine|pill|capsule|vitamin|liquid|chemical|battery|powerbank|document|contract)\b/i.test(lowerContents)
  ) {
    reasons.push(
      `Declared category ("${content_category}") may conflict with item description ("${contents}").`
    );
  }

  // 3. Check discreet handling risk factors
  if (discrete_item) {
    if (content_category === "Other") {
      reasons.push(
        `Seller requested discreet handling under the "Other" category (${other_category_description || "unspecified"}). Verify video carefully against misdeclaration.`
      );
    } else if (!DISCREET_ELIGIBLE_CATEGORIES.has(content_category)) {
      reasons.push(
        `Discreet handling requested for "${content_category}", which does not support discreet handling.`
      );
    }

    const lowerReason = String(discreet_reason || "").trim().toLowerCase();
    const matchedEvasive = EVASIVE_DISCREET_PHRASES.find((phrase) =>
      lowerReason.includes(phrase)
    );
    if (matchedEvasive) {
      reasons.push(
        `Discreet handling explanation appears evasive ("${matchedEvasive}") or attempts to bypass standard inspection.`
      );
    }

    // Check if contents description is overly generic while requesting discreet handling
    if (
      String(contents || "").trim().length < 4 ||
      /^(item|stuff|box|parcel|package|goods|thing|secret|private|n\/a|none)$/i.test(
        String(contents || "").trim()
      )
    ) {
      reasons.push(
        `Item description ("${contents}") is overly vague for a discreet handling request.`
      );
    }
  }

  return {
    flagged: reasons.length > 0,
    flagReason: reasons.join(" ")
  };
}

function isValidTransactionNumber(tx) {
  return /^PH(?:\d{10}[A-Z]|\d{12})$/.test(String(tx || "").trim().toUpperCase());
}

function isGibberishName(str) {
  const s = String(str || "").trim().toLowerCase();
  if (s.length < 2) return true;
  const lettersOnly = s.replace(/[^a-z]/g, "");
  if (lettersOnly.length < 2) return true;
  if (!/[aeiouy]/.test(lettersOnly)) return true;
  if (/[bcdfghjklmnpqrstvwxz]{5,}/.test(lettersOnly)) return true;
  if (/(.)\1{2,}/.test(lettersOnly)) return true;
  const mashes = ["asdf", "qwer", "zxcv", "hjkl", "ghjk", "dfgh", "wert", "xcvb", "fghj", "jklm", "whejsh"];
  for (const m of mashes) {
    if (lettersOnly.includes(m)) return true;
  }
  return false;
}

function isMeaningfulDescription(str) {
  const s = String(str || "").trim();
  if (s.length < 3) return false;
  if (!/[a-zA-Z]/.test(s)) return false;
  const lettersOnly = s.toLowerCase().replace(/[^a-z]/g, "");
  if (lettersOnly.length < 2) return false;
  if (!/[aeiouy]/.test(lettersOnly)) return false;
  const words = s.split(/\s+/).filter(Boolean);
  for (const w of words) {
    const cleanWord = w.toLowerCase().replace(/[^a-z]/g, "");
    if (cleanWord.length >= 5) {
      if (/[bcdfghjklmnpqrstvwxz]{5,}/.test(cleanWord)) return false;
      if (/(.)\1{2,}/.test(cleanWord)) return false;
      const mashes = ["asdf", "qwer", "zxcv", "hjkl", "ghjk", "dfgh", "wert", "xcvb", "fghj", "jklm", "whejsh"];
      for (const m of mashes) {
        if (cleanWord.includes(m)) return false;
      }
    }
  }
  return true;
}

function normalizeCustomerName(name) {
  return String(name || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

async function upsertSellerCustomer(
  sellerId,
  {
    name,
    contact,
    address,
    house_number = "",
    street = "",
    barangay = "",
    city = "",
    province = "",
    updateExisting = false
  }
) {
  const cleanName = String(name || "").trim().replace(/\s+/g, " ");
  const normalizedName = normalizeCustomerName(cleanName);
  if (!normalizedName || !sellerId) return null;

  const cleanContact = String(contact || "").trim();
  const cleanHouseNumber = String(house_number || "").trim();
  const cleanStreet = String(street || "").trim();
  const cleanBarangay = String(barangay || "").trim();
  const cleanCity = String(city || "").trim();
  const cleanProvince = String(province || "").trim();

  let cleanAddress = String(address || "").trim();
  if (!cleanAddress && (cleanStreet || cleanBarangay || cleanCity)) {
    cleanAddress = [cleanHouseNumber, cleanStreet, cleanBarangay, cleanCity, cleanProvince]
      .filter(Boolean)
      .join(", ");
  }

  await ensureCustomerSchema();

  const [existingRows] = await pool.query(
    `SELECT customer_id, receiver_name, receiver_contact, receiver_address,
            receiver_house_number, receiver_street, receiver_barangay, receiver_city, receiver_province
     FROM seller_customers
     WHERE seller_id = ? AND normalized_name = ?`,
    [sellerId, normalizedName]
  );

  if (!existingRows.length) {
    const [inserted] = await pool.query(
      `INSERT INTO seller_customers
       (seller_id, normalized_name, receiver_name, receiver_contact, receiver_address,
        receiver_house_number, receiver_street, receiver_barangay, receiver_city, receiver_province)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sellerId,
        normalizedName,
        cleanName,
        cleanContact,
        cleanAddress,
        cleanHouseNumber,
        cleanStreet,
        cleanBarangay,
        cleanCity,
        cleanProvince
      ]
    );
    return inserted[0] || null;
  }

  const cur = existingRows[0];
  const nextContact = updateExisting
    ? cleanContact || cur.receiver_contact || ""
    : cur.receiver_contact || cleanContact || "";
  const nextAddress = updateExisting
    ? cleanAddress || cur.receiver_address || ""
    : cur.receiver_address || cleanAddress || "";
  const nextHouse = updateExisting
    ? cleanHouseNumber || cur.receiver_house_number || ""
    : cur.receiver_house_number || cleanHouseNumber || "";
  const nextStreet = updateExisting
    ? cleanStreet || cur.receiver_street || ""
    : cur.receiver_street || cleanStreet || "";
  const nextBarangay = updateExisting
    ? cleanBarangay || cur.receiver_barangay || ""
    : cur.receiver_barangay || cleanBarangay || "";
  const nextCity = updateExisting
    ? cleanCity || cur.receiver_city || ""
    : cur.receiver_city || cleanCity || "";
  const nextProvince = updateExisting
    ? cleanProvince || cur.receiver_province || ""
    : cur.receiver_province || cleanProvince || "";
  const nextName = updateExisting ? cleanName : cur.receiver_name || cleanName;

  await pool.query(
    `UPDATE seller_customers
     SET receiver_name = ?,
         receiver_contact = ?,
         receiver_address = ?,
         receiver_house_number = ?,
         receiver_street = ?,
         receiver_barangay = ?,
         receiver_city = ?,
         receiver_province = ?,
         updated_at = NOW()
     WHERE customer_id = ? AND seller_id = ?`,
    [
      nextName,
      nextContact,
      nextAddress,
      nextHouse,
      nextStreet,
      nextBarangay,
      nextCity,
      nextProvince,
      cur.customer_id,
      sellerId
    ]
  );

  return {
    customer_id: cur.customer_id,
    receiver_name: nextName,
    receiver_contact: nextContact,
    receiver_address: nextAddress,
    receiver_house_number: nextHouse,
    receiver_street: nextStreet,
    receiver_barangay: nextBarangay,
    receiver_city: nextCity,
    receiver_province: nextProvince
  };
}

// GET /api/parcels/customers (seller only)
// Retrieves saved customers exclusively for the logged-in seller from the database.
async function listSellerCustomers(req, res) {
  try {
    await ensureCustomerSchema();
    const sellerId = req.user.user_id;

    // Backfill any real parcels created by this seller (excluding sample seed PX123456)
    await rawPool.query(
      `INSERT INTO seller_customers (seller_id, normalized_name, receiver_name, receiver_contact, receiver_address, created_at, updated_at)
       SELECT DISTINCT ON (LOWER(REGEXP_REPLACE(BTRIM(p.receiver_name), '\\s+', ' ', 'g')))
         p.seller_id,
         LOWER(REGEXP_REPLACE(BTRIM(p.receiver_name), '\\s+', ' ', 'g')) AS normalized_name,
         BTRIM(p.receiver_name) AS receiver_name,
         COALESCE(BTRIM(p.receiver_contact), '') AS receiver_contact,
         COALESCE(BTRIM(p.receiver_address), '') AS receiver_address,
         COALESCE(p.created_at, CURRENT_TIMESTAMP),
         COALESCE(p.updated_at, CURRENT_TIMESTAMP)
       FROM parcels p
       WHERE p.seller_id = $1
         AND p.receiver_name IS NOT NULL
         AND BTRIM(p.receiver_name) <> ''
         AND p.parcel_id <> 'PX123456'
       ORDER BY LOWER(REGEXP_REPLACE(BTRIM(p.receiver_name), '\\s+', ' ', 'g')), p.created_at DESC
       ON CONFLICT (seller_id, normalized_name) DO UPDATE
       SET receiver_address = CASE
             WHEN seller_customers.receiver_address = '' AND EXCLUDED.receiver_address <> ''
             THEN EXCLUDED.receiver_address
             ELSE seller_customers.receiver_address
           END,
           receiver_contact = CASE
             WHEN seller_customers.receiver_contact = '' AND EXCLUDED.receiver_contact <> ''
             THEN EXCLUDED.receiver_contact
             ELSE seller_customers.receiver_contact
           END`,
      [sellerId]
    );

    const [rows] = await pool.query(
      `SELECT customer_id,
              receiver_name AS name,
              COALESCE(receiver_contact, '') AS contact,
              COALESCE(receiver_address, '') AS address,
              COALESCE(receiver_house_number, '') AS house_number,
              COALESCE(receiver_street, '') AS street,
              COALESCE(receiver_barangay, '') AS barangay,
              COALESCE(receiver_city, '') AS city,
              COALESCE(receiver_province, '') AS province,
              updated_at
       FROM seller_customers
       WHERE seller_id = ?
       ORDER BY updated_at DESC, receiver_name ASC`,
      [sellerId]
    );

    res.json({ success: true, customers: rows });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Failed to retrieve saved customers." });
  }
}

async function createParcel(req, res) {
  try {
    await ensureCustomerSchema();

    const {
      transaction_number,
      receiver_name,
      receiver_contact,
      receiver_address = "",
      receiver_house_number = "",
      receiver_street = "",
      receiver_barangay = "",
      receiver_city = "",
      receiver_province = "",
      contents,
      content_category = "",
      other_category_description = "",
      discrete_item = false,
      discreet_reason = "",
      is_cod = false,
      payment_method = "NON_COD",
      updateExistingCustomer = false
    } = req.body;

    const isCod = Boolean(is_cod || String(payment_method || "").toUpperCase() === "COD");
    const resolvedPaymentMethod = isCod ? "COD" : "NON_COD";

    if (
      !transaction_number?.trim() ||
      !receiver_name?.trim() ||
      !receiver_contact?.trim() ||
      !contents?.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Transaction number, receiver name, receiver contact, and contents are required."
      });
    }

    const categoryPolicy = await resolveSellerCategoryPolicy(
      req.user.user_id,
      content_category,
      discrete_item
    );
    if (!categoryPolicy.valid) {
      return res.status(categoryPolicy.status || 400).json({
        success: false,
        code: categoryPolicy.code,
        message: categoryPolicy.message
      });
    }

    const cleanCategory = categoryPolicy.contentCategory;
    const cleanOtherCategoryDescription =
      cleanCategory === "Other" ? String(other_category_description || "").trim() : "";

    if (cleanCategory === "Other" && cleanOtherCategoryDescription.length < 3) {
      return res.status(400).json({
        success: false,
        message: "Please provide a short description for the 'Other' content category."
      });
    }

    const isDiscrete = categoryPolicy.isDiscrete;
    const cleanDiscreetReason = categoryPolicy.discreetReason || String(discreet_reason || "").trim();
    const resolvedDiscreetStatus = categoryPolicy.discreetStatus;

    const transactionNumber = String(transaction_number || "").trim().toUpperCase();
    if (!isValidTransactionNumber(transactionNumber)) {
      return res.status(400).json({
        success: false,
        message: "Invalid transaction number. Must be PH followed by 10 digits and 1 uppercase letter (e.g. PH1234567890A), or PH followed by 12 digits (e.g. PH123456789012)."
      });
    }

    const cleanReceiverName = String(receiver_name || "").trim().replace(/\s+/g, " ");
    if (cleanReceiverName.length < 2 || cleanReceiverName.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Customer / Receiver name must be between 2 and 100 characters."
      });
    }
    if (!/^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s.'-]*[A-Za-zÀ-ÿ.]$/.test(cleanReceiverName) || isGibberishName(cleanReceiverName)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid customer / receiver name (meaningless or random characters are not allowed)."
      });
    }

    const cleanReceiverContact = String(receiver_contact || "")
      .trim()
      .replace(/^\+639/, "09");
    if (!/^09\d{9}$/.test(cleanReceiverContact)) {
      return res.status(400).json({
        success: false,
        message: "Receiver contact number must be a valid 11-digit mobile number starting with 09 (numbers only)."
      });
    }
    const cleanHouseNumber = String(receiver_house_number || "").trim();
    const cleanStreet = String(receiver_street || "").trim();
    const cleanBarangay = String(receiver_barangay || "").trim();
    const cleanCity = String(receiver_city || "").trim();
    const cleanProvince = String(receiver_province || "").trim();

    if (!cleanStreet || cleanStreet.length < 3) {
      return res.status(400).json({
        success: false,
        message: "House/unit number and street name is required (minimum 3 characters)."
      });
    }
    if (!cleanBarangay) {
      return res.status(400).json({
        success: false,
        message: "Barangay is required. Please select or enter a barangay."
      });
    }
    if (!cleanCity) {
      return res.status(400).json({
        success: false,
        message: "City or municipality is required."
      });
    }
    if (!cleanProvince) {
      return res.status(400).json({
        success: false,
        message: "Province is required."
      });
    }

    let cleanReceiverAddress = String(receiver_address || "").trim();
    if (!cleanReceiverAddress && (cleanStreet || cleanBarangay || cleanCity)) {
      cleanReceiverAddress = [cleanHouseNumber, cleanStreet, cleanBarangay, cleanCity, cleanProvince]
        .filter(Boolean)
        .join(", ");
    }
    const cleanContents = String(contents || "").trim();
    const cleanQuantity = Math.max(1, parseInt(req.body?.quantity, 10) || 1);
    if (cleanContents.length < 3 || cleanContents.length > 255) {
      return res.status(400).json({
        success: false,
        message: "Parcel item description / contents must be between 3 and 255 characters."
      });
    }
    if (!isMeaningfulDescription(cleanContents)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a meaningful parcel item description (meaningless or random characters like 'whejshsh' are not allowed)."
      });
    }

    // Discreet status comes from the seller's assigned shop category policy
    const discreetStatus = resolvedDiscreetStatus;

    const riskAssessment = evaluateDeclarationRisk({
      content_category: cleanCategory,
      other_category_description: cleanOtherCategoryDescription,
      contents: cleanContents,
      discrete_item: isDiscrete,
      discreet_reason: cleanDiscreetReason
    });

    const incomingIdempotencyKey =
      typeof (req.body?.idempotency_key || req.body?.draft_id) === "string"
        ? String(req.body.idempotency_key || req.body.draft_id).trim().slice(0, 100)
        : null;

    if (incomingIdempotencyKey) {
      const [idemRows] = await pool.query(
        "SELECT * FROM parcels WHERE seller_id = ? AND idempotency_key = ? LIMIT 1",
        [req.user.user_id, incomingIdempotencyKey]
      );
      if (idemRows.length > 0) {
        try {
          await pool.query("DELETE FROM seller_parcel_drafts WHERE seller_id = ?", [req.user.user_id]);
        } catch {
          /* non-fatal draft cleanup */
        }
        return res.status(200).json({
          success: true,
          idempotentReplay: true,
          message: "Parcel registered successfully.",
          parcel: idemRows[0]
        });
      }
    }

    await ensureDuplicateClaimSchema();

    const [existing] = await pool.query(
      `SELECT * FROM parcels
        WHERE UPPER(BTRIM(transaction_number)) = ?
          AND released_transaction_at IS NULL
        LIMIT 1`,
      [transactionNumber]
    );

    if (existing.length > 0) {
      const existingParcel = existing[0];
      const isMine = Number(existingParcel.seller_id) === Number(req.user.user_id);
      const isExactIdemMatch =
        incomingIdempotencyKey &&
        existingParcel.idempotency_key &&
        String(existingParcel.idempotency_key) === incomingIdempotencyKey;

      if (isMine && isExactIdemMatch) {
        try {
          await pool.query("DELETE FROM seller_parcel_drafts WHERE seller_id = ?", [req.user.user_id]);
        } catch {
          /* non-fatal draft cleanup */
        }
        return res.status(200).json({
          success: true,
          idempotentReplay: true,
          message: "Parcel registered successfully.",
          parcel: existingParcel
        });
      }

      if (isMine) {
        return res.status(409).json({
          success: false,
          code: "DUPLICATE_OWN_PARCEL",
          message: "You already registered this parcel.",
          parcelId: existingParcel.parcel_id,
          transactionNumber: existingParcel.transaction_number,
          link: `/seller/parcels/${encodeURIComponent(existingParcel.parcel_id)}`
        });
      }

      // Different Seller submitted an already-registered transaction number:
      // Reject cleanly with generic message (zero original Seller leakage) and alert all active Coordinators.
      await recordDuplicateClaimAlert({
        transactionNumber,
        originalParcel: existingParcel,
        scanningSellerId: req.user.user_id
      }).catch((alertErr) => {
        console.error("createParcel duplicate claim alert error:", alertErr?.message || alertErr);
      });

      return res.status(409).json({
        success: false,
        code: "DUPLICATE_OTHER_SELLER",
        message: "This transaction number is already registered. Please contact the Coordinator if you believe this is an error."
      });
    }

    let parcelId = "";
    for (let attempt = 0; attempt < 15; attempt++) {
      const candidate = `SL-${crypto.randomInt(100000, 1000000)}`;
      const [idCheck] = await pool.query(
        "SELECT 1 FROM parcels WHERE UPPER(parcel_id) = ? LIMIT 1",
        [candidate]
      );
      if (!idCheck.length) {
        parcelId = candidate;
        break;
      }
    }
    if (!parcelId) {
      parcelId = `SL-${String(Date.now()).slice(-6)}`;
    }

    await pool.query(
      `INSERT INTO parcels
       (parcel_id, transaction_number, seller_id, receiver_name,
        receiver_contact, receiver_address,
        receiver_house_number, receiver_street, receiver_barangay, receiver_city, receiver_province,
        contents, quantity, content_category, other_category_description,
        discrete_item, discreet_reason, discreet_status,
        declaration_flagged, declaration_flag_reason,
        is_cod, payment_method, idempotency_key,
        status, verification_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'WAITING_FOR_VIDEO', 'PENDING')`,
      [
        parcelId,
        transactionNumber,
        req.user.user_id,
        cleanReceiverName,
        cleanReceiverContact,
        cleanReceiverAddress,
        cleanHouseNumber,
        cleanStreet,
        cleanBarangay,
        cleanCity,
        cleanProvince,
        cleanContents,
        cleanQuantity,
        cleanCategory,
        cleanOtherCategoryDescription || null,
        isDiscrete,
        cleanDiscreetReason || null,
        discreetStatus,
        riskAssessment.flagged,
        riskAssessment.flagReason || null,
        isCod,
        resolvedPaymentMethod,
        incomingIdempotencyKey
      ]
    );

    // Save or update this customer in the database for the logged-in seller (preventing duplicates)
    const savedCustomer = await upsertSellerCustomer(req.user.user_id, {
      name: cleanReceiverName,
      contact: cleanReceiverContact,
      address: cleanReceiverAddress,
      house_number: cleanHouseNumber,
      street: cleanStreet,
      barangay: cleanBarangay,
      city: cleanCity,
      province: cleanProvince,
      updateExisting: Boolean(updateExistingCustomer)
    });

    await logAudit(req.user, {
      category: "Parcels",
      action: "Registered parcel",
      target: parcelId,
      detail: `Transaction ${transactionNumber} for ${cleanReceiverName} (${cleanCategory}${isDiscrete ? " · Discreet requested" : ""})`,
      sellerId: req.user.user_id
    });

    await logAudit(req.user, {
      category: "Declaration",
      action: isDiscrete
        ? "Declared contents & requested discreet handling"
        : "Declared parcel content category",
      target: parcelId,
      detail: `Category: ${cleanCategory}${cleanOtherCategoryDescription ? ` (${cleanOtherCategoryDescription})` : ""} | Item: ${cleanContents} | Discreet: ${isDiscrete ? `Yes — "${cleanDiscreetReason}"` : "No"}`,
      sellerId: req.user.user_id
    });

    if (riskAssessment.flagged) {
      await logAudit(req.user, {
        category: "Declaration",
        action: "Declaration flagged for Coordinator review",
        target: parcelId,
        detail: riskAssessment.flagReason,
        sellerId: req.user.user_id
      });
    }

    await recordParcelHistory(pool, {
      parcelId,
      transactionNumber,
      previousStatus: null,
      newStatus: "Waiting for Video",
      actorId: req.user.user_id,
      actorName: req.user.name,
      actorRole: "seller",
      notes: "Parcel registered by seller."
    });

    // Clear the Seller's saved parcel draft only after official parcel creation succeeds
    try {
      await pool.query("DELETE FROM seller_parcel_drafts WHERE seller_id = ?", [req.user.user_id]);
    } catch {
      /* non-fatal draft cleanup */
    }

    res.status(201).json({
      success: true,
      message: "Parcel registered successfully.",
      parcel: {
        parcel_id: parcelId,
        transaction_number: transactionNumber,
        receiver_name: cleanReceiverName,
        receiver_contact: cleanReceiverContact,
        receiver_address: cleanReceiverAddress,
        receiver_house_number: cleanHouseNumber,
        receiver_street: cleanStreet,
        receiver_barangay: cleanBarangay,
        receiver_city: cleanCity,
        receiver_province: cleanProvince,
        contents: cleanContents,
        content_category: cleanCategory,
        other_category_description: cleanOtherCategoryDescription || null,
        discrete_item: isDiscrete,
        discreet_reason: cleanDiscreetReason || null,
        discreet_status: discreetStatus,
        declaration_flagged: riskAssessment.flagged,
        declaration_flag_reason: riskAssessment.flagReason || null,
        status: "WAITING_FOR_VIDEO",
        verification_status: "PENDING"
      },
      customer: savedCustomer
        ? {
          name: savedCustomer.receiver_name,
          contact: savedCustomer.receiver_contact,
          address: savedCustomer.receiver_address,
          house_number: savedCustomer.receiver_house_number || "",
          street: savedCustomer.receiver_street || "",
          barangay: savedCustomer.receiver_barangay || "",
          city: savedCustomer.receiver_city || "",
          province: savedCustomer.receiver_province || ""
        }
        : null
    });
  } catch (error) {
    // Handle concurrent race condition enforced by uq_parcels_active_transaction_number (PostgreSQL 23505)
    if (error && error.code === "23505") {
      try {
        const txnNorm = String(req.body?.transaction_number || "").trim().toUpperCase();
        const [winnerRows] = await pool.query(
          `SELECT parcel_id, transaction_number, seller_id
             FROM parcels
            WHERE UPPER(BTRIM(transaction_number)) = ?
              AND released_transaction_at IS NULL
            LIMIT 1`,
          [txnNorm]
        );
        if (winnerRows.length > 0) {
          const winner = winnerRows[0];
          if (Number(winner.seller_id) === Number(req.user.user_id)) {
            return res.status(409).json({
              success: false,
              code: "DUPLICATE_OWN_PARCEL",
              message: "You already registered this parcel.",
              parcelId: winner.parcel_id,
              transactionNumber: winner.transaction_number,
              link: `/seller/parcels/${encodeURIComponent(winner.parcel_id)}`
            });
          }
          await recordDuplicateClaimAlert({
            transactionNumber: txnNorm,
            originalParcel: winner,
            scanningSellerId: req.user.user_id
          }).catch((alertErr) => {
            console.error("createParcel race-condition duplicate alert error:", alertErr?.message || alertErr);
          });
          return res.status(409).json({
            success: false,
            code: "DUPLICATE_OTHER_SELLER",
            message: "This transaction number is already registered. Please contact the Coordinator if you believe this is an error."
          });
        }
      } catch (raceErr) {
        console.error("createParcel 23505 recovery error:", raceErr);
      }
    }

    console.error(error);

    res.status(500).json({
      success: false,
      message: "Failed to register parcel."
    });
  }
}

// POST /api/parcels/check-transaction (Seller-only pre-registration QR scan / manual check)
async function checkSellerTransactionNumber(req, res) {
  try {
    await ensureDuplicateClaimSchema();
    const rawTxn = String(req.body?.transaction_number || req.body?.transactionNumber || "")
      .trim()
      .toUpperCase();

    if (!isValidTransactionNumber(rawTxn)) {
      return res.status(400).json({
        success: false,
        code: "INVALID_TRANSACTION_NUMBER",
        message: "Invalid transaction number. Must be PH followed by 10 digits and 1 uppercase letter (e.g. PH1234567890A), or PH followed by 12 digits (e.g. PH123456789012)."
      });
    }

    const [rows] = await pool.query(
      `SELECT parcel_id, transaction_number, seller_id, status
         FROM parcels
        WHERE UPPER(BTRIM(transaction_number)) = ?
          AND released_transaction_at IS NULL
        LIMIT 1`,
      [rawTxn]
    );

    if (rows.length === 0) {
      return res.json({
        success: true,
        available: true,
        transactionNumber: rawTxn
      });
    }

    const existing = rows[0];
    if (Number(existing.seller_id) === Number(req.user.user_id)) {
      return res.status(409).json({
        success: false,
        available: false,
        code: "DUPLICATE_OWN_PARCEL",
        message: "You already registered this parcel.",
        parcelId: existing.parcel_id,
        transactionNumber: existing.transaction_number,
        link: `/seller/parcels/${encodeURIComponent(existing.parcel_id)}`
      });
    }

    // Different Seller scanned an existing transaction number -> persist alert + notify Coordinators
    await recordDuplicateClaimAlert({
      transactionNumber: rawTxn,
      originalParcel: existing,
      scanningSellerId: req.user.user_id
    }).catch((alertErr) => {
      console.error("checkSellerTransactionNumber alert error:", alertErr?.message || alertErr);
    });

    return res.status(409).json({
      success: false,
      available: false,
      code: "DUPLICATE_OTHER_SELLER",
      message: "This transaction number is already registered. Please contact the Coordinator if you believe this is an error."
    });
  } catch (error) {
    console.error("checkSellerTransactionNumber error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to verify transaction number right now."
    });
  }
}

async function getParcelForRole(req, res) {
  try {
    await ensureCustomerSchema();
    const key = String(req.params.parcelId || "").trim();

    let rows = [];
    try {
      [rows] = await pool.query(
        `SELECT p.parcel_id, p.transaction_number, p.seller_id, p.receiver_name,
                COALESCE(NULLIF(BTRIM(p.receiver_contact), ''), sc.receiver_contact, '') AS receiver_contact,
                COALESCE(NULLIF(BTRIM(p.receiver_address), ''), sc.receiver_address, '') AS receiver_address,
                COALESCE(NULLIF(BTRIM(p.receiver_house_number), ''), sc.receiver_house_number, '') AS receiver_house_number,
                COALESCE(NULLIF(BTRIM(p.receiver_street), ''), sc.receiver_street, '') AS receiver_street,
                COALESCE(NULLIF(BTRIM(p.receiver_barangay), ''), sc.receiver_barangay, '') AS receiver_barangay,
                COALESCE(NULLIF(BTRIM(p.receiver_city), ''), sc.receiver_city, '') AS receiver_city,
                COALESCE(NULLIF(BTRIM(p.receiver_province), ''), sc.receiver_province, '') AS receiver_province,
                p.contents, p.content_category, p.other_category_description,
                p.discrete_item, p.discreet_reason, p.discreet_status,
                p.discreet_review_remarks, p.discreet_reviewed_at,
                p.declaration_flagged, p.declaration_flag_reason,
                p.status, p.verification_status,
                p.rider_id, p.delivery_status, p.delivery_note, p.delivery_proof,
                p.scheduled_for, p.rescheduled, p.reschedule_count, p.next_day_attempt_count,
                p.return_to_hub, p.return_to_hub_at, p.return_coordinated, p.return_note,
                p.rth_status, p.rth_reason,
                p.last_failure, p.delivery_attempts,
                p.scanned_at, p.delivered_at, p.created_at, p.updated_at,
                u.name AS seller_name, u.email AS seller_email
         FROM parcels p
         JOIN users u ON p.seller_id = u.user_id
         LEFT JOIN seller_customers sc
           ON sc.seller_id = p.seller_id
          AND sc.normalized_name = LOWER(REGEXP_REPLACE(BTRIM(COALESCE(p.receiver_name, '')), '\\s+', ' ', 'g'))
         WHERE UPPER(BTRIM(p.parcel_id)) = UPPER(BTRIM(?))
            OR UPPER(BTRIM(COALESCE(p.transaction_number, ''))) = UPPER(BTRIM(?))
         ORDER BY CASE WHEN UPPER(BTRIM(p.parcel_id)) = UPPER(BTRIM(?)) THEN 0 ELSE 1 END,
                  (p.released_transaction_at IS NULL) DESC,
                  p.created_at DESC
         LIMIT 1`,
        [key, key, key]
      );
    } catch {
      [rows] = await pool.query(
        `SELECT p.*, u.name AS seller_name, u.email AS seller_email
         FROM parcels p
         JOIN users u ON p.seller_id = u.user_id
         WHERE UPPER(BTRIM(p.parcel_id)) = UPPER(BTRIM(?))
            OR UPPER(BTRIM(COALESCE(p.transaction_number, ''))) = UPPER(BTRIM(?))
         ORDER BY CASE WHEN UPPER(BTRIM(p.parcel_id)) = UPPER(BTRIM(?)) THEN 0 ELSE 1 END,
                  p.created_at DESC
         LIMIT 1`,
        [key, key, key]
      );
    }

    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Parcel not found." });
    }

    const parcel = rows[0];

    if (req.user.role === "seller" && Number(parcel.seller_id) !== Number(req.user.user_id)) {
      return res.status(404).json({ success: false, message: "Parcel not found." });
    }

    if (req.user.role === "rider") {
      // Fail-closed Last Mile (LM) rider type verification
      let riderType = "LM";
      try {
        const [rtRows] = await pool.query("SELECT rider_type FROM users WHERE user_id = ?", [req.user.user_id]);
        riderType = String(rtRows[0]?.rider_type || "LM").toUpperCase();
      } catch (rtErr) {
        console.error("getParcelForRole rider_type check error:", rtErr?.code || rtErr?.message);
        return res.status(503).json({
          success: false,
          message: "Rider authorization check is temporarily unavailable. Please try again."
        });
      }

      if (riderType !== "LM") {
        return res.status(403).json({
          success: false,
          message: "First Mile (FM) riders handle seller pickups only. Delivery records are for Last Mile (LM) riders."
        });
      }

      const isVerified =
        parcel.status === "VERIFIED" ||
        parcel.verification_status === "VERIFIED" ||
        parcel.delivery_status === "TO_DELIVER" ||
        parcel.delivery_status === "RESCHEDULED" ||
        parcel.delivery_status === "DELIVERED" ||
        parcel.delivery_status === "RETURN_TO_HUB" ||
        parcel.delivery_status === "FAILED";

      if (!isVerified) {
        return res.status(409).json({
          success: false,
          message: "This parcel has not yet been verified by the coordinator and cannot be delivered."
        });
      }

      if (parcel.rider_id && Number(parcel.rider_id) !== Number(req.user.user_id)) {
        return res.status(403).json({
          success: false,
          message: "This parcel is assigned to another rider."
        });
      }

      // Strictly read-only lookup: rider assignment happens only via POST /scan-unified or POST /rider/:parcelId/scan.
      const approvedDiscreet =
        Boolean(parcel.discrete_item) && parcel.discreet_status === "APPROVED";
      const fullAddress =
        parcel.receiver_address ||
        [
          parcel.receiver_house_number,
          parcel.receiver_street,
          parcel.receiver_barangay,
          parcel.receiver_city,
          parcel.receiver_province
        ]
          .map((part) => String(part || "").trim())
          .filter(Boolean)
          .join(", ");
      return res.json({
        success: true,
        parcel: {
          parcel_id: parcel.parcel_id,
          transaction_number: parcel.transaction_number || "",
          status: parcel.status,
          seller: parcel.seller_name,
          seller_name: parcel.seller_name,
          receiver: parcel.receiver_name,
          receiver_name: parcel.receiver_name,
          receiver_contact: parcel.receiver_contact || "",
          contact: parcel.receiver_contact || "",
          address: fullAddress,
          receiver_address: fullAddress,
          receiver_house_number: parcel.receiver_house_number || "",
          receiver_street: parcel.receiver_street || "",
          receiver_barangay: parcel.receiver_barangay || "",
          receiver_city: parcel.receiver_city || "",
          receiver_province: parcel.receiver_province || "",
          contents: approvedDiscreet ? "Discreet Parcel (Verified)" : parcel.contents || "",
          content_category: approvedDiscreet ? "Discreet" : parcel.content_category || "",
          discrete_item: approvedDiscreet,
          discreet_status: parcel.discreet_status || "NOT_REQUESTED",
          verification_status: parcel.verification_status,
          rider_id: parcel.rider_id || null,
          delivery_status: parcel.delivery_status || null,
          scheduled_for: parcel.scheduled_for || null,
          rescheduled: Boolean(parcel.rescheduled),
          reschedule_count: Number(parcel.reschedule_count || 0),
          return_to_hub: Boolean(parcel.return_to_hub),
          scanned_at: parcel.scanned_at || null,
          delivered_at: parcel.delivered_at || null,
          updated_at: parcel.updated_at
        }
      });
    }

    if (req.user.role === "seller" && Number(parcel.seller_id) !== Number(req.user.user_id)) {
      return res.status(404).json({ success: false, message: "Parcel not found." });
    }

    res.json({
      success: true,
      parcel: {
        ...parcel,
        seller: { name: parcel.seller_name, email: parcel.seller_email }
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Failed to retrieve parcel." });
  }
}

async function getSellerParcel(req, res) {
  try {
    await ensureCustomerSchema();
    const [rows] = await pool.query(
      `SELECT p.*, u.name AS seller_name, u.email AS seller_email,
              u.seller_code, u.shop_name,
              r.name AS rider_name, r.phone AS rider_contact,
              dr.name AS discreet_reviewer_name
       FROM parcels p
       JOIN users u ON p.seller_id = u.user_id
       LEFT JOIN users r ON p.rider_id = r.user_id
       LEFT JOIN users dr ON p.discreet_reviewed_by = dr.user_id
       WHERE p.parcel_id = ? AND p.seller_id = ?`,
      [req.params.parcelId, req.user.user_id]
    );

    if (!rows.length) return res.status(404).json({ success: false, message: "Parcel not found." });

    const [videos] = await pool.query(
      `SELECT video_id, file_name, file_path, file_size, mime_type, uploaded_at
       FROM video_proofs WHERE parcel_id = ? ORDER BY uploaded_at DESC`,
      [req.params.parcelId]
    );

    const [verification_records] = await pool.query(
      `SELECT decision, remarks, verified_at
       FROM verification_records WHERE parcel_id = ? ORDER BY verified_at DESC`,
      [req.params.parcelId]
    );

    const [declaration_history] = await pool.query(
      `SELECT log_id, actor_name, actor_role, category, action, detail, created_at
       FROM audit_logs
       WHERE target = ? AND category IN ('Declaration', 'Discreet Verification')
       ORDER BY created_at DESC`,
      [req.params.parcelId]
    );

    res.json({
      success: true,
      parcel: rows[0],
      videos,
      verification_records,
      declaration_history
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Failed to retrieve seller parcel." });
  }
}

// PATCH/PUT /api/parcels/seller/:parcelId — Edit parcel details BEFORE verification video is uploaded
async function updateSellerParcel(req, res) {
  let client;
  try {
    await ensureCustomerSchema();
    const parcelId = String(req.params.parcelId || "").trim();
    if (!parcelId) {
      return res.status(400).json({ success: false, message: "Parcel ID is required." });
    }

    const {
      receiver_name,
      receiver_contact,
      receiver_address = "",
      receiver_house_number = "",
      receiver_street = "",
      receiver_barangay = "",
      receiver_city = "",
      receiver_province = "",
      contents,
      content_category = "",
      other_category_description = "",
      discrete_item = false,
      discreet_reason = "",
      is_cod = false,
      payment_method = "NON_COD"
    } = req.body || {};

    if (!receiver_name?.trim() || !receiver_contact?.trim() || !contents?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Receiver name, receiver contact, and contents are required."
      });
    }

    const categoryPolicy = await resolveSellerCategoryPolicy(
      req.user.user_id,
      content_category,
      discrete_item
    );
    if (!categoryPolicy.valid) {
      return res.status(categoryPolicy.status || 400).json({
        success: false,
        code: categoryPolicy.code,
        message: categoryPolicy.message
      });
    }

    const cleanCategory = categoryPolicy.contentCategory;
    const cleanOtherCategoryDescription =
      cleanCategory === "Other" ? String(other_category_description || "").trim() : "";

    if (cleanCategory === "Other" && (cleanOtherCategoryDescription.length < 3 || cleanOtherCategoryDescription.length > 255)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a description between 3 and 255 characters for the 'Other' content category."
      });
    }

    const isDiscrete = categoryPolicy.isDiscrete;
    const cleanDiscreetReason = categoryPolicy.discreetReason || String(discreet_reason || "").trim();
    const resolvedDiscreetStatus = categoryPolicy.discreetStatus;

    const cleanReceiverName = String(receiver_name || "").trim().replace(/\s+/g, " ");
    if (cleanReceiverName.length < 2 || cleanReceiverName.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Customer / Receiver name must be between 2 and 100 characters."
      });
    }
    if (!/^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s.'-]*[A-Za-zÀ-ÿ.]$/.test(cleanReceiverName) || isGibberishName(cleanReceiverName)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid customer / receiver name (meaningless or random characters are not allowed)."
      });
    }

    const cleanReceiverContact = String(receiver_contact || "")
      .trim()
      .replace(/^\+639/, "09");
    if (!/^09\d{9}$/.test(cleanReceiverContact)) {
      return res.status(400).json({
        success: false,
        message: "Receiver contact number must be a valid 11-digit mobile number starting with 09 (numbers only)."
      });
    }

    const cleanHouseNumber = String(receiver_house_number || "").trim();
    const cleanStreet = String(receiver_street || "").trim();
    const cleanBarangay = String(receiver_barangay || "").trim();
    const cleanCity = String(receiver_city || "").trim();
    const cleanProvince = String(receiver_province || "").trim();

    if (cleanHouseNumber.length > 150) {
      return res.status(400).json({
        success: false,
        message: "House / unit number must be 150 characters or fewer."
      });
    }
    if (!cleanStreet || cleanStreet.length < 3 || cleanStreet.length > 150) {
      return res.status(400).json({
        success: false,
        message: "House/unit number and street name must be between 3 and 150 characters."
      });
    }
    if (!cleanBarangay || cleanBarangay.length > 150) {
      return res.status(400).json({
        success: false,
        message: "Barangay is required and must be 150 characters or fewer."
      });
    }
    if (!cleanCity || cleanCity.length > 150) {
      return res.status(400).json({
        success: false,
        message: "City or municipality is required and must be 150 characters or fewer."
      });
    }
    if (!cleanProvince || cleanProvince.length > 150) {
      return res.status(400).json({
        success: false,
        message: "Province is required and must be 150 characters or fewer."
      });
    }

    let cleanReceiverAddress = String(receiver_address || "").trim();
    if (!cleanReceiverAddress) {
      cleanReceiverAddress = [cleanHouseNumber, cleanStreet, cleanBarangay, cleanCity, cleanProvince]
        .filter(Boolean)
        .join(", ");
    }

    const cleanContents = String(contents || "").trim();
    const rawQty = req.body?.quantity;
    const parsedQty = rawQty === undefined || rawQty === null || rawQty === "" ? 1 : Number(rawQty);
    if (!Number.isInteger(parsedQty) || parsedQty < 1 || parsedQty > 999) {
      return res.status(400).json({
        success: false,
        message: "Quantity must be a whole number between 1 and 999."
      });
    }
    const cleanQuantity = parsedQty;
    if (cleanContents.length < 3 || cleanContents.length > 255) {
      return res.status(400).json({
        success: false,
        message: "Parcel item description / contents must be between 3 and 255 characters."
      });
    }
    if (!isMeaningfulDescription(cleanContents)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a meaningful parcel item description (meaningless or random characters like 'whejshsh' are not allowed)."
      });
    }

    const isCod = Boolean(is_cod || String(payment_method || "").toUpperCase() === "COD");
    const resolvedPaymentMethod = isCod ? "COD" : "NON_COD";
    const discreetStatus = resolvedDiscreetStatus;

    const riskAssessment = evaluateDeclarationRisk({
      content_category: cleanCategory,
      other_category_description: cleanOtherCategoryDescription,
      contents: cleanContents,
      discrete_item: isDiscrete,
      discreet_reason: cleanDiscreetReason
    });

    client = await rawPool.connect();
    await client.query("BEGIN");

    const { rows: existingRows } = await client.query(
      `SELECT parcel_id, seller_id, transaction_number, status, verification_status,
              receiver_name, receiver_contact, receiver_address, contents, quantity,
              content_category, payment_method, is_cod
       FROM parcels
       WHERE parcel_id = $1
       FOR UPDATE`,
      [parcelId]
    );

    if (!existingRows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Parcel not found." });
    }

    const existingParcel = existingRows[0];
    if (Number(existingParcel.seller_id) !== Number(req.user.user_id)) {
      await client.query("ROLLBACK");
      return res.status(403).json({
        success: false,
        message: "You are not authorized to edit this parcel."
      });
    }

    const { rows: videoRows } = await client.query(
      `SELECT video_id FROM video_proofs WHERE parcel_id = $1 LIMIT 1`,
      [parcelId]
    );

    const hasUploadedVideo = videoRows.length > 0;
    const currentStatusUpper = String(existingParcel.status || "").toUpperCase();
    const currentVerifUpper = String(existingParcel.verification_status || "").toUpperCase();
    const EDITABLE_PRE_VERIFICATION_STATUSES = new Set([
      "WAITING_FOR_VIDEO",
      "VIDEO_SUBMITTED",
      "REUPLOAD_REQUESTED",
    ]);
    const isVerifiedOrFinal =
      currentVerifUpper === "VERIFIED" ||
      currentStatusUpper === "VERIFIED" ||
      !EDITABLE_PRE_VERIFICATION_STATUSES.has(currentStatusUpper);

    if (isVerifiedOrFinal) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        code: "PARCEL_LOCKED_AFTER_VERIFICATION",
        message:
          currentStatusUpper === "REJECTED"
            ? "Rejected parcels can no longer be edited."
            : "Parcel information can no longer be edited once verified."
      });
    }

    // Track exact field changes made prior to verification for parcel activity history
    const changedFields = [];
    if (String(existingParcel.receiver_name || "").trim() !== cleanReceiverName) {
      changedFields.push(`Receiver: "${existingParcel.receiver_name || ""}" → "${cleanReceiverName}"`);
    }
    if (String(existingParcel.receiver_contact || "").trim() !== cleanReceiverContact) {
      changedFields.push(`Contact: "${existingParcel.receiver_contact || ""}" → "${cleanReceiverContact}"`);
    }
    if (String(existingParcel.receiver_address || "").trim() !== cleanReceiverAddress) {
      changedFields.push(`Address updated`);
    }
    if (String(existingParcel.contents || "").trim() !== cleanContents) {
      changedFields.push(`Contents: "${existingParcel.contents || ""}" → "${cleanContents}"`);
    }
    if (Number(existingParcel.quantity || 1) !== cleanQuantity) {
      changedFields.push(`Qty: ${existingParcel.quantity || 1} → ${cleanQuantity}`);
    }
    if (String(existingParcel.content_category || "").trim() !== cleanCategory) {
      changedFields.push(`Category: "${existingParcel.content_category || ""}" → "${cleanCategory}"`);
    }
    const prevPay = Boolean(existingParcel.is_cod) || String(existingParcel.payment_method || "").toUpperCase() === "COD" ? "COD" : "NON_COD";
    if (prevPay !== resolvedPaymentMethod) {
      changedFields.push(`Payment: ${prevPay} → ${resolvedPaymentMethod}`);
    }

    const { rows: updatedRows } = await client.query(
      `UPDATE parcels
       SET receiver_name = $1,
           receiver_contact = $2,
           receiver_address = $3,
           receiver_house_number = $4,
           receiver_street = $5,
           receiver_barangay = $6,
           receiver_city = $7,
           receiver_province = $8,
           contents = $9,
           quantity = $10,
           content_category = $11,
           other_category_description = $12,
           discrete_item = $13,
           discreet_reason = $14,
           discreet_status = $15,
           declaration_flagged = $16,
           declaration_flag_reason = $17,
           is_cod = $18,
           payment_method = $19,
           updated_at = NOW()
       WHERE parcel_id = $20 AND seller_id = $21
       RETURNING *`,
      [
        cleanReceiverName,
        cleanReceiverContact,
        cleanReceiverAddress,
        cleanHouseNumber,
        cleanStreet,
        cleanBarangay,
        cleanCity,
        cleanProvince,
        cleanContents,
        cleanQuantity,
        cleanCategory,
        cleanOtherCategoryDescription || null,
        isDiscrete,
        cleanDiscreetReason || null,
        discreetStatus,
        riskAssessment.flagged,
        riskAssessment.flagReason || null,
        isCod,
        resolvedPaymentMethod,
        parcelId,
        req.user.user_id
      ]
    );

    // Record pre-verification changes directly in parcel_history
    const changeSummary = changedFields.length
      ? `Seller edited parcel details before verification: ${changedFields.join("; ")}`
      : "Seller saved parcel details before verification";
    await client.query(
      `INSERT INTO parcel_history
         (parcel_id, transaction_number, previous_status, new_status, actor_id, actor_name, actor_role, reason, notes)
       VALUES ($1, $2, $3, $4, $5, $6, 'seller', 'Pre-verification Edit', $7)`,
      [
        parcelId,
        existingParcel.transaction_number || null,
        existingParcel.status,
        existingParcel.status,
        req.user.user_id,
        req.user.name || "Seller",
        changeSummary
      ]
    );

    await client.query("COMMIT");

    const updatedParcel = { ...updatedRows[0], has_video_proof: hasUploadedVideo };

    await logAudit(req.user, {
      category: "Parcels",
      action: "Updated parcel details before verification",
      target: parcelId,
      detail: changeSummary,
      sellerId: req.user.user_id
    });

    return res.json({
      success: true,
      message: "Parcel details updated successfully.",
      parcel: updatedParcel
    });
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch {
        /* ignore rollback failure */
      }
    }
    console.error("updateSellerParcel error:", error);
    return res.status(500).json({ success: false, message: "Failed to update parcel details." });
  } finally {
    if (client) client.release();
  }
}

async function getVideoUploadSignature(req, res) {
  try {
    const [parcelRows] = await pool.query(
      "SELECT parcel_id, seller_id, status FROM parcels WHERE parcel_id = ?",
      [req.params.parcelId]
    );

    if (!parcelRows.length) {
      return res.status(404).json({
        success: false,
        message: "Parcel not found."
      });
    }

    const parcel = parcelRows[0];
    if (Number(parcel.seller_id) !== Number(req.user.user_id)) {
      return res.status(403).json({
        success: false,
        message: "You can only upload proof for your own parcels."
      });
    }

    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    if (!cloudName || !apiKey || !apiSecret) {
      return res.status(500).json({
        success: false,
        message: "Cloudinary environment variables are missing on the server."
      });
    }

    const timestamp = Math.round(Date.now() / 1000);
    const folder = "logisync/video-proofs";
    const publicId = `video-${crypto.randomUUID()}`;
    const paramsToSign = { folder, public_id: publicId, timestamp };

    const signature =
      cloudinary && cloudinary.utils && typeof cloudinary.utils.api_sign_request === "function"
        ? cloudinary.utils.api_sign_request(paramsToSign, apiSecret)
        : crypto
          .createHash("sha1")
          .update(`folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`)
          .digest("hex");

    return res.json({
      success: true,
      cloudName,
      apiKey,
      timestamp,
      signature,
      folder,
      publicId
    });
  } catch (error) {
    console.error("Video signature generation error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to prepare video upload."
    });
  }
}

async function uploadVideo(req, res) {
  let uploadedAsset = null;
  let videoRecordSaved = false;

  try {
    const directUrl = String(req.body?.secure_url || "").trim();
    const directPublicId = String(req.body?.public_id || "").trim();
    const isDirectCloudinary = Boolean(directUrl && directPublicId);

    if (!req.file && !isDirectCloudinary) {
      return res.status(400).json({
        success: false,
        message: "Video file is required."
      });
    }

    // Check parcel and ownership BEFORE uploading/recording
    const [parcelRows] = await pool.query(
      "SELECT parcel_id, seller_id, status FROM parcels WHERE parcel_id = ?",
      [req.params.parcelId]
    );

    if (!parcelRows.length) {
      return res.status(404).json({
        success: false,
        message: "Parcel not found."
      });
    }

    const parcel = parcelRows[0];

    if (Number(parcel.seller_id) !== Number(req.user.user_id)) {
      return res.status(403).json({
        success: false,
        message: "You can only upload proof for your own parcels."
      });
    }

    let fileName = "";
    let fileSize = 0;
    let mimeType = "video/mp4";

    if (isDirectCloudinary) {
      let parsedUrl;
      try {
        parsedUrl = new URL(directUrl);
      } catch {
        return res.status(400).json({
          success: false,
          message: "Invalid Cloudinary video URL."
        });
      }
      if (parsedUrl.protocol !== "https:" || parsedUrl.hostname !== "res.cloudinary.com") {
        return res.status(400).json({
          success: false,
          message: "Video URL must originate from Cloudinary."
        });
      }
      uploadedAsset = {
        secure_url: directUrl,
        public_id: directPublicId
      };
      fileName = String(req.body?.file_name || "packing_video.mp4").trim().slice(0, 255);
      fileSize = Math.max(0, Number(req.body?.file_size) || 0);
      mimeType = String(req.body?.mime_type || "video/mp4").trim().slice(0, 100);
    } else {
      const videoCheck = validateVideoBuffer(req.file?.buffer);
      if (!videoCheck.valid) {
        return res.status(400).json({
          success: false,
          message: videoCheck.message
        });
      }

      if (
        !process.env.CLOUDINARY_CLOUD_NAME ||
        !process.env.CLOUDINARY_API_KEY ||
        !process.env.CLOUDINARY_API_SECRET
      ) {
        throw new Error("Cloudinary environment variables are missing.");
      }

      const publicId = `video-${crypto.randomUUID()}`;

      // Upload video buffer to Cloudinary
      uploadedAsset = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            resource_type: "video",
            folder: "logisync/video-proofs",
            public_id: publicId
          },
          (error, result) => {
            if (error) return reject(error);
            resolve(result);
          }
        );

        stream.end(req.file.buffer);
      });
      fileName = req.file.originalname;
      fileSize = req.file.size;
      mimeType = req.file.mimetype;
    }

    // Persist video proof and parcel status transition atomically under the same
    // parcel row lock used by updateSellerParcel() to prevent concurrent edit/upload races.
    let client;
    let insertedVideoId;
    try {
      client = await rawPool.connect();
      await client.query("BEGIN");

      const { rows: lockedRows } = await client.query(
        `SELECT parcel_id, seller_id, status
         FROM parcels
         WHERE parcel_id = $1
         FOR UPDATE`,
        [parcel.parcel_id]
      );

      if (!lockedRows.length) {
        await client.query("ROLLBACK");
        if (uploadedAsset?.public_id && !isDirectCloudinary && cloudinary) {
          try {
            await cloudinary.uploader.destroy(uploadedAsset.public_id, { resource_type: "video" });
          } catch (cleanupError) {
            console.error("Cloudinary cleanup failed:", cleanupError);
          }
        }
        return res.status(404).json({
          success: false,
          message: "Parcel not found."
        });
      }

      const lockedParcel = lockedRows[0];
      if (Number(lockedParcel.seller_id) !== Number(req.user.user_id)) {
        await client.query("ROLLBACK");
        if (uploadedAsset?.public_id && !isDirectCloudinary && cloudinary) {
          try {
            await cloudinary.uploader.destroy(uploadedAsset.public_id, { resource_type: "video" });
          } catch (cleanupError) {
            console.error("Cloudinary cleanup failed:", cleanupError);
          }
        }
        return res.status(403).json({
          success: false,
          message: "You can only upload proof for your own parcels."
        });
      }

      const lockedStatus = String(lockedParcel.status || "").toUpperCase();
      if (lockedStatus !== "WAITING_FOR_VIDEO" && lockedStatus !== "REUPLOAD_REQUESTED") {
        await client.query("ROLLBACK");
        if (uploadedAsset?.public_id && !isDirectCloudinary && cloudinary) {
          try {
            await cloudinary.uploader.destroy(uploadedAsset.public_id, { resource_type: "video" });
          } catch (cleanupError) {
            console.error("Cloudinary cleanup failed:", cleanupError);
          }
        }
        return res.status(409).json({
          success: false,
          message: "This parcel is not eligible for video submission."
        });
      }

      const { rows: insertedVideoRows } = await client.query(
        `INSERT INTO video_proofs
         (parcel_id, uploaded_by, file_name, file_path,
          cloudinary_public_id, file_size, mime_type)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING video_id`,
        [
          lockedParcel.parcel_id,
          req.user.user_id,
          fileName,
          uploadedAsset.secure_url,
          uploadedAsset.public_id,
          fileSize,
          mimeType
        ]
      );

      insertedVideoId = insertedVideoRows[0]?.video_id;

      await client.query(
        `UPDATE parcels
         SET status = 'VIDEO_SUBMITTED',
             verification_status = 'PENDING',
             updated_at = NOW()
         WHERE parcel_id = $1`,
        [lockedParcel.parcel_id]
      );

      await client.query("COMMIT");
      videoRecordSaved = true;
    } catch (txError) {
      if (client) {
        try {
          await client.query("ROLLBACK");
        } catch {
          /* ignore rollback failure */
        }
      }
      throw txError;
    } finally {
      if (client) client.release();
    }

    try {
      await logAudit(req.user, {
        category: "Video",
        action: "Uploaded video proof",
        target: parcel.parcel_id,
        detail: fileName,
        sellerId: parcel.seller_id
      });
    } catch (auditError) {
      console.error("Video audit log failed:", auditError);
    }

    return res.status(201).json({
      success: true,
      message: "Video proof uploaded successfully.",
      video: {
        video_id: insertedVideoId,
        file_name: fileName,
        file_size: fileSize,
        mime_type: mimeType
      }
    });
  } catch (error) {
    // Remove uploaded Cloudinary asset if database saving fails
    if (uploadedAsset?.public_id && !videoRecordSaved) {
      try {
        await cloudinary.uploader.destroy(
          uploadedAsset.public_id,
          { resource_type: "video" }
        );
      } catch (cleanupError) {
        console.error("Cloudinary cleanup failed:", cleanupError);
      }
    }

    console.error("Video upload error:", error);

    return res.status(500).json({
      success: false,
      message: "Video upload failed."
    });
  }
}

async function getCoordinatorParcel(req, res) {
  try {
    await ensureCustomerSchema();
    const [parcelRows] = await pool.query(
      `SELECT p.*, u.name AS seller_name, u.email AS seller_email,
              u.seller_code, u.shop_name,
              r.name AS rider_name, r.phone AS rider_contact,
              dr.name AS discreet_reviewer_name
       FROM parcels p
       JOIN users u ON p.seller_id = u.user_id
       LEFT JOIN users r ON p.rider_id = r.user_id
       LEFT JOIN users dr ON p.discreet_reviewed_by = dr.user_id
       WHERE p.parcel_id = ?`,
      [req.params.parcelId]
    );

    if (!parcelRows.length) return res.status(404).json({ success: false, message: "Parcel not found." });

    const [videos] = await pool.query(
      `SELECT vp.video_id, vp.file_name, vp.file_path, vp.file_size, vp.mime_type,
              vp.uploaded_at, u.name AS uploaded_by_name
       FROM video_proofs vp
       JOIN users u ON vp.uploaded_by = u.user_id
       WHERE vp.parcel_id = ?
       ORDER BY vp.uploaded_at DESC`,
      [req.params.parcelId]
    );

    const [records] = await pool.query(
      `SELECT vr.verification_id, vr.decision, vr.remarks, vr.verified_at,
              u.name AS coordinator_name
       FROM verification_records vr
       JOIN users u ON vr.coordinator_id = u.user_id
       WHERE vr.parcel_id = ?
       ORDER BY vr.verified_at DESC`,
      [req.params.parcelId]
    );

    const [declaration_history] = await pool.query(
      `SELECT log_id, actor_name, actor_role, category, action, detail, created_at
       FROM audit_logs
       WHERE target = ? AND category IN ('Declaration', 'Discreet Verification')
       ORDER BY created_at DESC`,
      [req.params.parcelId]
    );

    res.json({
      success: true,
      parcel: parcelRows[0],
      videos,
      verification_records: records,
      declaration_history
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Failed to retrieve coordinator parcel." });
  }
}

// POST /api/parcels/coordinator/:parcelId/discreet
// Allows Coordinator to explicitly approve or reject a seller's discreet handling request
async function reviewDiscreetRequest(req, res) {
  try {
    await ensureCustomerSchema();
    const { parcelId } = req.params;
    const rawDecision = String(req.body?.decision || "").trim().toUpperCase();
    const remarks = String(req.body?.remarks || "").trim() || null;

    if (!["APPROVE", "APPROVED", "REJECT", "REJECTED"].includes(rawDecision)) {
      return res.status(400).json({
        success: false,
        message: "Decision must be APPROVE or REJECT."
      });
    }

    const nextDiscreetStatus = rawDecision.startsWith("APPROV") ? "APPROVED" : "REJECTED";

    const [rows] = await pool.query(
      `SELECT parcel_id, seller_id, discrete_item, discreet_status, content_category, discreet_reason
       FROM parcels
       WHERE parcel_id = ?`,
      [parcelId]
    );

    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Parcel not found." });
    }

    const parcel = rows[0];

    await pool.query(
      `UPDATE parcels
       SET discreet_status = ?,
           discreet_review_remarks = ?,
           discreet_reviewed_at = NOW(),
           discreet_reviewed_by = ?,
           updated_at = NOW()
       WHERE parcel_id = ?`,
      [nextDiscreetStatus, remarks, req.user.user_id, parcelId]
    );

    await logAudit(req.user, {
      category: "Discreet Verification",
      action:
        nextDiscreetStatus === "APPROVED"
          ? "Approved discreet handling request"
          : "Rejected discreet handling request",
      target: parcelId,
      detail:
        remarks ||
        `Category: ${parcel.content_category || "Unspecified"} | Status set to ${nextDiscreetStatus}`,
      sellerId: parcel.seller_id
    });

    res.json({
      success: true,
      message:
        nextDiscreetStatus === "APPROVED"
          ? "Discreet handling request approved."
          : "Discreet handling request rejected.",
      parcel_id: parcelId,
      discreet_status: nextDiscreetStatus,
      discreet_review_remarks: remarks,
      discreet_reviewed_by_name: req.user.name
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Failed to update discreet handling status."
    });
  }
}

async function verifyParcel(req, res) {
  return saveDecision(req, res, "VERIFY");
}

async function rejectParcel(req, res) {
  return saveDecision(req, res, "REJECT");
}

async function requestReupload(req, res) {
  return saveDecision(req, res, "REQUEST_REUPLOAD");
}

async function saveDecision(req, res, decision) {
  await ensureCustomerSchema();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [parcels] = await connection.query(
      `SELECT parcel_id, transaction_number, seller_id, status, verification_status,
              discrete_item, discreet_status, content_category
       FROM parcels WHERE parcel_id = ? FOR UPDATE`,
      [req.params.parcelId]
    );

    if (!parcels.length) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "Parcel not found." });
    }

    const currentParcel = parcels[0];
    const currentStatusUpper = String(currentParcel.status || "").toUpperCase();
    const currentVerifUpper = String(currentParcel.verification_status || "").toUpperCase();

    // Permanent rejection rule: rejected parcels cannot be verified, re-uploaded, or converted to another status
    if (currentStatusUpper === "REJECTED" || currentVerifUpper === "REJECTED") {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        code: "PARCEL_PERMANENTLY_REJECTED",
        message: "This parcel has been permanently rejected and its status cannot be changed."
      });
    }

    let verificationStatus = "PENDING";
    let parcelStatus = "VIDEO_SUBMITTED";

    if (decision === "VERIFY") {
      verificationStatus = "VERIFIED";
      parcelStatus = "VERIFIED";
    } else if (decision === "REJECT") {
      verificationStatus = "REJECTED";
      parcelStatus = "REJECTED";
    } else {
      verificationStatus = "REUPLOAD_REQUESTED";
      parcelStatus = "REUPLOAD_REQUESTED";
    }

    const remarks = req.body.remarks || null;
    const explicitDiscreetDecision = String(req.body.discreet_decision || "").trim().toUpperCase();

    let nextDiscreetStatus = currentParcel.discreet_status || "NOT_REQUESTED";
    let discreetUpdated = false;

    if (currentParcel.discrete_item) {
      if (["APPROVE", "APPROVED"].includes(explicitDiscreetDecision)) {
        nextDiscreetStatus = "APPROVED";
        discreetUpdated = true;
      } else if (["REJECT", "REJECTED"].includes(explicitDiscreetDecision)) {
        nextDiscreetStatus = "REJECTED";
        discreetUpdated = true;
      } else if (decision === "REJECT" && nextDiscreetStatus === "PENDING_REVIEW") {
        nextDiscreetStatus = "REJECTED";
        discreetUpdated = true;
      }
    }

    await connection.query(
      `INSERT INTO verification_records (parcel_id, coordinator_id, decision, remarks)
       VALUES (?, ?, ?, ?)`,
      [req.params.parcelId, req.user.user_id, decision, remarks]
    );

    if (discreetUpdated) {
      await connection.query(
        `UPDATE parcels
         SET status = ?,
             verification_status = ?,
             discreet_status = ?,
             discreet_review_remarks = COALESCE(?, discreet_review_remarks),
             discreet_reviewed_at = NOW(),
             discreet_reviewed_by = ?,
             updated_at = NOW()
         WHERE parcel_id = ?`,
        [
          parcelStatus,
          verificationStatus,
          nextDiscreetStatus,
          remarks,
          req.user.user_id,
          req.params.parcelId
        ]
      );
    } else {
      await connection.query(
        `UPDATE parcels SET status = ?, verification_status = ?, updated_at = NOW()
         WHERE parcel_id = ?`,
        [parcelStatus, verificationStatus, req.params.parcelId]
      );
    }

    await connection.commit();

    const decisionLabel = {
      VERIFY: "Verified parcel",
      REJECT: "Rejected parcel",
      REQUEST_REUPLOAD: "Requested reupload"
    };
    await logAudit(req.user, {
      category: "Verification",
      action: decisionLabel[decision],
      target: req.params.parcelId,
      detail: remarks,
      sellerId: currentParcel.seller_id
    });

    if (discreetUpdated) {
      await logAudit(req.user, {
        category: "Discreet Verification",
        action:
          nextDiscreetStatus === "APPROVED"
            ? "Approved discreet handling request"
            : "Rejected discreet handling request",
        target: req.params.parcelId,
        detail: remarks || `Discreet request ${nextDiscreetStatus.toLowerCase()} during parcel review`,
        sellerId: currentParcel.seller_id
      });
    }

    res.json({
      success: true,
      message: `Parcel ${decision.toLowerCase().replace("_", " ")} successfully.`,
      parcel_id: req.params.parcelId,
      decision,
      verification_status: verificationStatus,
      discreet_status: nextDiscreetStatus
    });
  } catch (error) {
    await connection.rollback();
    console.error(error);
    res.status(500).json({ success: false, message: "Failed to save verification decision." });
  } finally {
    connection.release();
  }
}

async function streamVideo(req, res) {
  try {
    const [rows] = await pool.query(
      `SELECT vp.file_path, vp.file_name, vp.mime_type, p.seller_id
       FROM video_proofs vp
       JOIN parcels p ON vp.parcel_id = p.parcel_id
       WHERE vp.video_id = ?`,
      [req.params.videoId]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Video not found."
      });
    }

    const video = rows[0];

    if (req.user.role === "seller" && Number(video.seller_id) !== Number(req.user.user_id)) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to access this video proof."
      });
    }

    // Only allow redirects to Cloudinary HTTPS URLs
    let videoUrl;

    try {
      videoUrl = new URL(video.file_path);
    } catch (_) {
      return res.status(404).json({
        success: false,
        message: "Invalid video storage URL."
      });
    }

    if (
      videoUrl.protocol !== "https:" ||
      videoUrl.hostname !== "res.cloudinary.com"
    ) {
      return res.status(404).json({
        success: false,
        message: "Video storage URL is invalid."
      });
    }

    return res.redirect(302, videoUrl.toString());
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      success: false,
      message: "Failed to load video."
    });
  }
}

const MANILA_TZ = "Asia/Manila";

function getManilaDateStr(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: MANILA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(d);
}

function addCalendarDays(isoDateStr, days) {
  const [y, m, d] = String(isoDateStr).slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function diffCalendarDays(dateStrA, dateStrB) {
  const [y1, m1, d1] = String(dateStrA).slice(0, 10).split("-").map(Number);
  const [y2, m2, d2] = String(dateStrB).slice(0, 10).split("-").map(Number);
  const utc1 = Date.UTC(y1, m1 - 1, d1);
  const utc2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((utc2 - utc1) / (24 * 60 * 60 * 1000));
}

// Automatic Reschedule Evaluator & Status Transition (2-Attempt Next-Day Rescheduling Rule)
// Day 0: Initial scheduled date (never wipes manual rider reschedules or Return to Hub)
// Day 1: Auto-Rescheduled – Attempt 1 of 2 (TO_DELIVER)
// Day 2: Auto-Rescheduled – Attempt 2 of 2 (TO_DELIVER)
// Day > 2 (after 2nd reschedule date passes undelivered): Return to Hub (RETURN_TO_HUB, return_to_hub = TRUE)
async function evaluateAutomaticReschedules(parcels = []) {
  if (!Array.isArray(parcels) || parcels.length === 0) return parcels;
  const todayStr = getManilaDateStr();

  for (const p of parcels) {
    const deliveryStatus = String(p.delivery_status || "").toUpperCase();
    const parcelStatus = String(p.status || "").toUpperCase();

    // Parse attempts once so callers always get a clean array
    let attempts = [];
    if (Array.isArray(p.attempts)) {
      attempts = [...p.attempts];
    } else if (p.delivery_attempts) {
      try {
        const parsed = JSON.parse(p.delivery_attempts);
        if (Array.isArray(parsed)) attempts = parsed;
      } catch {
        attempts = [];
      }
    }
    p.attempts = attempts;

    // Never overwrite delivered, Return to Hub, failed, cancelled, or on-hold parcels
    if (
      deliveryStatus === "DELIVERED" ||
      deliveryStatus === "RETURN_TO_HUB" ||
      deliveryStatus === "FAILED" ||
      parcelStatus === "DELIVERED" ||
      parcelStatus === "RETURN_TO_HUB" ||
      parcelStatus === "RTH_PENDING" ||
      parcelStatus === "RTH_CONFIRMED" ||
      parcelStatus === "CANCELLED" ||
      Boolean(p.return_to_hub) ||
      Boolean(p.rth_status) ||
      Boolean(p.delivery_hold)
    ) {
      continue;
    }

    if (!p.rider_id && !p.delivery_status && !p.scheduled_for) continue;

    // Never overwrite or reset manual rider reschedules (e.g., Nov 26 -> Nov 27 -> Nov 28)
    const hasManualAttempt = attempts.some((a) => a && !a.auto);
    const existingReschedCount = Math.max(
      Number(p.reschedule_count || 0),
      Number(p.next_day_attempt_count || 0)
    );
    const existingScheduled = p.scheduled_for ? String(p.scheduled_for).slice(0, 10) : "";

    if (
      hasManualAttempt ||
      Boolean(p.rescheduled) ||
      existingReschedCount > 0 ||
      parcelStatus === "RESCHEDULED" ||
      (existingScheduled && existingScheduled > todayStr)
    ) {
      continue;
    }

    const firstAtt = attempts.find((a) => a && a.scheduledDate);
    const initialDate =
      (firstAtt && String(firstAtt.scheduledDate).slice(0, 10)) ||
      (p.scanned_at ? getManilaDateStr(p.scanned_at) : null) ||
      (existingScheduled || null) ||
      (p.created_at ? getManilaDateStr(p.created_at) : null) ||
      todayStr;

    const elapsedDays = diffCalendarDays(initialDate, todayStr);

    // Same day or future scheduled date: leave untouched (never wipe state)
    if (elapsedDays <= 0) {
      continue;
    }

    let nextScheduledFor = existingScheduled || initialDate;
    let nextRescheduled = true;
    let nextRescheduleCount = existingReschedCount;
    let nextReturnToHub = false;
    let nextDeliveryStatus = "TO_DELIVER";
    let nextStatus = "RESCHEDULED";
    let nextReturnToHubAt = p.return_to_hub_at || null;
    let nextAttempts = [];

    if (elapsedDays === 1) {
      nextScheduledFor = addCalendarDays(initialDate, 1);
      nextRescheduled = true;
      nextRescheduleCount = 1;
      nextReturnToHub = false;
      nextDeliveryStatus = "TO_DELIVER";
      nextStatus = "RESCHEDULED";
      nextAttempts = [
        {
          id: `att-${p.parcel_id}-day-1`,
          attempt: 1,
          scheduledDate: initialDate,
          rescheduledTo: nextScheduledFor,
          rescheduleDay: 1,
          reason: "Undelivered on scheduled date",
          note: `Scheduled delivery date (${initialDate}) passed without delivery. Automatically rescheduled to ${nextScheduledFor} (Attempt 1 of 2).`,
          auto: true,
          outcome: "rescheduled"
        }
      ];
    } else if (elapsedDays === 2) {
      nextScheduledFor = addCalendarDays(initialDate, 2);
      nextRescheduled = true;
      nextRescheduleCount = 2;
      nextReturnToHub = false;
      nextDeliveryStatus = "TO_DELIVER";
      nextStatus = "RESCHEDULED";
      nextAttempts = [
        {
          id: `att-${p.parcel_id}-day-1`,
          attempt: 1,
          scheduledDate: initialDate,
          rescheduledTo: addCalendarDays(initialDate, 1),
          rescheduleDay: 1,
          reason: "Undelivered on scheduled date",
          note: `Scheduled delivery date (${initialDate}) passed without delivery. Automatically rescheduled to ${addCalendarDays(initialDate, 1)} (Attempt 1 of 2).`,
          auto: true,
          outcome: "rescheduled"
        },
        {
          id: `att-${p.parcel_id}-day-2`,
          attempt: 2,
          scheduledDate: addCalendarDays(initialDate, 1),
          rescheduledTo: nextScheduledFor,
          rescheduleDay: 2,
          reason: "Undelivered on scheduled date",
          note: `Scheduled delivery date (${addCalendarDays(initialDate, 1)}) passed without delivery. Automatically rescheduled to ${nextScheduledFor} (Attempt 2 of 2).`,
          auto: true,
          outcome: "rescheduled"
        }
      ];
    } else {
      // elapsedDays > 2: Passed the 2-attempt rescheduling window -> Return to Hub
      nextScheduledFor = addCalendarDays(initialDate, 2);
      nextRescheduled = false;
      nextRescheduleCount = 2;
      nextReturnToHub = true;
      nextDeliveryStatus = "RETURN_TO_HUB";
      nextStatus = "RETURN_TO_HUB";
      nextReturnToHubAt = nextReturnToHubAt || new Date().toISOString();
      nextAttempts = [
        {
          id: `att-${p.parcel_id}-day-1`,
          attempt: 1,
          scheduledDate: initialDate,
          rescheduledTo: addCalendarDays(initialDate, 1),
          rescheduleDay: 1,
          reason: "Undelivered on scheduled date",
          note: `Scheduled delivery date (${initialDate}) passed without delivery. Automatically rescheduled to ${addCalendarDays(initialDate, 1)} (Attempt 1 of 2).`,
          auto: true,
          outcome: "rescheduled"
        },
        {
          id: `att-${p.parcel_id}-day-2`,
          attempt: 2,
          scheduledDate: addCalendarDays(initialDate, 1),
          rescheduledTo: addCalendarDays(initialDate, 2),
          rescheduleDay: 2,
          reason: "Undelivered on scheduled date",
          note: `Scheduled delivery date (${addCalendarDays(initialDate, 1)}) passed without delivery. Automatically rescheduled to ${addCalendarDays(initialDate, 2)} (Attempt 2 of 2).`,
          auto: true,
          outcome: "rescheduled"
        },
        {
          id: `att-${p.parcel_id}-day-rth`,
          attempt: 3,
          scheduledDate: addCalendarDays(initialDate, 2),
          rescheduledTo: null,
          rescheduleDay: 2,
          reason: "Undelivered after 2 reschedule attempts",
          note: "Parcel remained undelivered after the 2-attempt rescheduling period. Automatically marked as Return to Hub.",
          auto: true,
          outcome: "return_to_hub"
        }
      ];
    }

    const changed =
      p.scheduled_for !== nextScheduledFor ||
      Boolean(p.rescheduled) !== nextRescheduled ||
      Number(p.reschedule_count || 0) !== nextRescheduleCount ||
      Boolean(p.return_to_hub) !== nextReturnToHub ||
      p.delivery_status !== nextDeliveryStatus ||
      JSON.stringify(attempts) !== JSON.stringify(nextAttempts);

    if (changed) {
      p.scheduled_for = nextScheduledFor;
      p.rescheduled = nextRescheduled;
      p.reschedule_count = nextRescheduleCount;
      p.next_day_attempt_count = nextRescheduleCount;
      p.return_to_hub = nextReturnToHub;
      p.return_to_hub_at = nextReturnToHubAt;
      p.delivery_status = nextDeliveryStatus;
      p.status = nextStatus;
      p.attempts = nextAttempts;
      p.delivery_attempts = JSON.stringify(nextAttempts);

      try {
        await pool.query(
          `UPDATE parcels
           SET status = ?,
               scheduled_for = ?,
               rescheduled = ?,
               reschedule_count = ?,
               next_day_attempt_count = ?,
               return_to_hub = ?,
               return_to_hub_at = ?,
               rth_status = ${nextReturnToHub ? "COALESCE(rth_status, 'PENDING')" : "rth_status"},
               delivery_status = ?,
               delivery_attempts = ?,
               updated_at = NOW()
           WHERE parcel_id = ?`,
          [
            nextStatus,
            nextScheduledFor,
            nextRescheduled,
            nextRescheduleCount,
            nextRescheduleCount,
            nextReturnToHub,
            nextReturnToHubAt,
            nextDeliveryStatus,
            JSON.stringify(nextAttempts),
            p.parcel_id
          ]
        );
      } catch (err) {
        console.warn("Failed to persist automatic reschedule for parcel:", p.parcel_id, err.message);
      }
    } else {
      p.attempts = nextAttempts;
    }
  }
  return parcels;
}

// GET /api/parcels  -> seller: sariling parcels lang | coordinator: lahat
async function listParcels(req, res) {
  try {
    await ensureCustomerSchema();
    const isCoordinator = req.user.role === "coordinator";
    const archivedMode = String(req.query?.archived || "active").trim().toLowerCase();

    // Only Coordinators are authorized to access archived parcel records
    if (!isCoordinator && (archivedMode === "only" || archivedMode === "all" || archivedMode === "true")) {
      return res.status(403).json({
        success: false,
        message: "Only Coordinators are authorized to view archived parcel records."
      });
    }

    const params = [];
    const conditions = [];
    const scope = String(req.query?.scope || "").trim().toLowerCase();

    if (!isCoordinator) {
      conditions.push("p.seller_id = ?");
      params.push(req.user.user_id);
      conditions.push("COALESCE(p.is_archived, FALSE) = FALSE");
    } else if (archivedMode === "only" || archivedMode === "true") {
      conditions.push("COALESCE(p.is_archived, FALSE) = TRUE");
      conditions.push(COMPLETED_ELIGIBLE_SQL);
    } else if (archivedMode !== "all") {
      conditions.push("COALESCE(p.is_archived, FALSE) = FALSE");
      // Keep historical completed records from previous months and rejected verification parcels separate from active parcel monitoring
      if (scope === "monitoring") {
        conditions.push(
          `UPPER(COALESCE(p.status, '')) <> 'REJECTED' AND UPPER(COALESCE(p.verification_status, '')) <> 'REJECTED'`
        );
        conditions.push(
          `NOT (
            ${COMPLETED_ELIGIBLE_SQL}
            AND TO_CHAR((${COMPLETED_TIMESTAMP_SQL}) AT TIME ZONE 'Asia/Manila', 'YYYY-MM')
                < TO_CHAR(NOW() AT TIME ZONE 'Asia/Manila', 'YYYY-MM')
          )`
        );
      }
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const orderBy =
      archivedMode === "only" || archivedMode === "true"
        ? "ORDER BY p.archived_at DESC NULLS LAST, p.created_at DESC"
        : "ORDER BY p.created_at DESC";

    const [rows] = await pool.query(
      `SELECT p.parcel_id, p.transaction_number, p.seller_id,
              p.receiver_name,
              COALESCE(NULLIF(BTRIM(p.receiver_contact), ''), sc.receiver_contact, '') AS receiver_contact,
              COALESCE(NULLIF(BTRIM(p.receiver_address), ''), sc.receiver_address, '') AS receiver_address,
              COALESCE(NULLIF(BTRIM(p.receiver_house_number), ''), sc.receiver_house_number, '') AS receiver_house_number,
              COALESCE(NULLIF(BTRIM(p.receiver_street), ''), sc.receiver_street, '') AS receiver_street,
              COALESCE(NULLIF(BTRIM(p.receiver_barangay), ''), sc.receiver_barangay, '') AS receiver_barangay,
              COALESCE(NULLIF(BTRIM(p.receiver_city), ''), sc.receiver_city, '') AS receiver_city,
              COALESCE(NULLIF(BTRIM(p.receiver_province), ''), sc.receiver_province, '') AS receiver_province,
              p.contents, p.quantity, p.content_category, p.other_category_description,
              p.discrete_item, p.discreet_reason, p.discreet_status,
              p.discreet_review_remarks, p.discreet_reviewed_at,
              p.declaration_flagged, p.declaration_flag_reason,
              p.status, p.verification_status,
              EXISTS (SELECT 1 FROM video_proofs vp WHERE vp.parcel_id = p.parcel_id) AS has_video_proof,
              p.created_at, p.updated_at,
              p.rider_id, p.delivery_status, p.delivery_note, p.delivery_proof,
              p.scheduled_for, p.rescheduled, p.reschedule_count,
              p.return_to_hub, p.return_to_hub_at, p.return_coordinated, p.return_note,
              p.rth_status, p.rth_confirmed_at,
              p.last_failure, p.delivery_attempts, p.scanned_at, p.delivered_at,
              p.is_cod, p.payment_method,
              p.delivery_hold, p.delivery_hold_reason, p.delivery_hold_until, p.delivery_hold_at,
              COALESCE(p.is_archived, FALSE) AS is_archived,
              p.archived_at, p.archived_by, p.archived_by_name,
              u.name AS seller_name, u.email AS seller_email, u.seller_code, u.shop_name,
              r.name AS rider_name, r.phone AS rider_contact,
              dr.name AS discreet_reviewer_name
       FROM parcels p
       JOIN users u ON p.seller_id = u.user_id
       LEFT JOIN users r ON p.rider_id = r.user_id
       LEFT JOIN users dr ON p.discreet_reviewed_by = dr.user_id
       LEFT JOIN seller_customers sc
         ON sc.seller_id = p.seller_id
        AND sc.normalized_name = LOWER(REGEXP_REPLACE(BTRIM(COALESCE(p.receiver_name, '')), '\\s+', ' ', 'g'))
       ${where}
       ${orderBy}`,
      params
    );

    if (archivedMode !== "only" && archivedMode !== "true") {
      await evaluateAutomaticReschedules(rows);
    }
    res.json({ success: true, parcels: rows });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Failed to list parcels." });
  }
}

// GET /api/parcels/by-transaction/:transactionNumber
async function getParcelByTransaction(req, res) {
  try {
    const transactionNumber = String(req.params.transactionNumber || "").trim();
    if (!transactionNumber) {
      return res.status(400).json({ success: false, message: "Transaction number is required." });
    }

    const [rows] = await pool.query(
      `SELECT parcel_id, seller_id
       FROM parcels
       WHERE UPPER(BTRIM(COALESCE(transaction_number, ''))) = UPPER(BTRIM(?))
          OR UPPER(BTRIM(parcel_id)) = UPPER(BTRIM(?))
       ORDER BY CASE WHEN UPPER(BTRIM(parcel_id)) = UPPER(BTRIM(?)) THEN 0 ELSE 1 END,
                (released_transaction_at IS NULL) DESC,
                created_at DESC
       LIMIT 1`,
      [transactionNumber, transactionNumber, transactionNumber]
    );

    if (!rows.length || (req.user.role === "seller" && Number(rows[0].seller_id) !== Number(req.user.user_id))) {
      return res.status(404).json({ success: false, message: "Parcel not found." });
    }

    req.params.parcelId = rows[0].parcel_id;

    if (req.user.role === "seller") return getSellerParcel(req, res);
    if (req.user.role === "coordinator") return getCoordinatorParcel(req, res);
    return getParcelForRole(req, res);
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Failed to look up parcel." });
  }
}

// ---------------- RIDER DELIVERY ----------------

async function loadRiderParcel(req, res) {
  await ensureCustomerSchema();
  const key = String(req.params.parcelId || "").trim();
  let rows = [];
  try {
    [rows] = await pool.query(
      `SELECT parcel_id, transaction_number, seller_id, status, verification_status, rider_id,
              delivery_status, scheduled_for, rescheduled, reschedule_count, next_day_attempt_count,
              last_attempt_at, return_to_hub, rth_status, rth_reason, delivery_attempts
       FROM parcels
       WHERE UPPER(BTRIM(parcel_id)) = UPPER(BTRIM(?))
          OR UPPER(BTRIM(COALESCE(transaction_number, ''))) = UPPER(BTRIM(?))
       ORDER BY CASE WHEN UPPER(BTRIM(parcel_id)) = UPPER(BTRIM(?)) THEN 0 ELSE 1 END,
                (released_transaction_at IS NULL) DESC,
                created_at DESC
       LIMIT 1`,
      [key, key, key]
    );
  } catch {
    [rows] = await pool.query(
      `SELECT parcel_id, transaction_number, seller_id, status, verification_status, rider_id, delivery_status
       FROM parcels
       WHERE UPPER(BTRIM(parcel_id)) = UPPER(BTRIM(?))
          OR UPPER(BTRIM(COALESCE(transaction_number, ''))) = UPPER(BTRIM(?))
       ORDER BY CASE WHEN UPPER(BTRIM(parcel_id)) = UPPER(BTRIM(?)) THEN 0 ELSE 1 END,
                created_at DESC
       LIMIT 1`,
      [key, key, key]
    );
  }
  if (!rows.length) {
    res.status(404).json({ success: false, message: "Parcel not found." });
    return null;
  }
  return rows[0];
}

async function riderScanParcel(req, res) {
  let connection;
  try {
    await ensureCustomerSchema();
    const key = String(req.params.parcelId || "").trim();
    if (!key) {
      return res.status(400).json({ success: false, message: "Parcel ID is required." });
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    let rows = [];
    try {
      [rows] = await connection.query(
        `SELECT parcel_id, transaction_number, seller_id, status, verification_status, rider_id,
                delivery_status, scheduled_for, rescheduled, reschedule_count, next_day_attempt_count,
                last_attempt_at, return_to_hub, rth_status, rth_reason, delivery_attempts, delivered_at
         FROM parcels
         WHERE UPPER(BTRIM(parcel_id)) = UPPER(BTRIM(?))
            OR UPPER(BTRIM(COALESCE(transaction_number, ''))) = UPPER(BTRIM(?))
         LIMIT 1
         FOR UPDATE`,
        [key, key]
      );
    } catch {
      [rows] = await connection.query(
        `SELECT parcel_id, transaction_number, seller_id, status, verification_status, rider_id, delivery_status, delivered_at
         FROM parcels
         WHERE UPPER(BTRIM(parcel_id)) = UPPER(BTRIM(?))
            OR UPPER(BTRIM(COALESCE(transaction_number, ''))) = UPPER(BTRIM(?))
         LIMIT 1
         FOR UPDATE`,
        [key, key]
      );
    }

    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "Parcel not found." });
    }

    const parcel = rows[0];
    const userId = Number(req.user.user_id);

    const isVerified =
      parcel.status === "VERIFIED" ||
      parcel.verification_status === "VERIFIED" ||
      parcel.delivery_status === "TO_DELIVER" ||
      parcel.delivery_status === "RESCHEDULED" ||
      parcel.delivery_status === "FAILED";
    if (!isVerified) {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        message: "This parcel is not verified yet, so it cannot be delivered."
      });
    }

    // Prevent cross-rider parcel hijacking
    if (parcel.rider_id && Number(parcel.rider_id) !== userId) {
      await connection.rollback();
      return res.status(403).json({
        success: false,
        message: "This parcel is already assigned to another rider."
      });
    }

    // Prevent reopening already delivered parcels
    const isDelivered =
      parcel.status === "DELIVERED" ||
      parcel.delivery_status === "DELIVERED" ||
      Boolean(parcel.delivered_at);
    if (isDelivered) {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        message: "This parcel has already been delivered and cannot be re-scanned for delivery."
      });
    }

    // Prevent reopening Return-to-Hub parcels
    const isRth =
      parcel.status === "RETURN_TO_HUB" ||
      parcel.status === "RTH_PENDING" ||
      parcel.status === "RTH_CONFIRMED" ||
      parcel.delivery_status === "RETURN_TO_HUB" ||
      Boolean(parcel.return_to_hub) ||
      parcel.rth_status === "PENDING" ||
      parcel.rth_status === "PENDING_CONFIRMATION" ||
      parcel.rth_status === "CONFIRMED";
    if (isRth) {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        message: "This parcel is marked for Return to Hub and cannot be re-opened for delivery."
      });
    }

    const retry = parcel.delivery_status === "FAILED";
    const todayStr = getManilaDateStr();
    // Server-authoritative state only: never trust client-supplied scheduledFor, rescheduled, or rescheduleCount
    const existingScheduledFor = parcel.scheduled_for ? String(parcel.scheduled_for).trim().slice(0, 20) : "";
    const effectiveScheduledFor = existingScheduledFor || todayStr;
    const isCurrentlyRescheduled =
      Boolean(parcel.rescheduled) ||
      parcel.status === "RESCHEDULED" ||
      parcel.delivery_status === "RESCHEDULED";
    const effectiveDeliveryStatus =
      isCurrentlyRescheduled && parcel.delivery_status === "RESCHEDULED"
        ? "RESCHEDULED"
        : "TO_DELIVER";

    try {
      await connection.query(
        `UPDATE parcels
         SET rider_id = ?,
             delivery_status = ?,
             scheduled_for = ?,
             scanned_at = COALESCE(scanned_at, NOW()),
             updated_at = NOW()
         WHERE parcel_id = ?`,
        [userId, effectiveDeliveryStatus, effectiveScheduledFor, parcel.parcel_id]
      );
    } catch {
      await connection.query(
        `UPDATE parcels
         SET rider_id = ?,
             delivery_status = ?,
             scanned_at = COALESCE(scanned_at, NOW()),
             updated_at = NOW()
         WHERE parcel_id = ?`,
        [userId, effectiveDeliveryStatus, parcel.parcel_id]
      );
    }

    await connection.commit();

    await logAudit(req.user, {
      category: "Delivery",
      action: retry ? "Retrying delivery" : "Scanned parcel for delivery",
      target: parcel.parcel_id,
      sellerId: parcel.seller_id,
      riderId: userId
    });

    res.json({
      success: true,
      parcel_id: parcel.parcel_id,
      transaction_number: parcel.transaction_number,
      delivery_status: effectiveDeliveryStatus,
      scheduled_for: effectiveScheduledFor,
      rescheduled: isCurrentlyRescheduled,
      reschedule_count: Number(parcel.reschedule_count || 0)
    });
  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch {
        /* ignore rollback errors */
      }
    }
    console.error(error);
    res.status(500).json({ success: false, message: "Failed to record the scan." });
  } finally {
    if (connection) connection.release();
  }
}

function isRecipientRefusal(reason) {
  if (!reason) return false;
  const s = String(reason).trim().toLowerCase();
  return (
    s.includes("recipient refused") ||
    s.includes("buyer refused") ||
    s.includes("refused delivery") ||
    s.includes("refused parcel") ||
    s.includes("refused cod") ||
    s.includes("refusal") ||
    s.includes("buyer cancelled") ||
    s.includes("recipient cancelled") ||
    s.includes("cancelled order") ||
    s.includes("cancelled delivery") ||
    s.includes("wrong recipient") ||
    s.includes("unknown consignee") ||
    s.includes("parcel damaged") ||
    s.includes("damaged item") ||
    s.includes("damaged") ||
    s.includes("wrong or incomplete address") ||
    s.includes("wrong address") ||
    s.includes("incomplete address") ||
    s.includes("incorrect address") ||
    s.includes("cannot be located")
  );
}

function addOneDayIso(dateStr) {
  const clean = String(dateStr || getManilaDateStr()).slice(0, 10);
  const [y, m, d] = clean.split("-").map(Number);
  if (!y || !m || !d) return addCalendarDays(getManilaDateStr(), 1);
  const dt = new Date(Date.UTC(y, m - 1, d + 1, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

async function finishDelivery(req, res, outcome) {
  let connection;
  try {
    await ensureCustomerSchema();
    const key = String(req.params.parcelId || "").trim();
    const reason = String(req.body?.reason || "").trim().slice(0, 500);
    const note = String(req.body?.note || req.body?.reason || "").trim().slice(0, 500);
    const proof = req.body?.proof ? String(req.body.proof) : null;
    const todayManila = getManilaDateStr();
    let scheduledFor = req.body?.scheduledFor
      ? String(req.body.scheduledFor).slice(0, 10)
      : addCalendarDays(todayManila, 1);

    if (outcome === "FAILED" && !note && !reason) {
      return res.status(400).json({ success: false, message: "A reason is required for a failed delivery." });
    }

    if (proof) {
      const proofCheck = validateDeliveryProofImage(proof);
      if (!proofCheck.valid) {
        return res.status(400).json({ success: false, message: proofCheck.message });
      }
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT * FROM parcels
       WHERE UPPER(BTRIM(parcel_id)) = UPPER(BTRIM(?))
          OR UPPER(BTRIM(COALESCE(transaction_number, ''))) = UPPER(BTRIM(?))
       ORDER BY CASE WHEN UPPER(BTRIM(parcel_id)) = UPPER(BTRIM(?)) THEN 0 ELSE 1 END,
                (released_transaction_at IS NULL) DESC,
                created_at DESC
       LIMIT 1 FOR UPDATE`,
      [key, key, key]
    );

    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "Parcel not found." });
    }
    const parcel = rows[0];

    // Prevent unverified or rejected parcels from being marked Delivered / Failed by a rider
    const isVerified =
      parcel.status !== "REJECTED" &&
      (parcel.status === "VERIFIED" ||
        parcel.verification_status === "VERIFIED" ||
        parcel.delivery_status === "TO_DELIVER" ||
        parcel.delivery_status === "RESCHEDULED" ||
        parcel.delivery_status === "FAILED");
    if (!isVerified) {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        message: "This parcel is not verified yet and cannot be updated for delivery."
      });
    }

    // Enforce rider assignment
    if (parcel.rider_id && Number(parcel.rider_id) !== Number(req.user.user_id)) {
      await connection.rollback();
      return res.status(403).json({ success: false, message: "You are not assigned to this parcel." });
    }

    // Check if parcel was already confirmed returned to hub
    if (parcel.rth_status === "CONFIRMED" || parcel.status === "RTH_CONFIRMED" || Boolean(parcel.rth_confirmed_at)) {
      await connection.rollback();
      return res.status(400).json({ success: false, message: "This parcel has already been confirmed returned to the hub." });
    }

    // Check duplicate request within 3 seconds
    const now = Date.now();
    if (outcome === "FAILED" && parcel.last_attempt_at && (now - new Date(parcel.last_attempt_at).getTime()) < 3000) {
      await connection.commit();
      return res.json({
        success: true,
        duplicate_ignored: true,
        message: "Duplicate request ignored.",
        parcel_id: parcel.parcel_id,
        status: parcel.status,
        next_day_attempt_count: parcel.next_day_attempt_count,
        scheduled_for: parcel.scheduled_for
      });
    }

    let attempts = [];
    try {
      attempts = JSON.parse(parcel.delivery_attempts || "[]");
    } catch {
      attempts = [];
    }

    let finalDeliveryStatus = outcome;
    let finalStatus = parcel.status || "Ready for Delivery";
    let newStatusLabel = "Delivered";
    let isReturnToHub = false;
    let isRescheduled = false;
    let rthReason = null;
    let nextDayCount = Number(parcel.next_day_attempt_count || 0);
    let rescheduleCount = Number(parcel.reschedule_count || 0);

    if (outcome === "DELIVERED") {
      finalDeliveryStatus = "DELIVERED";
      finalStatus = "DELIVERED";
      newStatusLabel = "Delivered";
      isReturnToHub = false;
      isRescheduled = false;
    } else if (outcome === "FAILED") {
      const refusal = isRecipientRefusal(reason || note);
      if (refusal) {
        // Scenario A: Recipient Refused Parcel -> immediately RETURN_TO_HUB
        isReturnToHub = true;
        isRescheduled = false;
        rthReason = reason || note || "Recipient Refused Parcel";
        finalStatus = "RETURN_TO_HUB";
        finalDeliveryStatus = "RETURN_TO_HUB";
        newStatusLabel = "Return to Hub";
      } else {
        // Scenario B: Other Failed Delivery Reasons -> Next Day Delivery (max 2 reschedule attempts)
        if (parcel.rth_status === "PENDING" || parcel.rth_status === "PENDING_CONFIRMATION" || parcel.status === "RETURN_TO_HUB" || parcel.status === "RTH_PENDING") {
          await connection.rollback();
          return res.status(400).json({ success: false, message: "Maximum delivery attempts reached. This parcel is already marked for Return to Hub." });
        }

        const todayStr = todayManila;
        const existingSched = parcel.scheduled_for ? String(parcel.scheduled_for).slice(0, 10) : "";
        const baseDate = existingSched && existingSched >= todayStr ? existingSched : todayStr;
        const computedNextDate = addOneDayIso(baseDate);
        if (!req.body?.scheduledFor || String(req.body.scheduledFor).slice(0, 10) <= baseDate) {
          scheduledFor = computedNextDate;
        } else {
          scheduledFor = String(req.body.scheduledFor).slice(0, 10);
        }

        const currentReschedCount = Math.max(Number(parcel.reschedule_count || 0), Number(parcel.next_day_attempt_count || 0));

        if (currentReschedCount >= 2) {
          // Already rescheduled 2 times and failed again -> Automatic Return to Hub
          isReturnToHub = true;
          isRescheduled = false;
          rescheduleCount = 2;
          nextDayCount = 2;
          rthReason = `Maximum 2 reschedule attempts reached (${reason || note || "Buyer Unavailable"})`;
          finalStatus = "RETURN_TO_HUB";
          finalDeliveryStatus = "RETURN_TO_HUB";
          newStatusLabel = "Return to Hub";
        } else {
          // Reschedule Attempt 1 of 2 (e.g. Nov 26 -> Nov 27) or Attempt 2 of 2 (Nov 27 -> Nov 28)
          rescheduleCount = currentReschedCount + 1;
          nextDayCount = rescheduleCount;
          isReturnToHub = false;
          isRescheduled = true;
          finalStatus = "RESCHEDULED";
          finalDeliveryStatus = "TO_DELIVER";
          newStatusLabel = "Rescheduled for Delivery";
        }
      }
    }

    attempts.push({
      id: `att-${parcel.parcel_id}-${Date.now()}`,
      attempt: attempts.length + 1,
      nextDayAttempt: outcome === "FAILED" ? nextDayCount : undefined,
      date: todayManila,
      failedAt: outcome === "FAILED" ? Date.now() : undefined,
      deliveredAt: outcome === "DELIVERED" ? Date.now() : undefined,
      scheduledDate: parcel.scheduled_for ? String(parcel.scheduled_for).slice(0, 10) : todayManila,
      rescheduledTo: outcome === "FAILED" && !isReturnToHub ? scheduledFor : null,
      rescheduleCount: rescheduleCount,
      reason: outcome === "FAILED" ? (isReturnToHub ? rthReason : reason || note) : null,
      notes: note || reason || null,
      status: newStatusLabel,
      auto: false,
      outcome: outcome === "DELIVERED" ? "delivered" : isReturnToHub ? "return_to_hub" : "rescheduled",
      proof: proof || undefined,
      riderId: req.user.user_id,
      riderName: req.user.name
    });

    const previousStatus = parcel.status;
    await connection.query(
      `UPDATE parcels
       SET rider_id = ?,
           status = ?,
           delivery_status = ?,
           delivery_note = ?,
           delivery_proof = COALESCE(?, delivery_proof),
           scheduled_for = ?,
           rescheduled = ?,
           reschedule_count = ?,
           next_day_attempt_count = ?,
           return_to_hub = ?,
           return_to_hub_at = ${isReturnToHub ? "COALESCE(return_to_hub_at, NOW())" : "return_to_hub_at"},
           rth_status = ${isReturnToHub ? "'PENDING'" : "rth_status"},
           rth_requested_at = ${isReturnToHub ? "COALESCE(rth_requested_at, NOW())" : "rth_requested_at"},
           rth_requested_by = ${isReturnToHub ? "COALESCE(rth_requested_by, ?)" : "rth_requested_by"},
           rth_reason = ${isReturnToHub ? "COALESCE(?, rth_reason)" : "rth_reason"},
           last_failure = ?,
           delivery_attempts = ?,
           last_attempt_at = NOW(),
           scanned_at = COALESCE(scanned_at, NOW()),
           delivered_at = ${outcome === "DELIVERED" ? "NOW()" : "NULL"},
           updated_at = NOW()
       WHERE parcel_id = ?`,
      [
        req.user.user_id,
        finalStatus,
        finalDeliveryStatus,
        note || reason || null,
        proof,
        outcome === "FAILED" && !isReturnToHub ? scheduledFor : parcel.scheduled_for,
        outcome === "DELIVERED" ? false : isRescheduled,
        rescheduleCount,
        nextDayCount,
        outcome === "DELIVERED" ? false : isReturnToHub,
        ...(isReturnToHub ? [req.user.user_id, rthReason] : []),
        outcome === "DELIVERED" ? "" : isReturnToHub ? rthReason : reason || note || "",
        JSON.stringify(attempts),
        parcel.parcel_id
      ]
    );

    await recordParcelHistory(connection, {
      parcelId: parcel.parcel_id,
      transactionNumber: parcel.transaction_number,
      previousStatus: previousStatus,
      newStatus: newStatusLabel,
      actorId: req.user.user_id,
      actorName: req.user.name,
      actorRole: "rider",
      reason: isReturnToHub ? rthReason : isRescheduled ? reason || note : null,
      notes: note || reason || null
    });

    await logAudit(req.user, {
      category: isReturnToHub ? "Return to Hub" : "Delivery",
      action:
        outcome === "DELIVERED"
          ? "Delivered parcel"
          : isReturnToHub
            ? `Marked Return to Hub (${rthReason})`
            : isRescheduled
              ? `Rescheduled delivery attempt (Next-Day Attempt ${nextDayCount}/2)`
              : "Failed delivery",
      target: parcel.parcel_id,
      detail: note || reason || rthReason || null,
      sellerId: parcel.seller_id,
      riderId: req.user.user_id
    });

    await connection.commit();

    return res.json({
      success: true,
      parcel_id: parcel.parcel_id,
      status: finalStatus,
      displayStatus: newStatusLabel,
      delivery_status: isReturnToHub ? "RETURN_TO_HUB" : finalDeliveryStatus,
      scheduled_for: outcome === "FAILED" && !isReturnToHub ? scheduledFor : null,
      rescheduled: isRescheduled,
      reschedule_count: rescheduleCount,
      next_day_attempt_count: nextDayCount,
      remaining_next_day_attempts: Math.max(0, 2 - nextDayCount),
      return_to_hub: isReturnToHub,
      rth_status: isReturnToHub ? "PENDING" : parcel.rth_status,
      rth_reason: rthReason
    });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("finishDelivery error:", error);
    res.status(500).json({ success: false, message: "Failed to update the delivery." });
  } finally {
    if (connection) connection.release();
  }
}

const riderDelivered = (req, res) => finishDelivery(req, res, "DELIVERED");
const riderFailed = (req, res) => finishDelivery(req, res, "FAILED");

// GET /api/parcels/rider/mine -> mga parcel na na-scan ng rider na ito mula sa shared PostgreSQL database
async function listRiderParcels(req, res) {
  try {
    await ensureCustomerSchema();

    // Self-heal any parcels scanned by this rider in audit_logs that may have missed rider_id assignment
    try {
      await pool.query(
        `UPDATE parcels p
         SET rider_id = ?,
             delivery_status = COALESCE(p.delivery_status, 'TO_DELIVER'),
             scanned_at = COALESCE(p.scanned_at, NOW())
         WHERE p.rider_id IS NULL
           AND EXISTS (
             SELECT 1 FROM audit_logs a
             WHERE a.category = 'Delivery'
               AND (a.actor_id = ? OR a.rider_id = ?)
               AND (a.target = p.parcel_id OR a.target = p.transaction_number)
           )`,
        [req.user.user_id, req.user.user_id, req.user.user_id]
      );
    } catch {
      /* ignore if audit_logs query fails */
    }

    let rows = [];
    try {
      [rows] = await pool.query(
        `SELECT p.parcel_id, p.transaction_number, p.receiver_name,
                COALESCE(NULLIF(BTRIM(p.receiver_contact), ''), sc.receiver_contact, '') AS receiver_contact,
                COALESCE(NULLIF(BTRIM(p.receiver_address), ''), sc.receiver_address, '') AS receiver_address,
                COALESCE(NULLIF(BTRIM(p.receiver_house_number), ''), sc.receiver_house_number, '') AS receiver_house_number,
                COALESCE(NULLIF(BTRIM(p.receiver_street), ''), sc.receiver_street, '') AS receiver_street,
                COALESCE(NULLIF(BTRIM(p.receiver_barangay), ''), sc.receiver_barangay, '') AS receiver_barangay,
                COALESCE(NULLIF(BTRIM(p.receiver_city), ''), sc.receiver_city, '') AS receiver_city,
                COALESCE(NULLIF(BTRIM(p.receiver_province), ''), sc.receiver_province, '') AS receiver_province,
                p.contents, p.content_category, p.discrete_item, p.discreet_status, p.status, p.verification_status,
                p.delivery_status, p.delivery_note, p.delivery_proof,
                p.scheduled_for, p.rescheduled, p.reschedule_count, p.next_day_attempt_count,
                p.return_to_hub, p.return_to_hub_at, p.return_coordinated, p.return_note,
                p.rth_status, p.rth_reason,
                p.last_failure, p.delivery_attempts,
                p.scanned_at, p.delivered_at, p.updated_at,
                p.is_cod, p.payment_method, p.delivery_hold, p.delivery_hold_reason,
                u.name AS seller_name
         FROM parcels p
         LEFT JOIN users u ON p.seller_id = u.user_id
         LEFT JOIN seller_customers sc
           ON sc.seller_id = p.seller_id
          AND sc.normalized_name = LOWER(REGEXP_REPLACE(BTRIM(COALESCE(p.receiver_name, '')), '\\s+', ' ', 'g'))
         WHERE p.rider_id = ?
           AND COALESCE(p.is_archived, FALSE) = FALSE
         ORDER BY COALESCE(p.scanned_at, p.updated_at) DESC`,
        [req.user.user_id]
      );
    } catch {
      [rows] = await pool.query(
        `SELECT p.parcel_id, p.transaction_number, p.receiver_name, p.receiver_contact,
                p.receiver_address, p.contents, p.discrete_item, p.status, p.verification_status,
                p.delivery_status, p.delivery_note, p.scanned_at, p.delivered_at, p.updated_at,
                u.name AS seller_name
         FROM parcels p
         LEFT JOIN users u ON p.seller_id = u.user_id
         WHERE p.rider_id = ?
           AND COALESCE(p.is_archived, FALSE) = FALSE
         ORDER BY COALESCE(p.scanned_at, p.updated_at) DESC`,
        [req.user.user_id]
      );
    }

    const maskedRows = rows.map((row) => {
      const approvedDiscreet =
        Boolean(row.discrete_item) && (row.discreet_status === "APPROVED" || !row.discreet_status);
      const fullAddress =
        row.receiver_address ||
        [
          row.receiver_house_number,
          row.receiver_street,
          row.receiver_barangay,
          row.receiver_city,
          row.receiver_province
        ]
          .map((part) => String(part || "").trim())
          .filter(Boolean)
          .join(", ");
      let parsedAttempts = [];
      if (row.delivery_attempts) {
        try {
          const parsed = JSON.parse(row.delivery_attempts);
          if (Array.isArray(parsed)) parsedAttempts = parsed;
        } catch {
          parsedAttempts = [];
        }
      }
      return {
        ...row,
        seller: row.seller_name || "",
        receiver: row.receiver_name || "",
        contact: row.receiver_contact || "",
        address: fullAddress,
        receiver_address: fullAddress,
        discrete_item: approvedDiscreet,
        contents: approvedDiscreet ? "Discreet Parcel (Verified)" : row.contents,
        attempts: parsedAttempts
      };
    });
    await evaluateAutomaticReschedules(maskedRows);
    res.json({ success: true, parcels: maskedRows });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Failed to list your parcels." });
  }
}

// ---------------- RETURN TO HUB WORKFLOW ----------------

// Coordinator initiates or approves Return to Hub (e.g. from recipient refusal)
async function coordinatorInitiateReturnToHub(req, res) {
  try {
    await ensureCustomerSchema();
    const parcelId = String(req.params.parcelId || "").trim();
    const reason = String(req.body?.reason || "Recipient refused parcel. Coordinator initiated Return to Hub.").trim();
    const [rows] = await pool.query(
      `SELECT parcel_id, transaction_number, seller_id, rider_id, status, delivery_status
       FROM parcels
       WHERE parcel_id = ? OR transaction_number = ?
       LIMIT 1`,
      [parcelId, parcelId]
    );
    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Parcel not found." });
    }
    const p = rows[0];

    if (String(p.status || "").toUpperCase() === "REJECTED" || String(p.verification_status || "").toUpperCase() === "REJECTED") {
      return res.status(409).json({
        success: false,
        code: "PARCEL_PERMANENTLY_REJECTED",
        message: "Rejected parcels permanently remain Rejected and cannot be converted into Return to Hub."
      });
    }

    await pool.query(
      `UPDATE parcels
       SET return_to_hub = TRUE,
           return_to_hub_at = NOW(),
           delivery_status = 'FAILED',
           status = 'RETURN_TO_HUB',
           last_failure = ?,
           updated_at = NOW()
       WHERE parcel_id = ?`,
      [reason, p.parcel_id]
    );

    await logAudit(req.user, {
      category: "Delivery",
      action: "Initiated Return to Hub",
      target: p.parcel_id,
      detail: `Coordinator approved Return to Hub for parcel ${p.transaction_number || p.parcel_id}: ${reason}`,
      sellerId: p.seller_id,
      riderId: p.rider_id
    });

    res.json({
      success: true,
      message: "Parcel marked for Return to Hub.",
      parcel_id: p.parcel_id,
      status: "RETURN_TO_HUB"
    });
  } catch (error) {
    console.error("coordinatorInitiateReturnToHub error:", error);
    res.status(500).json({ success: false, message: "Failed to initiate Return to Hub." });
  }
}

// ---------------- RIDER INCIDENTS & DELIVERY HOLD ----------------

// Rider reports incident (Accident, Emergency, Breakdown, etc.)
async function reportRiderIncident(req, res) {
  try {
    await ensureCustomerSchema();
    const incidentType = String(req.body.incident_type || "").trim();
    const description = String(req.body.description || "").trim();
    if (!incidentType) {
      return res.status(400).json({ success: false, message: "Incident type is required." });
    }

    const [insertResult] = await pool.query(
      `INSERT INTO rider_incidents
       (rider_id, incident_type, description, status, hold_active, created_at, updated_at)
       VALUES (?, ?, ?, 'REPORTED', TRUE, NOW(), NOW())
       RETURNING incident_id`,
      [req.user.user_id, incidentType, description]
    );
    const incidentId = insertResult[0]?.incident_id;

    // Put current undelivered parcels on delivery hold
    await pool.query(
      `UPDATE parcels
       SET delivery_hold = TRUE,
           delivery_hold_reason = ?,
           delivery_hold_at = NOW()
       WHERE rider_id = ?
         AND (delivery_status IS NULL OR delivery_status = 'TO_DELIVER')
         AND delivery_status <> 'DELIVERED'`,
      [incidentType, req.user.user_id]
    );

    await logAudit(req.user, {
      category: "Incident",
      action: "Reported rider incident",
      target: `Incident #${incidentId}`,
      detail: `${incidentType}: ${description}. Delivery hold active for assigned parcels.`,
      riderId: req.user.user_id
    });

    res.json({
      success: true,
      message: "Incident reported successfully. Affected parcels placed on delivery hold.",
      incident_id: incidentId
    });
  } catch (error) {
    console.error("reportRiderIncident error:", error);
    res.status(500).json({ success: false, message: "Failed to report incident." });
  }
}

// List incidents (Coordinator views all; Rider views own)
async function listRiderIncidents(req, res) {
  try {
    await ensureCustomerSchema();
    const isCoordinator = req.user.role === "coordinator";
    const where = isCoordinator ? "" : "WHERE ri.rider_id = ?";
    const params = isCoordinator ? [] : [req.user.user_id];

    const [rows] = await pool.query(
      `SELECT ri.incident_id, ri.rider_id, ri.incident_type, ri.description,
              ri.status, ri.hold_active, ri.hold_until,
              ri.coordinator_id, ri.coordinator_action, ri.coordinator_notes, ri.action_at,
              ri.created_at, ri.updated_at,
              u.name AS rider_name, u.phone AS rider_phone, u.zone AS rider_zone, u.vehicle AS rider_vehicle,
              (
                SELECT COUNT(*) FROM parcels p
                WHERE p.rider_id = ri.rider_id
                  AND (p.delivery_status IS NULL OR p.delivery_status = 'TO_DELIVER')
                  AND p.delivery_status <> 'DELIVERED'
              ) AS affected_parcels_count
       FROM rider_incidents ri
       JOIN users u ON ri.rider_id = u.user_id
       ${where}
       ORDER BY ri.created_at DESC`,
      params
    );

    res.json({ success: true, incidents: rows });
  } catch (error) {
    console.error("listRiderIncidents error:", error);
    res.status(500).json({ success: false, message: "Failed to list incidents." });
  }
}

// Coordinator confirms incident
async function confirmRiderIncident(req, res) {
  try {
    await ensureCustomerSchema();
    const incidentId = Number(req.params.incidentId);
    if (!incidentId) {
      return res.status(400).json({ success: false, message: "Valid incident ID is required." });
    }

    const [rows] = await pool.query(
      `SELECT incident_id, rider_id, incident_type, status
       FROM rider_incidents WHERE incident_id = ? LIMIT 1`,
      [incidentId]
    );
    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Incident not found." });
    }
    const incident = rows[0];

    await pool.query(
      `UPDATE rider_incidents
       SET status = 'CONFIRMED',
           coordinator_id = ?,
           updated_at = NOW()
       WHERE incident_id = ?`,
      [req.user.user_id, incidentId]
    );

    // Ensure delivery hold is set
    await pool.query(
      `UPDATE parcels
       SET delivery_hold = TRUE,
           delivery_hold_reason = ?,
           delivery_hold_at = COALESCE(delivery_hold_at, NOW())
       WHERE rider_id = ?
         AND (delivery_status IS NULL OR delivery_status = 'TO_DELIVER')
         AND delivery_status <> 'DELIVERED'`,
      [incident.incident_type, incident.rider_id]
    );

    await logAudit(req.user, {
      category: "Incident",
      action: "Confirmed rider incident",
      target: `Incident #${incidentId}`,
      detail: `Coordinator confirmed ${incident.incident_type} for rider ID ${incident.rider_id}. Delivery hold confirmed.`,
      riderId: incident.rider_id
    });

    res.json({ success: true, message: "Incident confirmed and delivery hold verified." });
  } catch (error) {
    console.error("confirmRiderIncident error:", error);
    res.status(500).json({ success: false, message: "Failed to confirm incident." });
  }
}

// Coordinator actions strictly: (1) Resume Delivery, (2) Reschedule Delivery, (3) Extend Hold.
// Strictly DO NOT implement Reassign Rider.
async function actionRiderIncident(req, res) {
  try {
    await ensureCustomerSchema();
    const incidentId = Number(req.params.incidentId);
    const { action, notes = "", new_date = "", extend_hours = 24 } = req.body;
    if (!incidentId || !action) {
      return res.status(400).json({ success: false, message: "Incident ID and action are required." });
    }

    const allowedActions = ["resume", "reschedule", "extend_hold"];
    if (!allowedActions.includes(action)) {
      return res.status(400).json({
        success: false,
        message: "Invalid action. Permitted actions: resume, reschedule, extend_hold."
      });
    }

    const [rows] = await pool.query(
      `SELECT incident_id, rider_id, incident_type, status FROM rider_incidents WHERE incident_id = ? LIMIT 1`,
      [incidentId]
    );
    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Incident not found." });
    }
    const incident = rows[0];
    const todayStr = getManilaDateStr();

    if (action === "resume") {
      // Lift hold and resume delivery
      await pool.query(
        `UPDATE parcels
         SET delivery_hold = FALSE,
             delivery_hold_reason = NULL,
             delivery_hold_until = NULL,
             scheduled_for = CASE WHEN scheduled_for < ? THEN ? ELSE scheduled_for END,
             updated_at = NOW()
         WHERE rider_id = ?
           AND (delivery_status IS NULL OR delivery_status = 'TO_DELIVER')
           AND delivery_status <> 'DELIVERED'`,
        [todayStr, todayStr, incident.rider_id]
      );

      await pool.query(
        `UPDATE rider_incidents
         SET status = 'RESOLVED',
             hold_active = FALSE,
             coordinator_id = ?,
             coordinator_action = 'RESUMED',
             coordinator_notes = ?,
             action_at = NOW(),
             updated_at = NOW()
         WHERE incident_id = ?`,
        [req.user.user_id, notes || "Delivery resumed by Coordinator", incidentId]
      );

      await logAudit(req.user, {
        category: "Incident",
        action: "Resumed deliveries after incident",
        target: `Incident #${incidentId}`,
        detail: `Hold lifted for rider ${incident.rider_id}. Undelivered parcels resumed.`,
        riderId: incident.rider_id
      });

      return res.json({ success: true, message: "Deliveries resumed and hold lifted." });
    }

    if (action === "reschedule") {
      const targetDate = String(new_date || addCalendarDays(todayStr, 1)).slice(0, 10);
      await pool.query(
        `UPDATE parcels
         SET delivery_hold = FALSE,
             delivery_hold_reason = NULL,
             delivery_hold_until = NULL,
             scheduled_for = ?,
             updated_at = NOW()
         WHERE rider_id = ?
           AND (delivery_status IS NULL OR delivery_status = 'TO_DELIVER')
           AND delivery_status <> 'DELIVERED'`,
        [targetDate, incident.rider_id]
      );

      await pool.query(
        `UPDATE rider_incidents
         SET status = 'RESOLVED',
             hold_active = FALSE,
             coordinator_id = ?,
             coordinator_action = 'RESCHEDULED',
             coordinator_notes = ?,
             action_at = NOW(),
             updated_at = NOW()
         WHERE incident_id = ?`,
        [req.user.user_id, notes || `Deliveries rescheduled to ${targetDate}`, incidentId]
      );

      await logAudit(req.user, {
        category: "Incident",
        action: "Rescheduled deliveries after incident",
        target: `Incident #${incidentId}`,
        detail: `Coordinated rescheduling to ${targetDate} for rider ${incident.rider_id} undelivered parcels.`,
        riderId: incident.rider_id
      });

      return res.json({ success: true, message: `Deliveries rescheduled to ${targetDate}.` });
    }

    if (action === "extend_hold") {
      const hours = Number(extend_hours) || 24;
      await pool.query(
        `UPDATE parcels
         SET delivery_hold = TRUE,
             delivery_hold_until = NOW() + (? || ' hours')::INTERVAL,
             updated_at = NOW()
         WHERE rider_id = ?
           AND (delivery_status IS NULL OR delivery_status = 'TO_DELIVER')
           AND delivery_status <> 'DELIVERED'`,
        [String(hours), incident.rider_id]
      );

      await pool.query(
        `UPDATE rider_incidents
         SET hold_active = TRUE,
             hold_until = NOW() + (? || ' hours')::INTERVAL,
             coordinator_id = ?,
             coordinator_action = 'HOLD_EXTENDED',
             coordinator_notes = ?,
             action_at = NOW(),
             updated_at = NOW()
         WHERE incident_id = ?`,
        [String(hours), req.user.user_id, notes || `Hold extended by ${hours} hours`, incidentId]
      );

      await logAudit(req.user, {
        category: "Incident",
        action: "Extended delivery hold",
        target: `Incident #${incidentId}`,
        detail: `Delivery hold extended by ${hours} hours for rider ${incident.rider_id}.`,
        riderId: incident.rider_id
      });

      return res.json({ success: true, message: `Delivery hold extended by ${hours} hours.` });
    }
  } catch (error) {
    console.error("actionRiderIncident error:", error);
    res.status(500).json({ success: false, message: "Failed to process incident action." });
  }
}

// ---------------- UNIFIED QR CODE & RETURN TO HUB (RTH) SYSTEM ----------------

// POST /api/parcels/scan-unified
// ONE permanent and unified QR code for every parcel.
// Automatically determines available action based on parcel status, user role, and return/delivery process.
async function scanUnified(req, res) {
  try {
    await ensureCustomerSchema();
    const rawCode = String(req.body?.code || req.body?.value || req.body?.transactionNumber || "").trim();
    if (!rawCode) {
      return res.status(400).json({ success: false, message: "QR code data is required." });
    }

    const cleanCode = rawCode.replace(/^https?:\/\/[^/]+\/[^?]*\?.*txn=([^&]+).*$/i, "$1").trim();

    const [rows] = await pool.query(
      `SELECT p.*,
              u.name AS seller_name, u.email AS seller_email, u.shop_name, u.seller_code,
              r.name AS rider_name, r.phone AS rider_contact,
              cr.name AS rth_confirmed_by_name,
              rq.name AS rth_requested_by_name
       FROM parcels p
       JOIN users u ON p.seller_id = u.user_id
       LEFT JOIN users r ON p.rider_id = r.user_id
       LEFT JOIN users cr ON p.rth_confirmed_by = cr.user_id
       LEFT JOIN users rq ON p.rth_requested_by = rq.user_id
       WHERE UPPER(BTRIM(COALESCE(p.transaction_number, ''))) = UPPER(BTRIM(?))
          OR UPPER(BTRIM(p.parcel_id)) = UPPER(BTRIM(?))
          OR UPPER(BTRIM(COALESCE(p.transaction_number, ''))) = UPPER(BTRIM(?))
          OR UPPER(BTRIM(p.parcel_id)) = UPPER(BTRIM(?))
       ORDER BY (p.released_transaction_at IS NULL) DESC, p.created_at DESC
       LIMIT 1`,
      [rawCode, rawCode, cleanCode, cleanCode]
    );

    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Parcel not found with the scanned QR code." });
    }

    const parcel = rows[0];
    const role = req.user.role;
    const userId = Number(req.user.user_id);

    // Explicitly prioritized status detection
    // 1. Already confirmed Return to Hub
    const isRthConfirmed =
      parcel.status === "RTH_CONFIRMED" ||
      parcel.rth_status === "CONFIRMED" ||
      Boolean(parcel.rth_confirmed_at);

    // 2. Completed delivery (cannot be overridden by stale RTH fields)
    const isDelivered =
      !isRthConfirmed && (
        parcel.status === "DELIVERED" ||
        parcel.delivery_status === "DELIVERED" ||
        Boolean(parcel.delivered_at)
      );

    // 3. Active rescheduled delivery (cannot be overridden by stale RTH fields)
    const isRescheduled =
      !isRthConfirmed && !isDelivered && (
        parcel.status === "RESCHEDULED" ||
        (Boolean(parcel.rescheduled) && parcel.status !== "RETURN_TO_HUB" && parcel.status !== "RTH_PENDING")
      );

    // 4. Valid pending Return to Hub (current or legitimate legacy)
    const isCurrentRth =
      parcel.status === "RETURN_TO_HUB" ||
      (parcel.delivery_status === "RETURN_TO_HUB" && (parcel.rth_status === "PENDING" || parcel.rth_status === "PENDING_CONFIRMATION"));

    const isLegacyRth =
      parcel.status === "RTH_PENDING" ||
      (parcel.delivery_status === "FAILED" && Boolean(parcel.return_to_hub) && (parcel.rth_status === "PENDING" || parcel.rth_status === "PENDING_CONFIRMATION"));

    const isRthPending = !isRthConfirmed && !isDelivered && !isRescheduled && (isCurrentRth || isLegacyRth);

    // Compute unified display status
    let displayStatus = "Ready for Delivery";
    if (isRthConfirmed) {
      displayStatus = "Return to Hub – Confirmed";
    } else if (isDelivered) {
      displayStatus = "Delivered";
    } else if (isRescheduled) {
      displayStatus = "Rescheduled for Delivery";
    } else if (isRthPending) {
      displayStatus = "Return to Hub";
    } else if (parcel.verification_status !== "VERIFIED" && parcel.status !== "VERIFIED") {
      displayStatus = parcel.status || "Pending Verification";
    }

    // ROLE: SELLER
    if (role === "seller") {
      if (Number(parcel.seller_id) !== userId) {
        return res.status(403).json({
          success: false,
          message: "You are not authorized to access this parcel. It belongs to another seller."
        });
      }
      return res.json({
        success: true,
        role: "seller",
        action: parcel.status === "WAITING_FOR_VIDEO" || parcel.status === "REUPLOAD_REQUESTED" ? "UPLOAD_VIDEO" : "VIEW_DETAILS",
        displayStatus,
        parcel
      });
    }

    // ROLE: RIDER
    if (role === "rider") {
      // Fail-closed Last Mile (LM) rider type verification
      let riderType = "LM";
      try {
        const [rtRows] = await pool.query("SELECT rider_type FROM users WHERE user_id = ?", [userId]);
        riderType = String(rtRows[0]?.rider_type || "LM").toUpperCase();
      } catch (rtErr) {
        console.error("scanUnified rider_type check error:", rtErr?.code || rtErr?.message);
        return res.status(503).json({
          success: false,
          message: "Rider authorization check is temporarily unavailable. Please try again."
        });
      }

      if (riderType !== "LM") {
        return res.status(403).json({
          success: false,
          role: "rider",
          action: "FORBIDDEN_RIDER_TYPE",
          message: "First Mile (FM) riders handle seller pickups only. Delivery scanning is for Last Mile (LM) riders."
        });
      }

      const isVerified =
        parcel.status === "VERIFIED" ||
        parcel.verification_status === "VERIFIED" ||
        parcel.delivery_status === "TO_DELIVER" ||
        parcel.delivery_status === "RESCHEDULED" ||
        parcel.delivery_status === "DELIVERED" ||
        parcel.delivery_status === "RETURN_TO_HUB" ||
        parcel.delivery_status === "FAILED";
      if (!isVerified) {
        return res.status(409).json({
          success: false,
          role: "rider",
          action: "NOT_VERIFIED",
          displayStatus,
          parcel_id: parcel.parcel_id,
          transaction_number: parcel.transaction_number || "",
          message: "This parcel has not yet been verified by the coordinator and cannot be delivered."
        });
      }

      // Check assignment: is this assigned to another rider? (never leak parcel PII)
      if (parcel.rider_id && Number(parcel.rider_id) !== userId) {
        return res.status(403).json({
          success: false,
          role: "rider",
          action: "NOT_ASSIGNED_RIDER",
          displayStatus,
          parcel_id: parcel.parcel_id,
          transaction_number: parcel.transaction_number || "",
          message: "This parcel is assigned to another rider."
        });
      }

      // Build rider-safe parcel object: mask approved discreet contents and strip seller_email
      const buildRiderSafeParcel = (rawParcel) => {
        const approvedDiscreet =
          Boolean(rawParcel.discrete_item) && rawParcel.discreet_status === "APPROVED";
        const sanitized = { ...rawParcel };
        delete sanitized.seller_email;
        delete sanitized.discreet_reason;
        delete sanitized.discreet_review_remarks;
        delete sanitized.declaration_flag_reason;
        if (approvedDiscreet) {
          sanitized.contents = "Discreet Parcel (Verified)";
          sanitized.content_category = "Discreet";
          sanitized.other_category_description = "";
          sanitized.discrete_item = true;
        } else {
          sanitized.discrete_item = false;
        }
        return sanitized;
      };

      // Check current state in prioritized order
      if (isRthConfirmed) {
        return res.json({
          success: true,
          role: "rider",
          action: "RTH_CONFIRMED",
          displayStatus: "Return to Hub – Confirmed",
          message: "This parcel has already been confirmed as returned to the hub by the Coordinator.",
          parcel: buildRiderSafeParcel(parcel)
        });
      }

      if (isDelivered) {
        return res.json({
          success: true,
          role: "rider",
          action: "ALREADY_DELIVERED",
          displayStatus: "Delivered",
          message: "This parcel has already been successfully delivered.",
          parcel: buildRiderSafeParcel(parcel)
        });
      }

      if (isRthPending) {
        return res.json({
          success: true,
          role: "rider",
          action: "RETURN_TO_HUB",
          displayStatus: "Return to Hub",
          message: "This parcel is marked for Return to Hub and is awaiting Coordinator physical verification at the hub.",
          parcel: buildRiderSafeParcel(parcel)
        });
      }

      // If unassigned, atomically assign to this LM rider on first delivery scan
      if (!parcel.rider_id) {
        const todayStr = getManilaDateStr();
        const [claimedRows] = await pool.query(
          `UPDATE parcels
           SET rider_id = ?,
               delivery_status = COALESCE(delivery_status, 'TO_DELIVER'),
               scheduled_for = COALESCE(NULLIF(BTRIM(scheduled_for), ''), ?),
               scanned_at = COALESCE(scanned_at, NOW()),
               updated_at = NOW()
           WHERE parcel_id = ? AND rider_id IS NULL
           RETURNING parcel_id, rider_id`,
          [userId, todayStr, parcel.parcel_id]
        );
        if (!claimedRows || !claimedRows.length) {
          return res.status(403).json({
            success: false,
            role: "rider",
            action: "NOT_ASSIGNED_RIDER",
            displayStatus,
            parcel_id: parcel.parcel_id,
            transaction_number: parcel.transaction_number || "",
            message: "This parcel has already been claimed by another rider."
          });
        }
        parcel.rider_id = userId;
        parcel.rider_name = req.user.name;
        parcel.delivery_status = parcel.delivery_status || "TO_DELIVER";
        parcel.scheduled_for = parcel.scheduled_for || todayStr;
        await recordParcelHistory(pool, {
          parcelId: parcel.parcel_id,
          transactionNumber: parcel.transaction_number,
          previousStatus: parcel.status,
          newStatus: "Ready for Delivery",
          actorId: userId,
          actorName: req.user.name,
          actorRole: "rider",
          notes: "Rider claimed and scanned parcel for delivery dispatch."
        });
      }

      const nextDayCount = Number(parcel.next_day_attempt_count || 0);
      const remainingNextDay = Math.max(0, 2 - nextDayCount);
      return res.json({
        success: true,
        role: "rider",
        action: "DELIVERY_PROCESS",
        displayStatus: isRescheduled ? "Rescheduled for Delivery" : "Ready for Delivery",
        availableActions: ["DELIVERED", "RESCHEDULE", "RETURN_TO_HUB"],
        next_day_attempt_count: nextDayCount,
        remaining_next_day_attempts: remainingNextDay,
        max_next_day_attempts: 2,
        parcel: buildRiderSafeParcel(parcel)
      });
    }

    // ROLE: COORDINATOR
    if (role === "coordinator") {
      if (isRthConfirmed) {
        return res.json({
          success: true,
          role: "coordinator",
          action: "RTH_ALREADY_CONFIRMED",
          displayStatus: "Return to Hub – Confirmed",
          currentConfirmationStatus: "Confirmed",
          message: "This parcel has already been confirmed as physically returned to the hub.",
          parcel
        });
      }

      if (isDelivered) {
        return res.json({
          success: true,
          role: "coordinator",
          action: "VIEW_STATUS",
          displayStatus: "Delivered",
          message: "This parcel has already been successfully delivered.",
          parcel
        });
      }

      if (isRescheduled) {
        return res.json({
          success: true,
          role: "coordinator",
          action: "VIEW_STATUS",
          displayStatus: "Rescheduled for Delivery",
          message: "This parcel is currently rescheduled for delivery.",
          parcel
        });
      }

      if (isRthPending) {
        return res.json({
          success: true,
          role: "coordinator",
          action: "CONFIRM_RTH",
          displayStatus: "Return to Hub",
          currentConfirmationStatus: "Pending Physical Arrival",
          message: "Parcel designated for Return to Hub. Verify physical arrival at the hub.",
          parcel
        });
      }

      if (parcel.status === "VIDEO_SUBMITTED" || parcel.status === "WAITING_FOR_VIDEO") {
        return res.json({
          success: true,
          role: "coordinator",
          action: "VERIFY_VIDEO",
          displayStatus: parcel.status,
          message: "Parcel verification queue.",
          parcel
        });
      }

      return res.json({
        success: true,
        role: "coordinator",
        action: "VIEW_STATUS",
        displayStatus,
        message: `Parcel current status: ${displayStatus}`,
        parcel
      });
    }

    return res.status(403).json({ success: false, message: "Unauthorized role." });
  } catch (error) {
    console.error("scanUnified error:", error);
    res.status(500).json({ success: false, message: "Failed to process unified QR scan." });
  }
}

// POST /api/parcels/rider/:parcelId/reschedule
// Rider: Failed delivery reschedule (Next-Day Delivery rules with 2-attempt limit)
async function riderReschedule(req, res) {
  let connection;
  try {
    await ensureCustomerSchema();
    const parcelId = String(req.params.parcelId || "").trim();
    const reason = String(req.body?.reason || "Recipient Unavailable").trim();
    const todayManila = getManilaDateStr();
    const requestedScheduledFor = String(req.body?.scheduledFor || req.body?.new_date || "").trim().slice(0, 10);
    let scheduledFor = requestedScheduledFor || addCalendarDays(todayManila, 1);
    const notes = String(req.body?.notes || req.body?.delivery_note || "").trim().slice(0, 500);
    const proof = req.body?.proof ? String(req.body.proof) : null;

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT * FROM parcels WHERE parcel_id = ? OR transaction_number = ? LIMIT 1 FOR UPDATE`,
      [parcelId, parcelId]
    );
    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "Parcel not found." });
    }
    const p = rows[0];

    // Enforce rider assignment
    if (p.rider_id && Number(p.rider_id) !== Number(req.user.user_id)) {
      await connection.rollback();
      return res.status(403).json({ success: false, message: "You are not assigned to this parcel." });
    }

    // Check if parcel was already confirmed returned to hub
    if (p.rth_status === "CONFIRMED" || p.status === "RTH_CONFIRMED" || Boolean(p.rth_confirmed_at)) {
      await connection.rollback();
      return res.status(400).json({ success: false, message: "This parcel has already been confirmed returned to the hub." });
    }

    // Check duplicate request within 3 seconds
    const now = Date.now();
    if (p.last_attempt_at && (now - new Date(p.last_attempt_at).getTime()) < 3000) {
      await connection.commit();
      return res.json({
        success: true,
        duplicate_ignored: true,
        message: "Duplicate request ignored.",
        parcel_id: p.parcel_id,
        status: p.status,
        next_day_attempt_count: p.next_day_attempt_count,
        scheduled_for: p.scheduled_for
      });
    }

    let attempts = [];
    try {
      attempts = JSON.parse(p.delivery_attempts || "[]");
    } catch {
      attempts = [];
    }

    const refusal = isRecipientRefusal(reason);

    if (refusal) {
      // Scenario A: Recipient Refused Parcel -> immediately RETURN_TO_HUB
      attempts.push({
        id: `att-${p.parcel_id}-refusal-${Date.now()}`,
        attempt: attempts.length + 1,
        date: todayManila,
        failedAt: Date.now(),
        scheduledDate: p.scheduled_for ? String(p.scheduled_for).slice(0, 10) : todayManila,
        reason: reason,
        notes: notes || "Recipient Refused Parcel",
        status: "Return to Hub",
        auto: false,
        outcome: "recipient_refused",
        proof: proof || undefined,
        riderId: req.user.user_id,
        riderName: req.user.name
      });

      const previousStatus = p.status;
      await connection.query(
        `UPDATE parcels
         SET status = 'RETURN_TO_HUB',
             delivery_status = 'RETURN_TO_HUB',
             rider_id = COALESCE(rider_id, ?),
             rescheduled = FALSE,
             return_to_hub = TRUE,
             return_to_hub_at = NOW(),
             rth_status = 'PENDING',
             rth_requested_at = NOW(),
             rth_requested_by = ?,
             rth_reason = ?,
             rth_confirmed_at = NULL,
             rth_confirmed_by = NULL,
             rth_confirmed_notes = NULL,
             last_failure = ?,
             delivery_note = ?,
             delivery_proof = COALESCE(?, delivery_proof),
             delivery_attempts = ?,
             last_attempt_at = NOW(),
             updated_at = NOW()
         WHERE parcel_id = ?`,
        [
          req.user.user_id,
          req.user.user_id,
          reason,
          reason,
          notes || reason,
          proof,
          JSON.stringify(attempts),
          p.parcel_id
        ]
      );

      await recordParcelHistory(connection, {
        parcelId: p.parcel_id,
        transactionNumber: p.transaction_number,
        previousStatus: previousStatus,
        newStatus: "Return to Hub",
        actorId: req.user.user_id,
        actorName: req.user.name,
        actorRole: "rider",
        reason: reason,
        notes: notes || "Recipient Refused Parcel. Marked for Return to Hub."
      });

      await logAudit(req.user, {
        category: "Return to Hub",
        action: "Marked Return to Hub (Recipient Refused Parcel)",
        target: p.parcel_id,
        detail: `${reason}${notes ? ` · Note: ${notes}` : ""}`,
        sellerId: p.seller_id,
        riderId: req.user.user_id
      });

      await connection.commit();

      return res.json({
        success: true,
        message: "Recipient refused parcel. Marked for Return to Hub.",
        parcel_id: p.parcel_id,
        status: "RETURN_TO_HUB",
        delivery_status: "RETURN_TO_HUB",
        displayStatus: "Return to Hub",
        rescheduled: false,
        return_to_hub: true,
        rth_status: "PENDING",
        rth_reason: reason,
        attempts
      });
    }

    // Scenario B: Other Failed Delivery Reasons (Next Day Delivery - max 2 reschedule attempts)
    if (p.rth_status === "PENDING" || p.rth_status === "PENDING_CONFIRMATION" || p.status === "RETURN_TO_HUB" || p.status === "RTH_PENDING") {
      await connection.rollback();
      return res.status(400).json({ success: false, message: "Maximum delivery attempts reached. This parcel is already marked for Return to Hub." });
    }

    const todayStr = todayManila;
    const existingSched = p.scheduled_for ? String(p.scheduled_for).slice(0, 10) : "";
    const baseDate = existingSched && existingSched >= todayStr ? existingSched : todayStr;
    const computedNextDate = addOneDayIso(baseDate);
    if (!requestedScheduledFor || requestedScheduledFor <= baseDate) {
      scheduledFor = computedNextDate;
    } else {
      scheduledFor = requestedScheduledFor;
    }

    const currentReschedCount = Math.max(Number(p.reschedule_count || 0), Number(p.next_day_attempt_count || 0));

    let nextDayCount = currentReschedCount;
    let nextRescheduleCount = currentReschedCount;
    let finalStatus = "RESCHEDULED";
    let finalDeliveryStatus = "TO_DELIVER";
    let isReturnToHub = false;
    let rthReason = null;
    let statusLabel = "Rescheduled for Delivery";

    if (currentReschedCount >= 2) {
      // Already rescheduled 2 times and failed again -> Automatic Return to Hub
      nextDayCount = 2;
      nextRescheduleCount = 2;
      finalStatus = "RETURN_TO_HUB";
      finalDeliveryStatus = "RETURN_TO_HUB";
      isReturnToHub = true;
      rthReason = `Maximum 2 reschedule attempts reached (${reason || "Buyer Unavailable"})`;
      statusLabel = "Return to Hub";
    } else {
      // Reschedule Attempt 1 of 2 (e.g. Nov 26 -> Nov 27) or Attempt 2 of 2 (Nov 27 -> Nov 28)
      nextRescheduleCount = currentReschedCount + 1;
      nextDayCount = nextRescheduleCount;
      finalStatus = "RESCHEDULED";
      finalDeliveryStatus = "TO_DELIVER";
      isReturnToHub = false;
      statusLabel = "Rescheduled for Delivery";
    }

    attempts.push({
      id: `att-${p.parcel_id}-${Date.now()}`,
      attempt: attempts.length + 1,
      nextDayAttempt: nextDayCount,
      date: todayManila,
      failedAt: Date.now(),
      scheduledDate: existingSched || todayManila,
      rescheduledTo: isReturnToHub ? null : scheduledFor,
      rescheduleCount: nextRescheduleCount,
      reason: isReturnToHub ? rthReason : reason,
      notes: notes,
      status: statusLabel,
      auto: false,
      outcome: isReturnToHub ? "return_to_hub" : "rescheduled",
      proof: proof || undefined,
      riderId: req.user.user_id,
      riderName: req.user.name
    });

    const previousStatus = p.status;
    await connection.query(
      `UPDATE parcels
       SET status = ?,
           delivery_status = ?,
           rider_id = COALESCE(rider_id, ?),
           rescheduled = ?,
           reschedule_count = ?,
           next_day_attempt_count = ?,
           scheduled_for = ?,
           last_failure = ?,
           delivery_note = ?,
           delivery_proof = COALESCE(?, delivery_proof),
           delivery_attempts = ?,
           return_to_hub = ?,
           return_to_hub_at = ${isReturnToHub ? "COALESCE(return_to_hub_at, NOW())" : "return_to_hub_at"},
           rth_status = ${isReturnToHub ? "'PENDING'" : "rth_status"},
           rth_requested_at = ${isReturnToHub ? "COALESCE(rth_requested_at, NOW())" : "rth_requested_at"},
           rth_requested_by = ${isReturnToHub ? "COALESCE(rth_requested_by, ?)" : "rth_requested_by"},
           rth_reason = ${isReturnToHub ? "COALESCE(?, rth_reason)" : "rth_reason"},
           last_attempt_at = NOW(),
           updated_at = NOW()
       WHERE parcel_id = ?`,
      [
        finalStatus,
        finalDeliveryStatus,
        req.user.user_id,
        !isReturnToHub,
        nextRescheduleCount,
        nextDayCount,
        isReturnToHub ? null : scheduledFor,
        isReturnToHub ? rthReason : reason,
        notes || reason,
        proof,
        JSON.stringify(attempts),
        isReturnToHub,
        ...(isReturnToHub ? [req.user.user_id, rthReason] : []),
        p.parcel_id
      ]
    );

    await recordParcelHistory(connection, {
      parcelId: p.parcel_id,
      transactionNumber: p.transaction_number,
      previousStatus: previousStatus,
      newStatus: statusLabel,
      actorId: req.user.user_id,
      actorName: req.user.name,
      actorRole: "rider",
      reason: isReturnToHub ? rthReason : reason,
      notes: isReturnToHub
        ? `Automatic RTH: Second next-day delivery attempt unsuccessful. Reason: Maximum delivery attempts reached.`
        : nextDayCount === 1
          ? `Initial delivery attempt failed (${reason}). Scheduled for 2nd Delivery Attempt (${scheduledFor}).`
          : `2nd Delivery Attempt failed (${reason}). Scheduled for 3rd (Final) Delivery Attempt (${scheduledFor}).`
    });

    await logAudit(req.user, {
      category: isReturnToHub ? "Return to Hub" : "Delivery",
      action: isReturnToHub
        ? "Marked Return to Hub (Max Next-Day Attempts Reached)"
        : "Rescheduled delivery attempt",
      target: p.parcel_id,
      detail: isReturnToHub
        ? `Maximum next-day attempts reached (2/2) · Automatically marked for Return to Hub`
        : `${reason} · Scheduled for ${scheduledFor} (Next-Day Attempt ${nextDayCount}/2)`,
      sellerId: p.seller_id,
      riderId: req.user.user_id
    });

    await connection.commit();

    return res.json({
      success: true,
      message: isReturnToHub
        ? "Maximum delivery attempts reached. Parcel automatically marked for Return to Hub."
        : `Delivery rescheduled for ${scheduledFor}.`,
      parcel_id: p.parcel_id,
      status: finalStatus,
      delivery_status: finalDeliveryStatus,
      displayStatus: statusLabel,
      rescheduled: !isReturnToHub,
      next_day_attempt_count: nextDayCount,
      remaining_next_day_attempts: Math.max(0, 2 - nextDayCount),
      reschedule_count: nextRescheduleCount,
      scheduled_for: isReturnToHub ? null : scheduledFor,
      last_failure: isReturnToHub ? rthReason : reason,
      delivery_proof: proof || p.delivery_proof || null,
      return_to_hub: isReturnToHub,
      rth_status: isReturnToHub ? "PENDING" : p.rth_status,
      rth_reason: rthReason,
      attempts
    });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("riderReschedule error:", error);
    res.status(500).json({ success: false, message: "Failed to reschedule delivery." });
  } finally {
    if (connection) connection.release();
  }
}

// POST /api/parcels/rider/:parcelId/rth-request
// Rider: Buyer Explicitly Cancels or Refuses -> Return to Hub – Pending Confirmation
async function riderRequestRth(req, res) {
  let connection;
  try {
    await ensureCustomerSchema();
    const parcelId = String(req.params.parcelId || "").trim();
    const reason = String(req.body?.reason || "Recipient Refused Parcel").trim();
    const notes = String(req.body?.notes || req.body?.delivery_note || "").trim().slice(0, 500);
    const proof = req.body?.proof ? String(req.body.proof) : null;

    if (!reason) {
      return res.status(400).json({ success: false, message: "A cancellation or return reason is required." });
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT * FROM parcels WHERE parcel_id = ? OR transaction_number = ? LIMIT 1 FOR UPDATE`,
      [parcelId, parcelId]
    );
    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "Parcel not found." });
    }
    const p = rows[0];

    // Enforce rider assignment
    if (p.rider_id && Number(p.rider_id) !== Number(req.user.user_id)) {
      await connection.rollback();
      return res.status(403).json({ success: false, message: "You are not assigned to this parcel." });
    }

    // Check if parcel was already confirmed returned to hub
    if (p.rth_status === "CONFIRMED" || p.status === "RTH_CONFIRMED" || Boolean(p.rth_confirmed_at)) {
      await connection.rollback();
      return res.status(409).json({ success: false, message: "This parcel has already been confirmed returned to the hub." });
    }

    // If already in Return to Hub, return existing state idempotently
    if (p.status === "RETURN_TO_HUB" || p.rth_status === "PENDING" || p.rth_status === "PENDING_CONFIRMATION" || p.status === "RTH_PENDING") {
      await connection.commit();
      return res.json({
        success: true,
        message: "Parcel is already marked for Return to Hub.",
        parcel_id: p.parcel_id,
        status: "RETURN_TO_HUB",
        displayStatus: "Return to Hub",
        return_to_hub: true,
        rth_status: "PENDING",
        rth_reason: p.rth_reason || reason
      });
    }

    let attempts = [];
    try {
      attempts = JSON.parse(p.delivery_attempts || "[]");
    } catch {
      attempts = [];
    }
    attempts.push({
      id: `att-${p.parcel_id}-rth-${Date.now()}`,
      attempt: attempts.length + 1,
      date: new Date().toISOString().slice(0, 10),
      failedAt: Date.now(),
      scheduledDate: p.scheduled_for || new Date().toISOString().slice(0, 10),
      reason: reason,
      notes: notes,
      proof: proof || undefined,
      status: "Return to Hub",
      outcome: "recipient_refused",
      riderId: req.user.user_id,
      riderName: req.user.name
    });

    const previousStatus = p.status;
    await connection.query(
      `UPDATE parcels
       SET status = 'RETURN_TO_HUB',
           delivery_status = 'RETURN_TO_HUB',
           rider_id = COALESCE(rider_id, ?),
           delivery_proof = COALESCE(?, delivery_proof),
           return_to_hub = TRUE,
           return_to_hub_at = NOW(),
           rth_status = 'PENDING',
           rth_requested_at = NOW(),
           rth_requested_by = ?,
           rth_reason = ?,
           rth_confirmed_at = NULL,
           rth_confirmed_by = NULL,
           rth_confirmed_notes = NULL,
           last_failure = ?,
           delivery_note = ?,
           delivery_attempts = ?,
           last_attempt_at = NOW(),
           updated_at = NOW()
       WHERE parcel_id = ?`,
      [
        req.user.user_id,
        proof,
        req.user.user_id,
        reason,
        reason,
        notes || reason,
        JSON.stringify(attempts),
        p.parcel_id
      ]
    );

    await recordParcelHistory(connection, {
      parcelId: p.parcel_id,
      transactionNumber: p.transaction_number,
      previousStatus: previousStatus,
      newStatus: "Return to Hub",
      actorId: req.user.user_id,
      actorName: req.user.name,
      actorRole: "rider",
      reason: reason,
      notes: notes || "Rider marked parcel for Return to Hub."
    });

    await logAudit(req.user, {
      category: "Return to Hub",
      action: "Marked Return to Hub",
      target: p.parcel_id,
      detail: `${reason}${notes ? ` · Note: ${notes}` : ""}`,
      sellerId: p.seller_id,
      riderId: req.user.user_id
    });

    await connection.commit();

    return res.json({
      success: true,
      message: "Parcel marked as Return to Hub.",
      parcel_id: p.parcel_id,
      status: "RETURN_TO_HUB",
      displayStatus: "Return to Hub",
      return_to_hub: true,
      rth_status: "PENDING",
      rth_reason: reason
    });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("riderRequestRth error:", error);
    res.status(500).json({ success: false, message: "Failed to request Return to Hub." });
  } finally {
    if (connection) connection.release();
  }
}

// ── Physical QR Scan Proof Helpers for Return to Hub (RTH) Arrival Verification ──
const RTH_SCAN_PROOF_TTL_MS = 5 * 60 * 1000; // 5 minutes
const consumedRthScanNonces = new Map();

function getRthScanSecret() {
  return String(process.env.JWT_SECRET || "logisync-rth-scan-secret-fallback");
}

function pruneConsumedRthNonces() {
  const now = Date.now();
  for (const [nonce, exp] of consumedRthScanNonces.entries()) {
    if (exp <= now) consumedRthScanNonces.delete(nonce);
  }
}

function buildRthDisplayLabel(row) {
  const shopOrSeller = String(row?.shop_name || row?.seller_name || "Seller").trim() || "Seller";
  return `${shopOrSeller}'s Parcel`;
}

function extractRthScannedCode(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  const match = text.toUpperCase().match(/\b(?:PH[0-9]{10}[A-Z]|PH[0-9]{12}|SPX[0-9A-Z]{6,20})\b/);
  if (match) return match[0];
  return text.replace(/\s+/g, "").toUpperCase();
}

function signRthScanProof({ parcelId, transactionNumber, coordinatorId, scannedAt }) {
  const nonce = crypto.randomBytes(16).toString("hex");
  const exp = Date.now() + RTH_SCAN_PROOF_TTL_MS;
  const payload = {
    p: String(parcelId),
    t: String(transactionNumber || ""),
    c: String(coordinatorId),
    s: String(scannedAt),
    e: exp,
    n: nonce,
    src: "camera_qr"
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sigB64 = crypto
    .createHmac("sha256", getRthScanSecret())
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sigB64}`;
}

function verifyRthScanProof(token, { expectedParcelId, expectedCoordinatorId } = {}) {
  pruneConsumedRthNonces();
  const raw = String(token || "").trim();
  const parts = raw.split(".");
  if (parts.length !== 2) {
    return { valid: false, reason: "Invalid physical QR scan proof." };
  }
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getRthScanSecret())
    .update(payloadB64)
    .digest("base64url");

  const sigBuf = Buffer.from(sigB64);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: "Physical QR scan proof signature is invalid." };
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    return { valid: false, reason: "Physical QR scan proof is malformed." };
  }

  if (payload.src !== "camera_qr") {
    return { valid: false, reason: "Physical camera QR scan is required." };
  }
  if (!payload.e || Number(payload.e) <= Date.now()) {
    return { valid: false, reason: "Physical QR scan proof has expired. Please scan the parcel QR code again." };
  }
  if (!payload.n || consumedRthScanNonces.has(payload.n)) {
    return { valid: false, reason: "This physical QR scan proof has already been used. Please scan the parcel again if needed." };
  }
  if (expectedParcelId && String(payload.p) !== String(expectedParcelId)) {
    return { valid: false, reason: "Scanned QR proof does not match the target parcel." };
  }
  if (expectedCoordinatorId && String(payload.c) !== String(expectedCoordinatorId)) {
    return { valid: false, reason: "Physical QR scan proof belongs to a different coordinator session." };
  }

  return {
    valid: true,
    nonce: payload.n,
    exp: Number(payload.e),
    scannedAt: payload.s,
    parcelId: payload.p,
    transactionNumber: payload.t
  };
}

function consumeRthScanNonce(nonce, exp) {
  if (!nonce) return;
  consumedRthScanNonces.set(nonce, Number(exp) || Date.now() + RTH_SCAN_PROOF_TTL_MS);
  if (consumedRthScanNonces.size > 500) pruneConsumedRthNonces();
}

// GET /api/parcels/coordinator/rth
// Coordinator: Returns all RTH parcels, separated into pending physical arrival and confirmed
async function coordinatorListRth(req, res) {
  try {
    await ensureCustomerSchema();
    const [rows] = await pool.query(
      `SELECT p.*,
              u.name AS seller_name, u.email AS seller_email, u.shop_name, u.seller_code,
              r.name AS rider_name, r.phone AS rider_contact,
              cr.name AS rth_confirmed_by_name,
              rq.name AS rth_requested_by_name
       FROM parcels p
       JOIN users u ON p.seller_id = u.user_id
       LEFT JOIN users r ON p.rider_id = r.user_id
       LEFT JOIN users cr ON p.rth_confirmed_by = cr.user_id
       LEFT JOIN users rq ON p.rth_requested_by = rq.user_id
       WHERE p.rth_status IS NOT NULL
          OR p.return_to_hub = TRUE
          OR p.status IN ('RETURN_TO_HUB', 'RTH_PENDING', 'RTH_CONFIRMED')
       ORDER BY COALESCE(p.rth_requested_at, p.return_to_hub_at, p.updated_at) DESC`
    );

    const pending = [];
    const confirmed = [];

    for (const row of rows) {
      const displayLabel = buildRthDisplayLabel(row);

      // 1. Confirmed Return to Hub
      const isConfirmed =
        row.status === "RTH_CONFIRMED" ||
        row.rth_status === "CONFIRMED" ||
        Boolean(row.rth_confirmed_at);

      if (isConfirmed) {
        confirmed.push({
          ...row,
          display_label: displayLabel,
          displayStatus: "Return to Hub – Confirmed",
          confirmationStatus: "Confirmed"
        });
        continue;
      }

      // 2. Exclude rejected or already delivered parcels
      const isRejected =
        String(row.status || "").toUpperCase() === "REJECTED" ||
        String(row.verification_status || "").toUpperCase() === "REJECTED";
      if (isRejected) {
        continue;
      }

      const isDelivered =
        row.status === "DELIVERED" ||
        row.delivery_status === "DELIVERED" ||
        Boolean(row.delivered_at);

      if (isDelivered) {
        continue;
      }

      // 3. Exclude actively rescheduled parcels (unless authoritative status is RETURN_TO_HUB or RTH_PENDING)
      const isRescheduled =
        row.status === "RESCHEDULED" ||
        (Boolean(row.rescheduled) && row.status !== "RETURN_TO_HUB" && row.status !== "RTH_PENDING");

      if (isRescheduled) {
        continue;
      }

      // 4. Validate legitimate current and legacy pending Return to Hub records
      const isCurrentRth =
        row.status === "RETURN_TO_HUB" ||
        (row.delivery_status === "RETURN_TO_HUB" && (row.rth_status === "PENDING" || row.rth_status === "PENDING_CONFIRMATION"));

      const isLegacyRth =
        row.status === "RTH_PENDING" ||
        (row.delivery_status === "FAILED" && Boolean(row.return_to_hub) && (row.rth_status === "PENDING" || row.rth_status === "PENDING_CONFIRMATION")) ||
        (Boolean(row.return_to_hub) && (row.rth_status === "PENDING" || row.rth_status === "PENDING_CONFIRMATION"));

      const isPendingRth = isCurrentRth || isLegacyRth;

      if (isPendingRth) {
        // Security: Strip transaction_number from Pending Arrival list so Coordinators
        // must physically scan the QR code attached to the returned parcel at the hub.
        const sanitizedPending = {
          ...row,
          transaction_number: null,
          qr_code: null,
          qr_data: null,
          display_label: displayLabel,
          displayStatus: "Return to Hub",
          confirmationStatus: "Pending Physical Arrival"
        };
        pending.push(sanitizedPending);
      }
    }

    res.json({
      success: true,
      pending,
      confirmed,
      counts: {
        pending: pending.length,
        confirmed: confirmed.length,
        total: pending.length + confirmed.length
      }
    });
  } catch (error) {
    console.error("coordinatorListRth error:", error);
    res.status(500).json({ success: false, message: "Failed to list Return to Hub parcels." });
  }
}

// POST /api/parcels/coordinator/rth/scan-verify
// Coordinator: Validates a physical camera QR scan against a Pending Arrival RTH parcel
// and mints a short-lived, single-use HMAC-signed scan_proof_token.
async function coordinatorScanVerifyRth(req, res) {
  try {
    await ensureCustomerSchema();
    const scanSource = String(req.body?.scan_source || "").trim().toLowerCase();
    const rawCode = String(req.body?.scanned_code || req.body?.code || "").trim();

    if (scanSource !== "camera_qr") {
      return res.status(403).json({
        success: false,
        code: "PHYSICAL_QR_SCAN_REQUIRED",
        message: "Physical camera QR scan is required to verify Return to Hub arrival. Manual entry is not permitted."
      });
    }

    const scannedCode = extractRthScannedCode(rawCode);
    if (!scannedCode) {
      return res.status(400).json({
        success: false,
        code: "INVALID_QR_CODE",
        message: "Invalid or empty QR code scanned."
      });
    }

    // Strict match against transaction_number only (never parcel_id)
    const [rows] = await pool.query(
      `SELECT p.*,
              u.name AS seller_name, u.email AS seller_email, u.shop_name, u.seller_code,
              r.name AS rider_name, r.phone AS rider_contact,
              cr.name AS rth_confirmed_by_name,
              rq.name AS rth_requested_by_name
       FROM parcels p
       JOIN users u ON p.seller_id = u.user_id
       LEFT JOIN users r ON p.rider_id = r.user_id
       LEFT JOIN users cr ON p.rth_confirmed_by = cr.user_id
       LEFT JOIN users rq ON p.rth_requested_by = rq.user_id
       WHERE UPPER(BTRIM(COALESCE(p.transaction_number, ''))) = ?
       LIMIT 1`,
      [scannedCode]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        code: "RTH_QR_NOT_FOUND",
        message: "Scanned QR code does not match any registered parcel in the system."
      });
    }

    const p = rows[0];

    if (String(p.status || "").toUpperCase() === "REJECTED" || String(p.verification_status || "").toUpperCase() === "REJECTED") {
      return res.status(409).json({
        success: false,
        code: "PARCEL_PERMANENTLY_REJECTED",
        message: "This parcel is permanently Rejected and cannot be confirmed as Return to Hub."
      });
    }

    if (p.rth_status === "CONFIRMED" || p.status === "RTH_CONFIRMED" || Boolean(p.rth_confirmed_at)) {
      return res.status(409).json({
        success: false,
        code: "RTH_ALREADY_CONFIRMED",
        message: "This parcel's Return to Hub arrival has already been confirmed at the hub.",
        parcel: {
          ...p,
          display_label: buildRthDisplayLabel(p),
          displayStatus: "Return to Hub – Confirmed"
        }
      });
    }

    const isDelivered =
      p.status === "DELIVERED" ||
      p.delivery_status === "DELIVERED" ||
      Boolean(p.delivered_at);
    if (isDelivered) {
      return res.status(400).json({
        success: false,
        code: "RTH_INVALID_STATUS",
        message: "This parcel has already been delivered and is not pending Return to Hub arrival."
      });
    }

    const isRescheduled =
      p.status === "RESCHEDULED" ||
      (Boolean(p.rescheduled) && p.status !== "RETURN_TO_HUB" && p.status !== "RTH_PENDING");
    if (isRescheduled) {
      return res.status(400).json({
        success: false,
        code: "RTH_INVALID_STATUS",
        message: "This parcel is currently scheduled for delivery and is not pending Return to Hub arrival."
      });
    }

    const isCurrentRth =
      p.status === "RETURN_TO_HUB" ||
      (p.delivery_status === "RETURN_TO_HUB" && (p.rth_status === "PENDING" || p.rth_status === "PENDING_CONFIRMATION"));
    const isLegacyRth =
      p.status === "RTH_PENDING" ||
      (p.delivery_status === "FAILED" && Boolean(p.return_to_hub) && (p.rth_status === "PENDING" || p.rth_status === "PENDING_CONFIRMATION")) ||
      (Boolean(p.return_to_hub) && (p.rth_status === "PENDING" || p.rth_status === "PENDING_CONFIRMATION"));

    if (!isCurrentRth && !isLegacyRth) {
      return res.status(400).json({
        success: false,
        code: "RTH_NOT_PENDING",
        message: `Parcel is currently in '${p.status || p.delivery_status || "UNKNOWN"}' status and is not marked as Pending Arrival.`
      });
    }

    const scannedAt = new Date().toISOString();
    const scanProofToken = signRthScanProof({
      parcelId: p.parcel_id,
      transactionNumber: p.transaction_number,
      coordinatorId: req.user.user_id,
      scannedAt
    });

    return res.json({
      success: true,
      message: "Physical QR scan verified for Pending Arrival parcel.",
      scan_proof_token: scanProofToken,
      scanned_at: scannedAt,
      parcel: {
        ...p,
        display_label: buildRthDisplayLabel(p),
        displayStatus: "Return to Hub",
        confirmationStatus: "Pending Physical Arrival"
      }
    });
  } catch (error) {
    console.error("coordinatorScanVerifyRth error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to verify scanned QR code for Return to Hub."
    });
  }
}

// POST /api/parcels/coordinator/:parcelId/rth-confirm
// Coordinator: Confirm parcel physically arrived at the hub -> Return to Hub – Confirmed
// Strictly requires a valid HMAC-signed single-use scan_proof_token from camera QR scan.
async function coordinatorConfirmRth(req, res) {
  let connection;
  try {
    await ensureCustomerSchema();
    const parcelId = String(req.params.parcelId || "").trim();
    const notes = String(req.body?.notes || req.body?.remarks || "").trim().slice(0, 500);
    const scanSource = String(req.body?.scan_source || "").trim().toLowerCase();
    const scanProofToken = String(req.body?.scan_proof_token || "").trim();

    if (scanSource !== "camera_qr" || !scanProofToken) {
      return res.status(403).json({
        success: false,
        code: "PHYSICAL_QR_SCAN_REQUIRED",
        message: "Physical QR code scan via camera is required to confirm Return to Hub arrival. Manual confirmation or typed transaction numbers are not accepted."
      });
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT * FROM parcels WHERE parcel_id = ? OR transaction_number = ? LIMIT 1 FOR UPDATE`,
      [parcelId, parcelId]
    );
    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "Parcel not found." });
    }
    const p = rows[0];

    // Permanent rejection guard: rejected parcels cannot be converted into RTH
    if (String(p.status || "").toUpperCase() === "REJECTED" || String(p.verification_status || "").toUpperCase() === "REJECTED") {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        code: "PARCEL_PERMANENTLY_REJECTED",
        message: "Rejected parcels permanently remain Rejected and cannot be converted into Return to Hub."
      });
    }

    // Prevent duplicate confirmation
    if (p.rth_status === "CONFIRMED" || p.status === "RTH_CONFIRMED" || Boolean(p.rth_confirmed_at)) {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        code: "RTH_ALREADY_CONFIRMED",
        message: "This parcel return has already been confirmed returned to the hub."
      });
    }

    // 1. Explicit rejection check for delivered parcels BEFORE evaluating RTH eligibility
    const isDelivered =
      p.status === "DELIVERED" ||
      p.delivery_status === "DELIVERED" ||
      Boolean(p.delivered_at);

    if (isDelivered) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Cannot confirm Return to Hub: this parcel has already been successfully delivered.",
        current_status: p.status,
        delivery_status: p.delivery_status
      });
    }

    // 2. Explicit rejection check for rescheduled parcels BEFORE evaluating RTH eligibility
    const isRescheduled =
      p.status === "RESCHEDULED" ||
      (Boolean(p.rescheduled) && p.status !== "RETURN_TO_HUB" && p.status !== "RTH_PENDING");

    if (isRescheduled) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "Cannot confirm Return to Hub: this parcel is currently scheduled for delivery.",
        current_status: p.status,
        delivery_status: p.delivery_status
      });
    }

    // 3. Validate legitimate current and legacy pending Return to Hub states
    const isCurrentRth =
      p.status === "RETURN_TO_HUB" ||
      (p.delivery_status === "RETURN_TO_HUB" && (p.rth_status === "PENDING" || p.rth_status === "PENDING_CONFIRMATION"));

    const isLegacyRth =
      p.status === "RTH_PENDING" ||
      (p.delivery_status === "FAILED" && Boolean(p.return_to_hub) && (p.rth_status === "PENDING" || p.rth_status === "PENDING_CONFIRMATION")) ||
      (Boolean(p.return_to_hub) && (p.rth_status === "PENDING" || p.rth_status === "PENDING_CONFIRMATION"));

    const isEligibleForRthConfirmation = isCurrentRth || isLegacyRth;

    if (!isEligibleForRthConfirmation) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: `Parcel is currently in '${p.status || p.delivery_status}' status and is not pending Return to Hub verification.`,
        current_status: p.status,
        delivery_status: p.delivery_status
      });
    }

    // 4. Verify physical camera QR scan proof token (bound to parcel_id, coordinator_id, and single-use nonce)
    const proof = verifyRthScanProof(scanProofToken, {
      expectedParcelId: p.parcel_id,
      expectedCoordinatorId: req.user.user_id
    });
    if (!proof.valid) {
      await connection.rollback();
      return res.status(403).json({
        success: false,
        code: "PHYSICAL_QR_SCAN_REQUIRED",
        message: proof.reason || "Valid physical QR scan proof is required to confirm Return to Hub arrival."
      });
    }

    const confirmedAtDate = proof.scannedAt ? new Date(proof.scannedAt) : new Date();
    const safeConfirmedAt = Number.isNaN(confirmedAtDate.getTime()) ? new Date() : confirmedAtDate;

    const previousStatus = p.status;
    await connection.query(
      `UPDATE parcels
       SET status = 'RTH_CONFIRMED',
           delivery_status = 'RETURN_TO_HUB',
           return_to_hub = TRUE,
           return_coordinated = TRUE,
           rth_status = 'CONFIRMED',
           rth_confirmed_at = ?,
           rth_confirmed_by = ?,
           rth_confirmed_notes = ?,
           updated_at = NOW()
       WHERE parcel_id = ?`,
      [safeConfirmedAt, req.user.user_id, notes || null, p.parcel_id]
    );

    await recordParcelHistory(connection, {
      parcelId: p.parcel_id,
      transactionNumber: p.transaction_number,
      previousStatus: previousStatus,
      newStatus: "Return to Hub – Confirmed",
      actorId: req.user.user_id,
      actorName: req.user.name,
      actorRole: "coordinator",
      reason: p.rth_reason || p.last_failure || "Return confirmed by Hub Coordinator via physical QR scan",
      notes: notes
        ? `${notes} (Verified via physical QR scan at ${safeConfirmedAt.toISOString()})`
        : `Coordinator verified physical arrival of parcel at the hub via QR scan at ${safeConfirmedAt.toISOString()}.`
    });

    await logAudit(req.user, {
      category: "Return to Hub",
      action: "Confirmed Return to Hub",
      target: p.parcel_id,
      detail: `Confirmed parcel physically returned to hub via QR scan (${safeConfirmedAt.toISOString()}).${notes ? ` Note: ${notes}` : ""}`,
      sellerId: p.seller_id,
      riderId: p.rider_id
    });

    await connection.commit();
    consumeRthScanNonce(proof.nonce, proof.exp);

    return res.json({
      success: true,
      message: "Parcel confirmed returned to hub successfully.",
      parcel_id: p.parcel_id,
      status: "RTH_CONFIRMED",
      displayStatus: "Return to Hub – Confirmed",
      rth_status: "CONFIRMED",
      rth_confirmed_by: req.user.user_id,
      rth_confirmed_at: safeConfirmedAt.toISOString()
    });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("coordinatorConfirmRth error:", error);
    res.status(500).json({ success: false, message: "Failed to confirm Return to Hub." });
  } finally {
    if (connection) connection.release();
  }
}

// GET /api/parcels/:parcelId/history
// Returns complete parcel movement and status history (strictly role & ownership checked)
async function getParcelHistory(req, res) {
  try {
    await ensureCustomerSchema();
    const parcelKey = String(req.params.parcelId || "").trim();
    if (!parcelKey) {
      return res.status(400).json({ success: false, message: "Parcel ID is required." });
    }

    const [parcelRows] = await pool.query(
      `SELECT parcel_id, transaction_number, seller_id, rider_id
       FROM parcels
       WHERE UPPER(BTRIM(parcel_id)) = UPPER(BTRIM(?))
          OR UPPER(BTRIM(COALESCE(transaction_number, ''))) = UPPER(BTRIM(?))
       LIMIT 1`,
      [parcelKey, parcelKey]
    );

    if (!parcelRows.length) {
      return res.status(404).json({ success: false, message: "Parcel not found." });
    }

    const parcel = parcelRows[0];
    const role = String(req.user?.role || "").toLowerCase();
    const userId = Number(req.user?.user_id);

    if (role === "seller") {
      if (Number(parcel.seller_id) !== userId) {
        return res.status(403).json({
          success: false,
          message: "You are not authorized to view this parcel's history."
        });
      }
    } else if (role === "rider") {
      if (!parcel.rider_id || Number(parcel.rider_id) !== userId) {
        return res.status(403).json({
          success: false,
          message: "You are not authorized to view this parcel's history."
        });
      }
    } else if (role !== "coordinator") {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to view this parcel's history."
      });
    }

    const [rows] = await pool.query(
      `SELECT * FROM parcel_history
       WHERE parcel_id = ? OR (transaction_number IS NOT NULL AND transaction_number = ?)
       ORDER BY created_at ASC, history_id ASC`,
      [parcel.parcel_id, parcel.transaction_number || parcel.parcel_id]
    );

    res.json({
      success: true,
      history: rows
    });
  } catch (error) {
    console.error("getParcelHistory error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch parcel history." });
  }
}

function sanitizeDraftValues(raw = {}) {
  if (!raw || typeof raw !== "object") return {};
  const str = (v, max = 500) => (typeof v === "string" ? v.slice(0, max) : "");
  return {
    transaction_number: str(raw.transaction_number, 30),
    receiver_name: str(raw.receiver_name, 120),
    receiver_contact: str(raw.receiver_contact, 30),
    receiver_house_number: str(raw.receiver_house_number, 100),
    receiver_street: str(raw.receiver_street, 180),
    receiver_barangay: str(raw.receiver_barangay, 150),
    receiver_city: str(raw.receiver_city || "Trece Martires City", 150),
    receiver_province: str(raw.receiver_province || "Cavite", 150),
    receiver_address: str(raw.receiver_address, 500),
    contents: str(raw.contents, 300),
    quantity: Math.max(1, Math.min(999, parseInt(raw.quantity, 10) || 1)),
    content_category: str(raw.content_category, 100),
    other_category_description: str(raw.other_category_description, 300),
    discrete_item: Boolean(raw.discrete_item),
    discreet_reason: str(raw.discreet_reason, 500),
    is_cod: Boolean(raw.is_cod),
    payment_method: raw.payment_method === "COD" ? "COD" : "NON_COD",
    scanned: Boolean(raw.scanned),
    updateSavedCustomer: Boolean(raw.updateSavedCustomer),
  };
}

function sanitizePhotoMeta(meta) {
  if (!meta || typeof meta !== "object") return null;
  return {
    name: typeof meta.name === "string" ? meta.name.slice(0, 200) : "photo.jpg",
    size: Math.max(0, Number(meta.size) || 0),
    type: typeof meta.type === "string" ? meta.type.slice(0, 100) : "image/jpeg",
    lastModified: Number(meta.lastModified) || Date.now(),
    hadPhoto: Boolean(meta.hadPhoto ?? true),
  };
}

// GET /api/parcels/draft (seller only)
// Retrieves the authenticated Seller's unfinished Create Parcel draft without touching official parcel records.
async function getParcelDraft(req, res) {
  try {
    await ensureCustomerSchema();
    const sellerId = Number(req.user?.user_id);
    if (!Number.isInteger(sellerId) || sellerId <= 0) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }

    const [rows] = await pool.query(
      `SELECT seller_id, draft_id, client_updated_at, draft_data, photo_meta, photo_data_url, updated_at
       FROM seller_parcel_drafts
       WHERE seller_id = ?
       LIMIT 1`,
      [sellerId]
    );

    if (!rows.length) {
      return res.json({ success: true, draft: null });
    }

    const row = rows[0];
    return res.json({
      success: true,
      draft: {
        sellerId: Number(row.seller_id),
        draftId: row.draft_id,
        clientUpdatedAt: Number(row.client_updated_at) || new Date(row.updated_at).getTime() || Date.now(),
        values: row.draft_data && typeof row.draft_data === "object" ? row.draft_data : {},
        photoMeta: row.photo_meta && typeof row.photo_meta === "object" ? row.photo_meta : null,
        photoDataUrl: row.photo_data_url || null,
        updatedAt: row.updated_at,
      },
    });
  } catch (error) {
    console.error("getParcelDraft error:", error);
    return res.status(500).json({ success: false, message: "Failed to load parcel draft." });
  }
}

// PUT /api/parcels/draft (seller only)
// Saves or synchronizes the authenticated Seller's Create Parcel draft.
// Never overwrites newer draft changes with older data (compares client_updated_at).
async function saveParcelDraft(req, res) {
  try {
    await ensureCustomerSchema();
    const sellerId = Number(req.user?.user_id);
    if (!Number.isInteger(sellerId) || sellerId <= 0) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }

    const incomingValues = sanitizeDraftValues(req.body?.values || req.body?.draft_data || {});
    const incomingPhotoMeta = sanitizePhotoMeta(req.body?.photoMeta || req.body?.photo_meta);
    const rawPhotoUrl = typeof (req.body?.photoDataUrl ?? req.body?.photo_data_url) === "string"
      ? String(req.body?.photoDataUrl ?? req.body?.photo_data_url).trim()
      : "";
    const incomingPhotoDataUrl =
      rawPhotoUrl && rawPhotoUrl.startsWith("data:image/") && rawPhotoUrl.length <= 600000
        ? rawPhotoUrl
        : null;
    const incomingUpdatedAt = Math.max(0, Number(req.body?.clientUpdatedAt ?? req.body?.client_updated_at) || Date.now());
    const incomingDraftId =
      typeof (req.body?.draftId || req.body?.draft_id) === "string" && String(req.body.draftId || req.body.draft_id).trim()
        ? String(req.body.draftId || req.body.draft_id).trim().slice(0, 80)
        : `draft_${sellerId}_${Date.now()}`;

    const [existingRows] = await pool.query(
      `SELECT seller_id, draft_id, client_updated_at, draft_data, photo_meta, photo_data_url, updated_at
       FROM seller_parcel_drafts
       WHERE seller_id = ?
       LIMIT 1`,
      [sellerId]
    );

    if (existingRows.length > 0) {
      const existing = existingRows[0];
      const existingTs = Number(existing.client_updated_at) || 0;
      if (existingTs > incomingUpdatedAt) {
        // Newer draft already exists on server; do not overwrite with older data
        return res.json({
          success: true,
          saved: false,
          staleIgnored: true,
          draft: {
            sellerId: Number(existing.seller_id),
            draftId: existing.draft_id,
            clientUpdatedAt: existingTs,
            values: existing.draft_data && typeof existing.draft_data === "object" ? existing.draft_data : {},
            photoMeta: existing.photo_meta && typeof existing.photo_meta === "object" ? existing.photo_meta : null,
            photoDataUrl: existing.photo_data_url || null,
            updatedAt: existing.updated_at,
          },
        });
      }
    }

    await rawPool.query(
      `INSERT INTO seller_parcel_drafts
         (seller_id, draft_id, client_updated_at, draft_data, photo_meta, photo_data_url, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, CURRENT_TIMESTAMP)
       ON CONFLICT (seller_id) DO UPDATE
         SET draft_id = EXCLUDED.draft_id,
             client_updated_at = EXCLUDED.client_updated_at,
             draft_data = EXCLUDED.draft_data,
             photo_meta = EXCLUDED.photo_meta,
             photo_data_url = EXCLUDED.photo_data_url,
             updated_at = CURRENT_TIMESTAMP`,
      [
        sellerId,
        incomingDraftId,
        incomingUpdatedAt,
        JSON.stringify(incomingValues),
        incomingPhotoMeta ? JSON.stringify(incomingPhotoMeta) : null,
        incomingPhotoDataUrl,
      ]
    );

    return res.json({
      success: true,
      saved: true,
      draft: {
        sellerId,
        draftId: incomingDraftId,
        clientUpdatedAt: incomingUpdatedAt,
        values: incomingValues,
        photoMeta: incomingPhotoMeta,
        photoDataUrl: incomingPhotoDataUrl,
        updatedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error("saveParcelDraft error:", error);
    return res.status(500).json({ success: false, message: "Failed to save parcel draft." });
  }
}

// DELETE /api/parcels/draft (seller only)
// Deletes the authenticated Seller's unfinished Create Parcel draft.
async function deleteParcelDraft(req, res) {
  try {
    await ensureCustomerSchema();
    const sellerId = Number(req.user?.user_id);
    if (!Number.isInteger(sellerId) || sellerId <= 0) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }

    await pool.query("DELETE FROM seller_parcel_drafts WHERE seller_id = ?", [sellerId]);
    return res.json({ success: true, deleted: true });
  } catch (error) {
    console.error("deleteParcelDraft error:", error);
    return res.status(500).json({ success: false, message: "Failed to discard parcel draft." });
  }
}

// Lightweight per-IP rate limiter for public shipment status tracking (no PII returned)
const publicTrackHits = new Map();
const PUBLIC_TRACK_WINDOW_MS = 5 * 60 * 1000;
const PUBLIC_TRACK_MAX_HITS = 45;

function checkPublicTrackRateLimit(ip) {
  const now = Date.now();
  const key = String(ip || "unknown").slice(0, 64);
  const existing = publicTrackHits.get(key);
  if (!existing || now > existing.resetAt) {
    if (publicTrackHits.size > 500) publicTrackHits.clear();
    publicTrackHits.set(key, { count: 1, resetAt: now + PUBLIC_TRACK_WINDOW_MS });
    return { allowed: true };
  }
  existing.count += 1;
  if (existing.count > PUBLIC_TRACK_MAX_HITS) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
  }
  return { allowed: true };
}

function resolvePublicTrackingStatus(row) {
  const status = String(row.status || "").trim().toUpperCase();
  const delivery = String(row.delivery_status || "").trim().toUpperCase();
  const rthStatus = String(row.rth_status || "").trim().toUpperCase();

  if (status === "DELIVERED" || delivery === "DELIVERED") {
    return {
      code: "DELIVERED",
      label: "Delivered",
      detail: "Successfully delivered to the recipient.",
      tone: "emerald",
      icon: "circle-check",
    };
  }
  if (status === "RTH_CONFIRMED" || rthStatus === "CONFIRMED") {
    return {
      code: "RTH_CONFIRMED",
      label: "Returned to Hub (Confirmed)",
      detail: "Parcel has been returned and verified at SPX Express Hub.",
      tone: "red",
      icon: "undo-2",
    };
  }
  if (
    status === "RETURN_TO_HUB" ||
    status === "RTH_PENDING" ||
    status === "DELIVERY_FAILED" ||
    delivery === "RETURN_TO_HUB" ||
    Boolean(row.return_to_hub)
  ) {
    return {
      code: "RETURN_TO_HUB",
      label: "Return to Hub",
      detail: "Parcel is on its way back to SPX Express Trece Martires Hub.",
      tone: "red",
      icon: "undo-2",
    };
  }
  if (status === "RESCHEDULED" || Boolean(row.rescheduled)) {
    return {
      code: "RESCHEDULED",
      label: "Rescheduled for Delivery",
      detail: row.scheduled_for
        ? `Scheduled for next delivery attempt (${String(row.scheduled_for).slice(0, 10)}).`
        : "Queued for next-day delivery re-attempt.",
      tone: "amber",
      icon: "calendar-check",
    };
  }
  if (status === "OUT_FOR_DELIVERY" || delivery === "TO_DELIVER") {
    return {
      code: "OUT_FOR_DELIVERY",
      label: "In Transit • Out for Delivery",
      detail: "Dispatched with an SPX Express rider for delivery.",
      tone: "blue",
      icon: "truck",
    };
  }
  if (status === "VERIFIED") {
    return {
      code: "VERIFIED",
      label: "Ready for Delivery",
      detail: "Verified at SPX Express Hub • Ready for rider dispatch.",
      tone: "emerald",
      icon: "shield-check",
    };
  }
  if (status === "VIDEO_SUBMITTED") {
    return {
      code: "VIDEO_SUBMITTED",
      label: "Under Hub Verification",
      detail: "Packing verification submitted • Awaiting coordinator review.",
      tone: "amber",
      icon: "video",
    };
  }
  if (status === "REUPLOAD_REQUESTED") {
    return {
      code: "REUPLOAD_REQUESTED",
      label: "Verification Update Needed",
      detail: "Awaiting updated packing verification from the seller.",
      tone: "amber",
      icon: "clock",
    };
  }
  if (status === "REJECTED") {
    return {
      code: "REJECTED",
      label: "Verification Rejected",
      detail: "Parcel did not pass pre-dispatch hub verification.",
      tone: "red",
      icon: "circle-x",
    };
  }
  return {
    code: status || "PENDING",
    label: "Booked • Preparing Shipment",
    detail: "Parcel registered • Awaiting pre-dispatch packing verification.",
    tone: "slate",
    icon: "package",
  };
}

// Public non-PII shipment status lookup by transaction number (used on the landing page)
async function publicTrackParcel(req, res) {
  try {
    const ip =
      String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
      req.ip ||
      "unknown";
    const rl = checkPublicTrackRateLimit(ip);
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSec));
      return res.status(429).json({
        success: false,
        message: "Too many tracking requests. Please wait a moment and try again.",
      });
    }

    const raw = String(req.params.transactionNumber || "").trim().toUpperCase();
    if (!raw || !/^[A-Z0-9-]{6,32}$/.test(raw)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid transaction number (e.g. PH0157025998K or PH260118904512).",
      });
    }

    const [rows] = await db.query(
      `SELECT transaction_number, status, delivery_status, return_to_hub, rth_status,
              rescheduled, scheduled_for, delivered_at, updated_at, created_at
       FROM parcels
       WHERE UPPER(BTRIM(transaction_number)) = ?
       LIMIT 1`,
      [raw]
    );

    if (!rows || rows.length === 0) {
      return res.status(404).json({
        success: false,
        found: false,
        message: `No shipment found for "${raw}". Please double-check your transaction number.`,
      });
    }

    const row = rows[0];
    const mapped = resolvePublicTrackingStatus(row);

    return res.json({
      success: true,
      found: true,
      tracking: {
        transactionNumber: row.transaction_number,
        status: mapped.code,
        statusLabel: mapped.label,
        detail: mapped.detail,
        tone: mapped.tone,
        icon: mapped.icon,
        updatedAt: row.delivered_at || row.updated_at || row.created_at || null,
      },
    });
  } catch (error) {
    console.error("publicTrackParcel error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to check shipment status right now. Please try again.",
    });
  }
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];

// Single source of truth for Completed Parcel Archive eligibility (SQL)
// Strictly matches LOGISYNC's terminal completed workflow states:
//   1. DELIVERED (completed delivery, not rejected, not returned to hub)
//   2. RTH_CONFIRMED (physically confirmed return to hub, not rejected)
// Strictly excludes: WAITING_FOR_VIDEO, VIDEO_SUBMITTED, REUPLOAD_REQUESTED, REJECTED,
// VERIFIED, OUT_FOR_DELIVERY, RESCHEDULED, DELIVERY_FAILED, RETURN_TO_HUB, RTH_PENDING.
const COMPLETED_ELIGIBLE_SQL = `(
  UPPER(COALESCE(p.status, '')) <> 'REJECTED'
  AND UPPER(COALESCE(p.verification_status, '')) <> 'REJECTED'
  AND (
    (UPPER(COALESCE(p.status, '')) = 'DELIVERED' AND COALESCE(p.return_to_hub, FALSE) = FALSE)
    OR (
      UPPER(COALESCE(p.status, '')) = 'RTH_CONFIRMED'
      AND (UPPER(COALESCE(p.rth_status, '')) = 'CONFIRMED' OR p.rth_confirmed_at IS NOT NULL)
    )
  )
)`;

// Actual completion timestamp preserving original delivered_at / rth_confirmed_at
const COMPLETED_TIMESTAMP_SQL = `CASE
  WHEN UPPER(COALESCE(p.status, '')) = 'DELIVERED'
       AND UPPER(COALESCE(p.verification_status, '')) <> 'REJECTED'
       AND COALESCE(p.return_to_hub, FALSE) = FALSE
    THEN COALESCE(p.delivered_at, p.updated_at, p.created_at)
  WHEN UPPER(COALESCE(p.status, '')) = 'RTH_CONFIRMED'
       AND UPPER(COALESCE(p.verification_status, '')) <> 'REJECTED'
       AND (UPPER(COALESCE(p.rth_status, '')) = 'CONFIRMED' OR p.rth_confirmed_at IS NOT NULL)
    THEN COALESCE(p.rth_confirmed_at, p.updated_at, p.created_at)
  ELSE NULL
END`;

function isCompletedForArchive(parcel) {
  if (!parcel) return false;
  const st = String(parcel.status || "").toUpperCase();
  const verif = String(parcel.verification_status || "").toUpperCase();
  const rth = String(parcel.rth_status || "").toUpperCase();

  // Rejected, pending, unverified, and ongoing parcels are strictly ineligible
  if (st === "REJECTED" || verif === "REJECTED") return false;

  if (st === "DELIVERED" && !Boolean(parcel.return_to_hub)) {
    return true;
  }

  if (st === "RTH_CONFIRMED" && (rth === "CONFIRMED" || Boolean(parcel.rth_confirmed_at))) {
    return true;
  }

  return false;
}

// GET /api/parcels/coordinator/archive (Coordinator only)
// Monthly Completed Parcel Archive: organizes strictly completed parcels by their actual
// completion month and year (Asia/Manila timezone) without creating duplicate records or tables.
async function coordinatorListMonthlyArchive(req, res) {
  try {
    if (!req.user || req.user.role !== "coordinator") {
      return res.status(403).json({
        success: false,
        message: "Only Coordinators are authorized to access the Monthly Completed Parcel Archive."
      });
    }

    await ensureCustomerSchema();

    const rawYear = req.query?.year;
    const rawMonth = req.query?.month;
    const rawType = String(req.query?.type || "all").trim().toLowerCase();
    const rawSearch = String(req.query?.search || "").trim().slice(0, 120);

    let filterYear = null;
    if (rawYear !== undefined && rawYear !== null && String(rawYear).trim() !== "" && String(rawYear).toLowerCase() !== "all") {
      const parsedYear = Number(rawYear);
      if (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
        return res.status(400).json({ success: false, message: "Invalid year filter." });
      }
      filterYear = parsedYear;
    }

    let filterMonth = null;
    if (rawMonth !== undefined && rawMonth !== null && String(rawMonth).trim() !== "" && String(rawMonth).toLowerCase() !== "all") {
      const parsedMonth = Number(rawMonth);
      if (!Number.isInteger(parsedMonth) || parsedMonth < 1 || parsedMonth > 12) {
        return res.status(400).json({ success: false, message: "Invalid month filter (expected 1-12)." });
      }
      filterMonth = parsedMonth;
    }

    const manilaNow = getManilaDateStr(); // YYYY-MM-DD
    const currentYear = Number(manilaNow.slice(0, 4));
    const currentMonth = Number(manilaNow.slice(5, 7));
    const currentMonthKey = `${currentYear}-${String(currentMonth).padStart(2, "0")}`;

    // 1. Aggregate monthly archive buckets across all eligible completed parcels
    const { rows: summaryRows } = await rawPool.query(
      `SELECT
         EXTRACT(YEAR FROM (${COMPLETED_TIMESTAMP_SQL}) AT TIME ZONE 'Asia/Manila')::int AS year,
         EXTRACT(MONTH FROM (${COMPLETED_TIMESTAMP_SQL}) AT TIME ZONE 'Asia/Manila')::int AS month,
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE UPPER(COALESCE(p.status, '')) = 'DELIVERED')::int AS delivered,
         COUNT(*) FILTER (WHERE UPPER(COALESCE(p.status, '')) = 'RTH_CONFIRMED')::int AS rth_confirmed
       FROM parcels p
       WHERE ${COMPLETED_ELIGIBLE_SQL}
         AND (${COMPLETED_TIMESTAMP_SQL}) IS NOT NULL
       GROUP BY 1, 2
       ORDER BY 1 DESC, 2 DESC`
    );

    const months = summaryRows.map((row) => {
      const yr = Number(row.year);
      const mo = Number(row.month);
      const key = `${yr}-${String(mo).padStart(2, "0")}`;
      return {
        year: yr,
        month: mo,
        key,
        label: `${MONTH_NAMES[mo - 1] || `Month ${mo}`} ${yr}`,
        total: Number(row.total || 0),
        delivered: Number(row.delivered || 0),
        rth_confirmed: Number(row.rth_confirmed || 0),
        isCurrentMonth: key === currentMonthKey
      };
    });

    const years = [...new Set(months.map((m) => m.year))].sort((a, b) => b - a);
    const totalCompleted = months.reduce((acc, m) => acc + m.total, 0);

    // 2. Fetch filtered completed parcels (preserving original parcel fields and relationships)
    const whereClauses = [COMPLETED_ELIGIBLE_SQL, `(${COMPLETED_TIMESTAMP_SQL}) IS NOT NULL`];
    const queryParams = [];
    let paramIdx = 1;

    if (filterYear !== null) {
      whereClauses.push(
        `EXTRACT(YEAR FROM (${COMPLETED_TIMESTAMP_SQL}) AT TIME ZONE 'Asia/Manila')::int = $${paramIdx++}`
      );
      queryParams.push(filterYear);
    }

    if (filterMonth !== null) {
      whereClauses.push(
        `EXTRACT(MONTH FROM (${COMPLETED_TIMESTAMP_SQL}) AT TIME ZONE 'Asia/Manila')::int = $${paramIdx++}`
      );
      queryParams.push(filterMonth);
    }

    if (rawType === "delivered") {
      whereClauses.push(`UPPER(COALESCE(p.status, '')) = 'DELIVERED'`);
    } else if (rawType === "rth_confirmed") {
      whereClauses.push(`UPPER(COALESCE(p.status, '')) = 'RTH_CONFIRMED'`);
    }

    if (rawSearch) {
      const likePattern = `%${rawSearch}%`;
      whereClauses.push(
        `(
          COALESCE(p.parcel_id, '') ILIKE $${paramIdx}
          OR COALESCE(p.transaction_number, '') ILIKE $${paramIdx}
          OR COALESCE(p.receiver_name, '') ILIKE $${paramIdx}
          OR COALESCE(u.name, '') ILIKE $${paramIdx}
          OR COALESCE(u.shop_name, '') ILIKE $${paramIdx}
          OR COALESCE(r.name, '') ILIKE $${paramIdx}
          OR COALESCE(p.archived_by_name, '') ILIKE $${paramIdx}
        )`
      );
      queryParams.push(likePattern);
      paramIdx += 1;
    }

    const { rows: parcelRows } = await rawPool.query(
      `SELECT p.parcel_id, p.transaction_number, p.seller_id,
              p.receiver_name,
              COALESCE(NULLIF(BTRIM(p.receiver_contact), ''), sc.receiver_contact, '') AS receiver_contact,
              COALESCE(NULLIF(BTRIM(p.receiver_address), ''), sc.receiver_address, '') AS receiver_address,
              COALESCE(NULLIF(BTRIM(p.receiver_house_number), ''), sc.receiver_house_number, '') AS receiver_house_number,
              COALESCE(NULLIF(BTRIM(p.receiver_street), ''), sc.receiver_street, '') AS receiver_street,
              COALESCE(NULLIF(BTRIM(p.receiver_barangay), ''), sc.receiver_barangay, '') AS receiver_barangay,
              COALESCE(NULLIF(BTRIM(p.receiver_city), ''), sc.receiver_city, '') AS receiver_city,
              COALESCE(NULLIF(BTRIM(p.receiver_province), ''), sc.receiver_province, '') AS receiver_province,
              p.contents, p.quantity, p.content_category, p.other_category_description,
              p.discrete_item, p.discreet_reason, p.discreet_status,
              p.discreet_review_remarks, p.discreet_reviewed_at,
              p.declaration_flagged, p.declaration_flag_reason,
              p.status, p.verification_status,
              EXISTS (SELECT 1 FROM video_proofs vp WHERE vp.parcel_id = p.parcel_id) AS has_video_proof,
              p.created_at, p.updated_at,
              p.rider_id, p.delivery_status, p.delivery_note, p.delivery_proof,
              p.scheduled_for, p.rescheduled, p.reschedule_count,
              p.return_to_hub, p.return_to_hub_at, p.return_coordinated, p.return_note,
              p.rth_status, p.rth_confirmed_at,
              p.last_failure, p.delivery_attempts, p.scanned_at, p.delivered_at,
              p.is_cod, p.payment_method,
              p.delivery_hold, p.delivery_hold_reason, p.delivery_hold_until, p.delivery_hold_at,
              COALESCE(p.is_archived, FALSE) AS is_archived,
              p.archived_at, p.archived_by, p.archived_by_name,
              (${COMPLETED_TIMESTAMP_SQL}) AS completed_at,
              EXTRACT(YEAR FROM (${COMPLETED_TIMESTAMP_SQL}) AT TIME ZONE 'Asia/Manila')::int AS completion_year,
              EXTRACT(MONTH FROM (${COMPLETED_TIMESTAMP_SQL}) AT TIME ZONE 'Asia/Manila')::int AS completion_month,
              TO_CHAR((${COMPLETED_TIMESTAMP_SQL}) AT TIME ZONE 'Asia/Manila', 'YYYY-MM') AS completion_month_key,
              u.name AS seller_name, u.email AS seller_email, u.seller_code, u.shop_name,
              r.name AS rider_name, r.phone AS rider_contact,
              dr.name AS discreet_reviewer_name
       FROM parcels p
       JOIN users u ON p.seller_id = u.user_id
       LEFT JOIN users r ON p.rider_id = r.user_id
       LEFT JOIN users dr ON p.discreet_reviewed_by = dr.user_id
       LEFT JOIN seller_customers sc
         ON sc.seller_id = p.seller_id
        AND sc.normalized_name = LOWER(REGEXP_REPLACE(BTRIM(COALESCE(p.receiver_name, '')), '\\s+', ' ', 'g'))
       WHERE ${whereClauses.join(" AND ")}
       ORDER BY (${COMPLETED_TIMESTAMP_SQL}) DESC NULLS LAST, p.created_at DESC`,
      queryParams
    );

    const enrichedParcels = parcelRows.map((row) => {
      const key = String(row.completion_month_key || "");
      const isPriorMonth = Boolean(key && key < currentMonthKey);
      return {
        ...row,
        archive_source: row.is_archived
          ? "manual"
          : isPriorMonth
            ? "monthly_rollover"
            : "current_month_completed"
      };
    });

    return res.json({
      success: true,
      parcels: enrichedParcels,
      months,
      years,
      totalCompleted,
      currentMonth: {
        year: currentYear,
        month: currentMonth,
        key: currentMonthKey,
        label: `${MONTH_NAMES[currentMonth - 1]} ${currentYear}`
      }
    });
  } catch (error) {
    console.error("coordinatorListMonthlyArchive error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load Monthly Completed Parcel Archive."
    });
  }
}

// POST /api/parcels/coordinator/:parcelId/archive (Coordinator only)
// Archives a completed parcel without deleting parcel info, submitted videos, or activity history.
async function coordinatorArchiveParcel(req, res) {
  let client;
  try {
    await ensureCustomerSchema();
    const parcelId = String(req.params.parcelId || "").trim();
    if (!parcelId) {
      return res.status(400).json({ success: false, message: "Parcel ID is required." });
    }

    client = await rawPool.connect();
    await client.query("BEGIN");

    const { rows } = await client.query(
      `SELECT parcel_id, transaction_number, seller_id, rider_id,
              status, verification_status, delivery_status, delivered_at,
              rth_status, rth_confirmed_at, COALESCE(is_archived, FALSE) AS is_archived
         FROM parcels
        WHERE parcel_id = $1
        FOR UPDATE`,
      [parcelId]
    );

    if (!rows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Parcel not found." });
    }

    const parcel = rows[0];
    if (Boolean(parcel.is_archived)) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        code: "PARCEL_ALREADY_ARCHIVED",
        message: "This parcel is already archived."
      });
    }

    if (!isCompletedForArchive(parcel)) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        code: "PARCEL_NOT_ARCHIVABLE",
        message:
          "Only completed parcel records (Delivered or Confirmed Return to Hub) can be archived. Pending, unverified, rejected, and ongoing parcels cannot be archived."
      });
    }

    const actorName = req.user.name || "Coordinator";
    const { rows: updatedRows } = await client.query(
      `UPDATE parcels
          SET is_archived = TRUE,
              archived_at = CURRENT_TIMESTAMP,
              archived_by = $1,
              archived_by_name = $2,
              updated_at = CURRENT_TIMESTAMP
        WHERE parcel_id = $3
      RETURNING parcel_id, transaction_number, status, is_archived, archived_at, archived_by, archived_by_name`,
      [req.user.user_id, actorName, parcelId]
    );

    await client.query(
      `INSERT INTO parcel_history
         (parcel_id, transaction_number, previous_status, new_status, actor_id, actor_name, actor_role, reason, notes)
       VALUES ($1, $2, $3, $4, $5, $6, 'coordinator', 'Archived', $7)`,
      [
        parcelId,
        parcel.transaction_number || null,
        parcel.status,
        parcel.status,
        req.user.user_id,
        actorName,
        `Archived completed parcel by ${actorName} (excluded from active monitoring; all records retained)`
      ]
    );

    await client.query("COMMIT");

    await logAudit(req.user, {
      category: "Parcels",
      action: "Archived completed parcel",
      target: parcelId,
      detail: `Archived completed parcel ${parcel.transaction_number || parcelId} (${parcel.status}) by ${actorName}`,
      sellerId: parcel.seller_id,
      riderId: parcel.rider_id
    });

    return res.json({
      success: true,
      message: "Completed parcel archived successfully.",
      parcel: updatedRows[0]
    });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("coordinatorArchiveParcel error:", error);
    return res.status(500).json({ success: false, message: "Failed to archive parcel." });
  } finally {
    if (client) client.release();
  }
}

// POST /api/parcels/coordinator/:parcelId/restore (Coordinator only)
// Restores an archived parcel back to active monitoring with full audit logging.
async function coordinatorRestoreParcel(req, res) {
  let client;
  try {
    await ensureCustomerSchema();
    const parcelId = String(req.params.parcelId || "").trim();
    if (!parcelId) {
      return res.status(400).json({ success: false, message: "Parcel ID is required." });
    }

    client = await rawPool.connect();
    await client.query("BEGIN");

    const { rows } = await client.query(
      `SELECT parcel_id, transaction_number, seller_id, rider_id, status,
              COALESCE(is_archived, FALSE) AS is_archived, archived_by_name, archived_at
         FROM parcels
        WHERE parcel_id = $1
        FOR UPDATE`,
      [parcelId]
    );

    if (!rows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Parcel not found." });
    }

    const parcel = rows[0];
    if (!Boolean(parcel.is_archived)) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        code: "PARCEL_NOT_ARCHIVED",
        message: "This parcel is not currently archived."
      });
    }

    const actorName = req.user.name || "Coordinator";
    const { rows: updatedRows } = await client.query(
      `UPDATE parcels
          SET is_archived = FALSE,
              archived_at = NULL,
              archived_by = NULL,
              archived_by_name = NULL,
              updated_at = CURRENT_TIMESTAMP
        WHERE parcel_id = $1
      RETURNING parcel_id, transaction_number, status, is_archived, archived_at, archived_by, archived_by_name`,
      [parcelId]
    );

    await client.query(
      `INSERT INTO parcel_history
         (parcel_id, transaction_number, previous_status, new_status, actor_id, actor_name, actor_role, reason, notes)
       VALUES ($1, $2, $3, $4, $5, $6, 'coordinator', 'Restored from Archive', $7)`,
      [
        parcelId,
        parcel.transaction_number || null,
        parcel.status,
        parcel.status,
        req.user.user_id,
        actorName,
        `Restored archived parcel to active monitoring by ${actorName}`
      ]
    );

    await client.query("COMMIT");

    await logAudit(req.user, {
      category: "Parcels",
      action: "Restored archived parcel",
      target: parcelId,
      detail: `Restored parcel ${parcel.transaction_number || parcelId} from archive by ${actorName}`,
      sellerId: parcel.seller_id,
      riderId: parcel.rider_id
    });

    return res.json({
      success: true,
      message: "Parcel restored to active records.",
      parcel: updatedRows[0]
    });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("coordinatorRestoreParcel error:", error);
    return res.status(500).json({ success: false, message: "Failed to restore parcel." });
  } finally {
    if (client) client.release();
  }
}

module.exports = {
  publicTrackParcel,
  checkSellerTransactionNumber,
  listSellerCustomers,
  getParcelDraft,
  saveParcelDraft,
  deleteParcelDraft,
  riderScanParcel,
  riderDelivered,
  riderFailed,
  listRiderParcels,
  listParcels,
  getParcelByTransaction,
  createParcel,
  getParcelForRole,
  getSellerParcel,
  updateSellerParcel,
  getVideoUploadSignature,
  uploadVideo,
  getCoordinatorParcel,
  reviewDiscreetRequest,
  verifyParcel,
  rejectParcel,
  requestReupload,
  streamVideo,
  coordinatorInitiateReturnToHub,
  reportRiderIncident,
  listRiderIncidents,
  confirmRiderIncident,
  actionRiderIncident,
  scanUnified,
  riderReschedule,
  riderRequestRth,
  coordinatorListRth,
  coordinatorScanVerifyRth,
  coordinatorConfirmRth,
  coordinatorListMonthlyArchive,
  coordinatorArchiveParcel,
  coordinatorRestoreParcel,
  getParcelHistory
};
