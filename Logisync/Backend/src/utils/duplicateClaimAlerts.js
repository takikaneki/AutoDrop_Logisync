const crypto = require("crypto");
const { pool, rawPool, ensureSchema } = require("../config/database");
const { sendDuplicateClaimPush } = require("./webPush");

const PUSH_COOLDOWN_MS = 10 * 60 * 1000; // Re-push grouped repeated scans at most once per 10 min

let duplicateSchemaReady = false;
async function ensureDuplicateClaimSchema() {
  if (duplicateSchemaReady) return;
  await ensureSchema();
  duplicateSchemaReady = true;
}

function sellerDisplayLabel(userRow, fallbackId) {
  const shop = String(userRow?.shop_name || "").trim();
  const name = String(userRow?.name || "").trim();
  if (shop && name && shop.toLowerCase() !== name.toLowerCase()) {
    return `${shop} (${name})`;
  }
  return shop || name || `Seller #${fallbackId}`;
}

function lockKeyForPair(txn, scanningSellerId) {
  const hex = crypto
    .createHash("sha256")
    .update(`dup_claim:${String(txn || "").toUpperCase()}:${Number(scanningSellerId || 0)}`)
    .digest("hex")
    .slice(0, 15);
  return BigInt(`0x${hex}`);
}

/**
 * Persists or groups a high-priority DUPLICATE_CLAIM_WARNING notification for all Coordinators
 * and dispatches Web Push (with graceful fallback on push errors).
 * Intentionally does NOT create any Activity Log / audit_logs entry.
 */
async function recordDuplicateClaimAlert({
  transactionNumber,
  originalParcel,
  scanningSellerId,
  pushClient = null,
  skipVapidInit = false,
}) {
  await ensureDuplicateClaimSchema();

  const txn = String(transactionNumber || "").trim().toUpperCase();
  const originalSellerId = Number(originalParcel?.seller_id);
  const scannerId = Number(scanningSellerId);
  const originalParcelId = originalParcel?.parcel_id || null;

  const [sellerRows] = await pool.query(
    `SELECT user_id, name, shop_name FROM users WHERE user_id IN (?, ?)`,
    [originalSellerId, scannerId]
  );
  const sellerMap = new Map((sellerRows || []).map((r) => [Number(r.user_id), r]));
  const sellerALabel = sellerDisplayLabel(sellerMap.get(originalSellerId), originalSellerId);
  const sellerBLabel = sellerDisplayLabel(sellerMap.get(scannerId), scannerId);

  const title = "Possible duplicate claim detected";
  const body = `Transaction number ${txn} was scanned by ${sellerBLabel} but is already registered to ${sellerALabel}. Review required.`;
  const nowIso = new Date().toISOString();

  const client = await rawPool.connect();
  let alertRow = null;
  let shouldPush = false;
  let grouped = false;

  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1::bigint)", [
      lockKeyForPair(txn, scannerId).toString(),
    ]);

    const existingRes = await client.query(
      `SELECT *
         FROM duplicate_claim_alerts
        WHERE UPPER(transaction_number) = $1
          AND scanning_seller_id = $2
          AND status = 'UNRESOLVED'
        ORDER BY alert_id DESC
        LIMIT 1
        FOR UPDATE`,
      [txn, scannerId]
    );

    if (existingRes.rows.length > 0) {
      grouped = true;
      const existing = existingRes.rows[0];
      const prevTs = Array.isArray(existing.attempt_timestamps) ? existing.attempt_timestamps : [];
      const nextTs = [...prevTs, nowIso].slice(-25);
      const nextCount = Number(existing.attempt_count || 1) + 1;

      const updated = await client.query(
        `UPDATE duplicate_claim_alerts
            SET attempt_count = $1,
                last_attempt_at = CURRENT_TIMESTAMP,
                attempt_timestamps = $2::jsonb,
                original_parcel_id = COALESCE($3, original_parcel_id),
                body = $4,
                updated_at = CURRENT_TIMESTAMP
          WHERE alert_id = $5
        RETURNING *`,
        [nextCount, JSON.stringify(nextTs), originalParcelId, body, existing.alert_id]
      );
      alertRow = updated.rows[0];

      // Rate-limit Web Push notifications for repeated scans of the same pair
      const lastPushMs = existing.last_push_sent_at ? new Date(existing.last_push_sent_at).getTime() : 0;
      shouldPush = !lastPushMs || Date.now() - lastPushMs >= PUSH_COOLDOWN_MS;
    } else {
      const inserted = await client.query(
        `INSERT INTO duplicate_claim_alerts
           (notification_type, severity, transaction_number, original_parcel_id,
            original_seller_id, scanning_seller_id, attempt_count,
            first_attempt_at, last_attempt_at, attempt_timestamps,
            title, body, status)
         VALUES
           ('DUPLICATE_CLAIM_WARNING', 'HIGH', $1, $2,
            $3, $4, 1,
            CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, $5::jsonb,
            $6, $7, 'UNRESOLVED')
         RETURNING *`,
        [txn, originalParcelId, originalSellerId, scannerId, JSON.stringify([nowIso]), title, body]
      );
      alertRow = inserted.rows[0];
      shouldPush = true;
    }

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  let pushSummary = { configured: true, attempted: 0, sent: 0, skipped: 0, removed: 0, failed: 0 };
  if (shouldPush && alertRow) {
    try {
      pushSummary = await sendDuplicateClaimPush(alertRow, { pushClient, skipVapidInit });
    } catch (pushErr) {
      console.error("recordDuplicateClaimAlert push fallback caught error:", pushErr?.message || pushErr);
      pushSummary.failed += 1;
    }
  }

  return { alert: alertRow, grouped, pushSummary };
}

module.exports = {
  ensureDuplicateClaimSchema,
  recordDuplicateClaimAlert,
  sellerDisplayLabel,
};
