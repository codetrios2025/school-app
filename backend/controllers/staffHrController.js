const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const mongoose = require("mongoose");
const User = require("../models/User");
const Staff = require("../models/Staff");
const Role = require("../models/Role");
const StaffAttendance = require("../models/StaffAttendance");
const StaffAttendanceMonthLock = require("../models/StaffAttendanceMonthLock");
const StaffAttendanceSettings = require("../models/StaffAttendanceSettings");
const LeaveType = require("../models/LeaveType");
const LeaveBalance = require("../models/LeaveBalance");
const LeaveRequest = require("../models/LeaveRequest");
const LeaveAttachment = require("../models/LeaveAttachment");
const LeaveSettings = require("../models/LeaveSettings");
const TimetableEntry = require("../models/TimetableEntry");
const { getDayOff, getDaysOff } = require("../services/calendarEvents");
const { writeAuditEntry } = require("../services/auditService");
const { createUserNotifications } = require("../services/userNotifications");
const { queueAutomaticAlert } = require("../services/communication");
const { getSystemRoleId } = require("../utils/systemRole");
const { sendEmail } = require("../utils/sendEmail");
const { userWelcomeTemplate } = require("../utils/emailTemplates");
const { validatePhone } = require("../utils/contactValidation");
const { dateKey: employmentDateKey, employmentStatus, isWithinEmployment } = require("../services/employment");
const { findEmploymentConflicts } = require("../services/employmentRecords");
const { uploadDirectory, removeUploadedFile } = require("../middleware/teacherUpload");
const { removeUploadedAttachment } = require("../middleware/leaveAttachmentUpload");
const {
  DEFAULT_LEAVE_TYPE_NAMES,
  calculateLeaveDays,
  dateKeyInTimezone,
  dateRange,
  formatAttendanceStatus,
  parseCsv,
  parseDateKey,
  suggestAttendanceStatus,
} = require("../services/staffHr");

