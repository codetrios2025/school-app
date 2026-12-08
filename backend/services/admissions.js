const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const mongoose = require("mongoose");
const AdmissionApplication = require("../models/AdmissionApplication");
const AdmissionFollowUp = require("../models/AdmissionFollowUp");
const AdmissionParent = require("../models/AdmissionParent");
const AdmissionSeatCapacity = require("../models/AdmissionSeatCapacity");
const AdmissionsSettings = require("../models/AdmissionsSettings");
const AcademicYear = require("../models/AcademicYear");
const CalendarEvent = require("../models/CalendarEvent");
const Class = require("../models/Class");
const Enquiry = require("../models/Enquiry");
const Fee = require("../models/Fee");
const FeeConcession = require("../models/FeeConcession");
const Organization = require("../models/Organization");
const ParentStudentLink = require("../models/ParentStudentLink");
const Role = require("../models/Role");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const User = require("../models/User");
const { withTenantContext } = require("../plugins/tenantScope");
const { getSystemRoleId } = require("../utils/systemRole");
const { calculateFeeAmounts } = require("./feeConcessions");
const { getCommunicationSettings, queueAutomaticAlert } = require("./communication");
const { createUserNotifications } = require("./userNotifications");

const createRegistrationApplicationInvoices = async ({ application, tenant }) => {
  const settings = await ensureSettings(tenant);
  const classOptions = (settings.admissionFeeOptions || []).filter((option) =>
    option.invoiceOnApplication === true &&
    String(option.name || "").trim().toLowerCase() === "registration fee" &&
    (!option.classId || String(option.classId) === String(application.classApplyingFor)));
  if (!classOptions.length) return [];
  if (classOptions.some((option) => !Number.isFinite(Number(option.amount)) || Number(option.amount) <= 0)) {
    throwHttp("Registration fee amount must be greater than zero before invoicing an application.");
  }

  const academicYear = await AcademicYear.findById(tenant.academicYearId).select("name").lean();
  const dueDate = new Date();
  dueDate.setDate(dueDate.getDate() + 30);
  for (const option of classOptions) {
    const filter = {
      organizationId: tenant.organizationId,
      branchId: tenant.branchId,
      applicationId: application._id,
      admissionFeeOptionId: option._id,
    };
    const existing = await Fee.findOne(filter).select("_id").lean();
    if (existing) continue;
    const amounts = calculateFeeAmounts(Number(option.amount));
    try {
      await Fee.create({
        ...filter,
        schoolId: tenant.branchId,
        title: option.name,
        ...amounts,
        academicYear: academicYear?.name || "",
        academicYearId: tenant.academicYearId,
        dueDate,
        description: option.description || "Registration fee invoiced when the application was created.",
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      const concurrentInvoice = await Fee.findOne(filter).select("_id").lean();
      if (!concurrentInvoice) throw error;
    }
  }
  return classOptions.map((option) => option._id);
};

const STAGES = [
  "New", "Contacted", "Visit scheduled", "Applied", "Documents pending",
  "Test or interview", "Approved", "Waitlisted", "Rejected", "Admitted", "Lost",
];
const SOURCES = ["walk-in", "phone", "website", "referral", "social media", "other"];
const ALERT_KEY_BY_STAGE = {
  New: "admission_enquiry_received",
  "Visit scheduled": "admission_visit_scheduled",
  "Documents pending": "admission_documents_pending",
  Approved: "admission_approved",
  Waitlisted: "admission_waitlisted",
  Rejected: "admission_rejected",
  Admitted: "admission_admitted",
};
const DOCUMENT_DIR = path.resolve(
  process.env.ADMISSIONS_STORAGE_DIR || path.join(__dirname, "..", "private-storage", "admissions"),
);
const idOf = (value) => String(value?._id || value || "");
const tenantFilter = ({ organizationId, branchId, academicYearId }) => ({
  organizationId,
  branchId: branchId || null,
  academicYearId,
});
const throwHttp = (message, status = 400, code) => {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  throw error;
};
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const cleanName = (value) => String(value || "").trim();
const validPhone = (value) => /^(?:\+91)?\d{10}$/.test(String(value || "").trim());
const validEmail = (value) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);

const ensureSettings = async (tenant) => {
  const identity = tenantFilter(tenant);
  return withTenantContext(null, async () => await AdmissionsSettings.findOneAndUpdate(
    identity,
    { $setOnInsert: identity },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true, runValidators: true },
  ));
};

