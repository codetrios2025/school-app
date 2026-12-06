const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const Notification = require("../models/Notification");
const SchoolSettings = require("../models/SchoolSettings");
const User = require("../models/User");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const Class = require("../models/Class");
const { getTeacherScope } = require("../services/teacherScope");
const { sendEmail } = require("../utils/sendEmail");
const { sendWhatsApp } = require("../utils/sendWhatsApp");
const { notificationEmailTemplate } = require("../utils/emailTemplates");
const { uploadDirectory: schoolUploadDirectory } = require("../middleware/schoolLogoUpload");
const { createUserNotifications } = require("../services/userNotifications");

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const toId = (value) => String(value?._id || value);
const allowedChannels = new Set(["inApp", "email", "whatsapp"]);
const studentPhone = (student) =>
  student.guardianContactNumber ||
  student.fatherContactNumber ||
  student.motherContactNumber ||
  student.contactNumber;

const teacherClassIds = (scope) => [...new Set([
  ...scope.classTeacherOf.map((schoolClass) => toId(schoolClass)),
  ...scope.teachingMap.map((mapping) => toId(mapping.classId)),
])];

const getTeacherClassStudents = async (req, classId, scope) => {
  const enrollments = await StudentEnrollment.find({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId || null,
    academicYearId: req.academicYear._id,
    classId,
    studentId: { $in: scope.allowedStudentIds },
    status: { $in: ["enrolled", "repeated", "promoted"] },
  }).distinct("studentId");
  return Student.find({
    _id: { $in: enrollments },
    ...getActiveStudentQuery(),
  }).populate("userId", "email");
};

const addStudentRecipients = async (students, recipientIds, deliveries) => {
  const parentEmails = new Set();
  for (const student of students) {
    if (student.userId?._id) recipientIds.add(toId(student.userId));
    if (student.parentEmail) parentEmails.add(student.parentEmail.toLowerCase());
    deliveries.push({
      email: student.parentEmail || student.userId?.email || "",
      phone: studentPhone(student) || "",
    });
  }
  if (parentEmails.size) {
    const parents = await User.find({
      role: "parent",
      email: { $in: [...parentEmails] },
      $or: [{ status: "active" }, { status: { $exists: false } }],
    }).select("_id");
    parents.forEach((parent) => recipientIds.add(toId(parent)));
  }
};

const getStudentByRecipient = async (recipientId) => {
  if (!mongoose.Types.ObjectId.isValid(recipientId)) return null;
  return Student.findOne({
    $or: [{ _id: recipientId }, { userId: recipientId }],
  }).populate("userId", "name email role status");
};

const getActiveStudentQuery = () => ({ status: { $ne: "inactive" } });