const activeFilter = { $or: [{ status: "active" }, { status: { $exists: false } }] };
const tenant = (req) => ({
  organizationId: req.user.organizationId,
  branchId: req.user.branchId || null,
});
const idOf = (value) => String(value?._id || value || "");
const sendError = (res, error, fallback) => {
  if (!error.status) console.error(`[staff HR] ${fallback}: ${error.message}`);
  return res.status(error.status || 500).json({
    success: false,
    message: error.status ? error.message : fallback,
  });
};
const photoDetails = (file) => file && ({
  originalName: path.basename(file.originalname.replace(/\\/g, "/")).slice(0, 255),
  filename: file.filename,
  mimeType: file.mimetype,
  size: file.size,
});
const removeStoredPhoto = (photo) => {
  if (!photo?.filename || path.basename(photo.filename) !== photo.filename) return;
  fs.unlink(path.join(uploadDirectory, photo.filename), (error) => {
    if (error && error.code !== "ENOENT") console.error("Unable to remove staff photo:", error.message);
  });
};
const makeTemporaryPassword = () => crypto.randomBytes(12).toString("base64url");
const ensureAcademicYear = (req) => {
  if (!req.academicYear?._id) {
    throw Object.assign(new Error("An active academic year is required"), { status: 409 });
  }
  return req.academicYear;
};
const dateText = (date) => new Date(date).toISOString().slice(0, 10);
const assertEmploymentDate = (employee, date, label) => {
  if (isWithinEmployment(employee, date)) return;
  const joiningDate = employmentDateKey(employee.joiningDate || employee.teacherProfile?.joiningDate);
  const leavingDate = employmentDateKey(employee.leavingDate || employee.teacherProfile?.leavingDate);
  const message = joiningDate && date < joiningDate
    ? `${label} ${date} is before ${employee.name}'s joining date ${joiningDate}`
    : `${label} ${date} is after ${employee.name}'s leaving date ${leavingDate}`;
  throw Object.assign(new Error(message), { status: 400 });
};
const scopedEmployee = async (req, employeeType, employeeId, { activeOnly = false } = {}) => {
  const scope = {
    _id: employeeId,
    organizationId: req.user.organizationId,
    branchId: req.user.branchId || null,
    ...(activeOnly ? activeFilter : {}),
  };
  const employee = employeeType === "teacher"
    ? await User.findOne({ ...scope, role: "teacher" })
      .select("name email status teacherProfile.employeeId teacherProfile.phone teacherProfile.designation teacherProfile.department teacherProfile.joiningDate teacherProfile.leavingDate teacherProfile.photo")
    : employeeType === "staff"
      ? await Staff.findOne(scope)
      : null;
  if (!employee) throw Object.assign(new Error("Employee not found in this branch"), { status: 404 });
  return employee;
};
const employeeForUser = async (req) => {
  if (req.user.role === "teacher") {
    const teacher = await User.findOne({
      _id: req.user.id,
      role: "teacher",
      organizationId: req.user.organizationId,
      branchId: req.user.branchId || null,
      ...activeFilter,
    }).select("name email teacherProfile");
    if (!teacher) throw Object.assign(new Error("Employee profile not found"), { status: 404 });
    return { employeeType: "teacher", employee: teacher };
  }
  if (req.user.role === "staff") {
    const staff = await Staff.findOne({
      userId: req.user.id,
      organizationId: req.user.organizationId,
      branchId: req.user.branchId || null,
      ...activeFilter,
    });
    if (!staff) throw Object.assign(new Error("Employee profile not found"), { status: 404 });
    return { employeeType: "staff", employee: staff };
  }
  throw Object.assign(new Error("Employee self-service is only available to teachers and staff"), { status: 403 });
};
const attendanceSettings = async (req) => {
  const academicYear = ensureAcademicYear(req);
  const filter = { ...tenant(req), academicYearId: academicYear._id };
  const existing = await StaffAttendanceSettings.findOne(filter);
  if (existing) return existing;
  try {
    return await StaffAttendanceSettings.create(filter);
  } catch (error) {
    if (error.code !== 11000) throw error;
    const created = await StaffAttendanceSettings.findOne(filter);
    if (!created) throw error;
    return created;
  }
};
const getAllEmployees = async (req, activeOnly = true) => {
  const branch = tenant(req);
  const active = activeOnly ? activeFilter : {};
  const [teachers, staff] = await Promise.all([
    User.find({ ...branch, role: "teacher", ...active })
      .select("name email status teacherProfile.employeeId teacherProfile.phone teacherProfile.designation teacherProfile.department teacherProfile.joiningDate teacherProfile.leavingDate")
      .sort({ name: 1 }).lean(),
    Staff.find({ ...branch, ...active })
      .select("name email phone employeeId designation department joiningDate leavingDate status")
      .sort({ name: 1 }).lean(),
  ]);
  return [
    ...teachers.map((user) => ({
      _id: String(user._id),
      employeeType: "teacher",
      name: user.name,
      email: user.email,
      phone: user.teacherProfile?.phone || user.phone || "",
      employeeId: user.teacherProfile?.employeeId || "",
      designation: user.teacherProfile?.designation || "Teacher",
      department: user.teacherProfile?.department || "",
      joiningDate: employmentDateKey(user.teacherProfile?.joiningDate) || null,
      leavingDate: employmentDateKey(user.teacherProfile?.leavingDate) || null,
      status: user.status || "active",
    })),
    ...staff.map((employee) => ({
      _id: String(employee._id),
      employeeType: "staff",
      name: employee.name,
      email: employee.email,
      phone: employee.phone,
      employeeId: employee.employeeId,
      designation: employee.designation,
      department: employee.department,
      joiningDate: employmentDateKey(employee.joiningDate) || null,
      leavingDate: employmentDateKey(employee.leavingDate) || null,
      status: employee.status,
    })),
  ].sort((left, right) => left.name.localeCompare(right.name));
};
const monthLock = (req, month) => StaffAttendanceMonthLock.findOne({
  ...tenant(req),
  academicYearId: ensureAcademicYear(req)._id,
  month,
});
const getHrRecipientIds = async (req, module) => {
  const roleIds = await Role.find({
    $or: [
      { organizationId: req.user.organizationId },
      { organizationId: null },
    ],
    $and: [{
      $or: [
        { name: { $in: ["Org Admin", "Branch Admin", "HR Manager", "Admin"] } },
        { permissions: { $elemMatch: { module, action: { $in: ["view", "edit"] } } } },
      ],
    }],
  }).distinct("_id");
  const branch = req.user.branchId || null;
  const users = await User.find({
    organizationId: req.user.organizationId,
    ...activeFilter,
    $or: [
      { branchId: branch },
      { branchIds: branch },
      { roleId: { $in: roleIds } },
    ],
  }).select("_id").lean();
  return users.map(({ _id }) => String(_id));
};
const notify = async (req, recipientIds, { category, title, message, link, alertKey, variables = {} }) => {
  const recipients = [...new Set((recipientIds || []).filter((id) => id && id !== req.user.id).map(String))];
  if (!recipients.length) return;
  await createUserNotifications({
    recipientIds: recipients,
    category,
    title,
    message,
    link,
    organizationId: req.user.organizationId,
    branchId: req.user.branchId || null,
    io: req.app.get("io"),
  });
  if (alertKey) {
    const users = await User.find({ _id: { $in: recipients } })
      .select("name email phone role").lean();
    await queueAutomaticAlert({
      organizationId: req.user.organizationId,
      branchId: req.user.branchId || null,
      academicYearId: req.academicYear?._id || null,
      key: alertKey,
      recipients: users.map((user) => ({
        userId: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
      })),
      title,
      variables,
      channels: ["email"],
      externalOnly: true,
      io: req.app.get("io"),
    });
  }
};
const ensureLeaveDefaults = async (req) => {
  const branch = tenant(req);
  for (const name of DEFAULT_LEAVE_TYPE_NAMES) {
    await LeaveType.updateOne(
      { ...branch, name },
      { $setOnInsert: {
        daysPerYear: 0,
        paid: name !== "Unpaid",
        carryForwardLimit: 0,
        halfDayAllowed: !["Maternity", "Paternity"].includes(name),
        documentRequiredAfterDays: 0,
        applicableTo: ["teacher", "staff"],
        accrual: "yearly",
        active: true,
      } },
      { upsert: true },
    );
  }
};
const leaveSettingsFor = async (req) => {
  const filter = tenant(req);
  const existing = await LeaveSettings.findOne(filter);
  if (existing) return existing;
  try {
    return await LeaveSettings.create(filter);
  } catch (error) {
    if (error.code !== 11000) throw error;
    const created = await LeaveSettings.findOne(filter);
    if (!created) throw error;
    return created;
  }
};
const leavePeriodFor = (req, fromDate, settings) => {
  const year = Number(fromDate.slice(0, 4));
  if (settings.yearBasis === "calendar") return { year, academicYearId: null };
  const academicYear = ensureAcademicYear(req);
  const start = dateText(academicYear.startDate);
  const end = dateText(academicYear.endDate);
  if (fromDate < start || fromDate > end) {
    throw Object.assign(new Error("Leave dates must be within the selected academic year"), { status: 400 });
  }
  return { year: Number(start.slice(0, 4)), academicYearId: academicYear._id };
};
const leaveBalanceFor = async (req, {
  employeeType, employeeId, leaveType, period, employee, leaveSettings, initialize = true,
}) => {
  const branch = tenant(req);
  let balance = await LeaveBalance.findOne({
    ...branch,
    year: period.year,
    employeeType,
    employeeId,
    leaveTypeId: leaveType._id,
  });
  if (balance || !initialize) return balance;

  const previous = await LeaveBalance.findOne({
    ...branch,
    year: period.year - 1,
    employeeType,
    employeeId,
    leaveTypeId: leaveType._id,
  }).lean();
  const opening = Math.min(Number(previous?.balance) || 0, Number(leaveType.carryForwardLimit) || 0);
  const now = new Date();
  let proratedFromDate = null;
  let yearlyAccrual = Number(leaveType.daysPerYear) || 0;
  const isProratableYearlyLeave = leaveType.accrual === "yearly" &&
    ["casual", "other"].includes(String(leaveType.name || "").trim().toLowerCase());
  if (isProratableYearlyLeave && (leaveSettings || await leaveSettingsFor(req)).prorateNewJoiners !== false) {
    const joiningDate = employmentDateKey(employee?.joiningDate || employee?.teacherProfile?.joiningDate);
    const periodStart = period.academicYearId
      ? dateText(req.academicYear.startDate)
      : `${period.year}-01-01`;
    const periodEnd = period.academicYearId
      ? dateText(req.academicYear.endDate)
      : `${period.year}-12-31`;
    if (joiningDate && joiningDate > periodStart && joiningDate <= periodEnd) {
      const startMonth = Number(joiningDate.slice(5, 7));
      const endMonth = Number(periodEnd.slice(5, 7));
      const remainingMonths = (Number(periodEnd.slice(0, 4)) - Number(joiningDate.slice(0, 4))) * 12 +
        endMonth - startMonth + 1;
      yearlyAccrual = Math.round(((yearlyAccrual * remainingMonths) / 12) * 2) / 2;
      proratedFromDate = new Date(`${joiningDate}T00:00:00.000Z`);
    }
  }
  const accrued = leaveType.accrual === "monthly"
    ? Math.round((Number(leaveType.daysPerYear) / 12) * Math.max(0, Math.min(12, now.getMonth() + 1)) * 100) / 100
    : yearlyAccrual;
  try {
    balance = await LeaveBalance.create({
      ...branch,
      academicYearId: period.academicYearId,
      year: period.year,
      employeeType,
      employeeId,
      leaveTypeId: leaveType._id,
      opening,
      accrued,
      proratedFromDate,
      used: 0,
      balance: opening + accrued,
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
    balance = await LeaveBalance.findOne({
      ...branch,
      year: period.year,
      employeeType,
      employeeId,
      leaveTypeId: leaveType._id,
    });
  }
  return balance;
};
const daysOffFor = async (req, fromDate, toDate) => getDaysOff({
  organizationId: req.user.organizationId,
  branchId: req.user.branchId || null,
  academicYearId: req.academicYear?._id,
  fromDate,
  toDate,
});
const auditAction = (action) => {
  if (action.includes("export")) return "export";
  if (action.includes("download")) return "download";
  if (action.includes("removed") || action.includes("deleted")) return "delete";
  if (action.includes("cancel")) return "cancel";
  if (action.includes("reject")) return "reject";
  if (action.includes("approve")) return "approve";
  if (action.includes("created") || action.includes("requested") ||
      action.includes("marked") || action.includes("added_after_lock") ||
      action.includes("checked_in")) return "create";
  return "update";
};
const writeAudit = (req, input) => writeAuditEntry({
  ...req.user,
  actorId: req.user.id,
  actorName: req.user.name,
  actorRole: req.user.roleName,
  ipAddress: req.ip,
  userAgent: req.get?.("user-agent") || "",
}, { ...input, action: auditAction(input.action) });

exports.listEmployees = async (req, res) => {
  try {
    const data = await getAllEmployees(req, true);
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load branch employees");
  }
};

exports.listStaff = async (req, res) => {
  try {
    const data = await Staff.find(tenant(req))
      .select("-photo.filename")
      .sort({ name: 1 }).lean();
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load staff");
  }
};

exports.createStaff = async (req, res) => {
  let user = null;
  let temporaryPassword = "";
  try {
    const { name, email, phone = "", employeeId, designation, department = "", joiningDate, leavingDate = null, createLogin = false } = req.body;
    const normalizedEmail = String(email || "").trim().toLowerCase();
    const phoneError = validatePhone(phone, "Phone", true);
    const validJoiningDate = parseDateKey(String(joiningDate || "").slice(0, 10));
    const hasLeavingDate = leavingDate != null && String(leavingDate).trim() !== "";
    const validLeavingDate = hasLeavingDate ? parseDateKey(String(leavingDate).trim().slice(0, 10)) : null;
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
        !employeeId || !designation || !validJoiningDate || (hasLeavingDate && !validLeavingDate) ||
        (validLeavingDate && validLeavingDate < validJoiningDate) || phoneError) {
      removeUploadedFile(req.file);
      return res.status(400).json({
        success: false,
        message: phoneError || (validLeavingDate && validLeavingDate < validJoiningDate
          ? "Leaving date cannot be before the joining date"
          : hasLeavingDate && !validLeavingDate
            ? "Leaving date must be a valid date"
            : "Name, valid email, employee ID, designation, and joining date are required"),
      });
    }
    if (createLogin) {
      temporaryPassword = makeTemporaryPassword();
      const roleId = await getSystemRoleId("Staff");
      user = await User.create({
        name,
        email: normalizedEmail,
        phone,
        password: temporaryPassword,
        role: "staff",
        roleId,
        organizationId: req.user.organizationId,
        branchId: req.user.branchId || null,
        schoolId: req.user.branchId || null,
        branchIds: req.user.branchId ? [req.user.branchId] : [],
        defaultBranchId: req.user.branchId || null,
        status: "active",
        loginEnabled: true,
        mustChangePassword: true,
      });
    }
    const staff = await Staff.create({
      ...tenant(req),
      employeeId,
      name,
      email: normalizedEmail,
      phone,
      designation,
      department,
      joiningDate,
      leavingDate: validLeavingDate || null,
      ...(req.file && { photo: photoDetails(req.file) }),
      userId: user?._id || null,
      loginEnabled: Boolean(user),
    });
    let credentialsSent = false;
    if (user) {
      try {
        await sendEmail({
          email: user.email,
          subject: "Your staff portal account",
          message: userWelcomeTemplate({
            name: user.name,
            email: user.email,
            password: temporaryPassword,
            loginUrl: `${process.env.FRONTEND_URL}/`,
          }),
        });
        credentialsSent = true;
      } catch (emailError) {
        console.error("Unable to send staff credentials:", emailError.message);
      }
    }
    await writeAudit(req, {
      action: "staff_created",
      module: "staff",
      entityType: "Staff",
      entityId: staff._id,
      summary: `Created staff profile for ${staff.name}`,
      after: staff,
    });
    return res.status(201).json({
      success: true,
      data: staff,
      loginEnabled: Boolean(user),
      credentialsSent,
      ...(user && !credentialsSent ? { message: "Staff profile created, but the login email could not be sent" } : {}),
    });
  } catch (error) {
    removeUploadedFile(req.file);
    if (user?._id) await User.deleteOne({ _id: user._id, organizationId: req.user.organizationId });
    if (error.code === 11000) return res.status(409).json({ success: false, message: "Employee ID, email, or login account is already in use" });
    return sendError(res, error, "Unable to create staff profile");
  }
};

exports.updateStaff = async (req, res) => {
  try {
    const staff = await Staff.findOne({ _id: req.params.id, ...tenant(req) });
    if (!staff) return res.status(404).json({ success: false, message: "Staff member not found" });
    const before = staff.toObject();
    if (req.body.phone !== undefined) {
      const phoneError = validatePhone(req.body.phone, "Phone", true);
      if (phoneError) return res.status(400).json({ success: false, message: phoneError });
    }
    const nextJoiningDate = req.body.joiningDate === undefined
      ? employmentDateKey(staff.joiningDate)
      : employmentDateKey(req.body.joiningDate);
    const nextLeavingDate = req.body.leavingDate === undefined
      ? employmentDateKey(staff.leavingDate)
      : String(req.body.leavingDate ?? "").trim()
        ? employmentDateKey(req.body.leavingDate)
        : "";
    if (!nextJoiningDate || (String(req.body.leavingDate ?? "").trim() && !nextLeavingDate)) {
      return res.status(400).json({ success: false, message: "Joining and leaving dates must use valid YYYY-MM-DD dates" });
    }
    if (nextLeavingDate && nextLeavingDate < nextJoiningDate) {
      return res.status(400).json({ success: false, message: "Leaving date cannot be before the joining date" });
    }
    const joiningDateMovedLater = Boolean(req.body.joiningDate !== undefined &&
      nextJoiningDate > employmentDateKey(staff.joiningDate));
    const leavingDateMovedEarlier = Boolean(req.body.leavingDate && nextLeavingDate &&
      (!staff.leavingDate || nextLeavingDate < employmentDateKey(staff.leavingDate)));
    if (joiningDateMovedLater || leavingDateMovedEarlier) {
      const conflicts = await findEmploymentConflicts({
        ...tenant(req),
        employeeType: "staff",
        employeeId: staff._id,
        joiningDate: nextJoiningDate,
        leavingDate: nextLeavingDate || undefined,
      });
      if (conflicts.attendance || conflicts.leave) {
        return res.status(409).json({
          success: false,
          code: "EMPLOYMENT_DATE_CONFLICT",
          message: `Cannot change employment dates: ${conflicts.attendance} attendance record(s) and ${conflicts.leave} leave request(s) would fall outside employment dates.`,
          conflicts,
          action: { label: "Review records before joining", path: `/staff-attendance?view=employment-conflicts&employeeId=${staff._id}` },
        });
      }
    }
    const fields = ["employeeId", "name", "email", "phone", "designation", "department", "joiningDate", "leavingDate", "status"];
    for (const field of fields) {
      if (req.body[field] !== undefined) staff[field] = req.body[field];
    }
    if (req.body.leavingDate !== undefined && !nextLeavingDate) staff.leavingDate = null;
    if (req.file) staff.photo = photoDetails(req.file);
    await staff.save();
    if (staff.userId) {
      await User.updateOne(
        { _id: staff.userId, organizationId: req.user.organizationId, branchId: req.user.branchId || null },
        { $set: { name: staff.name, email: staff.email, phone: staff.phone, status: staff.status } },
        { runValidators: true },
      );
    }
    if (req.file) removeStoredPhoto(before.photo);
    await writeAudit(req, {
      action: "staff_updated",
      module: "staff",
      entityType: "Staff",
      entityId: staff._id,
      summary: `Updated staff profile for ${staff.name}`,
      before,
      after: staff,
      fields,
    });
    return res.json({ success: true, data: staff });
  } catch (error) {
    removeUploadedFile(req.file);
    if (error.code === 11000) return res.status(409).json({ success: false, message: "Employee ID or email is already in use" });
    return sendError(res, error, "Unable to update staff profile");
  }
};

exports.deactivateStaff = async (req, res) => {
  try {
    const staff = await Staff.findOneAndUpdate(
      { _id: req.params.id, ...tenant(req) },
      { $set: { status: "inactive", loginEnabled: false } },
      { returnDocument: "after" },
    );
    if (!staff) return res.status(404).json({ success: false, message: "Staff member not found" });
    if (staff.userId) await User.updateOne({ _id: staff.userId, organizationId: req.user.organizationId }, { $set: { status: "inactive", loginEnabled: false } });
    await writeAudit(req, {
      action: "staff_deactivated",
      module: "staff",
      entityType: "Staff",
      entityId: staff._id,
      summary: `Deactivated staff profile for ${staff.name}`,
      after: { status: staff.status, loginEnabled: staff.loginEnabled },
    });
    return res.json({ success: true, data: staff });
  } catch (error) {
    return sendError(res, error, "Unable to deactivate staff profile");
  }
};

exports.getStaffPhoto = async (req, res) => {
  try {
    const staff = await Staff.findOne({ _id: req.params.id, ...tenant(req) }).select("photo");
    if (!staff?.photo?.filename || path.basename(staff.photo.filename) !== staff.photo.filename) {
      return res.status(404).json({ success: false, message: "Staff photo not found" });
    }
    const photoPath = path.join(uploadDirectory, staff.photo.filename);
    if (!fs.existsSync(photoPath)) return res.status(404).json({ success: false, message: "Staff photo not found" });
    res.type(staff.photo.mimeType);
    return fs.createReadStream(photoPath).pipe(res);
  } catch (error) {
    return sendError(res, error, "Unable to load staff photo");
  }
};

exports.getAttendanceSettings = async (req, res) => {
  try {
    return res.json({ success: true, data: await attendanceSettings(req) });
  } catch (error) {
    return sendError(res, error, "Unable to load staff attendance settings");
  }
};

exports.updateAttendanceSettings = async (req, res) => {
  try {
    const settings = await attendanceSettings(req);
    const allowed = ["shiftStartTime", "shiftEndTime", "graceMinutes", "halfDayHours", "selfCheckInEnabled", "timezone"];
    const before = settings.toObject();
    for (const key of allowed) if (req.body[key] !== undefined) settings[key] = req.body[key];
    await settings.save();
    await writeAudit(req, {
      action: "staff_attendance_settings_updated",
      module: "staff_attendance",
      entityType: "StaffAttendanceSettings",
      entityId: settings._id,
      summary: "Updated staff attendance settings",
      before,
      after: settings,
      fields: allowed,
    });
    return res.json({ success: true, data: settings });
  } catch (error) {
    return sendError(res, error, "Unable to save staff attendance settings");
  }
};

exports.getTodayAttendance = async (req, res) => {
  try {
    const academicYear = ensureAcademicYear(req);
    const settings = await attendanceSettings(req);
    const date = req.query.date || dateKeyInTimezone(new Date(), settings.timezone);
    if (!parseDateKey(date)) return res.status(400).json({ success: false, message: "Date must use YYYY-MM-DD" });
    const [dayOff, employees, records, lock] = await Promise.all([
      getDayOff({ ...tenant(req), academicYearId: academicYear._id, date }),
      getAllEmployees(req, false),
      StaffAttendance.find({ ...tenant(req), academicYearId: academicYear._id, date }).lean(),
      monthLock(req, date.slice(0, 7)),
    ]);
    const recordMap = new Map(records.map((record) => [`${record.employeeType}:${record.employeeId}`, record]));
    const relevantEmployees = employees.filter((employee) =>
      employee.status === "active" ||
      employmentStatus(employee, date) !== "employed");
    const categorized = relevantEmployees.map((employee) => {
      const employment = employmentStatus(employee, date);
      const attendance = recordMap.get(`${employee.employeeType}:${employee._id}`) || null;
      return {
        ...employee,
        attendance,
        employmentStatus: employment,
        status: employment !== "employed"
          ? employment
          : dayOff
            ? dayOff.isHoliday ? "holiday" : "weekly_off"
            : attendance?.status || "not_marked",
        dayOff: dayOff?.title || "",
        editable: employment === "employed" && employee.status === "active" &&
          !dayOff && attendance?.status !== "on_leave",
      };
    });
    return res.json({
      success: true,
      data: categorized.filter((employee) => employee.employmentStatus === "employed"),
      notYetJoined: categorized.filter((employee) => employee.employmentStatus === "not_joined"),
      leftOrganization: categorized.filter((employee) => employee.employmentStatus === "left"),
      date,
      dayOff,
      settings,
      locked: Boolean(lock),
    });
  } catch (error) {
    return sendError(res, error, "Unable to load staff attendance");
  }
};

exports.markAttendance = async (req, res) => {
  try {
    const academicYear = ensureAcademicYear(req);
    const { date, entries, reason = "" } = req.body;
    if (!parseDateKey(date) || !Array.isArray(entries) || !entries.length) {
      return res.status(400).json({ success: false, message: "A valid date and attendance entries are required" });
    }
    const dayOff = await getDayOff({ ...tenant(req), academicYearId: academicYear._id, date });
    if (dayOff) return res.status(409).json({ success: false, message: `${dayOff.title} is not editable` });
    const lock = await monthLock(req, date.slice(0, 7));
    const resolvedEntries = [];
    for (const entry of entries) {
      if (!["teacher", "staff"].includes(entry.employeeType) ||
          !["present", "absent", "half_day", "late"].includes(entry.status)) {
        return res.status(400).json({ success: false, message: "Invalid employee or attendance status" });
      }
      const employee = await scopedEmployee(req, entry.employeeType, entry.employeeId, { activeOnly: true });
      assertEmploymentDate(employee, date, "Attendance date");
      resolvedEntries.push({ entry, employee });
    }
    const results = [];
    for (const { entry, employee } of resolvedEntries) {
      const changeReason = String(entry.reason || reason || "").trim();
      if (lock && !changeReason) {
        throw Object.assign(new Error("This attendance month is locked. Enter a reason to make an audited edit."), { status: 409 });
      }
      const filter = {
        ...tenant(req),
        academicYearId: academicYear._id,
        date,
        employeeType: entry.employeeType,
        employeeId: employee._id,
      };
      const existing = await StaffAttendance.findOne(filter);
      if (existing?.status === "on_leave") {
        return res.status(409).json({ success: false, message: `${employee.name} is on approved leave and cannot be manually marked` });
      }
      if (existing?.source === "self_check_in" && existing.status !== entry.status && !changeReason) {
        return res.status(400).json({ success: false, message: `Enter a reason to correct ${employee.name}'s suggested attendance status` });
      }
      const before = existing?.toObject() || null;
      const attendance = await StaffAttendance.findOneAndUpdate(
        filter,
        { $set: {
          status: entry.status,
          reason: changeReason,
          markedBy: req.user.id,
          source: "manual",
          leaveRequestId: null,
        } },
        { returnDocument: "after", upsert: true, runValidators: true, setDefaultsOnInsert: true },
      );
      await writeAudit(req, {
        action: before ? "staff_attendance_updated" : lock ? "staff_attendance_added_after_lock" : "staff_attendance_marked",
        module: "staff_attendance",
        entityType: "StaffAttendance",
        entityId: attendance._id,
        summary: `${before ? "Updated" : "Marked"} attendance for ${employee.name} on ${date}`,
        before,
        after: attendance,
        fields: ["status", "reason", "markedBy"],
      });
      results.push(attendance);
    }
    return res.json({ success: true, data: results });
  } catch (error) {
    return sendError(res, error, "Unable to save staff attendance");
  }
};

exports.getAttendanceRegister = async (req, res) => {
  try {
    const academicYear = ensureAcademicYear(req);
    const month = String(req.query.month || "");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ success: false, message: "Month must use YYYY-MM" });
    const [allEmployees, records, lock] = await Promise.all([
      getAllEmployees(req, false),
      StaffAttendance.find({
        ...tenant(req),
        academicYearId: academicYear._id,
        date: { $gte: `${month}-01`, $lte: `${month}-${new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()}` },
      }).lean(),
      monthLock(req, month),
    ]);
    const employees = allEmployees.filter((employee) =>
      employee.status === "active" || Boolean(employee.leavingDate));
    const lastDay = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
    const fromDate = `${month}-01`;
    const toDate = `${month}-${String(lastDay).padStart(2, "0")}`;
    const daysOff = await daysOffFor(req, fromDate, toDate);
    const dayCount = dateRange(fromDate, toDate);
    const recordMap = new Map(records.map((item) => [`${item.employeeType}:${item.employeeId}:${item.date}`, item]));
    const data = employees.map((employee) => {
      const days = dayCount.map((date) => {
        const dayOff = daysOff.get(date);
        const record = recordMap.get(`${employee.employeeType}:${employee._id}:${date}`);
        const employment = employmentStatus(employee, date);
        return {
          date,
          status: employment !== "employed"
            ? employment
            : dayOff ? (dayOff.isHoliday ? "holiday" : "weekly_off") : record?.status || "not_marked",
          editable: employment === "employed" && !dayOff && record?.status !== "on_leave",
          record: employment === "employed" ? record || null : null,
        };
      });
      const summary = Object.fromEntries(["present", "absent", "half_day", "late", "on_leave", "holiday", "weekly_off"].map((status) => [
        status,
        days.filter((day) => day.status === status).length,
      ]));
      summary.workingDays = days.filter((day) =>
        day.status !== "not_joined" && day.status !== "left" &&
        !["holiday", "weekly_off"].includes(day.status)).length;
      summary.presentPercentage = summary.workingDays
        ? Math.round((summary.present + summary.late + summary.half_day * 0.5) / summary.workingDays * 100)
        : 0;
      summary.absentPercentage = summary.workingDays
        ? Math.round(summary.absent / summary.workingDays * 100)
        : 0;
      return { ...employee, days, summary };
    });
    return res.json({ success: true, data, month, days: dayCount, locked: Boolean(lock), lock });
  } catch (error) {
    return sendError(res, error, "Unable to load monthly staff register");
  }
};