const listAdmissionsStaff = async ({ organizationId, branchId }) => {
  const roles = await Role.find({
    organizationId,
    permissions: { $elemMatch: { module: "admissions", action: "view" } },
  }).select("_id name").lean();
  const roleIds = roles.map((role) => role._id);
  if (!roleIds.length) return [];
  const orgAdminIds = roles.filter((role) => role.name === "Org Admin").map((role) => role._id);
  const users = await User.find({
    organizationId,
    status: "active",
    roleId: { $in: roleIds },
    $or: [
      { branchId },
      { branchIds: branchId },
      ...(orgAdminIds.length ? [{ roleId: { $in: orgAdminIds } }] : []),
    ],
  }).select("_id name email roleId").populate("roleId", "name").sort({ name: 1 }).lean();
  return users.map((user) => ({
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.roleId?.name || "",
  }));
};

const notifyAdmissionsStaff = async ({
  enquiry,
  tenant,
  io,
  recipientIds = [],
  includeBranchStaff = true,
  title = "New enquiry received",
  message = `New enquiry received for ${enquiry.childName}.`,
  alertKey = "admission_enquiry_received_staff",
} = {}) => {
  const alerts = alertKey
    ? await getCommunicationSettings(tenant.organizationId, tenant.branchId)
    : [];
  const staffAlert = alerts.find((alert) => alert.key === alertKey);
  if (alertKey && !staffAlert?.enabled) return [];
  const staff = includeBranchStaff ? await listAdmissionsStaff(tenant) : [];
  const eligibleIds = [...staff.map((user) => user._id), ...recipientIds].filter(Boolean);
  const notifications = !alertKey || staffAlert?.channels.includes("inApp")
    ? await createUserNotifications({
    recipientIds: eligibleIds,
    category: "admissions",
    title,
    message,
    link: `/admissions?enquiry=${idOf(enquiry._id)}`,
    organizationId: tenant.organizationId,
    branchId: tenant.branchId,
    io,
    })
    : [];
  if (alertKey && staffAlert?.channels.includes("email")) {
    const emailRecipients = await User.find({
      _id: { $in: eligibleIds },
      organizationId: tenant.organizationId,
      status: "active",
      email: { $ne: "" },
    }).select("_id name email").lean();
    await queueAutomaticAlert({
      organizationId: tenant.organizationId,
      branchId: tenant.branchId,
      academicYearId: tenant.academicYearId,
      key: alertKey,
      alertKey: `admissions-staff:${idOf(enquiry._id)}`,
      title,
      recipients: emailRecipients.map((user) => ({
        userId: user._id,
        name: user.name,
        email: user.email,
        role: "staff",
      })),
      variables: { studentName: enquiry.childName },
      channels: ["email"],
      io,
    });
  }
  return notifications;
};

const validateEnquiry = (input) => {
  const childName = cleanName(input.childName);
  const parentName = cleanName(input.parentName);
  if (childName.length < 2 || childName.length > 100) throwHttp("Enter the child's name.");
  if (parentName.length < 2 || parentName.length > 100) throwHttp("Enter a parent or guardian name.");
  if (!validPhone(input.phone)) throwHttp("Enter a valid parent phone number.");
  if (!validEmail(String(input.email || "").trim())) throwHttp("Enter a valid email address.");
  const dob = new Date(input.dateOfBirth);
  if (!input.dateOfBirth || Number.isNaN(dob.getTime()) || dob >= new Date()) {
    throwHttp("Enter a valid date of birth in the past.");
  }
  if (!mongoose.Types.ObjectId.isValid(input.classApplyingFor)) throwHttp("Select a valid class.");
  if (input.source && !SOURCES.includes(input.source)) throwHttp("Select a valid enquiry source.");
};

const resolveClass = async (classId, tenant) => {
  const schoolClass = await Class.findOne({
    _id: classId,
    organizationId: tenant.organizationId,
    branchId: tenant.branchId,
  }).select("_id className section").lean();
  if (!schoolClass) throwHttp("The selected class is not available in this branch.", 404);
  return schoolClass;
};

