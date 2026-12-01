const { pool, rawPool, ensureSchema } = require("../config/database");
const { logAudit } = require("../utils/audit");
const { getPublicVapidConfig, sendAnnouncementPush } = require("../utils/webPush");

const DEFAULT_PREFERENCES = {
  dark: false,
  themeMode: "light",
  fontSize: "md",
  reducedMotion: false,
  underlineLinks: false,
  highContrast: false,
  enhancedFocus: false,
  notificationsEnabled: true,
  inAppNotifications: true,
  inAppPopups: true,
  browserPushEnabled: false,
  notifyParcel: true,
  notifyVerification: true,
  notifyMessages: true,
  notifyAnnouncements: true,
  sound: true,
  soundVolume: 80,
  soundMessages: true,
  soundAnnouncements: true,
};

let schemaEnsured = false;
async function guaranteeSchema() {
  if (schemaEnsured) return;
  await ensureSchema();
  schemaEnsured = true;
}

function sanitizePreferencesPatch(raw = {}) {
  const out = {};
  const boolKeys = [
    "dark",
    "reducedMotion",
    "underlineLinks",
    "highContrast",
    "enhancedFocus",
    "notificationsEnabled",
    "inAppNotifications",
    "inAppPopups",
    "browserPushEnabled",
    "notifyParcel",
    "notifyVerification",
    "notifyMessages",
    "notifyAnnouncements",
    "sound",
    "soundMessages",
    "soundAnnouncements",
  ];
  for (const k of boolKeys) {
    if (typeof raw[k] === "boolean") out[k] = raw[k];
  }
  if (["light", "dark", "system"].includes(raw.themeMode)) {
    out.themeMode = raw.themeMode;
  }
  if (["sm", "md", "lg"].includes(raw.fontSize)) {
    out.fontSize = raw.fontSize;
  }
  if (typeof raw.soundVolume === "number" && Number.isFinite(raw.soundVolume)) {
    out.soundVolume = Math.max(0, Math.min(100, Math.round(raw.soundVolume)));
  }
  return out;
}

async function getPreferences(req, res) {
  try {
    await guaranteeSchema();
    const userId = Number(req.user.user_id);
    const [rows] = await pool.query(
      "SELECT preferences FROM user_preferences WHERE user_id = ?",
      [userId]
    );
    const saved = rows[0]?.preferences && typeof rows[0].preferences === "object" ? rows[0].preferences : {};
    return res.json({
      success: true,
      preferences: { ...DEFAULT_PREFERENCES, ...saved },
    });
  } catch (error) {
    console.error("getPreferences error:", error);
    return res.status(500).json({ success: false, message: "Failed to load preferences." });
  }
}

async function updatePreferences(req, res) {
  try {
    await guaranteeSchema();
    const userId = Number(req.user.user_id);
    const patch = sanitizePreferencesPatch(req.body?.preferences || req.body || {});

    const [existingRows] = await pool.query(
      "SELECT preferences FROM user_preferences WHERE user_id = ?",
      [userId]
    );
    const existing =
      existingRows[0]?.preferences && typeof existingRows[0].preferences === "object"
        ? existingRows[0].preferences
        : {};
    const merged = { ...DEFAULT_PREFERENCES, ...existing, ...patch };

    await rawPool.query(
      `INSERT INTO user_preferences (user_id, preferences, updated_at)
       VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
       ON CONFLICT (user_id) DO UPDATE
         SET preferences = $2::jsonb,
             updated_at = CURRENT_TIMESTAMP`,
      [userId, JSON.stringify(merged)]
    );

    return res.json({
      success: true,
      preferences: merged,
    });
  } catch (error) {
    console.error("updatePreferences error:", error);
    return res.status(500).json({ success: false, message: "Failed to save preferences." });
  }
}

async function getVapidPublicKey(_req, res) {
  const config = getPublicVapidConfig();
  return res.json({
    success: true,
    configured: config.configured,
    publicKey: config.publicKey,
  });
}

