const mongoose = require("mongoose");
const UserNotification = require("../models/UserNotification");

const recipientFilter = (user) => ({
  userId: user.id,
  recipientType: user.userType === "platform" ? "platform" : "tenant",
  ...(user.userType === "platform"
    ? { organizationId: null }
    : { organizationId: user.organizationId }),
});

exports.getMyUserNotifications = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
    const filter = recipientFilter(req.user);
    const [data, unreadCount, total] = await Promise.all([
      UserNotification.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      UserNotification.countDocuments({ ...filter, isRead: false }),
      UserNotification.countDocuments(filter),
    ]);
    return res.json({
      success: true,
      data,
      unreadCount,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || "Unable to load notifications" });
  }
};

exports.markMyUserNotificationRead = async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid notification ID" });
  }
  try {
    const notification = await UserNotification.findOneAndUpdate(
      { _id: req.params.id, ...recipientFilter(req.user) },
      { $set: { isRead: true } },
      { new: true },
    );
    if (!notification) {
      return res.status(404).json({ success: false, message: "Notification not found" });
    }
    return res.json({ success: true, data: notification });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || "Unable to update notification" });
  }
};

exports.markAllMyUserNotificationsRead = async (req, res) => {
  try {
    const result = await UserNotification.updateMany(
      { ...recipientFilter(req.user), isRead: false },
      { $set: { isRead: true } },
    );
    return res.json({ success: true, modifiedCount: result.modifiedCount || 0 });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || "Unable to update notifications" });
  }
};