exports.getEmploymentConflicts = async (req, res) => {
  try {
    const employees = await getAllEmployees(req, false);
    const employeeByKey = new Map(employees.map((employee) => [
      `${employee.employeeType}:${employee._id}`,
      employee,
    ]));
    const filter = tenant(req);
    if (req.query.employeeId && mongoose.Types.ObjectId.isValid(req.query.employeeId)) {
      filter.employeeId = req.query.employeeId;
    }
    const [attendance, requests] = await Promise.all([
      StaffAttendance.find(filter).sort({ date: 1 }).lean(),
      LeaveRequest.find(filter).sort({ fromDate: 1 }).lean(),
    ]);
    const data = [];
    for (const record of attendance) {
      if (record.source === "leave") continue;
      const employee = employeeByKey.get(`${record.employeeType}:${record.employeeId}`);
      if (!employee || isWithinEmployment(employee, record.date)) continue;
      data.push({
        recordType: "attendance",
        recordId: String(record._id),
        employeeName: employee.name,
        employeeType: record.employeeType,
        employeeId: employee.employeeId,
        date: record.date,
        status: formatAttendanceStatus(record.status),
        violation: employmentStatus(employee, record.date),
      });
    }
    for (const request of requests) {
      const employee = employeeByKey.get(`${request.employeeType}:${request.employeeId}`);
      if (!employee) continue;
      const invalidDate = dateRange(request.fromDate, request.toDate)
        .find((date) => !isWithinEmployment(employee, date));
      if (!invalidDate) continue;
      data.push({
        recordType: "leave",
        recordId: String(request._id),
        employeeName: employee.name,
        employeeType: request.employeeType,
        employeeId: employee.employeeId,
        date: invalidDate,
        status: `Leave · ${request.status}`,
        violation: employmentStatus(employee, invalidDate),
      });
    }
    data.sort((left, right) => left.date.localeCompare(right.date) || left.employeeName.localeCompare(right.employeeName));
    return res.json({ success: true, data, count: data.length });
  } catch (error) {
    return sendError(res, error, "Unable to load records outside employment dates");
  }
};

