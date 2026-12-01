require("dotenv").config();
const assert = require("assert");
const { rawPool, ensureSchema } = require("./src/config/database");
const {
  createParcel,
  listParcels,
  coordinatorArchiveParcel,
  coordinatorRestoreParcel,
  getCoordinatorParcel,
} = require("./src/controllers/parcelController");

function makeMockRes() {
  return {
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
}

function makeTxn(seedDigits, suffixLetter) {
  const digits = String(seedDigits).replace(/\D/g, "").padStart(10, "0").slice(-10);
  return `PH${digits}${suffixLetter}`;
}

async function runTests() {
  await ensureSchema();

  const stamp = Date.now().toString().slice(-8);
  const createdUserIds = [];
  const createdTxns = [];

  try {
    const [sellerRes, coordRes] = await Promise.all([
      rawPool.query(
        `INSERT INTO users (name, shop_name, shop_categories, email, password_hash, role, verification_status, is_deleted)
         VALUES ($1, $2, '["Clothes"]'::jsonb, $3, 'test_hash', 'seller', 'APPROVED', FALSE)
         RETURNING user_id, name, shop_name, email, role`,
        [`Archive Seller ${stamp}`, `Archive Shop ${stamp}`, `arch_seller_${stamp}@test.local`]
      ),
      rawPool.query(
        `INSERT INTO users (name, email, password_hash, role, verification_status, is_deleted)
         VALUES ($1, $2, 'test_hash', 'coordinator', 'APPROVED', FALSE)
         RETURNING user_id, name, email, role`,
        [`Archive Coord ${stamp}`, `arch_coord_${stamp}@test.local`]
      ),
    ]);
    const seller = sellerRes.rows[0];
    const coordinator = coordRes.rows[0];
    createdUserIds.push(seller.user_id, coordinator.user_id);

    const txn = makeTxn(`${stamp}55`, "A");
    createdTxns.push(txn);

    // Create parcel
    const createRes = makeMockRes();
    await createParcel(
      {
        user: seller,
        body: {
          transaction_number: txn,
          receiver_name: "Ana Reyes",
          receiver_contact: "09171234567",
          receiver_street: "45 Rizal Ave",
          receiver_barangay: "San Agustin",
          receiver_city: "Trece Martires City",
          receiver_province: "Cavite",
          receiver_address: "45 Rizal Ave, Brgy. San Agustin, Trece Martires City, Cavite",
          contents: "Denim Jacket",
          content_category: "Clothes",
          discrete_item: false,
          is_cod: false,
          payment_method: "NON_COD",
        },
      },
      createRes
    );
    assert.strictEqual(createRes.statusCode, 201);
    const parcelId = createRes.body.parcel.parcel_id;

    // TEST 1: Pending, unverified, rejected, and ongoing parcels CANNOT be archived
    for (const blockedStatus of ["WAITING_FOR_VIDEO", "VIDEO_SUBMITTED", "REJECTED", "VERIFIED", "OUT_FOR_DELIVERY", "RETURN_TO_HUB"]) {
      await rawPool.query("UPDATE parcels SET status = $1, verification_status = $2 WHERE parcel_id = $3", [
        blockedStatus,
        blockedStatus === "REJECTED" ? "REJECTED" : blockedStatus === "VERIFIED" || blockedStatus === "OUT_FOR_DELIVERY" ? "VERIFIED" : "PENDING",
        parcelId,
      ]);
      const archBlocked = makeMockRes();
      await coordinatorArchiveParcel({ user: coordinator, params: { parcelId } }, archBlocked);
      assert.strictEqual(archBlocked.statusCode, 409, `Status ${blockedStatus} must NOT be archivable`);
      assert.strictEqual(archBlocked.body?.code, "PARCEL_NOT_ARCHIVABLE");
    }
    console.log("PASS [1/4]: Pending, unverified, rejected, and ongoing parcels blocked from archiving.");

    // TEST 2: Completed (DELIVERED) parcel CAN be archived by Coordinator (non-destructive, records who & when)
    await rawPool.query(
      "UPDATE parcels SET status = 'DELIVERED', verification_status = 'VERIFIED', delivery_status = 'DELIVERED', delivered_at = NOW() WHERE parcel_id = $1",
      [parcelId]
    );
    const archOk = makeMockRes();
    await coordinatorArchiveParcel({ user: coordinator, params: { parcelId } }, archOk);
    assert.strictEqual(archOk.statusCode, 200, `Archive delivered parcel failed: ${JSON.stringify(archOk.body)}`);
    assert.strictEqual(archOk.body.parcel.is_archived, true);
    assert.strictEqual(archOk.body.parcel.archived_by_name, coordinator.name);
    assert(archOk.body.parcel.archived_at, "archived_at timestamp must be recorded");

    // Verify intact parcel details accessible to Coordinator
    const coordDetail = makeMockRes();
    await getCoordinatorParcel({ user: coordinator, params: { parcelId } }, coordDetail);
    assert.strictEqual(coordDetail.statusCode, 200);
    assert.strictEqual(coordDetail.body.parcel.contents, "Denim Jacket", "Parcel details must remain intact");
    assert.strictEqual(Boolean(coordDetail.body.parcel.is_archived), true);
    console.log("PASS [2/4]: Completed parcel archived cleanly with actor/timestamp and intact records.");

    // TEST 3: Excluded from active monitoring, searchable in Coordinator archive, forbidden to non-Coordinator
    const activeList = makeMockRes();
    await listParcels({ user: coordinator, query: {} }, activeList);
    assert(!activeList.body.parcels.some((p) => p.parcel_id === parcelId), "Archived parcel must be excluded from active monitoring");

    const archiveList = makeMockRes();
    await listParcels({ user: coordinator, query: { archived: "only" } }, archiveList);
    assert(archiveList.body.parcels.some((p) => p.parcel_id === parcelId), "Archived parcel must appear in Coordinator archive view");

    const sellerArchiveAttempt = makeMockRes();
    await listParcels({ user: seller, query: { archived: "only" } }, sellerArchiveAttempt);
    assert.strictEqual(sellerArchiveAttempt.statusCode, 403, "Non-Coordinator must be blocked from accessing archived records");
    console.log("PASS [3/4]: Excluded from active monitoring, available to Coordinator archive, blocked for non-Coordinators.");

    // TEST 4: Restore by Coordinator with audit & parcel_history trail
    const restoreRes = makeMockRes();
    await coordinatorRestoreParcel({ user: coordinator, params: { parcelId } }, restoreRes);
    assert.strictEqual(restoreRes.statusCode, 200);
    assert.strictEqual(restoreRes.body.parcel.is_archived, false);

    const histRows = (
      await rawPool.query(
        "SELECT reason FROM parcel_history WHERE parcel_id = $1 AND reason IN ('Archived', 'Restored from Archive')",
        [parcelId]
      )
    ).rows.map((r) => r.reason);
    assert(histRows.includes("Archived"), "Archive event must be logged in parcel_history");
    assert(histRows.includes("Restored from Archive"), "Restore event must be logged in parcel_history");

    const auditRows = (
      await rawPool.query(
        "SELECT action FROM audit_logs WHERE target = $1 AND action IN ('Archived completed parcel', 'Restored archived parcel')",
        [parcelId]
      )
    ).rows.map((r) => r.action);
    assert(auditRows.includes("Archived completed parcel"), "Archive audit log must be recorded");
    assert(auditRows.includes("Restored archived parcel"), "Restore audit log must be recorded");

    console.log("PASS [4/4]: Restore succeeded with full audit log and parcel_history trail.");
    console.log("\nALL 4 PARCEL ARCHIVE MANAGEMENT TEST SUITES PASSED!");
  } finally {
    try {
      if (createdTxns.length) {
        await rawPool.query("DELETE FROM parcels WHERE UPPER(transaction_number) = ANY($1::text[])", [createdTxns]);
      }
      if (createdUserIds.length) {
        await rawPool.query("DELETE FROM seller_customers WHERE seller_id = ANY($1::int[])", [createdUserIds]);
        await rawPool.query("DELETE FROM audit_logs WHERE actor_id = ANY($1::int[])", [createdUserIds]);
        await rawPool.query("DELETE FROM users WHERE user_id = ANY($1::int[])", [createdUserIds]);
      }
    } catch (e) {
      console.error("Cleanup warning:", e?.message || e);
    }
    await rawPool.end().catch(() => {});
  }
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