async function getPushStatus(req, res) {
  try {
    await guaranteeSchema();
    const userId = Number(req.user.user_id);
    const endpoint = typeof req.query.endpoint === "string" ? req.query.endpoint.trim() : "";

    const [rows] = await pool.query(
      `SELECT subscription_id, endpoint, created_at, updated_at
       FROM push_subscriptions
       WHERE user_id = ? AND is_active = TRUE
       ORDER BY updated_at DESC`,
      [userId]
    );

    const endpointActive = endpoint ? rows.some((r) => r.endpoint === endpoint) : rows.length > 0;
    return res.json({
      success: true,
      configured: getPublicVapidConfig().configured,
      subscribed: endpointActive,
      subscriptionCount: rows.length,
    });
  } catch (error) {
    console.error("getPushStatus error:", error);
    return res.status(500).json({ success: false, message: "Failed to check push status." });
  }
}

async function subscribePush(req, res) {
  try {
    await guaranteeSchema();
    const userId = Number(req.user.user_id);
    const subscription = req.body?.subscription || req.body || {};
    const endpoint = typeof subscription.endpoint === "string" ? subscription.endpoint.trim() : "";
    const p256dh = typeof subscription.keys?.p256dh === "string" ? subscription.keys.p256dh.trim() : "";
    const auth = typeof subscription.keys?.auth === "string" ? subscription.keys.auth.trim() : "";

    if (!endpoint || !/^https?:\/\//i.test(endpoint) || !p256dh || !auth) {
      return res.status(400).json({
        success: false,
        message: "Valid push subscription endpoint and encryption keys are required.",
      });
    }

    const userAgent = String(req.headers["user-agent"] || "").slice(0, 250) || null;

    await rawPool.query(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, is_active, last_error, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, TRUE, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT (endpoint) DO UPDATE
         SET user_id = EXCLUDED.user_id,
             p256dh = EXCLUDED.p256dh,
             auth = EXCLUDED.auth,
             user_agent = EXCLUDED.user_agent,
             is_active = TRUE,
             last_error = NULL,
             updated_at = CURRENT_TIMESTAMP`,
      [userId, endpoint, p256dh, auth, userAgent]
    );

    await rawPool.query(
      `INSERT INTO user_preferences (user_id, preferences, updated_at)
       VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
       ON CONFLICT (user_id) DO UPDATE
         SET preferences = user_preferences.preferences || $2::jsonb,
             updated_at = CURRENT_TIMESTAMP`,
      [userId, JSON.stringify({ browserPushEnabled: true })]
    );

    return res.status(201).json({
      success: true,
      subscribed: true,
      message: "Browser push subscription saved.",
    });
  } catch (error) {
    console.error("subscribePush error:", error);
    return res.status(500).json({ success: false, message: "Failed to save push subscription." });
  }
}

async function unsubscribePush(req, res) {
  try {
    await guaranteeSchema();
    const userId = Number(req.user.user_id);
    const endpoint = typeof (req.body?.endpoint || req.query?.endpoint) === "string"
      ? String(req.body?.endpoint || req.query?.endpoint).trim()
      : "";

    if (endpoint) {
      await pool.query(
        `UPDATE push_subscriptions
            SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP
          WHERE user_id = ? AND endpoint = ?`,
        [userId, endpoint]
      );
    } else {
      await pool.query(
        `UPDATE push_subscriptions
            SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP
          WHERE user_id = ?`,
        [userId]
      );
    }

    const [remaining] = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM push_subscriptions WHERE user_id = ? AND is_active = TRUE`,
      [userId]
    );
    const hasRemaining = Number(remaining[0]?.cnt || 0) > 0;
    const disableInPrefs = !endpoint || !hasRemaining;

    if (disableInPrefs) {
      await rawPool.query(
        `INSERT INTO user_preferences (user_id, preferences, updated_at)
         VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
         ON CONFLICT (user_id) DO UPDATE
           SET preferences = user_preferences.preferences || $2::jsonb,
               updated_at = CURRENT_TIMESTAMP`,
        [userId, JSON.stringify({ browserPushEnabled: false })]
      );
    }

    return res.json({
      success: true,
      subscribed: hasRemaining,
      message: "Browser push notifications disabled.",
    });
  } catch (error) {
    console.error("unsubscribePush error:", error);
    return res.status(500).json({ success: false, message: "Failed to unsubscribe from browser push." });
  }
}