exports.removeEmploymentConflicts = async (req, res) => {
  try {
    if (!["HR Manager", "Org Admin"].includes(req.user.roleName)) {
      return res.status(403).json({ success: false, message: "Only an HR Manager or Org Admin can remove these records" });
    }
    const { records, reason } = req.body || {};
    const removalReason = String(reason || "").trim();
    if (!Array.isArray(records) || !records.length || records.length > 500 ||
        !removalReason || removalReason.length > 500) {
      return res.status(400).json({ success: false, message: "Select records and provide a reason of 1–500 characters" });
    }
    const employees = await getAllEmployees(req, false);
    const employeeByKey = new Map(employees.map((employee) => [
      `${employee.employeeType}:${employee._id}`,
      employee,
    ]));
    const selected = [];
    for (const item of records) {
      if (!["attendance", "leave"].includes(item.recordType) || !mongoose.Types.ObjectId.isValid(item.recordId)) {
        return res.status(400).json({ success: false, message: "One or more selected records are invalid" });
      }
      const Model = item.recordType === "attendance" ? StaffAttendance : LeaveRequest;
      const record = await Model.findOne({ _id: item.recordId, ...tenant(req) }).lean();
      if (!record) return res.status(404).json({ success: false, message: "A selected record was not found in this branch" });
      const employee = employeeByKey.get(`${record.employeeType}:${record.employeeId}`);
      const dates = item.recordType === "attendance"
        ? [record.date]
        : dateRange(record.fromDate, record.toDate);
      if (!employee || dates.every((date) => isWithinEmployment(employee, date))) {
        return res.status(409).json({ success: false, message: "A selected record is no longer outside the employee's employment dates" });
      }
      selected.push({ recordType: item.recordType, record, employee });
    }
    for (const item of selected) {
      if (item.recordType === "attendance") {
        await StaffAttendance.deleteOne({ _id: item.record._id, ...tenant(req) });
        await writeAudit(req, {
          action: "staff_attendance_removed_pre_employment",
          module: "staff_attendance",
          entityType: "StaffAttendance",
          entityId: item.record._id,
          summary: `Removed out-of-employment attendance for ${item.employee.name} on ${item.record.date}`,
          after: { date: item.record.date, status: item.record.status, reason: removalReason },
        });
        continue;
      }
      if (item.record.status === "approved") {
        const leaveSettings = await leaveSettingsFor(req);
        const period = leavePeriodFor(req, item.record.fromDate, leaveSettings);
        const leaveType = await LeaveType.findOne({ _id: item.record.leaveTypeId, ...tenant(req) }).lean();
        if (leaveType?.paid && leaveType.name !== "Unpaid") {
          await LeaveBalance.updateOne({
            ...tenant(req),
            year: period.year,
            employeeType: item.record.employeeType,
            employeeId: item.record.employeeId,
            leaveTypeId: item.record.leaveTypeId,
          }, {
            $inc: { used: -item.record.days, balance: item.record.days },
          });
        }
      }
      await StaffAttendance.deleteMany({
        ...tenant(req),
        leaveRequestId: item.record._id,
        source: "leave",
      });
      await LeaveAttachment.deleteOne({ ...tenant(req), requestId: item.record._id });
      await LeaveRequest.deleteOne({ _id: item.record._id, ...tenant(req) });
      await writeAudit(req, {
        action: "leave_record_removed_pre_employment",
        module: "leave",
        entityType: "LeaveRequest",
        entityId: item.record._id,
        summary: `Removed out-of-employment leave record for ${item.employee.name}`,
        after: {
          fromDate: item.record.fromDate,
          toDate: item.record.toDate,
          status: item.record.status,
          reason: removalReason,
        },
      });
    }
    return res.json({ success: true, data: { removed: selected.length } });
  } catch (error) {
    return sendError(res, error, "Unable to remove selected employment-date records");
  }
};

exports.lockAttendanceMonth = async (req, res) => {
  try {
    const academicYear = ensureAcademicYear(req);
    const { month, reason = "" } = req.body;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || "")) return res.status(400).json({ success: false, message: "Month must use YYYY-MM" });
    const lock = await StaffAttendanceMonthLock.findOneAndUpdate(
      { ...tenant(req), academicYearId: academicYear._id, month },
      { $set: { lockedAt: new Date(), lockedBy: req.user.id, reason: String(reason).trim() } },
      { returnDocument: "after", upsert: true, setDefaultsOnInsert: true },
    );
    await writeAudit(req, {
      action: "staff_attendance_month_locked",
      module: "staff_attendance",
      entityType: "StaffAttendanceMonthLock",
      entityId: lock._id,
      summary: `Locked staff attendance for ${month}`,
      after: lock,
    });
    return res.json({ success: true, data: lock });
  } catch (error) {
    return sendError(res, error, "Unable to lock staff attendance month");
  }
};

exports.previewAttendanceImport = async (req, res) => {
  try {
    const { date, csv } = req.body;
    if (!parseDateKey(date) || typeof csv !== "string" || csv.length > 2_000_000) {
      return res.status(400).json({ success: false, message: "Provide a valid date and CSV under 2 MB" });
    }
    const rows = parseCsv(csv);
    if (!rows.length) return res.status(400).json({ success: false, message: "CSV must include an Employee ID and Status header with at least one row" });
    const dayOff = await getDayOff({
      ...tenant(req),
      academicYearId: ensureAcademicYear(req)._id,
      date,
    });
    const byEmployeeId = new Map((await getAllEmployees(req, true)).map((item) => [item.employeeId.toUpperCase(), item]));
    const data = rows.map((row, index) => {
      const employee = byEmployeeId.get(String(row.employeeid || "").toUpperCase());
      const status = String(row.status || "").toLowerCase().replace(/\s+/g, "_");
      const validStatus = ["present", "absent", "half_day", "late"].includes(status);
      const employment = employee ? employmentStatus(employee, date) : "";
      return {
        rowNumber: index + 2,
        employeeId: row.employeeid || "",
        employee: employee || null,
        status: validStatus ? status : "",
        error: dayOff ? `${dayOff.title} is not editable` : !employee ? "Employee ID was not found in this branch" :
          employment === "not_joined" ? `Attendance date is before joining date ${employmentDateKey(employee.joiningDate)}` :
            employment === "left" ? `Attendance date is after leaving date ${employmentDateKey(employee.leavingDate)}` :
              !validStatus ? "Status must be Present, Absent, Half day, or Late" : "",
      };
    });
    return res.json({ success: true, data, validCount: data.filter((item) => !item.error).length });
  } catch (error) {
    return sendError(res, error, "Unable to preview attendance CSV");
  }
};

