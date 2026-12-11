const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const archiver = require("archiver");
const mongoose = require("mongoose");
const AdmissionYear = require("../models/AcademicYear");
const CertificateRequest = require("../models/CertificateRequest");
const CertificateTemplate = require("../models/CertificateTemplate");
const Fee = require("../models/Fee");
const ParentStudentLink = require("../models/ParentStudentLink");
const SchoolSettings = require("../models/SchoolSettings");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const User = require("../models/User");
const { writeAuditEntry } = require("../services/auditService");
const {
  CERTIFICATE_STORAGE,
  branchFilter,
  ensureCertificateTemplates,
  getCertificateChecks,
  issueCertificate,
  tenantFilter,
  throwHttp,
  typeByKey,
  validateCertificateBody,
} = require("../services/certificates");

const tenantFromRequest = (req) => ({
  organizationId: req.user.organizationId,
  branchId: req.user.branchId || req.user.schoolId,
  academicYearId: req.academicYear?._id,
});
const actorFromRequest = (req) => ({
  organizationId: req.user.organizationId,
  branchId: req.user.branchId || req.user.schoolId,
  actorId: req.user.id,
  actorName: req.user.name,
  actorRole: req.user.roleName,
  ipAddress: req.ip,
  userAgent: req.get("user-agent"),
});
const respondError = (res, error) => res.status(error.status || 500).json({
  success: false,
  message: error.message || "Unable to complete the certificate request.",
  ...(error.code ? { code: error.code } : {}),
});
const isBranchAdmin = (user) => user.roleName === "Branch Admin";
const isOrgAdmin = (user) => user.roleName === "Org Admin";
const isAdmin = (user) => isBranchAdmin(user) || isOrgAdmin(user);

const audit = (req, action, entityType, entityId, summary, after) => writeAuditEntry(
  actorFromRequest(req),
  { action, module: "certificates", entityType, entityId, summary, after },
);

const communicateWithRequester = async (req, request, key, variables = {}) => {
  const requester = await User.findById(request.requestedBy).select("name email phone role").lean();
  if (!requester?.email) return { queued: 0 };
  const { queueAutomaticAlert } = require("../services/communication");
  return queueAutomaticAlert({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId || req.user.schoolId,
    academicYearId: req.academicYear?._id,
    key,
    alertKey: `${key}:${request._id}`,
    recipients: [{
      userId: requester._id,
      email: requester.email,
      phone: requester.phone,
      name: requester.name,
      role: requester.role,
      studentId: request.studentId,
    }],
    title: key.replace(/_/g, " "),
    variables: {
      certificateType: typeByKey.get(request.type)?.label || request.type,
      certificateNo: request.certificateNo || "",
      ...variables,
    },
    io: req.app.get("io"),
  });
};

const communicationWarning = async (req, request, key, variables = {}) => {
  try {
    return await communicateWithRequester(req, request, key, variables);
  } catch (error) {
    console.error("Certificate communication queue failed:", error.message);
    return { queued: 0, error: "The certificate was saved, but its email notification could not be queued." };
  }
};

const roleForRequest = (user) => {
  if (user.role === "parent") return "parent";
  if (user.role === "student") return "student";
  return "staff";
};

const accessibleStudentIds = async (req, tenant) => {
  if (req.user.role === "student") {
    const student = await Student.findOne({ userId: req.user.id, ...branchFilter(tenant) }).select("_id").lean();
    return student ? [student._id] : [];
  }
  if (req.user.role === "parent") {
    const [links, children] = await Promise.all([
      ParentStudentLink.find({ parentUserId: req.user.id }).select("studentId").lean(),
      Student.find({
        ...branchFilter(tenant),
        parentEmail: String(req.user.email || "").toLowerCase(),
      }).select("_id").lean(),
    ]);
    return [...new Set([...links.map((link) => String(link.studentId)), ...children.map((child) => String(child._id))])];
  }
  return null;
};