const notifyExternalContact = async ({ enquiry, stage, tenant, io }) => {
  const key = ALERT_KEY_BY_STAGE[stage];
  if (!key || (!enquiry.email && !enquiry.phone)) return;
  try {
    const org = await Organization.findById(tenant.organizationId).select("name").lean();
    const existingParent = enquiry.email
      ? await User.findOne({
        organizationId: tenant.organizationId,
        role: "parent",
        email: enquiry.email.toLowerCase(),
        $or: [{ branchId: tenant.branchId }, { branchIds: tenant.branchId }],
      }).select("_id role").lean()
      : await User.findOne({
        organizationId: tenant.organizationId,
        role: "parent",
        phone: enquiry.phone,
        $or: [{ branchId: tenant.branchId }, { branchIds: tenant.branchId }],
      }).select("_id role").lean();
    await queueAutomaticAlert({
      organizationId: tenant.organizationId,
      branchId: tenant.branchId,
      academicYearId: tenant.academicYearId,
      key,
      alertKey: `admissions:${idOf(enquiry._id)}:${stage.toLowerCase().replace(/[^a-z]+/g, "-")}`,
      title: `${org?.name || "School"} admissions update`,
      recipients: [{
        ...(existingParent?._id ? { userId: existingParent._id, role: existingParent.role } : {}),
        recipientKey: existingParent?._id ? `user:${idOf(existingParent._id)}` : `admission:${idOf(enquiry._id)}`,
        name: enquiry.parentName,
        email: enquiry.email,
        phone: enquiry.phone,
        studentName: enquiry.childName,
        className: "",
        role: "parent",
      }],
      variables: {
        studentName: enquiry.childName,
        schoolName: org?.name || "",
        date: new Date().toLocaleDateString(),
      },
      externalOnly: true,
      io,
    });
  } catch (error) {
    console.error("[admissions] Parent message could not be queued:", error.stack || error);
  }
};

const setStage = async ({ enquiry, stage, actorId, note = "", tenant, io }) => {
  if (!STAGES.includes(stage)) throwHttp("Choose a valid admissions stage.");
  if (enquiry.stage === stage) return enquiry;
  const previous = enquiry.stage;
  enquiry.stage = stage;
  enquiry.stageHistory.push({
    from: previous,
    to: stage,
    note: String(note || "").slice(0, 1000),
    changedBy: actorId || null,
    changedAt: new Date(),
  });
  await enquiry.save();
  await notifyExternalContact({ enquiry, stage, tenant, io });
  return enquiry;
};

const getOverview = async (tenant) => {
  const filter = tenantFilter(tenant);
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const end = new Date(start.getTime() + 86400000);
  const [byStage, dueToday, dueAndOverdue, monthEnquiries, applications, classes] = await Promise.all([
    Enquiry.aggregate([{ $match: { ...filter, deletedAt: null } }, { $group: { _id: "$stage", count: { $sum: 1 } } }]),
    AdmissionFollowUp.countDocuments({ ...filter, done: false, dueAt: { $gte: start, $lt: end } }),
    AdmissionFollowUp.countDocuments({ ...filter, done: false, dueAt: { $lt: end } }),
    Enquiry.countDocuments({ ...filter, deletedAt: null, createdAt: { $gte: new Date(today.getFullYear(), 0, 1) } }),
    AdmissionApplication.countDocuments({ ...filter, status: "admitted" }),
    Class.find({ organizationId: tenant.organizationId, branchId: tenant.branchId }).select("_id className section").lean(),
  ]);
  return {
    byStage: Object.fromEntries(byStage.map((row) => [row._id, row.count])),
    followUpsDueToday: dueToday,
    followUpsDue: dueAndOverdue,
    enquiriesThisYear: monthEnquiries,
    admittedThisYear: applications,
    classes,
  };
};

