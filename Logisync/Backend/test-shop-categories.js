require("dotenv").config();
const assert = require("assert");
const { rawPool, ensureSchema } = require("./src/config/database");
const {
  createUser,
  updateSellerShopCategories,
} = require("./src/controllers/userController");
const {
  createParcel,
  updateSellerParcel,
  getParcelForRole,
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

function baseParcelBody(txn, overrides = {}) {
  return {
    transaction_number: txn,
    receiver_name: "Juan Dela Cruz",
    receiver_contact: "09171234567",
    receiver_street: "Blk 2 Lot 5, Mabini St",
    receiver_barangay: "San Agustin",
    receiver_city: "Trece Martires City",
    receiver_province: "Cavite",
    receiver_address: "Blk 2 Lot 5, Mabini St, Brgy. San Agustin, Trece Martires City, Cavite",
    contents: "Cotton T-Shirt",
    content_category: "Clothes",
    discrete_item: false,
    is_cod: false,
    payment_method: "NON_COD",
    ...overrides,
  };
}

async function runTests() {
  await ensureSchema();

  const stamp = Date.now().toString().slice(-8);
  const createdUserIds = [];
  const createdTxns = [];

  try {
    // Seed a Coordinator and a Last-Mile Rider for verification & privacy checks
    const [coordRes, riderRes] = await Promise.all([
      rawPool.query(
        `INSERT INTO users (name, email, password_hash, role, verification_status, is_deleted)
         VALUES ($1, $2, 'test_hash', 'coordinator', 'APPROVED', FALSE)
         RETURNING user_id, name, email, role`,
        [`Coord CatTest ${stamp}`, `coord_cat_${stamp}@test.local`]
      ),
      rawPool.query(
        `INSERT INTO users (name, email, password_hash, role, verification_status, rider_type, is_deleted)
         VALUES ($1, $2, 'test_hash', 'rider', 'APPROVED', 'LM', FALSE)
         RETURNING user_id, name, email, role, rider_type`,
        [`Rider CatTest ${stamp}`, `rider_cat_${stamp}@test.local`]
      ),
    ]);
    const coordinator = coordRes.rows[0];
    const rider = riderRes.rows[0];
    createdUserIds.push(coordinator.user_id, rider.user_id);

    // -----------------------------------------------------------------------
    // TEST 1: Server-side validation rejects invalid combinations & missing categories
    // -----------------------------------------------------------------------
    {
      // Discreet + Clothes -> REJECTED (400 INVALID_CATEGORY_COMBINATION)
      const resCombo = makeMockRes();
      await createUser(
        {
          user: coordinator,
          body: {
            role: "seller",
            name: `Invalid Combo ${stamp}`,
            email: `inv_combo_${stamp}@test.local`,
            password: "Password123!",
            shop_name: `Invalid Combo Shop ${stamp}`,
            shop_categories: ["Discreet", "Clothes"],
          },
        },
        resCombo
      );
      assert.strictEqual(resCombo.statusCode, 400, "Discreet combined with Clothes must fail with 400");
      assert.strictEqual(resCombo.body?.code, "INVALID_CATEGORY_COMBINATION");

      // Empty categories -> REJECTED (400)
      const resEmpty = makeMockRes();
      await createUser(
        {
          user: coordinator,
          body: {
            role: "seller",
            name: `No Cat ${stamp}`,
            email: `no_cat_${stamp}@test.local`,
            password: "Password123!",
            shop_name: `No Cat Shop ${stamp}`,
            shop_categories: [],
          },
        },
        resEmpty
      );
      assert.strictEqual(resEmpty.statusCode, 400, "Empty seller categories must fail with 400");

      // Unknown category -> REJECTED (400)
      const resUnknown = makeMockRes();
      await createUser(
        {
          user: coordinator,
          body: {
            role: "seller",
            name: `Bad Cat ${stamp}`,
            email: `bad_cat_${stamp}@test.local`,
            password: "Password123!",
            shop_name: `Bad Cat Shop ${stamp}`,
            shop_categories: ["Groceries"],
          },
        },
        resUnknown
      );
      assert.strictEqual(resUnknown.statusCode, 400, "Unknown category must fail with 400");
      console.log("PASS [1/6]: Server-side validation rejects Discreet+other, empty, and unknown shop categories.");
    }

    // -----------------------------------------------------------------------
    // TEST 2: Coordinator creates standard multi-category Seller (Clothes + Shoes)
    // -----------------------------------------------------------------------
    let standardSeller = null;
    {
      const res = makeMockRes();
      await createUser(
        {
          user: coordinator,
          body: {
            role: "seller",
            name: `Std Seller ${stamp}`,
            email: `std_seller_${stamp}@test.local`,
            password: "Password123!",
            shop_name: `Fashion Hub ${stamp}`,
            shop_categories: ["Clothes", "Shoes"],
          },
        },
        res
      );
      assert.strictEqual(res.statusCode, 201, `Standard seller create failed: ${JSON.stringify(res.body)}`);
      assert.deepStrictEqual(res.body.user.shop_categories, ["Clothes", "Shoes"]);
      standardSeller = res.body.user;
      createdUserIds.push(standardSeller.user_id);
      console.log("PASS [2/6]: Coordinator created multi-category Seller (Clothes + Shoes).");
    }

    // -----------------------------------------------------------------------
    // TEST 3: Coordinator creates exclusive Discreet Seller
    // -----------------------------------------------------------------------
    let discreetSeller = null;
    {
      const res = makeMockRes();
      await createUser(
        {
          user: coordinator,
          body: {
            role: "seller",
            name: `Discreet Seller ${stamp}`,
            email: `disc_seller_${stamp}@test.local`,
            password: "Password123!",
            shop_name: `Private Care ${stamp}`,
            shop_categories: ["Discreet"],
          },
        },
        res
      );
      assert.strictEqual(res.statusCode, 201, `Discreet seller create failed: ${JSON.stringify(res.body)}`);
      assert.deepStrictEqual(res.body.user.shop_categories, ["Discreet"]);
      discreetSeller = res.body.user;
      createdUserIds.push(discreetSeller.user_id);
      console.log("PASS [3/6]: Coordinator created exclusive Discreet Seller.");
    }

    // -----------------------------------------------------------------------
    // TEST 4: Standard Seller parcel category enforcement (assigned only; no Discreet)
    // -----------------------------------------------------------------------
    const txnStd1 = makeTxn(`${stamp}11`, "A");
    const txnStd2 = makeTxn(`${stamp}22`, "B");
    createdTxns.push(txnStd1, txnStd2);
    let stdParcelId = null;
    {
      // Allowed category: Clothes -> 201
      const okRes = makeMockRes();
      await createParcel(
        { user: standardSeller, body: baseParcelBody(txnStd1, { content_category: "Clothes" }) },
        okRes
      );
      assert.strictEqual(okRes.statusCode, 201, `Clothes parcel failed: ${JSON.stringify(okRes.body)}`);
      assert.strictEqual(okRes.body.parcel.content_category, "Clothes");
      assert.strictEqual(Boolean(okRes.body.parcel.discrete_item), false);
      stdParcelId = okRes.body.parcel.parcel_id;

      // Unassigned category: Electronics -> 400
      const wrongCatRes = makeMockRes();
      await createParcel(
        { user: standardSeller, body: baseParcelBody(txnStd2, { content_category: "Electronics" }) },
        wrongCatRes
      );
      assert.strictEqual(wrongCatRes.statusCode, 400, "Unassigned category must be rejected");

      // Discreet attempt by non-Discreet seller -> 403
      const discAttemptRes = makeMockRes();
      await createParcel(
        {
          user: standardSeller,
          body: baseParcelBody(txnStd2, { content_category: "Discreet", discrete_item: true }),
        },
        discAttemptRes
      );
      assert.strictEqual(discAttemptRes.statusCode, 403, "Non-Discreet seller must not register Discreet parcel");
      console.log("PASS [4/6]: Standard Seller restricted strictly to assigned shop categories (Discreet blocked).");
    }

    // -----------------------------------------------------------------------
    // TEST 5: Updating shop_categories ONLY affects future parcels (existing keeps original)
    // -----------------------------------------------------------------------
    {
      // Invalid update combining Discreet + Electronics -> 400
      const badUpd = makeMockRes();
      await updateSellerShopCategories(
        { user: coordinator, params: { id: String(standardSeller.user_id) }, body: { shop_categories: ["Discreet", "Electronics"] } },
        badUpd
      );
      assert.strictEqual(badUpd.statusCode, 400, "Combining Discreet on update must be rejected");

      // Valid update to Electronics only -> 200
      const goodUpd = makeMockRes();
      await updateSellerShopCategories(
        { user: coordinator, params: { id: String(standardSeller.user_id) }, body: { shop_categories: ["Electronics"] } },
        goodUpd
      );
      assert.strictEqual(goodUpd.statusCode, 200);
      assert.deepStrictEqual(goodUpd.body.shop_categories, ["Electronics"]);

      // Existing parcel MUST retain original category ("Clothes")!
      const oldParcelRow = (
        await rawPool.query("SELECT content_category FROM parcels WHERE parcel_id = $1", [stdParcelId])
      ).rows[0];
      assert.strictEqual(oldParcelRow.content_category, "Clothes", "Existing parcel must retain its original category");

      // Future parcel with Electronics succeeds (201)
      const futRes = makeMockRes();
      await createParcel(
        { user: standardSeller, body: baseParcelBody(txnStd2, { content_category: "Electronics", contents: "Wireless Mouse" }) },
        futRes
      );
      assert.strictEqual(futRes.statusCode, 201);
      assert.strictEqual(futRes.body.parcel.content_category, "Electronics");
      console.log("PASS [5/6]: Updating shop categories only affects future parcels; existing parcel retained 'Clothes'.");
    }

    // -----------------------------------------------------------------------
    // TEST 6: Exclusive Discreet Seller privacy & Rider/unauthorized access protection
    // -----------------------------------------------------------------------
    const txnDisc = makeTxn(`${stamp}33`, "C");
    createdTxns.push(txnDisc);
    {
      // Non-Discreet category rejected for exclusive Discreet seller
      const nonDiscRes = makeMockRes();
      await createParcel(
        { user: discreetSeller, body: baseParcelBody(txnDisc, { content_category: "Clothes" }) },
        nonDiscRes
      );
      assert.strictEqual(nonDiscRes.statusCode, 400, "Exclusive Discreet seller cannot register non-Discreet category");

      // General description with Discreet category succeeds (auto-approved discreet privacy mode)
      const discCreate = makeMockRes();
      await createParcel(
        {
          user: discreetSeller,
          body: baseParcelBody(txnDisc, {
            content_category: "Discreet",
            contents: "Personal wellness essentials",
          }),
        },
        discCreate
      );
      assert.strictEqual(discCreate.statusCode, 201, `Discreet parcel create failed: ${JSON.stringify(discCreate.body)}`);
      const discParcelId = discCreate.body.parcel.parcel_id;
      assert.strictEqual(discCreate.body.parcel.content_category, "Discreet");
      assert.strictEqual(Boolean(discCreate.body.parcel.discrete_item), true);
      assert.strictEqual(discCreate.body.parcel.discreet_status, "APPROVED");

      // Mark verified so Rider can inspect, then verify contents are MASKED to Rider
      await rawPool.query(
        "UPDATE parcels SET status = 'VERIFIED', verification_status = 'VERIFIED' WHERE parcel_id = $1",
        [discParcelId]
      );
      const riderView = makeMockRes();
      await getParcelForRole({ user: rider, params: { parcelId: discParcelId } }, riderView);
      assert.strictEqual(riderView.statusCode, 200);
      assert.strictEqual(riderView.body.parcel.contents, "Discreet Parcel (Verified)", "Rider must see masked discreet label");
      assert.strictEqual(riderView.body.parcel.content_category, "Discreet");

      // Unauthorized Seller cannot access Discreet parcel
      const unauthView = makeMockRes();
      await getParcelForRole({ user: standardSeller, params: { parcelId: discParcelId } }, unauthView);
      assert.strictEqual(unauthView.statusCode, 404, "Other seller must not access Discreet parcel");

      console.log("PASS [6/7]: Exclusive Discreet Seller privacy flow, Rider masking, and unauthorized access block verified.");
    }

    // -----------------------------------------------------------------------
    // TEST 7: Pre-verification parcel editing + parcel_history recording + post-verification lock
    // -----------------------------------------------------------------------
    {
      // Move standard parcel (Electronics, txnStd2) to VIDEO_SUBMITTED (pending verification)
      const p2Row = (
        await rawPool.query("SELECT parcel_id FROM parcels WHERE UPPER(transaction_number) = $1 LIMIT 1", [txnStd2])
      ).rows[0];
      assert(p2Row?.parcel_id, "Expected parcel for txnStd2");

      await rawPool.query(
        "UPDATE parcels SET status = 'VIDEO_SUBMITTED', verification_status = 'PENDING' WHERE parcel_id = $1",
        [p2Row.parcel_id]
      );

      // Seller edits parcel while still pending verification -> 200 & logged to parcel_history
      const editPreRes = makeMockRes();
      await updateSellerParcel(
        {
          user: standardSeller,
          params: { parcelId: p2Row.parcel_id },
          body: baseParcelBody(txnStd2, {
            content_category: "Electronics",
            contents: "Wireless Optical Mouse",
            receiver_name: "Maria Clara",
          }),
        },
        editPreRes
      );
      assert.strictEqual(editPreRes.statusCode, 200, `Pre-verification edit must succeed: ${JSON.stringify(editPreRes.body)}`);

      const histRows = (
        await rawPool.query(
          "SELECT reason, notes FROM parcel_history WHERE parcel_id = $1 AND reason = 'Pre-verification Edit'",
          [p2Row.parcel_id]
        )
      ).rows;
      assert(histRows.length >= 1, "Pre-verification edit must be recorded in parcel_history");
      assert(histRows[0].notes.includes("Maria Clara"), "History notes must include changed details");

      // Mark parcel VERIFIED -> Seller edit must now be blocked (409 PARCEL_LOCKED_AFTER_VERIFICATION)
      await rawPool.query(
        "UPDATE parcels SET status = 'VERIFIED', verification_status = 'VERIFIED' WHERE parcel_id = $1",
        [p2Row.parcel_id]
      );
      const editPostRes = makeMockRes();
      await updateSellerParcel(
        {
          user: standardSeller,
          params: { parcelId: p2Row.parcel_id },
          body: baseParcelBody(txnStd2, {
            content_category: "Electronics",
            contents: "Should Not Update",
          }),
        },
        editPostRes
      );
      assert.strictEqual(editPostRes.statusCode, 409, "Verified parcel must be locked from Seller edits");
      assert.strictEqual(editPostRes.body?.code, "PARCEL_LOCKED_AFTER_VERIFICATION");

      console.log("PASS [7/7]: Pre-verification editing allowed & logged to parcel_history; locked once verified.");
    }

    console.log("\nALL 7 SHOP CATEGORY, PRIVACY & PRE-VERIFICATION EDITING TEST SUITES PASSED!");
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