const findAccessibleRequest = async (req, tenant) => {
  const studentIds = await accessibleStudentIds(req, tenant);
  if (studentIds && !studentIds.length) throwHttp("Certificate request not found.", 404);
  const query = { _id: req.params.id, ...tenantFilter(tenant) };
  if (studentIds) query.studentId = { $in: studentIds };
  const request = await CertificateRequest.findOne(query);
  if (!request) throwHttp("Certificate request not found.", 404);
  return request;
};

const formatRequest = (request) => ({
  id: String(request._id),
  studentId: String(request.studentId?._id || request.studentId),
  studentName: request.studentId?.userId?.name || "",
  admissionNo: request.studentId?.admissionNo || "",
  className: request.studentId?.classId?.className || "",
  type: request.type,
  typeLabel: typeByKey.get(request.type)?.label || request.type,
  reason: request.reason,
  status: request.status,
  requesterRole: request.requesterRole,
  requestedAt: request.requestedAt,
  decidedAt: request.decidedAt,
  issuedAt: request.issuedAt,
  certificateNo: request.certificateNo,
  remarks: request.remarks,
  tcDetails: request.tcDetails,
  checkSnapshot: request.checkSnapshot,
  issueKind: request.issueKind,
  replacementOf: request.replacementOf,
  cancellationReason: request.cancellationReason,
});

exports.listTemplates = async (req, res) => {
  try {
    const tenant = tenantFromRequest(req);
    const templates = await ensureCertificateTemplates(tenant);
    return res.json({ success: true, data: templates });
  } catch (error) {
    return respondError(res, error);
  }
};

exports.getBranding = async (req, res) => {
  try {
    const settings = await SchoolSettings.findOne({
      organizationId: req.user.organizationId,
      branchId: req.user.branchId || req.user.schoolId,
    }).select("schoolName principalName logo affiliationNumber address phone").lean();
    return res.json({
      success: true,
      data: {
        schoolName: settings?.schoolName || "",
        principalName: settings?.principalName || "",
        logoUrl: settings?.logo?.filename ? "/school-settings/logo" : "",
        affiliationNumber: settings?.affiliationNumber || "",
        address: settings?.address || "",
        phone: settings?.phone || "",
      },
    });
  } catch (error) {
    return respondError(res, error);
  }
};

exports.updateTemplate = async (req, res) => {
  try {
    if (!isOrgAdmin(req.user)) throwHttp("Only an Org Admin can edit certificate templates.", 403);
    const tenant = tenantFromRequest(req);
    const { type } = req.params;
    const templates = await ensureCertificateTemplates(tenant);
    const template = templates.find((item) => item.type === type);
    if (!template) throwHttp("Certificate type not found.", 404);
    const bodyText = req.body.bodyText === undefined ? template.bodyText : String(req.body.bodyText);
    validateCertificateBody(bodyText);
    const updates = {};
    for (const field of ["title", "bodyText", "feeAmount", "isActive", "header", "footer"]) {
      if (req.body[field] !== undefined) updates[field] = field === "bodyText" ? bodyText : req.body[field];
    }
    if (updates.title !== undefined && !String(updates.title).trim()) throwHttp("Template title is required.");
    if (updates.feeAmount !== undefined && (!Number.isFinite(Number(updates.feeAmount)) || Number(updates.feeAmount) < 0)) {
      throwHttp("Certificate fee must be zero or a positive amount.");
    }
    const numberFields = ["numberPrefix", "startNumber", "numberPadding"];
    const seriesChanged = numberFields.some((field) => req.body[field] !== undefined);
    let series;
    if (seriesChanged) {
      const issued = await CertificateRequest.exists({
        ...tenantFilter(tenant),
        type,
        certificateNo: { $ne: "" },
      });
      if (issued) throwHttp("The number series cannot be changed after a certificate has been issued.", 409);
      const prefix = String(req.body.numberPrefix ?? template.numberPrefix ?? typeByKey.get(type).prefix).trim().toUpperCase();
      const startNumber = Number(req.body.startNumber ?? template.startNumber ?? 1);
      const padding = Number(req.body.numberPadding ?? template.numberPadding ?? 4);
      if (!/^[A-Z0-9-]{1,20}$/.test(prefix) || !Number.isInteger(startNumber) || startNumber < 1 ||
          !Number.isInteger(padding) || padding < 1 || padding > 10) {
        throwHttp("Enter a valid prefix, positive start number, and padding from 1 to 10.");
      }
      updates.numberPrefix = prefix;
      updates.startNumber = startNumber;
      updates.numberPadding = padding;
      const NumberSeries = require("../models/CertificateNumberSeries");
      series = await NumberSeries.findOneAndUpdate(
        { ...tenantFilter(tenant), type },
        { $set: { prefix, startNumber, nextNumber: startNumber, padding } },
        { new: true, runValidators: true },
      );
    }
    const updated = await CertificateTemplate.findOneAndUpdate(
      { ...tenantFilter(tenant), type },
      { $set: updates },
      { new: true, runValidators: true },
    ).lean();
    await audit(req, "update", "CertificateTemplate", updated._id, `Updated ${updated.title} template`, updates);
    return res.json({ success: true, data: { ...updated, ...(series ? { numberSeries: series } : {}) } });
  } catch (error) {
    return respondError(res, error);
  }
};