const admitApplication = async ({ applicationId, input, user, tenant, io }) => {
  if (!mongoose.Types.ObjectId.isValid(applicationId)) throwHttp("Application not found.", 404);
  const already = await AdmissionApplication.findOne({
    _id: applicationId,
    ...tenantFilter(tenant),
  }).select("admittedStudentId").lean();
  if (!already) throwHttp("Application not found.", 404);
  if (already.admittedStudentId) {
    return { alreadyAdmitted: true, student: await Student.findById(already.admittedStudentId).populate("userId", "name email").lean() };
  }
  const application = await AdmissionApplication.findById(applicationId).populate("enquiryId").lean();
  if (!application || !application.enquiryId) throwHttp("Application not found.", 404);
  if (application.status !== "approved") {
    throwHttp("Only an approved application can be admitted.", 409);
  }
  if (!mongoose.Types.ObjectId.isValid(input.classId)) throwHttp("Choose a class for the student.");
  if (!String(input.rollNumber || "").trim()) throwHttp("Enter a roll number.");
  const selectedClass = await resolveClass(input.classId, tenant);
  const capacity = await AdmissionSeatCapacity.findOne({
    ...tenantFilter(tenant),
    classId: selectedClass._id,
  }).lean();
  const enrolledCount = await StudentEnrollment.countDocuments({
    organizationId: tenant.organizationId,
    branchId: tenant.branchId,
    academicYearId: tenant.academicYearId,
    classId: selectedClass._id,
    status: { $in: ["enrolled", "repeated", "promoted"] },
  });
  const overrideReason = String(input.capacityOverrideReason || "").trim();
  if (capacity && enrolledCount >= capacity.capacity) {
    if (user.roleName !== "Branch Admin" || overrideReason.length < 5) {
      throwHttp(
        `Seat capacity reached (${enrolledCount} of ${capacity.capacity}). A Branch Admin must provide an override reason.`,
        409,
        "SEAT_CAPACITY_REACHED",
      );
    }
  }
  const duplicates = await Student.find({
    organizationId: tenant.organizationId,
    branchId: tenant.branchId,
    dateOfBirth: application.dateOfBirth,
    contactNumber: application.parentPhone,
  }).populate("userId", "name").lean();
  const possibleDuplicate = duplicates.find((student) =>
    student.userId?.name?.trim().toLowerCase() === application.childName.trim().toLowerCase());
  if (possibleDuplicate && input.confirmDuplicate !== true) {
    throwHttp("A student with the same name, date of birth, and parent phone may already exist. Confirm to continue.", 409, "POSSIBLE_DUPLICATE");
  }

  const settings = await ensureSettings(tenant);
  const session = await mongoose.startSession();
  let result;
  let capacityOverrideAudit = null;
  try {
    await session.withTransaction(async () => {
      const current = await AdmissionApplication.findOne({
        _id: applicationId,
        ...tenantFilter(tenant),
      }).session(session);
      if (!current) throwHttp("Application not found.", 404);
      if (current.admittedStudentId) {
        result = { alreadyAdmitted: true, studentId: current.admittedStudentId };
        return;
      }

      const currentCapacity = await AdmissionSeatCapacity.findOne({
        ...tenantFilter(tenant),
        classId: selectedClass._id,
      }).session(session);
      if (currentCapacity) {
        const actualEnrolledCount = await StudentEnrollment.countDocuments({
          organizationId: tenant.organizationId,
          branchId: tenant.branchId,
          academicYearId: tenant.academicYearId,
          classId: selectedClass._id,
          status: { $in: ["enrolled", "repeated", "promoted"] },
        }).session(session);
        const capacityOverride = user.roleName === "Branch Admin" && overrideReason.length >= 5;
        if (actualEnrolledCount >= currentCapacity.capacity && !capacityOverride) {
          throwHttp(
            `Seat capacity reached (${actualEnrolledCount} of ${currentCapacity.capacity}). A Branch Admin must provide an override reason.`,
            409,
            "SEAT_CAPACITY_REACHED",
          );
        }
        await AdmissionSeatCapacity.updateOne(
          { _id: currentCapacity._id },
          { $set: { occupiedSeats: actualEnrolledCount + 1 } },
          { session },
        );
        if (actualEnrolledCount >= currentCapacity.capacity) {
          capacityOverrideAudit = {
            entityId: currentCapacity._id,
            summary: `Overrode seat capacity for ${selectedClass.className} ${selectedClass.section}: ${overrideReason}`,
          };
        }
      }

      const sequence = await AdmissionsSettings.findOneAndUpdate(
        { _id: settings._id },
        { $inc: { nextAdmissionSequence: 1 } },
        { new: false, session },
      );
      if (!sequence) throwHttp("Unable to allocate an admission number.", 500);
      const admissionNo = `${sequence.admissionNumberPrefix || "ADM"}${String(sequence.nextAdmissionSequence).padStart(5, "0")}`;
      const studentRoleId = await getSystemRoleId("student");
      const branchId = tenant.branchId;
      const organization = await Organization.findById(tenant.organizationId).select("slug").session(session).lean();
      const email = `student.${idOf(current._id)}@${organization?.slug || "school"}.invalid`;
      const studentUser = await new User({
        name: current.childName,
        email,
        password: crypto.randomBytes(32).toString("base64url"),
        role: "student",
        roleId: studentRoleId,
        loginEnabled: input.createStudentPortalAccount === true,
        mustChangePassword: true,
        classId: selectedClass._id,
        organizationId: tenant.organizationId,
        branchId,
        schoolId: branchId,
        branchIds: [branchId],
        defaultBranchId: branchId,
      }).save({ session });

      const student = await new Student({
        userId: studentUser._id,
        admissionNo,
        admissionApplicationId: current._id,
        rollNumber: String(input.rollNumber).trim(),
        classId: selectedClass._id,
        gender: current.gender,
        dateOfBirth: current.dateOfBirth,
        fatherName: current.parentName,
        parentName: current.parentName,
        parentEmail: current.parentEmail,
        contactNumber: current.parentPhone,
        address: current.address,
        status: "active",
        organizationId: tenant.organizationId,
        branchId,
        schoolId: branchId,
      }).save({ session });

      await StudentEnrollment.create([{
        organizationId: tenant.organizationId,
        branchId,
        schoolId: branchId,
        studentId: student._id,
        academicYearId: tenant.academicYearId,
        classId: selectedClass._id,
        rollNumber: student.rollNumber,
        status: "enrolled",
        origin: "admission",
      }], { session });

      let parentUser = null;
      if (input.createParentPortalAccount === true) {
        if (!current.parentEmail) throwHttp("A parent email is required to create a portal account.");
        const existingUser = await User.findOne({ email: current.parentEmail.toLowerCase() }).session(session);
        if (existingUser) {
          if (String(existingUser.organizationId) !== String(tenant.organizationId) || existingUser.role !== "parent") {
            throwHttp("That email is already in use by another account. Use a unique parent email.", 409);
          }
          parentUser = existingUser;
        } else {
          parentUser = await new User({
            name: current.parentName,
            email: current.parentEmail,
            phone: current.parentPhone,
            password: crypto.randomBytes(32).toString("base64url"),
            role: "parent",
            roleId: await getSystemRoleId("parent"),
            loginEnabled: true,
            mustChangePassword: true,
            organizationId: tenant.organizationId,
            branchId,
            schoolId: branchId,
            branchIds: [branchId],
            defaultBranchId: branchId,
          }).save({ session });
        }
        await ParentStudentLink.create([{
          parentUserId: parentUser._id,
          studentId: student._id,
          schoolId: branchId,
          organizationId: tenant.organizationId,
          branchId,
        }], { session });
      }

      await AdmissionParent.create([{
        organizationId: tenant.organizationId,
        branchId,
        academicYearId: tenant.academicYearId,
        applicationId: current._id,
        studentId: student._id,
        userId: parentUser?._id || null,
        name: current.parentName,
        phone: current.parentPhone,
        email: current.parentEmail,
        address: current.address,
      }], { session });

      const selectedFeeIds = Array.isArray(input.initialFee?.optionIds)
        ? input.initialFee.optionIds.map(String)
        : (input.initialFee?.optionId ? [String(input.initialFee.optionId)] : []);
      const availableFeeOptions = (settings.admissionFeeOptions || []).filter((option) =>
        !option.classId || String(option.classId) === String(selectedClass._id));
      const preAdmissionInvoices = await Fee.find({
        organizationId: tenant.organizationId,
        branchId,
        applicationId: current._id,
      }).select("admissionFeeOptionId").session(session).lean();
      const invoicedOptionIds = new Set(preAdmissionInvoices.map((fee) => String(fee.admissionFeeOptionId)));
      const feeOptions = availableFeeOptions.filter((option) =>
        selectedFeeIds.includes(String(option._id)) && !invoicedOptionIds.has(String(option._id)));
      const missingRequiredFee = availableFeeOptions.find((option) =>
        option.required &&
        !selectedFeeIds.includes(String(option._id)) &&
        !invoicedOptionIds.has(String(option._id)));
      if (missingRequiredFee) throwHttp(`The required ${missingRequiredFee.name} cannot be removed from the admission invoice.`);
      if (selectedFeeIds.some((id) =>
        !availableFeeOptions.some((option) => String(option._id) === id) &&
        !invoicedOptionIds.has(id))) {
        throwHttp("Choose admission fee items configured for the selected class.");
      }
      if (preAdmissionInvoices.length) {
        await Fee.updateMany(
          { _id: { $in: preAdmissionInvoices.map((fee) => fee._id) } },
          { $set: { studentId: student._id }, $unset: { applicationId: 1 } },
          { session },
        );
      }
      if (feeOptions.length) {
        const dueDate = new Date(input.initialFee.dueDate);
        if (feeOptions.some((option) => Number(option.amount) <= 0 || Number(option.amount) > 10000000) ||
            Number.isNaN(dueDate.getTime())) {
          throwHttp("Choose valid admission fee items and an invoice due date.");
        }
        const discountType = input.initialFee.discountType === "percent" ? "percent" : "fixed";
        const discountValue = Number(input.initialFee.discountValue || 0);
        const grossTotalCents = feeOptions.reduce((sum, option) => sum + Math.round(Number(option.amount) * 100), 0);
        const discountCents = Math.min(
          grossTotalCents,
          Math.max(0, Math.round(discountType === "percent"
            ? grossTotalCents * discountValue / 100
            : discountValue * 100)),
        );
        if (!Number.isFinite(discountValue) || discountValue < 0 ||
            (discountType === "percent" && discountValue > 100) ||
            (discountType === "fixed" && discountValue > grossTotalCents / 100)) {
          throwHttp("Enter a valid invoice concession.");
        }
        const concessionReason = String(input.initialFee.concessionReason || "").trim();
        if (discountValue > 0 && !concessionReason) throwHttp("Enter a reason for the invoice concession.");
        const year = await AcademicYear.findById(tenant.academicYearId).session(session).lean();
        let allocatedDiscountCents = 0;
        const invoices = feeOptions.map((feeOption, index) => {
          const grossCents = Math.round(Number(feeOption.amount) * 100);
          const concessionCents = index === feeOptions.length - 1
            ? discountCents - allocatedDiscountCents
            : Math.round(discountCents * grossCents / grossTotalCents);
          allocatedDiscountCents += concessionCents;
          const amounts = calculateFeeAmounts(feeOption.amount, {
            discountType: "fixed",
            value: concessionCents / 100,
          });
          return {
          organizationId: tenant.organizationId,
          branchId,
          schoolId: branchId,
          studentId: student._id,
          academicYearId: tenant.academicYearId,
          academicYear: year?.name || "",
          title: feeOption.name,
          admissionFeeOptionId: feeOption._id,
          ...amounts,
          dueDate,
          description: [
            feeOption.description || "Generated during admissions.",
            ...(concessionCents > 0 ? [`Concession: ${concessionReason}`] : []),
          ].join(" "),
          };
        });
        await Fee.create(invoices, { session, ordered: true });
      }

      if (current.siblingStudentId && input.siblingConcession) {
        const sibling = await Student.findOne({
          _id: current.siblingStudentId,
          organizationId: tenant.organizationId,
          branchId,
        }).session(session).select("_id").lean();
        if (!sibling) throwHttp("The selected sibling is not available in this branch.", 400);
        const value = Number(input.siblingConcession.value);
        if (!Number.isFinite(value) || value <= 0) throwHttp("Enter a valid sibling concession.");
        await FeeConcession.create([{
          organizationId: tenant.organizationId,
          branchId,
          schoolId: branchId,
          studentId: student._id,
          academicYearId: tenant.academicYearId,
          feeHead: String(input.siblingConcession.feeHead || "Admission fee").slice(0, 100),
          discountType: input.siblingConcession.discountType === "percent" ? "percent" : "fixed",
          value,
          reason: "Sibling concession offered during admission.",
          approvedBy: user.id,
          isActive: true,
        }], { session });
      }

      current.status = "admitted";
      current.admittedStudentId = student._id;
      current.admittedAt = new Date();
      await current.save({ session });
      result = { alreadyAdmitted: false, studentId: student._id, admissionNo };
    });
  } catch (error) {
    if (error.code === 11000) {
      const latest = await AdmissionApplication.findOne({ _id: applicationId, ...tenantFilter(tenant) }).lean();
      if (latest?.admittedStudentId) {
        result = { alreadyAdmitted: true, studentId: latest.admittedStudentId };
      } else {
        throwHttp("The roll number or admission number is already in use.", 409);
      }
    } else {
      throw error;
    }
  } finally {
    await session.endSession();
  }
  const student = result.studentId
    ? await Student.findById(result.studentId).populate("userId", "name email").lean()
    : null;
  if (capacityOverrideAudit && !result.alreadyAdmitted) {
    const { writeAuditEntry } = require("./auditService");
    await writeAuditEntry({
      organizationId: tenant.organizationId,
      branchId: tenant.branchId,
      actorId: user.id,
      actorName: user.name,
      actorRole: user.roleName,
    }, {
      action: "update",
      module: "admissions",
      entityType: "AdmissionSeatCapacity",
      entityId: capacityOverrideAudit.entityId,
      summary: capacityOverrideAudit.summary,
    });
  }
  const enquiry = application.enquiryId;
  if (!result.alreadyAdmitted && enquiry) {
    await setStage({
      enquiry: await Enquiry.findOne({ _id: enquiry._id, ...tenantFilter(tenant) }),
      stage: "Admitted",
      actorId: user.id,
      tenant,
      io,
    });
    await notifyAdmissionsStaff({
      enquiry,
      tenant,
      recipientIds: [enquiry.assignedTo].filter(Boolean),
      title: "Admission completed",
      message: `${enquiry.childName} has been admitted.`,
      alertKey: null,
      io,
    });
  }
  return { ...result, student };
};

