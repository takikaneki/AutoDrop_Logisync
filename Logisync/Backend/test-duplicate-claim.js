require("dotenv").config();
const assert = require("assert");
const { pool, rawPool, ensureSchema } = require("./src/config/database");
const {
  createParcel,
  checkSellerTransactionNumber,
} = require("./src/controllers/parcelController");
const {
  listDuplicateClaimAlerts,
  getDuplicateClaimAlertDetail,
  markDuplicateClaimAlertRead,
  resolveDuplicateClaimAlert,
} = require("./src/controllers/notificationController");
const { recordDuplicateClaimAlert } = require("./src/utils/duplicateClaimAlerts");
const { setPushClientForTesting } = require("./src/utils/webPush");

function makeMockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

function makeTxn(seedDigits, suffixLetter) {
  const digits = String(seedDigits).replace(/\D/g, "").padStart(10, "0").slice(-10);
  return `PH${digits}${suffixLetter}`;
}

function parcelPayload(txn) {
  return {
    transaction_number: txn,
    receiver_name: "Test Receiver",
    receiver_contact: "09171234567",
    receiver_street: "123 Rizal St",
    receiver_barangay: "San Agustin",
    receiver_city: "Trece Martires City",
    receiver_province: "Cavite",
    receiver_address: "123 Rizal St, Brgy. San Agustin, Trece Martires City, Cavite",
    contents: "Cotton T-Shirt",
    content_category: "Clothing and Accessories",
    discrete_item: false,
    is_cod: false,
    payment_method: "NON_COD",
  };
}