exports.listRequests = async (req, res) => {
  try {
    const tenant = tenantFromRequest(req);
    const query = { ...tenantFilter(tenant) };
    if (req.query.status) query.status = req.query.status;
    if (req.query.type) query.type = req.query.type;
    if (req.query.studentId) query.studentId = req.query.studentId;
    const rows = await CertificateRequest.find(query)
      .sort({ requestedAt: -1 })
      .limit(Math.min(Number(req.query.limit) || 100, 500))
      .populate({ path: "studentId", select: "admissionNo userId classId", populate: [
        { path: "userId", select: "name" },
        { path: "classId", select: "className section" },
      ] })
      .lean();
    return res.json({ success: true, data: rows.map(formatRequest) });
  } catch (error) {
    return respondError(res, error);
  }
};

exports.myRequests = async (req, res) => {
  try {
    const tenant = tenantFromRequest(req);
    const studentIds = await accessibleStudentIds(req, tenant);
    if (studentIds === null) throwHttp("This endpoint is for student and parent accounts.", 403);
    const rows = studentIds.length
      ? await CertificateRequest.find({
        ...tenantFilter(tenant),
        studentId: { $in: studentIds },
      }).sort({ requestedAt: -1 }).populate({
        path: "studentId",
        select: "admissionNo userId classId",
        populate: [{ path: "userId", select: "name" }, { path: "classId", select: "className section" }],
      }).lean()
      : [];
    return res.json({ success: true, data: rows.map(formatRequest) });
  } catch (error) {
    return respondError(res, error);
  }
};

exports.eligibleStudents = async (req, res) => {
  try {
    const tenant = tenantFromRequest(req);
    const studentIds = await accessibleStudentIds(req, tenant);
    if (studentIds === null) throwHttp("This endpoint is for student and parent accounts.", 403);
    const students = studentIds.length
      ? await Student.find({
        _id: { $in: studentIds },
        ...branchFilter(tenant),
        status: "active",
      }).select("userId admissionNo classId").populate("userId", "name").populate("classId", "className section").lean()
      : [];
    return res.json({
      success: true,
      data: students.map((student) => ({
        id: String(student._id),
        name: student.userId?.name || "Student",
        admissionNo: student.admissionNo || "",
        className: [student.classId?.className, student.classId?.section].filter(Boolean).join(" - "),
      })),
    });
  } catch (error) {
    return respondError(res, error);
  }
};

