const express = require("express");

const {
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
} = require("../controllers/parcelController");
const { authenticateToken, authorizeRoles, requireRiderType } = require("../middleware/auth");
const { uploadVideo: uploadVideoMiddleware } = require("../middleware/upload");

const router = express.Router();

// Public non-PII shipment tracking by transaction number (landing page tracker)
router.get("/track/:transactionNumber", publicTrackParcel);

// Listahan ng parcels (seller = sarili lang, coordinator = lahat)
router.get("/", authenticateToken, authorizeRoles("seller", "coordinator"), listParcels);

// Saved customers mula sa database para sa kasalukuyang naka-login na seller
router.get("/customers", authenticateToken, authorizeRoles("seller"), listSellerCustomers);

// Seller Create Parcel Auto-Save & Draft Recovery (ilagay bago ang "/:parcelId")
router.get("/draft", authenticateToken, authorizeRoles("seller"), getParcelDraft);
router.put("/draft", authenticateToken, authorizeRoles("seller"), saveParcelDraft);
router.post("/draft", authenticateToken, authorizeRoles("seller"), saveParcelDraft);
router.delete("/draft", authenticateToken, authorizeRoles("seller"), deleteParcelDraft);

// Seller pre-registration QR scan / transaction duplicate check (ilagay bago ang "/:parcelId")
router.post("/check-transaction", authenticateToken, authorizeRoles("seller"), checkSellerTransactionNumber);

// Hanapin gamit ang transaction number (ilagay bago ang "/:parcelId")
router.get("/by-transaction/:transactionNumber", authenticateToken, getParcelByTransaction);

// Delivery ng rider (ilagay bago ang "/:parcelId")
router.get("/rider/mine", authenticateToken, authorizeRoles("rider"), listRiderParcels);
router.post("/rider/:parcelId/scan", authenticateToken, authorizeRoles("rider"), requireRiderType("LM"), riderScanParcel);
router.post("/rider/:parcelId/delivered", authenticateToken, authorizeRoles("rider"), requireRiderType("LM"), riderDelivered);
router.post("/rider/:parcelId/failed", authenticateToken, authorizeRoles("rider"), requireRiderType("LM"), riderFailed);
router.post("/rider/:parcelId/reschedule", authenticateToken, authorizeRoles("rider"), requireRiderType("LM"), riderReschedule);
router.post("/rider/:parcelId/rth-request", authenticateToken, authorizeRoles("rider"), requireRiderType("LM"), riderRequestRth);

// Unified QR Code Scan (accessible to all authenticated roles)
router.post("/scan-unified", authenticateToken, scanUnified);

// Coordinator Return to Hub & Archive Management (ilagay bago ang /coordinator/:parcelId)
router.get("/coordinator/rth", authenticateToken, authorizeRoles("coordinator"), coordinatorListRth);
router.post("/coordinator/rth/scan-verify", authenticateToken, authorizeRoles("coordinator"), coordinatorScanVerifyRth);
router.get("/coordinator/archive", authenticateToken, authorizeRoles("coordinator"), coordinatorListMonthlyArchive);
router.post("/coordinator/:parcelId/rth-confirm", authenticateToken, authorizeRoles("coordinator"), coordinatorConfirmRth);
router.post("/coordinator/:parcelId/archive", authenticateToken, authorizeRoles("coordinator"), coordinatorArchiveParcel);
router.post("/coordinator/:parcelId/restore", authenticateToken, authorizeRoles("coordinator"), coordinatorRestoreParcel);

// Parcel Movement History
router.get("/:parcelId/history", authenticateToken, getParcelHistory);

router.post(
  "/",
  authenticateToken,
  authorizeRoles("seller"),
  createParcel
);

router.get("/:parcelId", authenticateToken, getParcelForRole);

router.get("/seller/:parcelId",
  authenticateToken,
  authorizeRoles("seller"),
  getSellerParcel
);

router.patch("/seller/:parcelId",
  authenticateToken,
  authorizeRoles("seller"),
  updateSellerParcel
);

router.put("/seller/:parcelId",
  authenticateToken,
  authorizeRoles("seller"),
  updateSellerParcel
);

router.post("/seller/:parcelId/video-signature",
  authenticateToken,
  authorizeRoles("seller"),
  getVideoUploadSignature
);

router.post("/seller/:parcelId/video",
  authenticateToken,
  authorizeRoles("seller"),
  (req, res, next) => {
    if (req.is("application/json")) return next();
    return uploadVideoMiddleware.single("video")(req, res, next);
  },
  uploadVideo
);

router.get("/coordinator/:parcelId",
  authenticateToken,
  authorizeRoles("coordinator"),
  getCoordinatorParcel
);

router.post("/coordinator/:parcelId/discreet",
  authenticateToken,
  authorizeRoles("coordinator"),
  reviewDiscreetRequest
);

router.post("/coordinator/:parcelId/verify",
  authenticateToken,
  authorizeRoles("coordinator"),
  verifyParcel
);

router.post("/coordinator/:parcelId/reject",
  authenticateToken,
  authorizeRoles("coordinator"),
  rejectParcel
);

router.post("/coordinator/:parcelId/request-reupload",
  authenticateToken,
  authorizeRoles("coordinator"),
  requestReupload
);

router.get("/videos/:videoId",
  authenticateToken,
  authorizeRoles("coordinator", "seller"),
  streamVideo
);

// Coordinator Return to Hub Approval
router.post("/coordinator/:parcelId/return-to-hub",
  authenticateToken,
  authorizeRoles("coordinator"),
  coordinatorInitiateReturnToHub
);

// Rider Incidents & Delivery Hold
router.post("/rider/incidents",
  authenticateToken,
  authorizeRoles("rider"),
  reportRiderIncident
);

router.get("/rider/incidents",
  authenticateToken,
  authorizeRoles("rider"),
  listRiderIncidents
);

router.get("/coordinator/incidents",
  authenticateToken,
  authorizeRoles("coordinator"),
  listRiderIncidents
);

router.post("/coordinator/incidents/:incidentId/confirm",
  authenticateToken,
  authorizeRoles("coordinator"),
  confirmRiderIncident
);

router.post("/coordinator/incidents/:incidentId/action",
  authenticateToken,
  authorizeRoles("coordinator"),
  actionRiderIncident
);

module.exports = router;