function parseStrictBool(val, fallback = false) {
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return val !== 0;
  if (typeof val === "string") {
    const s = val.trim().toLowerCase();
    if (s === "true" || s === "1" || s === "yes") return true;
    if (s === "false" || s === "0" || s === "no" || s === "") return false;
  }
  return fallback;
}

async function listAnnouncements(req, res) {
  try {
    await guaranteeSchema();
    const role = String(req.user?.role || "").toLowerCase();

    let query = `
      SELECT announcement_id, client_id, coordinator_id, coordinator_name, title, message, to_riders, to_sellers, created_at
      FROM hub_announcements
    `;
    if (role === "rider") {
      query += " WHERE to_riders = TRUE";
    } else if (role === "seller") {
      query += " WHERE to_sellers = TRUE";
    }
    query += " ORDER BY created_at DESC, announcement_id DESC LIMIT 100";

    const [rows] = await pool.query(query);
    return res.json({
      success: true,
      announcements: rows.map((r) => ({
        id: r.client_id || `an-db-${r.announcement_id}`,
        announcementId: r.announcement_id,
        title: r.title,
        message: r.message,
        toRiders: parseStrictBool(r.to_riders, false),
        toSellers: parseStrictBool(r.to_sellers, false),
        coordinatorName: r.coordinator_name,
        ts: new Date(r.created_at).getTime() || Date.now(),
        createdAt: r.created_at,
      })),
    });
  } catch (error) {
    console.error("listAnnouncements error:", error);
    return res.status(500).json({ success: false, message: "Failed to load announcements." });
  }
}