exports.checkIn = async (req, res) => {
  try {
    const settings = await attendanceSettings(req);
    if (!settings.selfCheckInEnabled) return res.status(403).json({ success: false, message: "Employee check-in is disabled by your school" });
    const academicYear = ensureAcademicYear(req);
    const { employeeType, employee } = await employeeForUser(req);
    const now = new Date();
    const date = dateKeyInTimezone(now, settings.timezone);
    assertEmploymentDate(employee, date, "Check-in date");
    if (await getDayOff({ ...tenant(req), academicYearId: academicYear._id, date })) {
      return res.status(409).json({ success: false, message: "Check-in is unavailable on a holiday or weekly off" });
    }
    if (await monthLock(req, date.slice(0, 7))) return res.status(409).json({ success: false, message: "This attendance month is locked" });
    const filter = {
      ...tenant(req),
      academicYearId: academicYear._id,
      date,
      employeeType,
      employeeId: employee._id,
    };
    const existing = await StaffAttendance.findOne(filter);
    if (existing) return res.status(409).json({ success: false, message: "You have already checked in today" });
    const attendance = await StaffAttendance.create({
      ...filter,
      status: suggestAttendanceStatus(now, settings),
      checkIn: now,
      markedBy: req.user.id,
      source: "self_check_in",
    });
    await writeAudit(req, {
      action: "staff_checked_in",
      module: "staff_attendance",
      entityType: "StaffAttendance",
      entityId: attendance._id,
      summary: `${employee.name} checked in`,
      after: { date, status: attendance.status, checkIn: now },
      fields: ["date", "status", "checkIn"],
    });
    return res.status(201).json({ success: true, data: attendance });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: "You have already checked in today" });
    return sendError(res, error, "Unable to check in");
  }
};

exports.checkOut = async (req, res) => {
  try {
    const settings = await attendanceSettings(req);
    if (!settings.selfCheckInEnabled) return res.status(403).json({ success: false, message: "Employee check-in is disabled by your school" });
    const academicYear = ensureAcademicYear(req);
    const { employeeType, employee } = await employeeForUser(req);
    const now = new Date();
    const date = dateKeyInTimezone(now, settings.timezone);
    assertEmploymentDate(employee, date, "Check-out date");
    const attendance = await StaffAttendance.findOne({
      ...tenant(req),
      academicYearId: academicYear._id,
      date,
      employeeType,
      employeeId: employee._id,
      source: "self_check_in",
    });
    if (!attendance?.checkIn) return res.status(409).json({ success: false, message: "Check in before checking out" });
    if (attendance.checkOut) return res.status(409).json({ success: false, message: "You have already checked out today" });
    const hours = (now.getTime() - attendance.checkIn.getTime()) / 3_600_000;
    attendance.checkOut = now;
    if (hours < settings.halfDayHours && attendance.status !== "late") attendance.status = "half_day";
    await attendance.save();
    await writeAudit(req, {
      action: "staff_checked_out",
      module: "staff_attendance",
      entityType: "StaffAttendance",
      entityId: attendance._id,
      summary: `${employee.name} checked out`,
      after: { date, status: attendance.status, checkOut: now },
      fields: ["date", "status", "checkOut"],
    });
    return res.json({ success: true, data: attendance });
  } catch (error) {
    return sendError(res, error, "Unable to check out");
  }
};

exports.getMyHr = async (req, res) => {
  try {
    const academicYear = ensureAcademicYear(req);
    const settings = await attendanceSettings(req);
    const { employeeType, employee } = await employeeForUser(req);
    const joiningDate = employmentDateKey(employee.joiningDate || employee.teacherProfile?.joiningDate);
    const leavingDate = employmentDateKey(employee.leavingDate || employee.teacherProfile?.leavingDate);
    const today = dateKeyInTimezone(new Date(), settings.timezone);
    const hasMonth = req.query.month !== undefined;
    const hasYear = req.query.year !== undefined;
    if (hasMonth !== hasYear) {
      return res.status(400).json({ success: false, message: "Month and year must be supplied together" });
    }
    const month = hasMonth ? Number(req.query.month) : Number(today.slice(5, 7));
    const year = hasYear ? Number(req.query.year) : Number(today.slice(0, 4));
    if (!Number.isInteger(month) || month < 1 || month > 12 ||
        !Number.isInteger(year) || year < 2000 || year > 2200) {
      return res.status(400).json({ success: false, message: "Choose a valid attendance month" });
    }
    const monthKey = `${year}-${String(month).padStart(2, "0")}`;
    const fromDate = `${monthKey}-01`;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const toDate = `${monthKey}-${String(lastDay).padStart(2, "0")}`;
    const settingsForLeave = await leaveSettingsFor(req);
    await ensureLeaveDefaults(req);
    const period = leavePeriodFor(req, today, settingsForLeave);
    const [attendance, todayRecord, requests, leaveTypes, daysOff] = await Promise.all([
      StaffAttendance.find({
        ...tenant(req),
        academicYearId: academicYear._id,
        employeeType,
        employeeId: employee._id,
        date: { $gte: fromDate, $lte: toDate },
      }).sort({ date: 1 }).lean(),
      StaffAttendance.findOne({
        ...tenant(req),
        academicYearId: academicYear._id,
        employeeType,
        employeeId: employee._id,
        date: today,
      }).lean(),
      LeaveRequest.find({
        ...tenant(req),
        employeeType,
        employeeId: employee._id,
      }).populate("leaveTypeId", "name paid").sort({ createdAt: -1 }).limit(500).lean(),
      LeaveType.find({ ...tenant(req), active: true }).sort({ name: 1 }).lean(),
      daysOffFor(req, fromDate, toDate),
    ]);
    const attendanceByDate = new Map(attendance.map((record) => [record.date, record]));
    const calendarDays = dateRange(fromDate, toDate).map((date) => {
      const record = attendanceByDate.get(date);
      const dayOff = daysOff.get(date) || null;
      return {
        date,
        status: joiningDate && date < joiningDate
          ? "not_joined"
          : leavingDate && date > leavingDate
            ? "left"
            : record?.status || (dayOff?.isHoliday ? "holiday" : dayOff?.isWeeklyOff ? "weekly_off" : null),
        employmentStatus: joiningDate && date < joiningDate ? "not_joined" : leavingDate && date > leavingDate ? "left" : "employed",
        checkIn: record?.checkIn || null,
        checkOut: record?.checkOut || null,
        dayOff,
      };
    });
    const balances = [];
    for (const leaveType of leaveTypes.filter((item) => item.applicableTo.includes(employeeType))) {
      const balance = await leaveBalanceFor(req, {
        employeeType,
        employeeId: employee._id,
        leaveType,
        period,
        employee,
        leaveSettings: settingsForLeave,
      });
      balances.push({
        ...leaveType,
        balance: balance?.balance || 0,
        used: balance?.used || 0,
        accrued: balance?.accrued || 0,
        opening: balance?.opening || 0,
        adjusted: balance?.adjusted || 0,
        prorated: Boolean(balance?.proratedFromDate),
        prorationNote: balance?.proratedFromDate
          ? `Prorated from joining date ${employmentDateKey(balance.proratedFromDate)}`
          : "",
        adjustments: balance?.adjustments || [],
        legacyAdjustmentReason: balance?.legacyAdjustmentReason ||
          (!balance?.adjustments?.length ? balance?.adjustmentReason : ""),
        legacyAdjustmentDate: balance?.legacyAdjustmentDate || (!balance?.adjustments?.length ? balance?.updatedAt : null),
      });
    }
    return res.json({
      success: true,
      data: {
        employee: {
          _id: String(employee._id),
          name: employee.name,
          employeeType,
          employeeId: employee.teacherProfile?.employeeId || employee.employeeId || "",
          designation: employee.teacherProfile?.designation || employee.designation ||
            (employeeType === "teacher" ? "Teacher" : "Staff"),
          department: employee.teacherProfile?.department || employee.department || "",
          joiningDate: employee.teacherProfile?.joiningDate || employee.joiningDate || null,
          leavingDate: employee.teacherProfile?.leavingDate || employee.leavingDate || null,
        },
        today,
        todayRecord: isWithinEmployment(employee, today) ? todayRecord : null,
        attendance: attendance.filter((record) => isWithinEmployment(employee, record.date)),
        calendarDays,
        attendanceMonth: { month, year },
        leaveRequests: requests,
        leaveBalances: balances,
        checkInEnabled: settings.selfCheckInEnabled,
      },
    });
  } catch (error) {
    return sendError(res, error, "Unable to load My HR");
  }
};

exports.getMyLeaveHistory = async (req, res) => {
  try {
    const { employeeType, employee } = await employeeForUser(req);
    const year = Number(req.query.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2200) {
      return res.status(400).json({ success: false, message: "Choose a valid leave history year" });
    }
    const data = await LeaveRequest.find({
      ...tenant(req),
      employeeType,
      employeeId: employee._id,
      toDate: { $gte: `${year}-01-01` },
      fromDate: { $lte: `${year}-12-31` },
    })
      .populate("leaveTypeId", "name paid")
      .populate("approverId", "name")
      .sort({ createdAt: -1 })
      .lean();
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load your leave history");
  }
};

exports.listLeaveTypes = async (req, res) => {
  try {
    await ensureLeaveDefaults(req);
    const data = await LeaveType.find(tenant(req)).sort({ name: 1 }).lean();
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load leave types");
  }
};