async function runTests() {
  await ensureSchema();

  // Prevent test runs from firing real Web Push popups to live Coordinator devices
  setPushClientForTesting({
    setVapidDetails: () => {},
    sendNotification: async () => ({ statusCode: 201 }),
  });

  const stamp = Date.now().toString().slice(-8);
  const createdUserIds = [];
  const createdParcelTxns = [];
  const createdEndpoints = [];

  try {
    // Seed 2 isolated Sellers and 1 isolated Coordinator
    const sellerAEmail = `dup_seller_a_${stamp}@test.local`;
    const sellerBEmail = `dup_seller_b_${stamp}@test.local`;
    const coordEmail = `dup_coord_${stamp}@test.local`;

    const [sARes, sBRes, cRes] = await Promise.all([
      rawPool.query(
        `INSERT INTO users (name, shop_name, email, password_hash, role, verification_status, is_deleted)
         VALUES ($1, $2, $3, 'test_hash', 'seller', 'APPROVED', FALSE)
         RETURNING user_id, name, shop_name, email, role`,
        [`Seller Alpha ${stamp}`, `Alpha Secret Shop ${stamp}`, sellerAEmail]
      ),
      rawPool.query(
        `INSERT INTO users (name, shop_name, email, password_hash, role, verification_status, is_deleted)
         VALUES ($1, $2, $3, 'test_hash', 'seller', 'APPROVED', FALSE)
         RETURNING user_id, name, shop_name, email, role`,
        [`Seller Beta ${stamp}`, `Beta Shop ${stamp}`, sellerBEmail]
      ),
      rawPool.query(
        `INSERT INTO users (name, email, password_hash, role, verification_status, is_deleted)
         VALUES ($1, $2, 'test_hash', 'coordinator', 'APPROVED', FALSE)
         RETURNING user_id, name, email, role`,
        [`Coord Reviewer ${stamp}`, coordEmail]
      ),
    ]);

    const sellerA = sARes.rows[0];
    const sellerB = sBRes.rows[0];
    const coordinator = cRes.rows[0];
    createdUserIds.push(sellerA.user_id, sellerB.user_id, coordinator.user_id);

    const txn1 = makeTxn(`${stamp}11`, "A");
    const txnRace = makeTxn(`${stamp}22`, "B");
    const txnPush = makeTxn(`${stamp}33`, "C");
    const txnDismiss = makeTxn(`${stamp}44`, "D");
    createdParcelTxns.push(txn1, txnRace, txnPush, txnDismiss);

    // -----------------------------------------------------------------------
    // TEST 1: Format validation runs BEFORE duplicate check
    // -----------------------------------------------------------------------
    {
      const res = makeMockRes();
      await checkSellerTransactionNumber(
        { user: sellerB, body: { transaction_number: "INVALID-123" } },
        res
      );
      assert.strictEqual(res.statusCode, 400, "Invalid format must return 400");
      assert.strictEqual(res.body?.code, "INVALID_TRANSACTION_NUMBER");
      console.log("PASS [1/6]: Transaction number format validated before duplicate check.");
    }

    // -----------------------------------------------------------------------
    // TEST 2: Different-seller duplicate + grouping + zero leakage + zero audit_logs
    // -----------------------------------------------------------------------
    let parcelA1Id = null;
    let alert1Id = null;
    {
      // Seller A registers txn1
      const createA = makeMockRes();
      await createParcel({ user: sellerA, body: parcelPayload(txn1) }, createA);
      assert.strictEqual(createA.statusCode, 201, `Seller A create failed: ${JSON.stringify(createA.body)}`);
      parcelA1Id = createA.body.parcel.parcel_id;

      // Seller B checks/scans txn1
      const checkB = makeMockRes();
      await checkSellerTransactionNumber({ user: sellerB, body: { transaction_number: txn1 } }, checkB);
      assert.strictEqual(checkB.statusCode, 409, "Seller B duplicate check must return 409");
      assert.strictEqual(checkB.body?.code, "DUPLICATE_OTHER_SELLER");
      assert.strictEqual(
        checkB.body?.message,
        "This transaction number is already registered. Please contact the Coordinator if you believe this is an error."
      );
      const rawJson = JSON.stringify(checkB.body);
      assert(!rawJson.includes(sellerA.name), "Response must NOT leak Seller A name");
      assert(!rawJson.includes(sellerA.shop_name), "Response must NOT leak Seller A shop name");
      assert(!rawJson.includes(parcelA1Id), "Response must NOT leak original parcel ID");

      // Seller B also attempts direct POST /parcels submit for txn1 -> must group into SAME alert
      const submitB = makeMockRes();
      await createParcel({ user: sellerB, body: parcelPayload(txn1) }, submitB);
      assert.strictEqual(submitB.statusCode, 409, "Seller B duplicate create must return 409");
      assert.strictEqual(submitB.body?.code, "DUPLICATE_OTHER_SELLER");
      assert.strictEqual(
        submitB.body?.message,
        "This transaction number is already registered. Please contact the Coordinator if you believe this is an error."
      );

      // Verify only 1 parcel row exists and Seller A's parcel is untouched
      const parcelRows = await rawPool.query(
        `SELECT parcel_id, seller_id, status FROM parcels WHERE UPPER(transaction_number) = $1`,
        [txn1]
      );
      assert.strictEqual(parcelRows.rows.length, 1, "Duplicate attempt must NOT create a second parcel");
      assert.strictEqual(Number(parcelRows.rows[0].seller_id), Number(sellerA.user_id));

      // Verify persistent alert grouped into 1 record with attempt_count = 2
      const alertRows = await rawPool.query(
        `SELECT * FROM duplicate_claim_alerts WHERE UPPER(transaction_number) = $1`,
        [txn1]
      );
      assert.strictEqual(alertRows.rows.length, 1, "Repeated scans by same seller must group into 1 alert");
      const alert = alertRows.rows[0];
      alert1Id = alert.alert_id;
      assert.strictEqual(alert.notification_type, "DUPLICATE_CLAIM_WARNING");
      assert.strictEqual(alert.severity, "HIGH");
      assert.strictEqual(alert.status, "UNRESOLVED");
      assert.strictEqual(Number(alert.attempt_count), 2, "Attempt count must increment to 2");
      assert.strictEqual(Number(alert.original_seller_id), Number(sellerA.user_id));
      assert.strictEqual(Number(alert.scanning_seller_id), Number(sellerB.user_id));
      assert(alert.body.includes(txn1), "Alert body must include transaction number");
      assert(alert.body.includes(sellerB.shop_name), "Alert body must include scanning seller shop");
      assert(alert.body.includes(sellerA.shop_name), "Alert body must include original seller shop");

      // Verify ZERO audit_logs entries were written for the duplicate claim!
      const auditRows = await rawPool.query(
        `SELECT * FROM audit_logs
          WHERE detail ILIKE $1 OR action ILIKE '%duplicate%' OR category ILIKE '%duplicate%'`,
        [`%${txn1}%`]
      );
      const dupAudits = auditRows.rows.filter(
        (r) =>
          String(r.detail || "").includes(txn1) &&
          (String(r.action || "").toLowerCase().includes("duplicate") ||
            String(r.category || "").toLowerCase().includes("duplicate") ||
            Number(r.actor_id) === Number(sellerB.user_id))
      );
      assert.strictEqual(dupAudits.length, 0, "MUST NOT write Activity Record / audit_logs for duplicate claim");

      console.log("PASS [2/6]: Different-seller duplicate rejected safely, grouped alert persisted, zero leakage, zero Activity Record.");
    }

    // -----------------------------------------------------------------------
    // TEST 3: Same-seller re-scan (no Coordinator alert, returns link)
    // -----------------------------------------------------------------------
    {
      const checkA = makeMockRes();
      await checkSellerTransactionNumber({ user: sellerA, body: { transaction_number: txn1 } }, checkA);
      assert.strictEqual(checkA.statusCode, 409);
      assert.strictEqual(checkA.body?.code, "DUPLICATE_OWN_PARCEL");
      assert.strictEqual(checkA.body?.message, "You already registered this parcel.");
      assert.strictEqual(checkA.body?.parcelId, parcelA1Id);
      assert.strictEqual(checkA.body?.link, `/seller/parcels/${encodeURIComponent(parcelA1Id)}`);

      const submitA = makeMockRes();
      await createParcel({ user: sellerA, body: parcelPayload(txn1) }, submitA);
      assert.strictEqual(submitA.statusCode, 409);
      assert.strictEqual(submitA.body?.code, "DUPLICATE_OWN_PARCEL");
      assert.strictEqual(submitA.body?.link, `/seller/parcels/${encodeURIComponent(parcelA1Id)}`);

      // Verify NO alert was created with scanning_seller_id = sellerA
      const selfAlerts = await rawPool.query(
        `SELECT * FROM duplicate_claim_alerts WHERE UPPER(transaction_number) = $1 AND scanning_seller_id = $2`,
        [txn1, sellerA.user_id]
      );
      assert.strictEqual(selfAlerts.rows.length, 0, "Same-seller re-scan must NOT alert Coordinator");
      console.log("PASS [3/6]: Same-seller re-scan returns own parcel link and does NOT alert Coordinator.");
    }

    // -----------------------------------------------------------------------
    // TEST 4: Web Push failure fallback & 404/410 subscription cleanup
    // -----------------------------------------------------------------------
    {
      const createP = makeMockRes();
      await createParcel({ user: sellerA, body: parcelPayload(txnPush) }, createP);
      assert.strictEqual(createP.statusCode, 201);
      const parcelPush = createP.body.parcel;

      const ep500 = `https://push.test.local/fail-500-${stamp}`;
      const ep410 = `https://push.test.local/gone-410-${stamp}`;
      createdEndpoints.push(ep500, ep410);

      await rawPool.query(
        `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, is_active)
         VALUES ($1, $2, 'p256dh_test_1', 'auth_test_1', TRUE),
                ($1, $3, 'p256dh_test_2', 'auth_test_2', TRUE)`,
        [coordinator.user_id, ep500, ep410]
      );

      const mockPushClient = {
        async sendNotification(sub) {
          if (sub.endpoint === ep410) {
            const err = new Error("Subscription expired");
            err.statusCode = 410;
            throw err;
          }
          if (sub.endpoint === ep500) {
            const err = new Error("Push gateway temporary 500");
            err.statusCode = 500;
            throw err;
          }
          return { statusCode: 201 };
        },
      };

      const result = await recordDuplicateClaimAlert({
        transactionNumber: txnPush,
        originalParcel: { ...parcelPush, seller_id: sellerA.user_id },
        scanningSellerId: sellerB.user_id,
        pushClient: mockPushClient,
        skipVapidInit: true,
      });

      assert(result.alert?.alert_id, "In-app alert must STILL be persisted when Web Push fails");
      assert(result.pushSummary.failed >= 1, "500 failure must be counted");
      assert(result.pushSummary.removed >= 1, "410 gone subscription must be removed");

      const sub410Check = await rawPool.query(
        `SELECT * FROM push_subscriptions WHERE endpoint = $1`,
        [ep410]
      );
      assert.strictEqual(sub410Check.rows.length, 0, "410 subscription must be deleted from push_subscriptions");

      const sub500Check = await rawPool.query(
        `SELECT * FROM push_subscriptions WHERE endpoint = $1`,
        [ep500]
      );
      assert.strictEqual(sub500Check.rows.length, 1, "500 transient failure must retain subscription for retry");

      const pushLogs = await rawPool.query(
        `SELECT status, error_message FROM duplicate_claim_push_logs WHERE alert_id = $1`,
        [result.alert.alert_id]
      );
      const statuses = pushLogs.rows.map((r) => r.status);
      assert(statuses.includes("FAILED"), "Push error must be logged as FAILED");
      assert(statuses.includes("EXPIRED_REMOVED"), "410 removal must be logged as EXPIRED_REMOVED");

      console.log("PASS [4/6]: Web Push failure fallback preserves in-app alert, logs error, and removes 410 subscription.");
    }

    // -----------------------------------------------------------------------
    // TEST 5: Concurrent race condition (DB unique index protection)
    // -----------------------------------------------------------------------
    {
      const resA = makeMockRes();
      const resB = makeMockRes();

      await Promise.all([
        createParcel({ user: sellerA, body: parcelPayload(txnRace) }, resA),
        createParcel({ user: sellerB, body: parcelPayload(txnRace) }, resB),
      ]);

      const codes = [resA.statusCode, resB.statusCode].sort();
      assert.deepStrictEqual(
        codes,
        [201, 409],
        `Concurrent race must yield exactly one 201 and one 409, got ${JSON.stringify(codes)}`
      );

      const loser = resA.statusCode === 409 ? resA : resB;
      assert.strictEqual(loser.body?.code, "DUPLICATE_OTHER_SELLER");
      assert.strictEqual(
        loser.body?.message,
        "This transaction number is already registered. Please contact the Coordinator if you believe this is an error."
      );

      const raceParcels = await rawPool.query(
        `SELECT parcel_id FROM parcels WHERE UPPER(transaction_number) = $1 AND released_transaction_at IS NULL`,
        [txnRace]
      );
      assert.strictEqual(raceParcels.rows.length, 1, "Exactly one active parcel must exist after concurrent submissions");

      const raceAlerts = await rawPool.query(
        `SELECT alert_id FROM duplicate_claim_alerts WHERE UPPER(transaction_number) = $1`,
        [txnRace]
      );
      assert.strictEqual(raceAlerts.rows.length, 1, "Race loser must create 1 duplicate claim alert");

      console.log("PASS [5/6]: Concurrent submissions protected by unique index (1 created, 1 rejected + alerted).");
    }

    // -----------------------------------------------------------------------
    // TEST 6: Coordinator review UI endpoints, read persistence, actions & txn release
    // -----------------------------------------------------------------------
    {
      // List & detail & mark-read
      const listRes = makeMockRes();
      await listDuplicateClaimAlerts({ user: coordinator, query: {} }, listRes);
      assert.strictEqual(listRes.statusCode, 200);
      assert(listRes.body.alerts.some((a) => Number(a.alertId) === Number(alert1Id)), "Alert must appear in Coordinator list");

      const readRes = makeMockRes();
      await markDuplicateClaimAlertRead({ user: coordinator, params: { alertId: String(alert1Id) } }, readRes);
      assert.strictEqual(readRes.statusCode, 200);

      const detailRes = makeMockRes();
      await getDuplicateClaimAlertDetail({ user: coordinator, params: { alertId: String(alert1Id) } }, detailRes);
      assert.strictEqual(detailRes.statusCode, 200);
      assert.strictEqual(detailRes.body.alert.read, true, "Read state must persist");
      assert.strictEqual(detailRes.body.originalRegistration.shopName, sellerA.shop_name);
      assert.strictEqual(detailRes.body.duplicateAttempt.shopName, sellerB.shop_name);

      // Remark required validation
      const noRemarkRes = makeMockRes();
      await resolveDuplicateClaimAlert(
        { user: coordinator, params: { alertId: String(alert1Id) }, body: { action: "OWNER_CONFIRMED", remarks: "  " } },
        noRemarkRes
      );
      assert.strictEqual(noRemarkRes.statusCode, 400, "Empty remark must be rejected");

      // Action 1: DISMISSED on a separate alert (must NOT delete alert row)
      const createD = makeMockRes();
      await createParcel({ user: sellerA, body: parcelPayload(txnDismiss) }, createD);
      assert.strictEqual(createD.statusCode, 201);
      const checkD = makeMockRes();
      await checkSellerTransactionNumber({ user: sellerB, body: { transaction_number: txnDismiss } }, checkD);
      assert.strictEqual(checkD.statusCode, 409);
      const dAlertRow = (
        await rawPool.query(`SELECT alert_id FROM duplicate_claim_alerts WHERE UPPER(transaction_number) = $1`, [txnDismiss])
      ).rows[0];

      const dismissRes = makeMockRes();
      await resolveDuplicateClaimAlert(
        {
          user: coordinator,
          params: { alertId: String(dAlertRow.alert_id) },
          body: { action: "DISMISSED", remarks: "Seller B scanned adjacent waybill by mistake" },
        },
        dismissRes
      );
      assert.strictEqual(dismissRes.statusCode, 200);
      assert.strictEqual(dismissRes.body.alert.status, "DISMISSED");
      assert.strictEqual(dismissRes.body.alert.resolvedByName, coordinator.name);

      const dStillExists = await rawPool.query(
        `SELECT status, resolution_remarks FROM duplicate_claim_alerts WHERE alert_id = $1`,
        [dAlertRow.alert_id]
      );
      assert.strictEqual(dStillExists.rows.length, 1, "Dismissed alert must NOT be deleted");
      assert.strictEqual(dStillExists.rows[0].status, "DISMISSED");

      // Action 2: ORIGINAL_INVALID on alert1 -> rejects Seller A's parcel & releases txn1 so Seller B can register it!
      const invalidRes = makeMockRes();
      await resolveDuplicateClaimAlert(
        {
          user: coordinator,
          params: { alertId: String(alert1Id) },
          body: { action: "ORIGINAL_INVALID", remarks: "Seller A uploaded wrong label; releasing to Seller B" },
        },
        invalidRes
      );
      assert.strictEqual(invalidRes.statusCode, 200);
      assert.strictEqual(invalidRes.body.alert.status, "RESOLVED_ORIGINAL_INVALID");
      assert.strictEqual(invalidRes.body.alert.resolvedByName, coordinator.name);

      const origParcelAfter = (
        await rawPool.query(`SELECT status, released_transaction_at FROM parcels WHERE parcel_id = $1`, [parcelA1Id])
      ).rows[0];
      assert.strictEqual(origParcelAfter.status, "REJECTED");
      assert(origParcelAfter.released_transaction_at, "released_transaction_at must be set on ORIGINAL_INVALID");

      // Now Seller B can register the released transaction number!
      const sellerBClaim = makeMockRes();
      await createParcel({ user: sellerB, body: parcelPayload(txn1) }, sellerBClaim);
      assert.strictEqual(
        sellerBClaim.statusCode,
        201,
        `Rightful Seller B must be able to register released txn1, got ${sellerBClaim.statusCode}: ${JSON.stringify(sellerBClaim.body)}`
      );

      // Confirm ZERO audit_logs were written by Coordinator review actions!
      const coordAudit = await rawPool.query(
        `SELECT * FROM audit_logs WHERE actor_id = $1`,
        [coordinator.user_id]
      );
      assert.strictEqual(coordAudit.rows.length, 0, "Coordinator duplicate-claim review actions must NOT create Activity Records");

      console.log("PASS [6/6]: Coordinator review actions, read persistence, transaction release, and zero Activity Record verified.");
    }

    console.log("\nALL 6 DUPLICATE TRANSACTION NUMBER ALERT TEST SUITES PASSED!");
  } finally {
    setPushClientForTesting(null);
    // Clean up all temporary test data
    try {
      if (createdParcelTxns.length) {
        await rawPool.query(
          `DELETE FROM duplicate_claim_alerts WHERE UPPER(transaction_number) = ANY($1::text[])`,
          [createdParcelTxns]
        );
        await rawPool.query(
          `DELETE FROM parcels WHERE UPPER(transaction_number) = ANY($1::text[])`,
          [createdParcelTxns]
        );
      }
      if (createdEndpoints.length) {
        await rawPool.query(
          `DELETE FROM push_subscriptions WHERE endpoint = ANY($1::text[])`,
          [createdEndpoints]
        );
      }
      if (createdUserIds.length) {
        await rawPool.query(
          `DELETE FROM seller_customers WHERE seller_id = ANY($1::int[])`,
          [createdUserIds]
        );
        await rawPool.query(
          `DELETE FROM audit_logs WHERE actor_id = ANY($1::int[])`,
          [createdUserIds]
        );
        await rawPool.query(
          `DELETE FROM users WHERE user_id = ANY($1::int[])`,
          [createdUserIds]
        );
      }
    } catch (cleanupErr) {
      console.error("Test cleanup warning:", cleanupErr?.message || cleanupErr);
    }
    await rawPool.end().catch(() => {});
  }
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