exports.getNotificationClasses = async (req, res) => {
  try {
    if (req.user.role !== "teacher") {
      const classes = await Class.find().sort({ className: 1, section: 1 });
      return res.json({ success: true, data: classes });
    }

    const scope = await getTeacherScope(req.user, req.academicYear?._id);
    const ids = teacherClassIds(scope);
    const classes = await Class.find({ _id: { $in: ids } }).sort({
      className: 1,
      section: 1,
    });
    return res.json({ success: true, data: classes });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getNotificationRecipients = async (req, res) => {
  try {
    const { classId } = req.query;
    const search = String(req.query.search || "").trim();
    if (req.user.role !== "admin" && req.user.role !== "teacher") {
      return res.status(403).json({ success: false, message: "Forbidden" });
    }
    if (search.length > 100) {
      return res.status(400).json({ success: false, message: "Search must be 100 characters or fewer" });
    }
    if (classId && !mongoose.Types.ObjectId.isValid(classId)) {
      return res.status(400).json({ success: false, message: "Select a valid class" });
    }
    const scope = req.user.role === "teacher"
      ? await getTeacherScope(req.user, req.academicYear?._id)
      : null;
    if (req.user.role === "teacher") {
      if (!classId || !mongoose.Types.ObjectId.isValid(classId)) {
        return res.status(400).json({ success: false, message: "Select a valid class" });
      }
      if (!teacherClassIds(scope).includes(String(classId))) {
        return res.status(403).json({ success: false, message: "You are not assigned to this class" });
      }
    }

    const filter = {
      ...getActiveStudentQuery(),
      ...(classId && req.user.role !== "teacher" && { classId }),
    };
    if (scope) {
      let studentIds = scope.allowedStudentIds;
      if (classId) {
        const enrollments = await StudentEnrollment.find({
          organizationId: req.user.organizationId,
          branchId: req.user.branchId || null,
          academicYearId: req.academicYear._id,
          classId,
          studentId: { $in: studentIds },
          status: { $in: ["enrolled", "repeated", "promoted"] },
        }).distinct("studentId");
        studentIds = enrollments;
      }
      filter._id = { $in: studentIds };
    }
    if (search) {
      const expression = new RegExp(escapeRegex(search), "i");
      const users = await User.find({
        role: "student",
        $or: [{ name: expression }, { email: expression }],
      }).distinct("_id");
      filter.$or = [
        { userId: { $in: users } },
        { admissionNo: expression },
        { rollNumber: expression },
      ];
    }
    const students = await Student.find(filter)
      .populate("userId", "name status")
      .populate("classId", "className section")
      .sort({ admissionNo: 1, _id: 1 })
      .limit(500);
    const recipients = students
      .filter(
        (student) =>
          student.userId &&
          (!student.userId.status || student.userId.status === "active"),
      )
      .map((student) => ({
        id: toId(student.userId),
        name: student.userId.name,
        role: "student",
        detail: `${student.classId?.className || ""} ${student.classId?.section || ""} · ${student.admissionNo || student.rollNumber || ""}`.trim(),
      }));

    if (req.user.role === "admin" && !classId) {
      const teacherFilter = {
        role: "teacher",
        $or: [{ status: "active" }, { status: { $exists: false } }],
      };
      if (search) {
        const expression = new RegExp(escapeRegex(search), "i");
        teacherFilter.$and = [
          { $or: teacherFilter.$or },
          { $or: [{ name: expression }, { email: expression }, { "teacherProfile.employeeId": expression }] },
        ];
        delete teacherFilter.$or;
      }
      const teachers = await User.find(teacherFilter)
        .select("name teacherProfile.employeeId")
        .sort({ name: 1 })
        .limit(500);
      recipients.push(
        ...teachers.map((teacher) => ({
          id: toId(teacher),
          name: teacher.name,
          role: "teacher",
          detail: teacher.teacherProfile?.employeeId || "",
        })),
      );
      const parentFilter = {
        role: "parent",
        $or: [{ status: "active" }, { status: { $exists: false } }],
      };
      if (search) {
        const expression = new RegExp(escapeRegex(search), "i");
        parentFilter.$and = [
          { $or: parentFilter.$or },
          { $or: [{ name: expression }, { email: expression }] },
        ];
        delete parentFilter.$or;
      }
      const parents = await User.find(parentFilter)
        .select("name email")
        .sort({ name: 1 })
        .limit(500);
      recipients.push(
        ...parents.map((parent) => ({
          id: toId(parent),
          name: parent.name,
          role: "parent",
          detail: parent.email || "",
        })),
      );
    }
    return res.json({ success: true, data: recipients });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.sendNotification = async (req, res) => {
  let notificationPersisted = null;
  try {
    const title = String(req.body.title || "").trim();
    const message = String(req.body.message || "").trim();
    const target = String(req.body.target || "");
    const { classId, recipientId } = req.body;
    const channels = req.body.channels === undefined ? ["inApp", "email"] : req.body.channels;

    if (!title || title.length > 160) {
      return res.status(400).json({ success: false, message: "Title is required and must be 160 characters or fewer" });
    }
    if (!message || message.length > 10000) {
      return res.status(400).json({ success: false, message: "Message is required and must be 10,000 characters or fewer" });
    }
    if (!Array.isArray(channels) || channels.some((channel) => !allowedChannels.has(channel))) {
      return res.status(400).json({ success: false, message: "Select valid notification channels" });
    }
    if (!channels.includes("inApp") && !channels.includes("email") && !channels.includes("whatsapp")) {
      return res.status(400).json({ success: false, message: "Select at least one notification channel" });
    }
    if (!["admin", "teacher"].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Only administrators and teachers can send notifications" });
    }

    const isAdmin = req.user.role === "admin";
    const recipientIds = new Set();
    const deliveries = [];
    let notificationClassId = null;
    let normalizedTarget = target;

    if (isAdmin && ["all", "students", "all_students"].includes(target)) {
      normalizedTarget = "all_students";
      const students = await Student.find(getActiveStudentQuery()).populate(
        "userId",
        "email",
      );
      await addStudentRecipients(students, recipientIds, deliveries);
    } else if (isAdmin && ["teachers", "all_teachers"].includes(target)) {
      normalizedTarget = "all_teachers";
      const teachers = await User.find({
        role: "teacher",
        $or: [{ status: "active" }, { status: { $exists: false } }],
      }).select("_id email teacherProfile.phone");
      teachers.forEach((teacher) => {
        recipientIds.add(toId(teacher));
        deliveries.push({
          email: teacher.email || "",
          phone: teacher.teacherProfile?.phone || "",
        });
      });
    } else if (target === "class") {
      if (!classId || !mongoose.Types.ObjectId.isValid(classId)) {
        return res.status(400).json({ success: false, message: "Select a valid class" });
      }
      const teacherScope = isAdmin
        ? null
        : await getTeacherScope(req.user, req.academicYear?._id);
      if (!isAdmin && !teacherClassIds(teacherScope).includes(String(classId))) {
        return res.status(403).json({ success: false, message: "You are not assigned to this class" });
      }
      const schoolClass = await Class.findById(classId).select("_id");
      if (!schoolClass) {
        return res.status(404).json({ success: false, message: "Class not found" });
      }
      notificationClassId = schoolClass._id;
      const students = isAdmin
        ? await Student.find({ classId, ...getActiveStudentQuery() }).populate("userId", "email")
        : await getTeacherClassStudents(req, classId, teacherScope);
      await addStudentRecipients(students, recipientIds, deliveries);
    } else if (target === "individual") {
      if (!recipientId || !mongoose.Types.ObjectId.isValid(recipientId)) {
        return res.status(400).json({ success: false, message: "Select a valid recipient" });
      }
      if (!isAdmin) {
        if (!classId || !mongoose.Types.ObjectId.isValid(classId)) {
          return res.status(400).json({ success: false, message: "Select a valid class" });
        }
        const teacherScope = await getTeacherScope(req.user, req.academicYear?._id);
        if (!teacherClassIds(teacherScope).includes(String(classId))) {
          return res.status(403).json({ success: false, message: "You are not assigned to this class" });
        }
      }
      const recipient = await User.findOne({
        _id: recipientId,
        $or: [{ status: "active" }, { status: { $exists: false } }],
        ...(isAdmin ? {} : { role: "student" }),
      }).select("name email role teacherProfile.phone");
      if (!recipient) {
        return res.status(404).json({ success: false, message: "Recipient not found" });
      }
      recipientIds.add(toId(recipient));
      if (recipient.role === "student") {
        const student = await getStudentByRecipient(recipient._id);
        const enrolledForClass = isAdmin || await StudentEnrollment.exists({
          organizationId: req.user.organizationId,
          branchId: req.user.branchId || null,
          academicYearId: req.academicYear._id,
          classId,
          studentId: student?._id,
          status: { $in: ["enrolled", "repeated", "promoted"] },
        });
        if (!student || (!isAdmin && !enrolledForClass)) {
          return res.status(403).json({ success: false, message: "Student is not available in this class" });
        }
        notificationClassId = student.classId;
        await addStudentRecipients([student], recipientIds, deliveries);
      } else if (recipient.role === "parent") {
        const students = await Student.find({
          parentEmail: recipient.email,
          ...getActiveStudentQuery(),
        }).populate("userId", "email");
        await addStudentRecipients(students, recipientIds, deliveries);
        if (recipient.email) deliveries.push({ email: recipient.email, phone: "" });
      } else {
        deliveries.push({
          email: recipient.email || "",
          phone: recipient.teacherProfile?.phone || "",
        });
      }
      normalizedTarget = "individual";
    } else {
      return res.status(400).json({ success: false, message: "Select a valid notification audience" });
    }

    if (!recipientIds.size) {
      return res.status(400).json({ success: false, message: "No active recipients were found for this audience" });
    }
    if (recipientIds.size > 5000) {
      return res.status(400).json({ success: false, message: "This audience is too large to notify in one send" });
    }

    const settings = await SchoolSettings.findOne({ key: "school" }).lean();
    const emailConfigured = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"]
      .every((key) => String(process.env[key] || "").trim());
    const whatsappConfigured = Boolean(
      settings?.whatsappNotificationsEnabled &&
      process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_WHATSAPP_NUMBER,
    );

    const emails = new Set(
      deliveries.map((item) => item.email.trim().toLowerCase()).filter(Boolean),
    );
    const phoneNumbers = new Set(
      deliveries.map((item) => item.phone.trim()).filter(Boolean),
    );
    const deliverySummary = {
      inApp: {
        delivered: true,
        recipients: recipientIds.size,
      },
      email: {
        attempted: channels.includes("email") && emailConfigured ? emails.size : 0,
        sent: 0,
        failed: 0,
        unavailable: channels.includes("email")
          ? deliveries.filter((item) => !item.email.trim()).length +
            (emailConfigured ? 0 : emails.size)
          : 0,
        unavailableReason: channels.includes("email") && !emailConfigured
          ? "Email is not configured."
          : "",
        errors: [],
      },
      whatsapp: {
        attempted: channels.includes("whatsapp") && whatsappConfigured ? phoneNumbers.size : 0,
        sent: 0,
        failed: 0,
        unavailable: channels.includes("whatsapp")
          ? deliveries.filter((item) => !item.phone.trim()).length +
            (whatsappConfigured ? 0 : phoneNumbers.size)
          : 0,
        unavailableReason: channels.includes("whatsapp") && !whatsappConfigured
          ? settings?.whatsappNotificationsEnabled
            ? "WhatsApp is not configured."
            : "WhatsApp is disabled or not configured."
          : "",
        errors: [],
      },
    };

    const notification = await Notification.create({
      title,
      message,
      sender: req.user.id,
      type: normalizedTarget,
      classId: notificationClassId,
      recipients: [...recipientIds],
      channels: [...new Set([...channels, "inApp"])],
      deliverySummary,
    });
    notificationPersisted = notification;
    await createUserNotifications({
      recipientIds: [...recipientIds],
      category: "announcement",
      title,
      message,
      link: "/notification-inbox",
      organizationId: req.user.organizationId,
      branchId: req.user.branchId,
      io: req.app.get("io"),
    });

    let logoAttachment;
    const logoFilename = settings?.logo?.filename;
    if (
      logoFilename &&
      path.basename(logoFilename) === logoFilename &&
      settings.logo.mimeType
    ) {
      const logoPath = path.join(schoolUploadDirectory, logoFilename);
      try {
        await fs.promises.access(logoPath);
        logoAttachment = {
          filename: settings.logo.originalName || "school-logo",
          path: logoPath,
          cid: "school-notification-logo",
        };
      } catch (error) {
        console.error("Unable to attach configured school logo to notification:", error.message);
      }
    }

    const emailTasks = channels.includes("email") && emailConfigured
      ? [...emails].map((email) =>
          sendEmail({
            to: email,
            subject: title,
            fromName: settings?.schoolName || "School",
            html: notificationEmailTemplate({
              schoolName: settings?.schoolName || "School",
              title,
              message,
              logoCid: logoAttachment?.cid,
              email: settings?.email,
              phone: settings?.phone,
              address: [
                settings?.address,
                settings?.city,
                settings?.state,
                settings?.country,
                settings?.postalCode,
              ]
                .filter(Boolean)
                .join(", "),
              website: settings?.website,
              mapUrl: settings?.mapUrl,
            }),
            ...(logoAttachment && { attachments: [logoAttachment] }),
          }),
        )
      : [];
    const whatsappTasks = channels.includes("whatsapp") && whatsappConfigured
      ? [...phoneNumbers].map((phone) =>
          sendWhatsApp(phone, `${title}\n\n${message}`, { throwOnError: true }),
        )
      : [];
    const [emailResults, whatsappResults] = await Promise.all([
      Promise.allSettled(emailTasks),
      Promise.allSettled(whatsappTasks),
    ]);
    deliverySummary.email.sent = emailResults.filter(
      (result) => result.status === "fulfilled",
    ).length;
    deliverySummary.email.failed =
      emailResults.length - deliverySummary.email.sent;
    deliverySummary.whatsapp.sent = whatsappResults.filter(
      (result) => result.status === "fulfilled",
    ).length;
    deliverySummary.whatsapp.failed =
      whatsappResults.length - deliverySummary.whatsapp.sent;
    deliverySummary.email.errors = emailResults
      .filter((result) => result.status === "rejected")
      .slice(0, 20)
      .map((result) => String(result.reason?.message || "Email delivery failed").slice(0, 300));
    deliverySummary.whatsapp.errors = whatsappResults
      .filter((result) => result.status === "rejected")
      .slice(0, 20)
      .map((result) => String(result.reason?.message || "WhatsApp delivery failed").slice(0, 300));
    notification.deliverySummary = deliverySummary;
    try {
      await notification.save();
    } catch (error) {
      console.error("Unable to persist external notification delivery summary:", error.message);
    }

    const externalUnavailable = deliverySummary.email.unavailable > 0 ||
      deliverySummary.whatsapp.unavailable > 0;
    return res.status(200).json({
      success: true,
      message:
        externalUnavailable
          ? "Delivered in-app. Email/SMS not configured."
          : deliverySummary.email.failed || deliverySummary.whatsapp.failed
            ? "Delivered in-app, but some external deliveries failed."
            : channels.some((channel) => ["email", "whatsapp"].includes(channel))
              ? "Notification sent successfully."
              : "Notification saved in-app.",
      data: notification,
    });
  } catch (error) {
    console.error("Unable to send notification:", error);
    if (notificationPersisted) {
      return res.status(200).json({
        success: true,
        message: "Delivered in-app. External delivery could not be completed.",
        data: notificationPersisted,
      });
    }
    return res.status(500).json({
      success: false,
      message: "Unable to send notification",
    });
  }
};

exports.getMyNotifications = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
    const filter = { recipients: req.user.id };
    const [total, unreadCount, data] = await Promise.all([
      Notification.countDocuments(filter),
      Notification.countDocuments({
        ...filter,
        readBy: { $ne: req.user.id },
      }),
      Notification.find(filter)
        .populate("sender", "name")
        .populate("classId", "className section")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
    ]);
    return res.json({
      success: true,
      data,
      total,
      unreadCount,
      page,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getUnreadCount = async (req, res) => {
  try {
    const count = await Notification.countDocuments({
      recipients: req.user.id,
      readBy: { $ne: req.user.id },
    });
    return res.json({ success: true, count });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.markAsRead = async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipients: req.user.id },
      { $addToSet: { readBy: req.user.id } },
      { new: true },
    );
    if (!notification) {
      return res.status(404).json({
        success: false,
        message: "Notification not found for this account",
      });
    }
    return res.json({ success: true, data: notification });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.markAllAsRead = async (req, res) => {
  try {
    const result = await Notification.updateMany(
      { recipients: req.user.id, readBy: { $ne: req.user.id } },
      { $addToSet: { readBy: req.user.id } },
    );
    return res.json({ success: true, modifiedCount: result.modifiedCount });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getNotificationHistory = async (req, res) => {
  try {
    if (!["admin", "teacher"].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Forbidden" });
    }
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
    const filter = req.user.role === "admin" ? {} : { sender: req.user.id };
    const search = String(req.query.search || "").trim();
    if (search) {
      const expression = new RegExp(escapeRegex(search), "i");
      filter.$or = [
        { title: expression },
        { message: expression },
      ];
    }
    if (req.query.classId) {
      if (!mongoose.Types.ObjectId.isValid(req.query.classId)) {
        return res.status(400).json({ success: false, message: "Invalid class" });
      }
      filter.classId = req.query.classId;
    }
    if (req.query.type) {
      const validTypes = [
        "broadcast",
        "all",
        "all_students",
        "all_teachers",
        "teachers",
        "students",
        "class",
        "individual",
      ];
      if (!validTypes.includes(req.query.type)) {
        return res.status(400).json({ success: false, message: "Invalid notification type" });
      }
      filter.type = req.query.type;
    }
    if (req.query.startDate || req.query.endDate) {
      filter.createdAt = {};
      if (req.query.startDate) {
        const startDate = new Date(`${req.query.startDate}T00:00:00.000Z`);
        if (Number.isNaN(startDate.getTime())) {
          return res.status(400).json({ success: false, message: "Invalid start date" });
        }
        filter.createdAt.$gte = startDate;
      }
      if (req.query.endDate) {
        const endDate = new Date(`${req.query.endDate}T23:59:59.999Z`);
        if (Number.isNaN(endDate.getTime())) {
          return res.status(400).json({ success: false, message: "Invalid end date" });
        }
        filter.createdAt.$lte = endDate;
      }
    }
    const [total, data] = await Promise.all([
      Notification.countDocuments(filter),
      Notification.find(filter)
        .populate("sender", "name")
        .populate("classId", "className section")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
    ]);
    return res.json({
      success: true,
      data,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.deleteNotification = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({ success: false, message: "Only administrators can delete notification records" });
    }
    const notification = await Notification.findByIdAndDelete(req.params.id);
    if (!notification) {
      return res.status(404).json({ success: false, message: "Notification not found" });
    }
    return res.json({ success: true, message: "Notification deleted" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