async function createAnnouncement(req, res) {
  try {
    await guaranteeSchema();
    const title = String(req.body?.title || "").trim() || "Delivery Announcement";
    const message = String(req.body?.message || "").trim();
    const audience = String(req.body?.audience || req.body?.targetRole || "").trim().toLowerCase();

    let toRiders =
      req.body?.toRiders !== undefined
        ? parseStrictBool(req.body.toRiders, false)
        : parseStrictBool(req.body?.to_riders, false);
    let toSellers =
      req.body?.toSellers !== undefined
        ? parseStrictBool(req.body.toSellers, false)
        : parseStrictBool(req.body?.to_sellers, false);

    if (audience === "rider" || audience === "riders") {
      toRiders = true;
      toSellers = false;
    } else if (audience === "seller" || audience === "sellers") {
      toRiders = false;
      toSellers = true;
    } else if (audience === "both" || audience === "all") {
      toRiders = true;
      toSellers = true;
    }

    const clientId = req.body?.clientId ? String(req.body.clientId).trim().slice(0, 80) : null;

    if (!message) {
      return res.status(400).json({ success: false, message: "Announcement message is required." });
    }
    if (!toRiders && !toSellers) {
      return res.status(400).json({ success: false, message: "Select at least one recipient role (Riders or Sellers)." });
    }

    let row = null;
    let isDuplicate = false;

    if (clientId) {
      const [existing] = await pool.query(
        `SELECT announcement_id, client_id, coordinator_id, coordinator_name, title, message, to_riders, to_sellers, created_at
         FROM hub_announcements WHERE client_id = ?`,
        [clientId]
      );
      if (existing.length) {
        row = existing[0];
        isDuplicate = true;
      }
    }

    if (!row) {
      const [inserted] = await pool.query(
        `INSERT INTO hub_announcements (client_id, coordinator_id, coordinator_name, title, message, to_riders, to_sellers)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          clientId,
          req.user.user_id,
          req.user.name || "Coordinator",
          title.slice(0, 200),
          message,
          toRiders,
          toSellers,
        ]
      );
      row = inserted[0];
      await logAudit(req.user, {
        category: "Announcements",
        action: "Sent announcement",
        target: [toRiders && "Riders", toSellers && "Sellers"].filter(Boolean).join(" & "),
        detail: title.slice(0, 200),
      });
    }

    const pushSummary = await sendAnnouncementPush(row);

    return res.status(isDuplicate ? 200 : 201).json({
      success: true,
      duplicate: isDuplicate,
      announcement: {
        id: row.client_id || `an-db-${row.announcement_id}`,
        announcementId: row.announcement_id,
        title: row.title,
        message: row.message,
        toRiders: Boolean(row.to_riders),
        toSellers: Boolean(row.to_sellers),
        coordinatorName: row.coordinator_name,
        ts: new Date(row.created_at).getTime() || Date.now(),
        createdAt: row.created_at,
      },
      pushSummary,
    });
  } catch (error) {
    console.error("createAnnouncement error:", error);
    return res.status(500).json({ success: false, message: "Failed to publish announcement." });
  }
}

const RESOLUTION_MAP = {
  OWNER_CONFIRMED: {
    status: "RESOLVED_OWNER_CONFIRMED",
    label: "Resolved: Original owner confirmed",
  },
  ORIGINAL_INVALID: {
    status: "RESOLVED_ORIGINAL_INVALID",
    label: "Resolved: Original registration invalid",
  },
  DISMISSED: {
    status: "DISMISSED",
    label: "Dismissed: Mistaken scan",
  },
};

function formatDuplicateClaimAlertRow(row, currentCoordinatorId) {
  const readBy = Array.isArray(row.read_by_coordinators) ? row.read_by_coordinators.map(Number) : [];
  const isRead = Number.isFinite(Number(currentCoordinatorId)) && readBy.includes(Number(currentCoordinatorId));
  return {
    alertId: row.alert_id,
    type: row.notification_type || "DUPLICATE_CLAIM_WARNING",
    severity: row.severity || "HIGH",
    transactionNumber: row.transaction_number,
    originalParcelId: row.original_parcel_id,
    originalSellerId: row.original_seller_id,
    scanningSellerId: row.scanning_seller_id,
    originalSellerName: row.original_seller_name || null,
    originalSellerShop: row.original_seller_shop || null,
    scanningSellerName: row.scanning_seller_name || null,
    scanningSellerShop: row.scanning_seller_shop || null,
    attemptCount: Number(row.attempt_count || 1),
    firstAttemptAt: row.first_attempt_at,
    lastAttemptAt: row.last_attempt_at,
    attemptTimestamps: Array.isArray(row.attempt_timestamps) ? row.attempt_timestamps : [],
    title: row.title || "Possible duplicate claim detected",
    body: row.body,
    status: row.status || "UNRESOLVED",
    resolutionLabel: row.resolution_label || null,
    resolutionRemarks: row.resolution_remarks || null,
    resolvedBy: row.resolved_by || null,
    resolvedByName: row.resolved_by_name || null,
    resolvedAt: row.resolved_at || null,
    read: isRead,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// GET /api/notifications/duplicate-claims (Coordinator only)
async function listDuplicateClaimAlerts(req, res) {
  try {
    await guaranteeSchema();
    const coordId = Number(req.user.user_id);
    const [rows] = await pool.query(
      `SELECT
         a.*,
         orig.name AS original_seller_name,
         orig.shop_name AS original_seller_shop,
         scan.name AS scanning_seller_name,
         scan.shop_name AS scanning_seller_shop
       FROM duplicate_claim_alerts a
       LEFT JOIN users orig ON orig.user_id = a.original_seller_id
       LEFT JOIN users scan ON scan.user_id = a.scanning_seller_id
       ORDER BY (CASE WHEN a.status = 'UNRESOLVED' THEN 0 ELSE 1 END) ASC,
                a.last_attempt_at DESC
       LIMIT 100`
    );

    const alerts = (rows || []).map((row) => formatDuplicateClaimAlertRow(row, coordId));
    const unresolvedCount = alerts.filter((a) => a.status === "UNRESOLVED").length;

    return res.json({
      success: true,
      unresolvedCount,
      alerts,
    });
  } catch (error) {
    console.error("listDuplicateClaimAlerts error:", error);
    return res.status(500).json({ success: false, message: "Failed to load duplicate claim alerts." });
  }
}

// GET /api/notifications/duplicate-claims/:alertId (Coordinator only — side-by-side review payload)
async function getDuplicateClaimAlertDetail(req, res) {
  try {
    await guaranteeSchema();
    const alertId = Number(req.params.alertId);
    if (!Number.isInteger(alertId) || alertId <= 0) {
      return res.status(400).json({ success: false, message: "Invalid duplicate claim alert ID." });
    }

    const [rows] = await pool.query(
      `SELECT
         a.*,
         orig.name AS original_seller_name,
         orig.shop_name AS original_seller_shop,
         orig.email AS original_seller_email,
         orig.phone AS original_seller_phone,
         scan.name AS scanning_seller_name,
         scan.shop_name AS scanning_seller_shop,
         scan.email AS scanning_seller_email,
         scan.phone AS scanning_seller_phone
       FROM duplicate_claim_alerts a
       LEFT JOIN users orig ON orig.user_id = a.original_seller_id
       LEFT JOIN users scan ON scan.user_id = a.scanning_seller_id
       WHERE a.alert_id = ?
       LIMIT 1`,
      [alertId]
    );

    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Duplicate claim alert not found." });
    }

    const row = rows[0];
    let parcel = null;
    let videos = [];

    if (row.original_parcel_id) {
      const [parcelRows] = await pool.query(
        `SELECT parcel_id, transaction_number, seller_id, receiver_name, contents,
                content_category, status, verification_status, delivery_status,
                released_transaction_at, created_at, updated_at
           FROM parcels
          WHERE parcel_id = ?
          LIMIT 1`,
        [row.original_parcel_id]
      );
      parcel = parcelRows[0] || null;
    }

    if (!parcel) {
      const [fallbackRows] = await pool.query(
        `SELECT parcel_id, transaction_number, seller_id, receiver_name, contents,
                content_category, status, verification_status, delivery_status,
                released_transaction_at, created_at, updated_at
           FROM parcels
          WHERE UPPER(BTRIM(transaction_number)) = ?
            AND seller_id = ?
          ORDER BY created_at DESC
          LIMIT 1`,
        [String(row.transaction_number || "").toUpperCase(), row.original_seller_id]
      );
      parcel = fallbackRows[0] || null;
    }

    if (parcel?.parcel_id) {
      const [videoRows] = await pool.query(
        `SELECT video_id, parcel_id, file_name, file_size, mime_type, uploaded_at
           FROM video_proofs
          WHERE parcel_id = ?
          ORDER BY uploaded_at DESC`,
        [parcel.parcel_id]
      );
      videos = videoRows || [];
    }

    return res.json({
      success: true,
      alert: formatDuplicateClaimAlertRow(row, req.user.user_id),
      originalRegistration: {
        sellerId: row.original_seller_id,
        sellerName: row.original_seller_name || `Seller #${row.original_seller_id}`,
        shopName: row.original_seller_shop || null,
        email: row.original_seller_email || null,
        phone: row.original_seller_phone || null,
        parcel,
        videos,
      },
      duplicateAttempt: {
        sellerId: row.scanning_seller_id,
        sellerName: row.scanning_seller_name || `Seller #${row.scanning_seller_id}`,
        shopName: row.scanning_seller_shop || null,
        email: row.scanning_seller_email || null,
        phone: row.scanning_seller_phone || null,
        attemptCount: Number(row.attempt_count || 1),
        firstAttemptAt: row.first_attempt_at,
        lastAttemptAt: row.last_attempt_at,
        attemptTimestamps: Array.isArray(row.attempt_timestamps) ? row.attempt_timestamps : [],
      },
    });
  } catch (error) {
    console.error("getDuplicateClaimAlertDetail error:", error);
    return res.status(500).json({ success: false, message: "Failed to load duplicate claim review details." });
  }
}

