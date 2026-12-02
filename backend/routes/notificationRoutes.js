const express = require("express");
const router = express.Router();
const {
  getMyNotifications,
  getUnreadCount,
  markAsRead,
  sendNotification,
  getNotificationClasses,
  getNotificationRecipients,
  getNotificationHistory,
  markAllAsRead,
  deleteNotification,
} = require("../controllers/notificationModuleController");

const { protect, authorize } = require("../middleware/authMiddleware");

router.post("/", protect, authorize("notifications", "create"), sendNotification);
router.get("/", protect, authorize("notifications", "view"), getMyNotifications);
router.get("/count", protect, authorize("notifications", "view"), getUnreadCount);
router.get(
  "/history",
  protect,
  authorize("notifications", "view", { legacyRoles: ["admin", "teacher"] }),
  getNotificationHistory,
);
router.get(
  "/classes",
  protect,
  authorize("notifications", "view", { legacyRoles: ["admin", "teacher"] }),
  getNotificationClasses,
);
router.get(
  "/recipients",
  protect,
  authorize("notifications", "view", { legacyRoles: ["admin", "teacher"] }),
  getNotificationRecipients,
);
router.put(
  "/read-all",
  protect,
  authorize("notifications", "edit"),
  markAllAsRead,
);
router.put(
  "/:id/read",
  protect,
  authorize("notifications", "edit"),
  markAsRead,
);
router.delete("/:id", protect, authorize("notifications", "delete"), deleteNotification);

module.exports = router;