exports.getOverview = async (req, res) => {
  try {
    const tenant = tenantFromRequest(req);
    const filter = tenantFilter(tenant);
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const [pending, issuedThisMonth, total, average] = await Promise.all([
      CertificateRequest.countDocuments({ ...filter, status: { $in: ["requested", "in_review", "approved"] } }),
      CertificateRequest.countDocuments({ ...filter, status: "issued", issuedAt: { $gte: monthStart } }),
      CertificateRequest.countDocuments(filter),
      CertificateRequest.aggregate([
        { $match: { ...filter, status: "issued", requestedAt: { $exists: true }, issuedAt: { $exists: true } } },
        { $group: { _id: null, days: { $avg: { $divide: [{ $subtract: ["$issuedAt", "$requestedAt"] }, 86400000] } } } },
      ]),
    ]);
    return res.json({
      success: true,
      data: { pending, issuedThisMonth, total, averageDaysToIssue: Math.round((average[0]?.days || 0) * 100) / 100 },
    });
  } catch (error) {
    return respondError(res, error);
  }
};

exports.getReports = async (req, res) => {
  try {
    const tenant = tenantFromRequest(req);
    const filter = tenantFilter(tenant);
    const [byMonth, byType, pending, average] = await Promise.all([
      CertificateRequest.aggregate([
        { $match: { ...filter, status: "issued", issuedAt: { $exists: true } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$issuedAt" } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      CertificateRequest.aggregate([
        { $match: { ...filter, status: "issued" } },
        { $group: { _id: "$type", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
      CertificateRequest.countDocuments({
        ...filter,
        status: { $in: ["requested", "in_review", "approved"] },
      }),
      CertificateRequest.aggregate([
        { $match: { ...filter, status: "issued", requestedAt: { $exists: true }, issuedAt: { $exists: true } } },
        { $group: { _id: null, days: { $avg: { $divide: [{ $subtract: ["$issuedAt", "$requestedAt"] }, 86400000] } } } },
      ]),
    ]);
    return res.json({
      success: true,
      data: {
        byMonth,
        byType: byType.map((item) => ({
          type: item._id,
          typeLabel: typeByKey.get(item._id)?.label || item._id,
          count: item.count,
        })),
        pending,
        averageDaysToIssue: Math.round((average[0]?.days || 0) * 100) / 100,
      },
    });
  } catch (error) {
    return respondError(res, error);
  }
};

exports.createRequest = async (req, res) => {
  try {
    const tenant = tenantFromRequest(req);
    const requesterRole = roleForRequest(req.user);
    const portalStudentIds = requesterRole === "staff" ? null : await accessibleStudentIds(req, tenant);
    if (portalStudentIds && !portalStudentIds.some((id) => String(id) === String(req.body.studentId))) {
      throwHttp("You can only request certificates for your own account or linked children.", 403);
    }
    const type = String(req.body.type || "");
    if (!typeByKey.has(type)) throwHttp("Select a valid certificate type.");
    if (requesterRole !== "staff" && !["transfer", "bonafide", "study", "fee", "character"].includes(type)) {
      throwHttp("This certificate type cannot be requested from the portal.", 403);
    }
    const student = await Student.findOne({
      _id: req.body.studentId,
      ...branchFilter(tenant),
    }).select("_id").lean();
    if (!student) throwHttp("Student not found in this branch.", 404);
    const template = await CertificateTemplate.findOne({ ...tenantFilter(tenant), type }).lean();
    const year = await AdmissionYear.findById(tenant.academicYearId).select("name").lean();
    if (!year) throwHttp("Academic year not found.", 404);
    const request = await CertificateRequest.create({
      ...tenantFilter(tenant),
      studentId: student._id,
      type,
      reason: String(req.body.reason || "").trim(),
      requestedBy: req.user.id,
      requesterRole,
      status: requesterRole === "staff" && req.body.directIssue ? "approved" : "requested",
      ...(req.body.tcDetails ? { tcDetails: req.body.tcDetails } : {}),
      ...(req.body.directIssue ? { decidedBy: req.user.id, decidedAt: new Date() } : {}),
    });
    if (template?.feeAmount > 0) {
      const fee = await Fee.create({
        ...tenantFilter(tenant),
        studentId: student._id,
        title: `${template.title} fee`,
        academicYear: year.name,
        academicYearId: tenant.academicYearId,
        amount: template.feeAmount,
        dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        description: `Fee for ${template.title} request ${request._id}`,
      });
      request.feeId = fee._id;
      await request.save();
    }
    await audit(req, "create", "CertificateRequest", request._id, `Requested ${typeByKey.get(type).label}`, {
      studentId: String(student._id),
      type,
    });
    const communication = await communicationWarning(req, request, "certificate_request_received");
    return res.status(201).json({ success: true, data: formatRequest(request), communication });
  } catch (error) {
    return respondError(res, error);
  }
};

exports.getRequest = async (req, res) => {
  try {
    const request = await findAccessibleRequest(req, tenantFromRequest(req));
    const data = await CertificateRequest.populate(request, {
      path: "studentId",
      select: "admissionNo userId classId",
      populate: [{ path: "userId", select: "name" }, { path: "classId", select: "className section" }],
    });
    return res.json({ success: true, data: formatRequest(data) });
  } catch (error) {
    return respondError(res, error);
  }
};

exports.getRequestChecks = async (req, res) => {
  try {
    const tenant = tenantFromRequest(req);
    const request = await CertificateRequest.findOne({
      _id: req.params.id,
      ...tenantFilter(tenant),
    });
    if (!request) throwHttp("Certificate request not found.", 404);
    const result = await getCertificateChecks({ studentId: request.studentId, tenant });
    return res.json({ success: true, data: result.checks });
  } catch (error) {
    return respondError(res, error);
  }
};

exports.reviewRequest = async (req, res) => {
  try {
    const tenant = tenantFromRequest(req);
    const request = await CertificateRequest.findOne({
      _id: req.params.id,
      ...tenantFilter(tenant),
    });
    if (!request) throwHttp("Certificate request not found.", 404);
    if (!["requested", "in_review"].includes(request.status)) throwHttp("This request can no longer be reviewed.", 409);
    const decision = req.body.decision;
    if (!["approve", "reject", "review"].includes(decision)) throwHttp("Select approve, reject, or review.");
    let checks;
    if (decision === "approve" && request.type === "transfer") {
      checks = await getCertificateChecks({ studentId: request.studentId, tenant });
      const feeCheck = checks.checks.find((check) => check.key === "fees");
      const libraryCheck = checks.checks.find((check) => check.key === "library");
      if ((!feeCheck.passed || !libraryCheck.passed) &&
          (!isBranchAdmin(req.user) || String(req.body.overrideReason || "").trim().length < 5)) {
        throwHttp("Pending fees, books, or Library fines block TC approval. A Branch Admin must provide an override reason.", 409, "DUES_BLOCK");
      }
    }
    request.status = decision === "approve" ? "approved" : decision === "reject" ? "rejected" : "in_review";
    request.decidedBy = req.user.id;
    request.decidedAt = new Date();
    request.remarks = String(req.body.remarks || "").trim();
    if (checks) request.checkSnapshot = {
      checks: checks.checks,
      overrideReason: String(req.body.overrideReason || "").trim(),
    };
    await request.save();
    await audit(req, decision, "CertificateRequest", request._id, `${decision}d certificate request`, {
      status: request.status,
      ...(req.body.overrideReason ? { overrideReason: String(req.body.overrideReason).trim() } : {}),
    });
    let communication;
    if (decision === "reject") {
      communication = await communicationWarning(req, request, "certificate_request_rejected", {
        remarks: request.remarks,
      });
    }
    return res.json({ success: true, data: formatRequest(request), ...(communication ? { communication } : {}) });
  } catch (error) {
    return respondError(res, error);
  }
};

exports.issueRequest = async (req, res) => {
  try {
    const tenant = tenantFromRequest(req);
    const existing = await CertificateRequest.findOne({
      _id: req.params.id,
      ...tenantFilter(tenant),
    });
    if (!existing) throwHttp("Certificate request not found.", 404);
    const issue = await issueCertificate({
      requestId: existing._id,
      tenant,
      user: req.user,
      tcDetails: req.body.tcDetails || {},
      overrideReason: req.body.overrideReason || "",
      issueKind: existing.issueKind,
    });
    await audit(req, "issue", "CertificateRequest", existing._id, `Issued ${existing.type} certificate`, {
      certificateNo: issue.request.certificateNo,
      status: issue.request.status,
    });
    if (existing.replacementOf) {
      await audit(req, "cancel", "CertificateRequest", existing.replacementOf, "Cancelled original certificate after replacement", {
        replacementId: String(existing._id),
        reason: existing.reason,
      });
    }
    const communication = await communicationWarning(req, issue.request, "certificate_ready");
    return res.json({ success: true, data: formatRequest(issue.request), communication });
  } catch (error) {
    return respondError(res, error);
  }
};

exports.createReplacement = async (req, res) => {
  try {
    const tenant = tenantFromRequest(req);
    const original = await CertificateRequest.findOne({
      _id: req.params.id,
      ...tenantFilter(tenant),
      status: "issued",
    });
    if (!original) throwHttp("Issued certificate not found.", 404);
    const reason = String(req.body.reason || "").trim();
    if (reason.length < 5) throwHttp("A reason is required to create a replacement.");
    const replacement = await CertificateRequest.create({
      ...tenantFilter(tenant),
      studentId: original.studentId,
      type: original.type,
      reason,
      requestedBy: req.user.id,
      requesterRole: "staff",
      status: "approved",
      decidedBy: req.user.id,
      decidedAt: new Date(),
      issueKind: req.body.duplicate ? "duplicate" : "replacement",
      replacementOf: req.body.duplicate ? null : original._id,
    });
    await audit(req, "create", "CertificateRequest", replacement._id, `Created ${replacement.issueKind} certificate request`, {
      originalCertificateId: String(original._id),
      reason,
    });
    return res.status(201).json({ success: true, data: formatRequest(replacement) });
  } catch (error) {
    return respondError(res, error);
  }
};

exports.cancelRequest = async (req, res) => {
  try {
    const tenant = tenantFromRequest(req);
    const request = await CertificateRequest.findOne({
      _id: req.params.id,
      ...tenantFilter(tenant),
    });
    if (!request) throwHttp("Certificate request not found.", 404);
    if (request.status === "cancelled") throwHttp("This certificate is already cancelled.", 409);
    const reason = String(req.body.reason || "").trim();
    if (reason.length < 5) throwHttp("A cancellation reason is required.");
    if (request.status === "issued" && !isAdmin(req.user)) throwHttp("Only an administrator can cancel an issued certificate.", 403);
    if (request.status === "issued" && request.type === "transfer") {
      throwHttp("Use the Org Admin Transfer Certificate reversal action to restore the student account.", 409);
    }
    request.status = "cancelled";
    request.cancelledAt = new Date();
    request.cancellationReason = reason;
    await request.save();
    await audit(req, "cancel", "CertificateRequest", request._id, "Cancelled certificate request or issued certificate", { reason });
    return res.json({ success: true, data: formatRequest(request) });
  } catch (error) {
    return respondError(res, error);
  }
};

exports.reverseTransferCertificate = async (req, res) => {
  const tenant = tenantFromRequest(req);
  if (!isOrgAdmin(req.user)) return respondError(res, Object.assign(new Error("Only an Org Admin can reverse a Transfer Certificate."), { status: 403 }));
  const reason = String(req.body.reason || "").trim();
  if (reason.length < 5) return respondError(res, Object.assign(new Error("A reversal reason is required."), { status: 400 }));
  const session = await mongoose.startSession();
  let request;
  try {
    await session.withTransaction(async () => {
      request = await CertificateRequest.findOne({
        _id: req.params.id,
        ...tenantFilter(tenant),
        type: "transfer",
        status: "issued",
      }).session(session);
      if (!request) throwHttp("Issued Transfer Certificate not found.", 404);
      const snapshot = request.tcStateSnapshot;
      if (!snapshot) throwHttp("This certificate does not have a reversible student-state snapshot.", 409);
      const student = await Student.findOne({
        _id: request.studentId,
        ...branchFilter(tenant),
      }).session(session);
      if (!student) throwHttp("Student not found in this branch.", 404);
      student.status = snapshot.studentStatus || "active";
      if (snapshot.leavingDate) student.leavingDate = snapshot.leavingDate;
      else student.set("leavingDate", undefined);
      await student.save({ session });
      if (snapshot.enrollmentStatus) {
        await StudentEnrollment.updateOne(
          {
            studentId: student._id,
            academicYearId: tenant.academicYearId,
            status: "left",
          },
          {
            $set: {
              status: snapshot.enrollmentStatus,
              endedAt: snapshot.enrollmentEndedAt || null,
            },
          },
          { session },
        );
      }
      await User.updateOne(
        { _id: student.userId, organizationId: tenant.organizationId, branchId: tenant.branchId },
        {
          $set: {
            loginEnabled: snapshot.loginEnabled !== false,
            portalAccessUntil: snapshot.portalAccessUntil || null,
          },
        },
        { session },
      );
      request.status = "cancelled";
      request.cancelledAt = new Date();
      request.cancellationReason = reason;
      await request.save({ session });
    });
    await audit(req, "cancel", "CertificateRequest", request._id, "Reversed Transfer Certificate leaving action", { reason });
    return res.json({ success: true, data: formatRequest(request) });
  } catch (error) {
    return respondError(res, error);
  } finally {
    await session.endSession();
  }
};

exports.downloadCertificate = async (req, res) => {
  try {
    const request = await findAccessibleRequest(req, tenantFromRequest(req));
    if (request.status !== "issued" || !request.documentFilename) throwHttp("This certificate is not available for download.", 404);
    const filePath = path.join(CERTIFICATE_STORAGE, path.basename(request.documentFilename));
    await fs.access(filePath);
    await audit(req, "download", "CertificateRequest", request._id, `Downloaded certificate ${request.certificateNo}`, {
      certificateNo: request.certificateNo,
    });
    return res.download(filePath, `${request.certificateNo.replace(/[^A-Z0-9.-]/gi, "-")}.pdf`);
  } catch (error) {
    return respondError(res, error);
  }
};

exports.verifyCertificate = async (req, res) => {
  try {
    const token = String(req.params.token || "");
    if (token.length < 32 || token.length > 200) return res.status(404).json({ success: true, data: { valid: false } });
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const request = await CertificateRequest.findOne({ verificationTokenHash: tokenHash })
      .populate({ path: "studentId", select: "admissionNo classId userId", populate: [
        { path: "userId", select: "name" },
        { path: "classId", select: "className section" },
      ] })
      .lean();
    if (!request || !request.templateSnapshot) {
      return res.status(404).json({ success: true, data: { valid: false } });
    }
    const school = request.templateSnapshot.schoolName || "";
    return res.json({
      success: true,
      data: {
        valid: request.status === "issued",
        cancelled: request.status === "cancelled",
        type: request.type,
        typeLabel: typeByKey.get(request.type)?.label || request.type,
        certificateNo: request.certificateNo,
        studentName: request.studentId?.userId?.name || "",
        className: [request.studentId?.classId?.className, request.studentId?.classId?.section].filter(Boolean).join(" - "),
        issueDate: request.issuedAt,
        schoolName: school,
      },
    });
  } catch (error) {
    return respondError(res, error);
  }
};

exports.exportRegister = async (req, res) => {
  try {
    const tenant = tenantFromRequest(req);
    const filter = { ...tenantFilter(tenant) };
    if (req.query.type) filter.type = req.query.type;
    if (req.query.status) filter.status = req.query.status;
    const rows = await CertificateRequest.find(filter)
      .sort({ issuedAt: -1, requestedAt: -1 })
      .limit(10000)
      .populate({ path: "studentId", select: "admissionNo userId", populate: { path: "userId", select: "name" } })
      .populate("issuedBy", "name")
      .lean();
    const cell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const csv = [
      ["Certificate number", "Student", "Admission number", "Type", "Issued on", "Issued by", "Status"].map(cell).join(","),
      ...rows.map((row) => [
        row.certificateNo,
        row.studentId?.userId?.name,
        row.studentId?.admissionNo,
        typeByKey.get(row.type)?.label || row.type,
        row.issuedAt?.toISOString() || "",
        row.issuedBy?.name,
        row.status,
      ].map(cell).join(",")),
    ].join("\r\n");
    await audit(req, "export", "CertificateRequest", null, `Exported ${rows.length} certificate register entries`, { count: rows.length });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="certificate-register.csv"');
    return res.send(csv);
  } catch (error) {
    return respondError(res, error);
  }
};

exports.bulkIssue = async (req, res) => {
  try {
    const tenant = tenantFromRequest(req);
    const type = String(req.body.type || "");
    if (!typeByKey.has(type)) throwHttp("Select a valid certificate type.");
    let studentIds = Array.isArray(req.body.studentIds) ? [...new Set(req.body.studentIds.map(String))] : [];
    if (!studentIds.length && req.body.classId) {
      const enrollments = await StudentEnrollment.find({
        classId: req.body.classId,
        academicYearId: tenant.academicYearId,
        status: { $in: ["enrolled", "promoted", "repeated"] },
      }).select("studentId").lean();
      studentIds = enrollments.map((item) => String(item.studentId));
    }
    if (!studentIds.length || studentIds.length > 500) throwHttp("Choose between 1 and 500 students for bulk issue.");
    const students = await Student.find({
      _id: { $in: studentIds },
      ...branchFilter(tenant),
      status: "active",
    }).select("_id").lean();
    if (students.length !== studentIds.length) throwHttp("Some selected students are not active in this branch.", 404);
    const requests = [];
    for (const student of students) {
      let request = await CertificateRequest.create({
        ...tenantFilter(tenant),
        studentId: student._id,
        type,
        reason: String(req.body.reason || "Bulk issue").trim(),
        requestedBy: req.user.id,
        requesterRole: "staff",
        status: "approved",
        decidedBy: req.user.id,
        decidedAt: new Date(),
      });
      const issued = await issueCertificate({
        requestId: request._id,
        tenant,
        user: req.user,
      });
      requests.push(issued.request);
    }
    const archivePath = path.join(CERTIFICATE_STORAGE, `${crypto.randomUUID()}.zip`);
    await new Promise((resolve, reject) => {
      const output = require("node:fs").createWriteStream(archivePath);
      const archive = archiver("zip", { zlib: { level: 8 } });
      output.on("close", resolve);
      output.on("error", reject);
      archive.on("error", reject);
      archive.pipe(output);
      requests.forEach((request) => archive.file(path.join(CERTIFICATE_STORAGE, request.documentFilename), {
        name: `${request.certificateNo.replace(/[^A-Z0-9.-]/gi, "-")}.pdf`,
      }));
      archive.finalize().catch(reject);
    });
    await audit(req, "issue", "CertificateRequest", null, `Bulk issued ${requests.length} certificates`, {
      type,
      certificateIds: requests.map((request) => String(request._id)),
    });
    for (const request of requests) {
      await communicationWarning(req, request, "certificate_ready");
    }
    res.download(archivePath, `${type}-certificates.zip`, async (error) => {
      await fs.unlink(archivePath).catch((cleanupError) => {
        if (cleanupError.code !== "ENOENT") console.error("Certificate archive cleanup failed:", cleanupError.message);
      });
      if (error && !res.headersSent) res.status(500).json({ success: false, message: "Unable to download certificate archive." });
    });
  } catch (error) {
    return respondError(res, error);
  }
};