// PATCH /api/notifications/duplicate-claims/:alertId/read (Coordinator only — persists read state without deleting)
async function markDuplicateClaimAlertRead(req, res) {
  try {
    await guaranteeSchema();
    const alertId = Number(req.params.alertId);
    const coordId = Number(req.user.user_id);
    if (!Number.isInteger(alertId) || alertId <= 0) {
      return res.status(400).json({ success: false, message: "Invalid duplicate claim alert ID." });
    }

    const [rows] = await pool.query(
      `SELECT alert_id, read_by_coordinators FROM duplicate_claim_alerts WHERE alert_id = ? LIMIT 1`,
      [alertId]
    );
    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Duplicate claim alert not found." });
    }

    const current = Array.isArray(rows[0].read_by_coordinators)
      ? rows[0].read_by_coordinators.map(Number)
      : [];
    if (!current.includes(coordId)) {
      current.push(coordId);
      await rawPool.query(
        `UPDATE duplicate_claim_alerts
            SET read_by_coordinators = $1::jsonb, updated_at = CURRENT_TIMESTAMP
          WHERE alert_id = $2`,
        [JSON.stringify(current), alertId]
      );
    }

    return res.json({ success: true, alertId, read: true });
  } catch (error) {
    console.error("markDuplicateClaimAlertRead error:", error);
    return res.status(500).json({ success: false, message: "Failed to mark alert as read." });
  }
}