exports.saveLeaveType = async (req, res) => {
  try {
    const fields = ["name", "daysPerYear", "paid", "carryForwardLimit", "halfDayAllowed", "documentRequiredAfterDays", "applicableTo", "accrual", "active"];
    if (!req.body.name || !Array.isArray(req.body.applicableTo) || !req.body.applicableTo.length) {
      return res.status(400).json({ success: false, message: "Leave name and at least one employee type are required" });
    }
    const existing = req.params.id
      ? await LeaveType.findOne({ _id: req.params.id, ...tenant(req) })
      : null;
    if (req.params.id && !existing) return res.status(404).json({ success: false, message: "Leave type not found" });
    const before = existing?.toObject() || null;
    const leaveType = existing || new LeaveType(tenant(req));
    for (const field of fields) if (req.body[field] !== undefined) leaveType[field] = req.body[field];
    await leaveType.save();
    await writeAudit(req, {
      action: existing ? "leave_type_updated" : "leave_type_created",
      module: "leave",
      entityType: "LeaveType",
      entityId: leaveType._id,
      summary: `${existing ? "Updated" : "Created"} leave type ${leaveType.name}`,
      before,
      after: leaveType,
      fields,
    });
    return res.status(existing ? 200 : 201).json({ success: true, data: leaveType });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: "A leave type with this name already exists" });
    return sendError(res, error, "Unable to save leave type");
  }
};

exports.updateLeaveSettings = async (req, res) => {
  try {
    const settings = await leaveSettingsFor(req);
    const before = settings.toObject();
    if (req.body.yearBasis !== undefined) settings.yearBasis = req.body.yearBasis;
    if (req.body.firstApprover !== undefined) settings.firstApprover = req.body.firstApprover;
    if (req.body.prorateNewJoiners !== undefined) settings.prorateNewJoiners = Boolean(req.body.prorateNewJoiners);
    await settings.save();
    await writeAudit(req, {
      action: "leave_settings_updated",
      module: "leave",
      entityType: "LeaveSettings",
      entityId: settings._id,
      summary: "Updated leave settings",
      before,
      after: settings,
      fields: ["yearBasis", "firstApprover", "prorateNewJoiners"],
    });
    return res.json({ success: true, data: settings });
  } catch (error) {
    return sendError(res, error, "Unable to save leave settings");
  }
};

exports.getLeaveSettings = async (req, res) => {
  try {
    return res.json({ success: true, data: await leaveSettingsFor(req) });
  } catch (error) {
    return sendError(res, error, "Unable to load leave settings");
  }
};

const createLeaveRequestForEmployee = async (req, employeeType, employee, requestedBy, notifyEmployee = false) => {
    const academicYear = ensureAcademicYear(req);
    const {
      fromDate,
      toDate,
      leaveTypeId,
      reason,
      halfDay = false,
      halfDaySession = null,
    } = req.body;
    const settings = await leaveSettingsFor(req);
    if (!parseDateKey(fromDate) || !parseDateKey(toDate) || fromDate > toDate || !String(reason || "").trim()) {
      throw Object.assign(new Error("Valid dates and a reason are required"), { status: 400 });
    }
    for (const date of dateRange(fromDate, toDate)) {
      assertEmploymentDate(employee, date, "Leave date");
    }
    const isHalfDay = halfDay === true || halfDay === "true";
    if (isHalfDay && fromDate !== toDate) {
      throw Object.assign(new Error("A half-day request must be for one day"), { status: 400 });
    }
    const period = leavePeriodFor(req, fromDate, settings);
    const leaveType = await LeaveType.findOne({
      _id: leaveTypeId,
      ...tenant(req),
      active: true,
      applicableTo: employeeType,
    });
    if (!leaveType) throw Object.assign(new Error("Choose an active leave type for your employee category"), { status: 400 });
    if (isHalfDay && !leaveType.halfDayAllowed) {
      throw Object.assign(new Error("This leave type does not allow half-day requests"), { status: 400 });
    }
    const daysOff = await daysOffFor(req, fromDate, toDate);
    const days = calculateLeaveDays({ fromDate, toDate, halfDay: isHalfDay, daysOff });
    if (days <= 0) throw Object.assign(new Error("The selected dates contain no working days"), { status: 400 });
    const overlap = await LeaveRequest.exists({
      ...tenant(req),
      employeeType,
      employeeId: employee._id,
      status: { $in: ["pending", "approved"] },
      fromDate: { $lte: toDate },
      toDate: { $gte: fromDate },
    });
    if (overlap) {
      throw Object.assign(new Error(`${employee.name} already has a pending or approved leave request for these dates`), { status: 409 });
    }
    const balance = await leaveBalanceFor(req, {
      employeeType, employeeId: employee._id, leaveType, period, employee, leaveSettings: settings,
    });
    if (leaveType.paid && (!balance || balance.balance < days)) {
      throw Object.assign(new Error(`${employee.name}'s available leave balance is not enough for this request`), { status: 409 });
    }
    if (leaveType.documentRequiredAfterDays > 0 && days >= leaveType.documentRequiredAfterDays && !req.file) {
      throw Object.assign(new Error("An attachment is required for this leave duration"), { status: 400 });
    }
    const request = await LeaveRequest.create({
      ...tenant(req),
      academicYearId: academicYear._id,
      employeeType,
      employeeId: employee._id,
      leaveTypeId: leaveType._id,
      fromDate,
      toDate,
      halfDay: isHalfDay,
      halfDaySession,
      days,
      reason: String(reason).trim(),
      attachment: req.file?.filename || "",
      attachmentName: req.file ? path.basename(req.file.originalname).slice(0, 255) : "",
      requestedBy,
    });
    if (req.file) {
      try {
        const attachment = await LeaveAttachment.create({
          ...tenant(req),
          requestId: request._id,
          originalName: path.basename(req.file.originalname).slice(0, 255),
          mimeType: req.file.mimetype,
          content: await fs.promises.readFile(req.file.path),
        });
        request.attachment = String(attachment._id);
        await request.save();
      } catch (attachmentError) {
        await LeaveRequest.deleteOne({ _id: request._id, ...tenant(req) });
        throw attachmentError;
      }
    }
    const recipientIds = await getHrRecipientIds(req, "leave");
    const employeeUserId = employeeType === "teacher" ? employee._id : employee.userId;
    await notify(req, recipientIds, {
      category: "leave",
      title: "New leave request",
      message: `${employee.name} requested ${days} day(s) of ${leaveType.name} leave.`,
      link: "/leave",
      alertKey: "leave_request_submitted",
      variables: { employeeName: employee.name, leaveType: leaveType.name },
    });
    if (notifyEmployee && employeeUserId) {
      await notify(req, [employeeUserId], {
        category: "leave",
        title: "New leave request",
        message: `HR submitted a ${days}-day ${leaveType.name} leave request on your behalf.`,
        link: "/my-hr",
        alertKey: "leave_request_submitted",
        variables: { employeeName: employee.name, leaveType: leaveType.name },
      });
    }
    await writeAudit(req, {
      action: "leave_requested",
      module: "leave",
      entityType: "LeaveRequest",
      entityId: request._id,
      summary: `${employee.name} requested ${leaveType.name} leave`,
      after: request,
      fields: ["employeeType", "employeeId", "leaveTypeId", "fromDate", "toDate", "days", "status"],
    });
    return request;
};

exports.createLeaveRequest = async (req, res) => {
  try {
    const { employeeType, employee } = await employeeForUser(req);
    const request = await createLeaveRequestForEmployee(req, employeeType, employee, req.user.id);
    return res.status(201).json({ success: true, data: request });
  } catch (error) {
    return sendError(res, error, "Unable to create leave request");
  } finally {
    removeUploadedAttachment(req.file);
  }
};

exports.createLeaveRequestOnBehalf = async (req, res) => {
  try {
    const { employeeType, employeeId } = req.body;
    if (!["teacher", "staff"].includes(employeeType) || !mongoose.Types.ObjectId.isValid(employeeId)) {
      return res.status(400).json({ success: false, message: "Choose a valid employee" });
    }
    const employee = await scopedEmployee(req, employeeType, employeeId, { activeOnly: true });
    const request = await createLeaveRequestForEmployee(req, employeeType, employee, req.user.id, true);
    return res.status(201).json({ success: true, data: request });
  } catch (error) {
    return sendError(res, error, "Unable to create leave request for employee");
  } finally {
    removeUploadedAttachment(req.file);
  }
};

