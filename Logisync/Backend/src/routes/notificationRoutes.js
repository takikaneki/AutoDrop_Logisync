const express = require("express");
const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const {
  getPreferences,
  updatePreferences,
  getVapidPublicKey,
  getPushStatus,
  subscribePush,
  unsubscribePush,
  listDuplicateClaimAlerts,
  getDuplicateClaimAlertDetail,
  markDuplicateClaimAlertRead,
  resolveDuplicateClaimAlert,
  listNotificationReads,
  markNotificationsRead,
} = require("../controllers/notificationController");

const router = express.Router();

router.get("/reads", authenticateToken, listNotificationReads);
router.post("/reads", authenticateToken, markNotificationsRead);

router.get("/preferences", authenticateToken, getPreferences);
router.put("/preferences", authenticateToken, updatePreferences);

router.get("/push/vapid-public-key", authenticateToken, getVapidPublicKey);
router.get("/push/status", authenticateToken, getPushStatus);
router.post("/push/subscribe", authenticateToken, subscribePush);
router.post("/push/unsubscribe", authenticateToken, unsubscribePush);
router.delete("/push/subscribe", authenticateToken, unsubscribePush);

// Coordinator Duplicate Claim Alerts (persistent notifications & side-by-side review actions)
router.get("/duplicate-claims", authenticateToken, authorizeRoles("coordinator"), listDuplicateClaimAlerts);
router.get("/duplicate-claims/:alertId", authenticateToken, authorizeRoles("coordinator"), getDuplicateClaimAlertDetail);
router.patch("/duplicate-claims/:alertId/read", authenticateToken, authorizeRoles("coordinator"), markDuplicateClaimAlertRead);
router.post("/duplicate-claims/:alertId/resolve", authenticateToken, authorizeRoles("coordinator"), resolveDuplicateClaimAlert);

module.exports = router;