// POST /api/notifications/duplicate-claims/:alertId/resolve (Coordinator only — persists resolution without deleting)
// Intentionally does NOT create any Activity Log entry per user instruction.
async function resolveDuplicateClaimAlert(req, res) {
  let client;
  try {
    await guaranteeSchema();
    const alertId = Number(req.params.alertId);
    const actionKey = String(req.body?.action || "").trim().toUpperCase();
    const remarks = String(req.body?.remarks || "").trim();

    if (!Number.isInteger(alertId) || alertId <= 0) {
      return res.status(400).json({ success: false, message: "Invalid duplicate claim alert ID." });
    }

    const resolution = RESOLUTION_MAP[actionKey];
    if (!resolution) {
      return res.status(400).json({
        success: false,
        message: "Invalid action. Choose OWNER_CONFIRMED, ORIGINAL_INVALID, or DISMISSED.",
      });
    }

    if (remarks.length < 3 || remarks.length > 500) {
      return res.status(400).json({
        success: false,
        message: "Please provide a short remark (3–500 characters) explaining your decision.",
      });
    }

    client = await rawPool.connect();
    await client.query("BEGIN");

    const alertRes = await client.query(
      `SELECT * FROM duplicate_claim_alerts WHERE alert_id = $1 FOR UPDATE`,
      [alertId]
    );
    if (!alertRes.rows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Duplicate claim alert not found." });
    }

    const alert = alertRes.rows[0];
    if (alert.status !== "UNRESOLVED") {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        message: `This alert was already marked as "${alert.resolution_label || alert.status}".`,
      });
    }

    let releasedParcelId = null;
    if (actionKey === "ORIGINAL_INVALID") {
      // Reject Seller A's registration and release the transaction number so the rightful Seller can register it
      const targetParcelId = alert.original_parcel_id;
      if (targetParcelId) {
        const upd = await client.query(
          `UPDATE parcels
              SET status = 'REJECTED',
                  verification_status = 'REJECTED',
                  released_transaction_at = CURRENT_TIMESTAMP,
                  updated_at = CURRENT_TIMESTAMP
            WHERE parcel_id = $1
              AND released_transaction_at IS NULL
          RETURNING parcel_id`,
          [targetParcelId]
        );
        releasedParcelId = upd.rows[0]?.parcel_id || null;
      } else {
        const upd = await client.query(
          `UPDATE parcels
              SET status = 'REJECTED',
                  verification_status = 'REJECTED',
                  released_transaction_at = CURRENT_TIMESTAMP,
                  updated_at = CURRENT_TIMESTAMP
            WHERE UPPER(BTRIM(transaction_number)) = $1
              AND seller_id = $2
              AND released_transaction_at IS NULL
          RETURNING parcel_id`,
          [String(alert.transaction_number || "").toUpperCase(), alert.original_seller_id]
        );
        releasedParcelId = upd.rows[0]?.parcel_id || null;
      }
    }

    const coordId = Number(req.user.user_id);
    const coordName = String(req.user.name || "Coordinator").trim().slice(0, 100);
    const readBy = Array.isArray(alert.read_by_coordinators)
      ? Array.from(new Set([...alert.read_by_coordinators.map(Number), coordId]))
      : [coordId];

    const updatedAlertRes = await client.query(
      `UPDATE duplicate_claim_alerts
          SET status = $1,
              resolution_label = $2,
              resolution_remarks = $3,
              resolved_by = $4,
              resolved_by_name = $5,
              resolved_at = CURRENT_TIMESTAMP,
              read_by_coordinators = $6::jsonb,
              updated_at = CURRENT_TIMESTAMP
        WHERE alert_id = $7
      RETURNING *`,
      [
        resolution.status,
        resolution.label,
        remarks,
        coordId,
        coordName,
        JSON.stringify(readBy),
        alertId,
      ]
    );

    await client.query("COMMIT");

    return res.json({
      success: true,
      message: `${resolution.label}.`,
      transactionReleased: actionKey === "ORIGINAL_INVALID",
      releasedParcelId,
      alert: formatDuplicateClaimAlertRow(updatedAlertRes.rows[0], coordId),
    });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("resolveDuplicateClaimAlert error:", error);
    return res.status(500).json({ success: false, message: "Failed to update duplicate claim alert." });
  } finally {
    if (client) client.release();
  }
}