exports.getLeaveAttachment = async (req, res) => {
  try {
    const isEmployee = ["teacher", "staff"].includes(req.user.role);
    const canManageLeave = req.user.role === "admin" ||
      req.user.permissions?.some((permission) => permission.module === "leave" && permission.action === "view");
    if (!isEmployee && !canManageLeave) {
      return res.status(403).json({ success: false, message: "You do not have access to leave attachments" });
    }
    const request = await LeaveRequest.findOne({ _id: req.params.id, ...tenant(req) }).select("employeeType employeeId attachment attachmentName");
    if (!request?.attachment || !mongoose.Types.ObjectId.isValid(request.attachment)) {
      return res.status(404).json({ success: false, message: "Leave attachment not found" });
    }
    if (isEmployee) {
      const { employeeType, employee } = await employeeForUser(req);
      if (employeeType !== request.employeeType || idOf(employee._id) !== idOf(request.employeeId)) {
        return res.status(403).json({ success: false, message: "You can only view your own leave attachment" });
      }
    }
    const attachment = await LeaveAttachment.findOne({
      _id: request.attachment,
      requestId: request._id,
      ...tenant(req),
    }).select("+content");
    if (!attachment) return res.status(404).json({ success: false, message: "Leave attachment file is unavailable" });
    await writeAudit(req, {
      action: "leave_attachment_downloaded",
      module: "leave",
      entityType: "LeaveAttachment",
      entityId: attachment._id,
      summary: "Downloaded a leave request attachment",
      after: { requestId: request._id, originalName: attachment.originalName },
      fields: ["requestId", "originalName"],
    });
    res.type(attachment.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${String(attachment.originalName || "leave-attachment").replace(/["\\\r\n]/g, "")}"`);
    return res.send(attachment.content);
  } catch (error) {
    return sendError(res, error, "Unable to download leave attachment");
  }
};

exports.listLeaveRequests = async (req, res) => {
  try {
    const { status, fromDate, toDate, employeeType, employeeId, year } = req.query;
    if (employeeType && !["teacher", "staff"].includes(employeeType)) {
      return res.status(400).json({ success: false, message: "Invalid employee category" });
    }
    if (Boolean(employeeType) !== Boolean(employeeId)) {
      return res.status(400).json({ success: false, message: "Employee category and employee id must be provided together" });
    }
    if (employeeId && !mongoose.Types.ObjectId.isValid(employeeId)) {
      return res.status(400).json({ success: false, message: "Invalid employee" });
    }
    const selectedYear = Number(year);
    if (year && (!Number.isInteger(selectedYear) || selectedYear < 2000 || selectedYear > 2200)) {
      return res.status(400).json({ success: false, message: "Invalid leave history year" });
    }
    const filter = {
      ...tenant(req),
      ...(status && { status }),
      ...(employeeType && { employeeType }),
      ...(employeeId && { employeeId }),
    };
    const lowerDate = year ? `${selectedYear}-01-01` : fromDate;
    const upperDate = year ? `${selectedYear}-12-31` : toDate;
    if (lowerDate) filter.toDate = { $gte: lowerDate };
    if (upperDate) filter.fromDate = { $lte: upperDate };
    const [data, pendingCount, approvedThisMonth] = await Promise.all([
      LeaveRequest.find(filter)
        .populate("leaveTypeId", "name paid")
        .populate("approverId", "name")
        .sort({ createdAt: -1 }).limit(300).lean(),
      LeaveRequest.countDocuments({ ...tenant(req), status: "pending" }),
      LeaveRequest.countDocuments({
        ...tenant(req),
        status: "approved",
        decidedAt: { $gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) },
      }),
    ]);
    return res.json({ success: true, data, summary: { pending: pendingCount, approvedThisMonth } });
  } catch (error) {
    return sendError(res, error, "Unable to load leave requests");
  }
};

exports.listLeaveBalances = async (req, res) => {
  try {
    await ensureLeaveDefaults(req);
    const leaveSettings = await leaveSettingsFor(req);
    const academicYear = ensureAcademicYear(req);
    const year = leaveSettings.yearBasis === "academic"
      ? Number(dateText(academicYear.startDate).slice(0, 4))
      : Number(req.query.year) || new Date().getFullYear();
    const period = {
      year,
      academicYearId: leaveSettings.yearBasis === "academic" ? academicYear._id : null,
    };
    const [employees, leaveTypes] = await Promise.all([
      getAllEmployees(req, true),
      LeaveType.find({ ...tenant(req), active: true }).sort({ name: 1 }).lean(),
    ]);
    const data = [];
    for (const employee of employees) {
      for (const leaveType of leaveTypes.filter((type) => type.applicableTo.includes(employee.employeeType))) {
        const balance = await leaveBalanceFor(req, {
          employeeType: employee.employeeType,
          employeeId: employee._id,
          leaveType,
          period,
          employee,
          leaveSettings,
        });
        data.push({
          _id: `${employee.employeeType}:${employee._id}:${leaveType._id}`,
          employeeType: employee.employeeType,
          employeeId: employee._id,
          employeeName: employee.name,
          employeeCode: employee.employeeId,
          employeeType: employee.employeeType,
          employeeRole: `${employee.employeeType === "teacher" ? "Teacher" : "Staff"} · ${employee.designation || (employee.employeeType === "teacher" ? "Teacher" : "Staff")}`,
          designation: employee.designation,
          department: employee.department,
          leaveTypeId: leaveType._id,
          leaveTypeName: leaveType.name,
          year,
          opening: balance?.opening || 0,
          accrued: balance?.accrued || 0,
          prorated: Boolean(balance?.proratedFromDate),
          prorationNote: balance?.proratedFromDate
            ? `Prorated from joining date ${employmentDateKey(balance.proratedFromDate)}`
            : "",
          used: balance?.used || 0,
          adjusted: balance?.adjusted || 0,
          balance: balance?.balance || 0,
          adjustments: balance?.adjustments || [],
          legacyAdjustmentReason: balance?.legacyAdjustmentReason || "",
          legacyAdjustmentDate: balance?.legacyAdjustmentDate || null,
        });
      }
    }
    return res.json({ success: true, data, year });
  } catch (error) {
    return sendError(res, error, "Unable to load leave balances");
  }
};

exports.decideLeaveRequest = async (req, res) => {
  try {
    const academicYear = ensureAcademicYear(req);
    const request = await LeaveRequest.findOne({ _id: req.params.id, ...tenant(req) }).populate("leaveTypeId");
    if (!request) return res.status(404).json({ success: false, message: "Leave request not found" });
    if (request.status !== "pending") return res.status(409).json({ success: false, message: "Only pending leave requests can be decided" });
    const decision = req.body.decision;
    const remarks = String(req.body.remarks || "").trim();
    if (!["approve", "reject"].includes(decision) || (decision === "reject" && !remarks)) {
      return res.status(400).json({ success: false, message: "Choose approve or reject; rejection requires a reason" });
    }
    const approvalSettings = await leaveSettingsFor(req);
    const allowedRoles = approvalSettings.firstApprover === "hr_manager"
      ? ["HR Manager", "Org Admin"]
      : ["Branch Admin", "Org Admin"];
    if (!allowedRoles.includes(req.user.roleName)) {
      return res.status(403).json({ success: false, message: `Only ${approvalSettings.firstApprover === "hr_manager" ? "an HR Manager" : "a Branch Admin"} can decide leave requests` });
    }
    const employee = await scopedEmployee(req, request.employeeType, request.employeeId);
    if (decision === "reject") {
      request.status = "rejected";
      request.remarks = remarks;
      request.approverId = req.user.id;
      request.decidedAt = new Date();
      await request.save();
      const employeeUserId = request.employeeType === "teacher" ? employee._id : employee.userId;
      await notify(req, [...new Set([request.requestedBy, employeeUserId].filter(Boolean).map(String))], {
        category: "leave",
        title: "Leave request rejected",
        message: `Your ${request.leaveTypeId.name} leave request was rejected. ${remarks}`,
        link: "/my-hr",
        alertKey: "leave_request_rejected",
        variables: { leaveType: request.leaveTypeId.name, remarks },
      });
    } else {
      const overlap = await LeaveRequest.exists({
        ...tenant(req),
        _id: { $ne: request._id },
        employeeType: request.employeeType,
        employeeId: request.employeeId,
        status: "approved",
        fromDate: { $lte: request.toDate },
        toDate: { $gte: request.fromDate },
      });
      if (overlap) return res.status(409).json({ success: false, message: "Another approved leave overlaps these dates" });
      const settings = await leaveSettingsFor(req);
      const period = leavePeriodFor(req, request.fromDate, settings);
      for (const date of dateRange(request.fromDate, request.toDate)) {
        assertEmploymentDate(employee, date, "Leave date");
      }
      const balance = await leaveBalanceFor(req, {
        employeeType: request.employeeType,
        employeeId: request.employeeId,
        leaveType: request.leaveTypeId,
        period,
        employee,
        leaveSettings: settings,
      });
      const isUnpaid = !request.leaveTypeId.paid || request.leaveTypeId.name === "Unpaid";
      const debit = isUnpaid ? null : await LeaveBalance.findOneAndUpdate(
        { _id: balance?._id, balance: { $gte: request.days } },
        { $inc: { used: request.days, balance: -request.days } },
        { returnDocument: "after" },
      );
      if (!isUnpaid && !debit) return res.status(409).json({ success: false, message: "Available leave balance is not enough to approve this request" });
      const daysOff = await daysOffFor(req, request.fromDate, request.toDate);
      const workdays = dateRange(request.fromDate, request.toDate).filter((date) => !daysOff.has(date));
      const attendanceFilter = {
        ...tenant(req),
        academicYearId: academicYear._id,
        employeeType: request.employeeType,
        employeeId: request.employeeId,
      };
      const attendanceBefore = [];
      try {
        for (const date of workdays) {
          if (await monthLock(req, date.slice(0, 7))) {
            throw Object.assign(new Error(`Attendance for ${date.slice(0, 7)} is locked`), { status: 409 });
          }
          const current = await StaffAttendance.findOne({ ...attendanceFilter, date });
          if (current?.status === "on_leave") {
            throw Object.assign(new Error(`An approved leave is already recorded for ${date}`), { status: 409 });
          }
          if (current && current.status !== "absent") {
            throw Object.assign(new Error(`Attendance is already marked for ${date}`), { status: 409 });
          }
          attendanceBefore.push({ date, record: current?.toObject() || null });
          const saved = await StaffAttendance.findOneAndUpdate(
            { ...attendanceFilter, date },
            { $set: { status: "on_leave", reason: request.reason, markedBy: req.user.id, source: "leave", leaveRequestId: request._id } },
            { returnDocument: "after", upsert: true, runValidators: true, setDefaultsOnInsert: true },
          );
          if (!saved) throw Object.assign(new Error(`Could not record leave attendance for ${date}`), { status: 500 });
        }
        request.status = "approved";
        request.remarks = remarks;
        request.approverId = req.user.id;
        request.decidedAt = new Date();
        await request.save();
      } catch (error) {
        for (const prior of attendanceBefore) {
          if (prior.record) {
            await StaffAttendance.replaceOne({ _id: prior.record._id }, prior.record);
          } else {
            await StaffAttendance.deleteOne({
              ...attendanceFilter,
              date: prior.date,
              leaveRequestId: request._id,
              source: "leave",
            });
          }
        }
        if (debit) await LeaveBalance.updateOne({ _id: debit._id }, { $inc: { used: -request.days, balance: request.days } });
        throw error;
      }
      const employeeUserId = request.employeeType === "teacher" ? employee._id : employee.userId;
      await notify(req, [...new Set([request.requestedBy, employeeUserId].filter(Boolean).map(String))], {
        category: "leave",
        title: "Leave request approved",
        message: `Your ${request.leaveTypeId.name} leave request was approved.`,
        link: "/my-hr",
        alertKey: "leave_request_approved",
        variables: { leaveType: request.leaveTypeId.name },
      });
    }
    await writeAudit(req, {
      action: `leave_${decision}d`,
      module: "leave",
      entityType: "LeaveRequest",
      entityId: request._id,
      summary: `${decision === "approve" ? "Approved" : "Rejected"} ${employee.name}'s leave request`,
      before: { status: "pending" },
      after: request,
      fields: ["status", "approverId", "remarks", "decidedAt"],
    });
    return res.json({ success: true, data: request });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: "Attendance is already recorded for one of the leave dates" });
    return sendError(res, error, "Unable to decide leave request");
  }
};