const runFollowUpReminders = async ({ now = new Date(), io } = {}) => {
  const due = await AdmissionFollowUp.find({
    done: false,
    remindedAt: null,
    dueAt: { $lte: new Date(new Date(now).setHours(23, 59, 59, 999)) },
  }).limit(200).lean();
  let notified = 0;
  for (const item of due) {
    const claim = await AdmissionFollowUp.findOneAndUpdate(
      { _id: item._id, done: false, remindedAt: null },
      { $set: { remindedAt: now } },
      { new: true },
    );
    if (!claim || !claim.assignedTo) continue;
    try {
      const enquiry = await Enquiry.findOne({
        _id: claim.enquiryId,
        organizationId: claim.organizationId,
        branchId: claim.branchId,
        academicYearId: claim.academicYearId,
      }).select("childName").lean();
      if (!enquiry) continue;
      const alerts = await getCommunicationSettings(claim.organizationId, claim.branchId);
      if (alerts.find((alert) => alert.key === "admission_followup_due")?.enabled) {
        await notifyAdmissionsStaff({
          enquiry: { _id: enquiry._id, childName: enquiry.childName },
          tenant: claim,
          recipientIds: [claim.assignedTo],
          includeBranchStaff: false,
          title: "Admissions follow-up due today",
          message: `Follow-up is due for ${enquiry.childName}.`,
          alertKey: null,
          io,
        });
        notified += 1;
      }
    } catch (error) {
      await AdmissionFollowUp.updateOne({ _id: claim._id }, { $set: { remindedAt: null } });
      console.error("[admissions] Follow-up notification failed:", error.stack || error);
    }
  }
  return notified;
};

const removeDocumentFile = async (filename) => {
  if (!filename || path.basename(filename) !== filename) return;
  try {
    await fs.unlink(path.join(DOCUMENT_DIR, filename));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
};

module.exports = {
  ALERT_KEY_BY_STAGE,
  DOCUMENT_DIR,
  SOURCES,
  STAGES,
  admitApplication,
  createRegistrationApplicationInvoices,
  ensureSettings,
  getOverview,
  listAdmissionsStaff,
  notifyAdmissionsStaff,
  notifyExternalContact,
  removeDocumentFile,
  resolveClass,
  runFollowUpReminders,
  setStage,
  tenantFilter,
  throwHttp,
  validateEnquiry,
};