// ── Persistent per-user notification read state (survives device/browser storage eviction) ──
let readsSchemaEnsured = false;
async function ensureNotificationReadsSchema() {
  if (readsSchemaEnsured) return;
  await rawPool.query(
    `CREATE TABLE IF NOT EXISTS notification_reads (
       user_id INTEGER NOT NULL,
       notif_id VARCHAR(200) NOT NULL,
       read_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
       PRIMARY KEY (user_id, notif_id)
     )`
  );
  readsSchemaEnsured = true;
}

// GET /api/notifications/reads — returns this user's read notification IDs
async function listNotificationReads(req, res) {
  try {
    await ensureNotificationReadsSchema();
    const userId = Number(req.user.user_id);
    const result = await rawPool.query(
      `SELECT notif_id FROM notification_reads
        WHERE user_id = $1
        ORDER BY read_at DESC
        LIMIT 5000`,
      [userId]
    );
    return res.json({ success: true, ids: result.rows.map((r) => r.notif_id) });
  } catch (error) {
    console.error("listNotificationReads error:", error);
    return res.status(500).json({ success: false, message: "Failed to load notification read state." });
  }
}

// POST /api/notifications/reads { ids: string[] } — persists read state (never deletes notifications)
async function markNotificationsRead(req, res) {
  try {
    await ensureNotificationReadsSchema();
    const userId = Number(req.user.user_id);
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = [
      ...new Set(
        rawIds
          .map((v) => String(v ?? "").trim())
          .filter((v) => v && v.length <= 200)
      ),
    ].slice(0, 500);

    if (ids.length === 0) {
      return res.json({ success: true, count: 0 });
    }

    await rawPool.query(
      `INSERT INTO notification_reads (user_id, notif_id)
       SELECT $1, UNNEST($2::text[])
       ON CONFLICT (user_id, notif_id) DO NOTHING`,
      [userId, ids]
    );
    return res.json({ success: true, count: ids.length });
  } catch (error) {
    console.error("markNotificationsRead error:", error);
    return res.status(500).json({ success: false, message: "Failed to save notification read state." });
  }
}

module.exports = {
  DEFAULT_PREFERENCES,
  listNotificationReads,
  markNotificationsRead,
  getPreferences,
  updatePreferences,
  getVapidPublicKey,
  getPushStatus,
  subscribePush,
  unsubscribePush,
  listAnnouncements,
  createAnnouncement,
  listDuplicateClaimAlerts,
  getDuplicateClaimAlertDetail,
  markDuplicateClaimAlertRead,
  resolveDuplicateClaimAlert,
};