exports.cancelLeaveRequest = async (req, res) => {
  try {
    const settings = await attendanceSettings(req);
    const today = dateKeyInTimezone(new Date(), settings.timezone);
    const { employeeType, employee } = await employeeForUser(req);
    const request = await LeaveRequest.findOne({
      _id: req.params.id,
      ...tenant(req),
      employeeType,
      employeeId: employee._id,
    }).populate("leaveTypeId");
    if (!request) return res.status(404).json({ success: false, message: "Leave request not found" });
    if (!["pending", "approved"].includes(request.status) || request.fromDate <= today) {
      return res.status(409).json({ success: false, message: "Leave can only be cancelled before it starts" });
    }
    const before = request.toObject();
    if (request.status === "approved" && request.leaveTypeId.paid) {
      const leaveSettings = await leaveSettingsFor(req);
      const period = leavePeriodFor(req, request.fromDate, leaveSettings);
      await LeaveBalance.updateOne(
        {
          ...tenant(req),
          year: period.year,
          employeeType,
          employeeId: employee._id,
          leaveTypeId: request.leaveTypeId._id,
        },
        { $inc: { used: -request.days, balance: request.days } },
      );
      await StaffAttendance.deleteMany({ ...tenant(req), leaveRequestId: request._id, source: "leave" });
    }
    request.status = "cancelled";
    request.remarks = String(req.body.reason || "").trim();
    request.decidedAt = new Date();
    await request.save();
    await writeAudit(req, {
      action: "leave_cancelled",
      module: "leave",
      entityType: "LeaveRequest",
      entityId: request._id,
      summary: `${employee.name} cancelled a leave request`,
      before,
      after: request,
      fields: ["status", "remarks", "decidedAt"],
    });
    return res.json({ success: true, data: request });
  } catch (error) {
    return sendError(res, error, "Unable to cancel leave request");
  }
};

exports.adjustLeaveBalance = async (req, res) => {
  try {
    const employeeType = req.body.employeeType;
    const employeeId = req.body.employeeId;
    const leaveTypeId = req.body.leaveTypeId;
    const year = Number(req.body.year);
    const adjustment = Math.round(Number(req.body.adjustment) * 100) / 100;
    const reason = String(req.body.reason || "").trim();
    if (!["teacher", "staff"].includes(employeeType) || !Number.isInteger(year) ||
        !Number.isFinite(adjustment) || adjustment === 0 || !reason) {
      return res.status(400).json({ success: false, message: "Employee, year, adjustment, and reason are required" });
    }
    const employee = await scopedEmployee(req, employeeType, employeeId);
    const leaveType = await LeaveType.findOne({ _id: leaveTypeId, ...tenant(req) });
    if (!leaveType) return res.status(404).json({ success: false, message: "Leave type not found" });
    let balance = await LeaveBalance.findOne({
      ...tenant(req),
      year,
      employeeType,
      employeeId: employee._id,
      leaveTypeId,
    });
    if (!balance) {
      if (adjustment < 0) {
        return res.status(409).json({ success: false, message: "Adjustment cannot reduce the balance below zero" });
      }
      balance = await LeaveBalance.create({
        ...tenant(req),
        academicYearId: req.academicYear?._id || null,
        year,
        employeeType,
        employeeId: employee._id,
        leaveTypeId,
        opening: 0,
        accrued: 0,
        used: 0,
        adjusted: adjustment,
        balance: adjustment,
        adjustedBy: req.user.id,
        adjustmentReason: reason,
        adjustments: [{ amount: adjustment, reason, adjustedBy: req.user.id }],
      });
    } else {
      const nextBalance = balance.balance + adjustment;
      if (nextBalance < 0) return res.status(409).json({ success: false, message: "Adjustment cannot reduce the balance below zero" });
      const before = balance.toObject();
      balance.balance = nextBalance;
      balance.adjusted = (balance.adjusted || 0) + adjustment;
      if (!balance.adjustments.length && balance.adjustmentReason && balance.adjustmentReason !== reason) {
        balance.legacyAdjustmentReason = balance.adjustmentReason;
        balance.legacyAdjustmentDate = balance.updatedAt;
      }
      balance.adjustedBy = req.user.id;
      balance.adjustmentReason = reason;
      balance.adjustments.push({ amount: adjustment, reason, adjustedBy: req.user.id });
      await balance.save();
      await writeAudit(req, {
        action: "leave_balance_adjusted",
        module: "leave",
        entityType: "LeaveBalance",
        entityId: balance._id,
        summary: `Adjusted ${employee.name}'s ${leaveType.name} leave balance`,
        before,
        after: balance,
        fields: ["adjusted", "balance", "adjustments"],
      });
      return res.json({ success: true, data: balance });
    }
    await writeAudit(req, {
      action: "leave_balance_adjusted",
      module: "leave",
      entityType: "LeaveBalance",
      entityId: balance._id,
      summary: `Adjusted ${employee.name}'s ${leaveType.name} leave balance`,
      after: balance,
      fields: ["adjusted", "balance", "adjustments"],
    });
    return res.json({ success: true, data: balance });
  } catch (error) {
    return sendError(res, error, "Unable to adjust leave balance");
  }
};

exports.getLeaveRequestPeriods = async (req, res) => {
  try {
    const request = await LeaveRequest.findOne({ _id: req.params.id, ...tenant(req) });
    if (!request) return res.status(404).json({ success: false, message: "Leave request not found" });
    if (request.employeeType !== "teacher") return res.json({ success: true, data: [] });
    const days = dateRange(request.fromDate, request.toDate);
    const dayNames = [...new Set(days.map((date) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }).toLowerCase()))];
    const data = await TimetableEntry.find({
      schoolId: req.user.branchId || req.user.schoolId || null,
      academicYearId: request.academicYearId,
      teacherId: request.employeeId,
      day: { $in: dayNames },
    })
      .populate("classId", "className section")
      .populate("subjectId", "name")
      .sort({ day: 1, periodOrder: 1 })
      .lean();
    return res.json({
      success: true,
      data,
      substitutionUrl: `/timetable?tab=substitutions&teacherId=${request.employeeId}&date=${request.fromDate}`,
    });
  } catch (error) {
    return sendError(res, error, "Unable to load affected timetable periods");
  }
};

exports.exportAttendanceCsv = async (req, res) => {
  try {
    const month = String(req.query.month || "");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ success: false, message: "Month must use YYYY-MM" });
    const lastDay = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
    const [records, employees] = await Promise.all([StaffAttendance.find({
      ...tenant(req),
      academicYearId: ensureAcademicYear(req)._id,
      date: { $gte: `${month}-01`, $lte: `${month}-${String(lastDay).padStart(2, "0")}` },
    }).sort({ date: 1 }).lean(), getAllEmployees(req, false)]);
    const employeeByKey = new Map(employees.map((employee) => [
      `${employee.employeeType}:${employee._id}`,
      employee,
    ]));
    const data = records.filter((record) => {
      const employee = employeeByKey.get(`${record.employeeType}:${record.employeeId}`);
      return employee && isWithinEmployment(employee, record.date);
    });
    const lines = ["date,employeeType,employeeId,status,checkIn,checkOut,reason"];
    data.forEach((record) => {
      const values = [record.date, record.employeeType, record.employeeId, formatAttendanceStatus(record.status), record.checkIn?.toISOString() || "", record.checkOut?.toISOString() || "", record.reason || ""];
      lines.push(values.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(","));
    });
    await writeAudit(req, {
      action: "staff_attendance_exported",
      module: "staff_attendance",
      entityType: "StaffAttendance",
      summary: `Exported staff attendance for ${month}`,
      after: { month, rows: data.length },
    });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="staff-attendance-${month}.csv"`);
    return res.send(lines.join("\r\n"));
  } catch (error) {
    return sendError(res, error, "Unable to export staff attendance");
  }
};

exports.getDashboardSummary = async (req, res) => {
  try {
    const settings = await attendanceSettings(req);
    const today = dateKeyInTimezone(new Date(), settings.timezone);
    const [employees, records, pendingLeaves, leaveRequests] = await Promise.all([
      getAllEmployees(req, true),
      StaffAttendance.find({
        ...tenant(req),
        academicYearId: ensureAcademicYear(req)._id,
        date: today,
      }).lean(),
      LeaveRequest.countDocuments({ ...tenant(req), status: "pending" }),
      LeaveRequest.find({ ...tenant(req), status: "approved", fromDate: { $lte: today }, toDate: { $gte: today } }).lean(),
    ]);
    const employeeByKey = new Map(employees.map((employee) => [
      `${employee.employeeType}:${employee._id}`,
      employee,
    ]));
    const presentToday = records.filter((record) => {
      const employee = employeeByKey.get(`${record.employeeType}:${record.employeeId}`);
      return employee && isWithinEmployment(employee, today) &&
        ["present", "late", "half_day"].includes(record.status);
    }).length;
    const onLeaveToday = leaveRequests.filter((request) => {
      const employee = employeeByKey.get(`${request.employeeType}:${request.employeeId}`);
      return employee && isWithinEmployment(employee, today);
    }).length;
    return res.json({
      success: true,
      data: {
        totalEmployees: employees.length,
        presentToday,
        onLeaveToday,
        pendingLeaveRequests: pendingLeaves,
      },
    });
  } catch (error) {
    return sendError(res, error, "Unable to load staff HR summary");
  }
};
