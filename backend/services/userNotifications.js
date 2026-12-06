const UserNotification = require("../models/UserNotification");
const ParentStudentLink = require("../models/ParentStudentLink");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const User = require("../models/User");
const PlatformUser = require("../models/PlatformUser");
const { getPlatformRolePermissions } = require("./platformRolePermissions");

const createUserNotifications = async ({
  recipientIds,
  recipientType = "tenant",
  category,
  title,
  message,
  link = "",
  organizationId = null,
  branchId = null,
  io,
}) => {
  const userIds = [...new Set((recipientIds || []).filter(Boolean).map(String))];
  if (!userIds.length) return [];
  if (recipientType === "tenant" && !organizationId) {
    throw new Error("Tenant notifications require an organization");
  }
  const notifications = await UserNotification.insertMany(userIds.map((userId) => ({
    userId,
    recipientType,
    category,
    title,
    message,
    link,
    organizationId,
    branchId,
  })));
  if (io) {
    notifications.forEach((notification) => {
      io.to(String(notification.userId)).emit("new_notification", {
        id: String(notification._id),
        title: notification.title,
        message: notification.message,
        category: notification.category,
        createdAt: notification.createdAt,
      });
    });
  }
  return notifications;
};

const getClassPortalRecipientIds = async ({
  organizationId,
  branchId,
  academicYearId,
  classId,
}) => {
  const enrollments = await StudentEnrollment.find({
    organizationId,
    branchId: branchId || null,
    academicYearId,
    classId,
    status: { $in: ["enrolled", "repeated", "promoted"] },
  }).select("studentId").lean();
  const studentIds = [...new Set(enrollments.map((item) => String(item.studentId)))];
  if (!studentIds.length) return [];

  const students = await Student.find({
    _id: { $in: studentIds },
    status: { $ne: "inactive" },
  }).select("userId parentEmail").lean();
  const recipientIds = new Set(
    students.map((student) => student.userId).filter(Boolean).map(String),
  );
  const linkedParents = await ParentStudentLink.find({
    studentId: { $in: studentIds },
  }).select("parentUserId").lean();
  linkedParents.forEach((link) => recipientIds.add(String(link.parentUserId)));

  const emails = [...new Set(students.map((student) =>
    student.parentEmail?.trim().toLowerCase()).filter(Boolean))];
  if (emails.length) {
    const parents = await User.find({
      organizationId,
      role: "parent",
      email: { $in: emails },
      $or: [{ status: "active" }, { status: { $exists: false } }],
    }).select("_id").lean();
    parents.forEach((parent) => recipientIds.add(String(parent._id)));
  }
  return [...recipientIds];
};

const getPlatformSupportRecipientIds = async (ticket) => {
  const participants = new Set([
    ...(ticket.assignedTo ? [String(ticket.assignedTo)] : []),
    ...(ticket.messages || [])
      .filter((message) => message.authorType === "platform")
      .map((message) => String(message.authorId)),
  ]);
  if (participants.size) return [...participants];

  const platformUsers = await PlatformUser.find({ status: "active" })
    .select("_id role")
    .lean();
  const permitted = await Promise.all(platformUsers.map(async (user) => {
    const permissions = await getPlatformRolePermissions(user.role);
    return user.role === "super_admin" || permissions.includes("support:edit")
      ? String(user._id)
      : null;
  }));
  return permitted.filter(Boolean);
};

const getTenantTicketRecipientIds = (ticket) => [...new Set([
  String(ticket.createdBy),
  ...(ticket.messages || [])
    .filter((message) => message.authorType === "tenant")
    .map((message) => String(message.authorId)),
])];

module.exports = {
  createUserNotifications,
  getClassPortalRecipientIds,
  getPlatformSupportRecipientIds,
  getTenantTicketRecipientIds,
};
