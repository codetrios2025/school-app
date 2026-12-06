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

const { protect, protectAuthenticated, authorize } = require("../middleware/authMiddleware");
const { resolveAcademicYear } = require("../middleware/academicYear");
const {
  getMyUserNotifications,
  markAllMyUserNotificationsRead,
  markMyUserNotificationRead,
} = require("../controllers/userNotificationController");

router.get("/my", protectAuthenticated, getMyUserNotifications);
router.put("/my/read-all", protectAuthenticated, markAllMyUserNotificationsRead);
router.put("/my/:id/read", protectAuthenticated, markMyUserNotificationRead);
router.post("/", protect, authorize("notifications", "create"), resolveAcademicYear, sendNotification);
router.get("/", protect, authorize("notifications_inbox", "view"), getMyNotifications);
router.get("/count", protect, authorize("notifications_inbox", "view"), getUnreadCount);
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
  resolveAcademicYear,
  getNotificationClasses,
);
router.get(
  "/recipients",
  protect,
  authorize("notifications", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  getNotificationRecipients,
);
router.put(
  "/read-all",
  protect,
  authorize("notifications_inbox", "edit"),
  markAllAsRead,
);
router.put(
  "/:id/read",
  protect,
  authorize("notifications_inbox", "edit"),
  markAsRead,
);
router.delete("/:id", protect, authorize("notifications", "delete"), deleteNotification);

module.exports = router;
