const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const PDFDocument = require("pdfkit");
const QRCode = require("qrcode");
const mongoose = require("mongoose");
const AcademicYear = require("../models/AcademicYear");
const AdmissionApplication = require("../models/AdmissionApplication");
const Attendance = require("../models/Attendance");
require("../models/Class");
const CertificateNumberSeries = require("../models/CertificateNumberSeries");
const CertificateRequest = require("../models/CertificateRequest");
const CertificateTemplate = require("../models/CertificateTemplate");
const Fee = require("../models/Fee");
const LibraryFine = require("../models/LibraryFine");
const LibraryLoan = require("../models/LibraryLoan");
const TransportAssignment = require("../models/TransportAssignment");
const TransportFeePlan = require("../models/TransportFeePlan");
const TransportSettings = require("../models/TransportSettings");
const { transportFeePeriods } = require("./transportRules");
const SchoolSettings = require("../models/SchoolSettings");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const User = require("../models/User");
const { CERTIFICATE_TYPES, CERTIFICATE_VARIABLES, DEFAULT_CERTIFICATE_BODIES } = require("../constants/certificates");
const { uploadDirectory: schoolAssetDirectory } = require("../middleware/schoolLogoUpload");

const CERTIFICATE_STORAGE = path.resolve(
  process.env.CERTIFICATES_STORAGE_DIR || path.join(__dirname, "..", "private-storage", "certificates"),
);
const typeByKey = new Map(CERTIFICATE_TYPES.map((type) => [type.key, type]));
const templateVariables = new Set(CERTIFICATE_VARIABLES);
const tenantFilter = ({ organizationId, branchId, academicYearId }) => ({
  organizationId,
  branchId,
  academicYearId,
});
const branchFilter = ({ organizationId, branchId }) => ({ organizationId, branchId });
const throwHttp = (message, status = 400, code) => {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  throw error;
};

const validateCertificateBody = (bodyText) => {
  const body = String(bodyText || "");
  const variables = [...body.matchAll(/\{([^{}]+)\}/g)].map((match) => match[1]);
  const invalid = variables.filter((variable) => !templateVariables.has(variable));
  if (invalid.length) throwHttp(`Unknown template variable: ${invalid[0]}`);
  if (/[{}]/.test(body.replace(/\{[^{}]+\}/g, ""))) throwHttp("Template variables must use the format {variableName}.");
  return [...new Set(variables)];
};

const createIfMissing = async (Model, identity, values) => {
  const found = await Model.findOne(identity);
  if (found) return found;
  try {
    return await Model.create({ ...identity, ...values });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const concurrent = await Model.findOne(identity);
    if (!concurrent) throw error;
    return concurrent;
  }
};

const ensureCertificateTemplates = async (tenant) => {
  const identityBase = tenantFilter(tenant);
  for (const type of CERTIFICATE_TYPES) {
    const identity = { ...identityBase, type: type.key };
    const template = await createIfMissing(CertificateTemplate, identity, {
      title: type.label,
      bodyText: DEFAULT_CERTIFICATE_BODIES[type.key],
      header: { showLogo: true, showSchoolName: true, showAddress: true },
      footer: { showSignature: true, showSeal: true, principalLabel: "Principal" },
      paper: { size: "A4", orientation: "portrait" },
      numberPrefix: type.prefix,
      startNumber: 1,
      numberPadding: 4,
      feeAmount: 0,
    });
    validateCertificateBody(template.bodyText);
    await createIfMissing(CertificateNumberSeries, identity, {
      prefix: template.numberPrefix || type.prefix,
      startNumber: template.startNumber || 1,
      nextNumber: template.startNumber || 1,
      padding: template.numberPadding || 4,
    });
  }
  return CertificateTemplate.find(identityBase).sort({ type: 1 }).lean();
};

const formatDate = (value) => {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-GB", { timeZone: "UTC" });
};

const getCertificateChecks = async ({ studentId, tenant }) => {
  const [student, fees, attendanceRows, settings, pendingLibraryLoans, libraryFines, transportFees, transportAssignments] = await Promise.all([
    Student.findOne({ _id: studentId, ...branchFilter(tenant) }).select("classId").lean(),
    Fee.find({ studentId, ...tenantFilter(tenant) }).select("amount payments").lean(),
    Attendance.find({
      organizationId: tenant.organizationId,
      branchId: tenant.branchId,
      academicYearId: tenant.academicYearId,
      "records.studentId": studentId,
    }).select("records").lean(),
    SchoolSettings.findOne({ organizationId: tenant.organizationId, branchId: tenant.branchId }).select("schoolName").lean(),
    LibraryLoan.find({
      ...branchFilter(tenant),
      memberType: "student",
      memberId: studentId,
      status: "issued",
    }).populate("bookId", "title").populate("copyId", "accessionNumber").lean(),
    LibraryFine.find({
      ...branchFilter(tenant),
      memberType: "student",
      memberId: studentId,
      status: { $in: ["unpaid", "invoiced"] },
    }).select("amountPaise").lean(),
    Fee.find({
      studentId,
      ...tenantFilter(tenant),
      transportAssignmentId: { $ne: null },
    }).select("amount payments").lean(),
    TransportAssignment.find({
      ...branchFilter(tenant),
      academicYearId: tenant.academicYearId,
      memberType: "student",
      memberId: studentId,
      status: "active",
    }).populate("routeId", "name").populate("stopId", "name").lean(),
  ]);
  if (!student) throwHttp("Student not found in this branch.", 404);
  const outstanding = fees.reduce((sum, fee) => {
    const paid = (fee.payments || []).reduce((value, payment) => value + Number(payment.amount || 0), 0);
    return sum + Math.max(0, Number(fee.amount || 0) - paid);
  }, 0);
  let present = 0;
  let marked = 0;
  for (const row of attendanceRows) {
    for (const record of row.records || []) {
      if (String(record.studentId) !== String(studentId)) continue;
      marked += 1;
      if (record.status === "present") present += 1;
    }
  }
  const attendancePercentage = marked ? Math.round((present / marked) * 10000) / 100 : null;
  const libraryFinePaise = libraryFines.reduce((sum, fine) => sum + fine.amountPaise, 0);
  const libraryPassed = pendingLibraryLoans.length === 0 && libraryFinePaise === 0;
  const libraryDetails = [
    pendingLibraryLoans.length ? `${pendingLibraryLoans.length} book(s) not returned` : "",
    libraryFinePaise ? `Unpaid Library fines: ₹${(libraryFinePaise / 100).toFixed(2)}` : "",
  ].filter(Boolean).join("; ");
  const transportOutstanding = transportFees.reduce((sum, fee) => {
    const paid = (fee.payments || []).reduce((value, payment) => value + Number(payment.amount || 0), 0);
    return sum + Math.max(0, Number(fee.amount || 0) - paid);
  }, 0);
  const transportPassed = transportOutstanding <= 0;
  return {
    student,
    schoolName: settings?.schoolName || "",
    checks: [
      {
        key: "fees",
        label: "Pending fee dues",
        passed: outstanding <= 0,
        enabled: true,
        amount: Math.round(outstanding * 100) / 100,
        details: outstanding > 0 ? `Outstanding: ${outstanding.toFixed(2)}` : "No pending fee dues",
      },
      {
        key: "library",
        label: "Library dues",
        passed: libraryPassed,
        enabled: true,
        pendingBooks: pendingLibraryLoans.map((loan) => ({
          title: loan.bookId?.title || "Library book",
          accessionNumber: loan.copyId?.accessionNumber || "",
          dueAt: loan.dueAt,
        })),
        amount: Math.round(libraryFinePaise) / 100,
        details: libraryPassed ? "No pending books or Library fines" : libraryDetails,
      },
      {
        key: "transport",
        label: "Transport dues",
        passed: transportPassed,
        enabled: true,
        amount: Math.round(transportOutstanding * 100) / 100,
        assignments: transportAssignments.map((assignment) => ({
          route: assignment.routeId?.name || "Transport route",
          stop: assignment.stopId?.name || "",
        })),
        details: transportPassed ? "No pending transport dues" : `Outstanding transport fees: ₹${transportOutstanding.toFixed(2)}`,
      },
      {
        key: "other",
        label: "Other dues",
        passed: true,
        enabled: false,
        details: "Disabled until a dues module is available",
      },
      {
        key: "attendance",
        label: "Attendance percentage",
        passed: attendancePercentage == null || attendancePercentage >= 75,
        enabled: true,
        percentage: attendancePercentage,
        details: attendancePercentage == null ? "No attendance has been recorded" : `${attendancePercentage}% attended`,
      },
    ],
  };
};

const getStudentCertificateData = async ({ studentId, tenant, session }) => {
  let query = Student.findOne({ _id: studentId, ...branchFilter(tenant) })
    .populate("userId", "name")
    .populate("classId", "className section");
  if (session) query = query.session(session);
  const student = await query.lean();
  if (!student) throwHttp("Student not found in this branch.", 404);
  const admission = student.admissionApplicationId
    ? await AdmissionApplication.findOne({
      _id: student.admissionApplicationId,
      ...tenantFilter(tenant),
    }).select("createdAt").lean()
    : null;
  const year = await AcademicYear.findById(tenant.academicYearId).select("name").lean();
  const user = await User.findById(student.userId?._id || student.userId).select("name").lean();
  return {
    student,
    variables: {
      studentName: user?.name || "",
      parentName: student.parentName || student.fatherName || "",
      admissionNo: student.admissionNo || "",
      className: [student.classId?.className, student.classId?.section].filter(Boolean).join(" - "),
      academicYear: year?.name || "",
      dob: formatDate(student.dateOfBirth),
      dateOfAdmission: formatDate(admission?.createdAt || student.createdAt),
    },
  };
};

const renderTemplateBody = (bodyText, variables) =>
  String(bodyText || "").replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, (_match, variable) =>
    String(variables[variable] ?? ""));

const buildCertificatePdf = async ({
  template,
  variables,
  schoolSettings,
  certificateNo,
  verificationUrl,
  compress = true,
}) => {
  const document = new PDFDocument({ size: "A4", layout: "portrait", margin: 56, compress });
  const chunks = [];
  const completed = new Promise((resolve, reject) => {
    document.on("data", (chunk) => chunks.push(chunk));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);
  });
  const pageWidth = document.page.width;
  const contentWidth = pageWidth - 112;
  const header = template.header || {};
  const footer = template.footer || {};
  if (header.showLogo && schoolSettings.logo?.filename) {
    const logoPath = path.join(schoolAssetDirectory, path.basename(schoolSettings.logo.filename));
    try {
      await fs.access(logoPath);
      document.image(logoPath, (pageWidth - 72) / 2, 40, { fit: [72, 72] });
      document.y = 122;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  if (header.showSchoolName) {
    document.font("Helvetica-Bold").fontSize(18).text(schoolSettings.schoolName || "", { align: "center" });
  }
  if (header.showAddress) {
    const address = [
      schoolSettings.address,
      [schoolSettings.city, schoolSettings.state, schoolSettings.postalCode].filter(Boolean).join(", "),
      schoolSettings.phone,
      schoolSettings.affiliationNumber ? `Affiliation No. ${schoolSettings.affiliationNumber}` : "",
    ].filter(Boolean).join(" · ");
    if (address) document.font("Helvetica").fontSize(9).text(address, { align: "center" });
  }
  document.moveDown(2);
  document.font("Helvetica-Bold").fontSize(16).text(template.title, { align: "center" });
  document.moveDown(1.5);
  document.font("Helvetica").fontSize(12).text(renderTemplateBody(template.bodyText, variables), {
    align: "justify",
    width: contentWidth,
    lineGap: 6,
  });
  document.moveDown(1.5);
  document.fontSize(10).text(`Certificate No.: ${certificateNo}`);
  document.text(`Date of issue: ${variables.issueDate}`);
  const bottomY = document.page.height - 155;
  const settingsAssets = [
    footer.showSignature && schoolSettings.signature?.filename
      ? ["signature", schoolSettings.signature.filename, 62]
      : null,
    footer.showSeal && schoolSettings.seal?.filename
      ? ["seal", schoolSettings.seal.filename, pageWidth - 130]
      : null,
  ].filter(Boolean);
  for (const [asset, filename, x] of settingsAssets) {
    const assetPath = path.join(schoolAssetDirectory, path.basename(filename));
    try {
      await fs.access(assetPath);
      document.image(assetPath, x, bottomY - 55, { fit: [68, 52] });
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  document.font("Helvetica-Bold").fontSize(10)
    .text(schoolSettings.principalName || "", pageWidth - 205, bottomY + 10, { width: 140, align: "center" });
  document.font("Helvetica").fontSize(9)
    .text(footer.principalLabel || "Principal", pageWidth - 205, bottomY + 26, { width: 140, align: "center" });
  const qrData = await QRCode.toDataURL(verificationUrl, { width: 120, margin: 1 });
  document.image(Buffer.from(qrData.split(",")[1], "base64"), 62, bottomY - 5, { width: 64 });
  document.end();
  return completed;
};

const allocateCertificateNumber = async ({ tenant, type, session }) => {
  const identity = { ...tenantFilter(tenant), type };
  const series = await CertificateNumberSeries.findOneAndUpdate(
    identity,
    { $inc: { nextNumber: 1 } },
    { returnDocument: "before", session },
  );
  if (!series) throwHttp("Certificate number series is not configured.", 409);
  const year = await AcademicYear.findById(tenant.academicYearId).select("name").session(session).lean();
  if (!year) throwHttp("Academic year not found.", 404);
  return `${series.prefix}/${year.name}/${String(series.nextNumber).padStart(series.padding, "0")}`;
};

const getCertificateChecksForRequest = async ({ request, tenant }) =>
  getCertificateChecks({ studentId: request.studentId, tenant });

const issueCertificate = async ({ requestId, tenant, user, tcDetails = {}, overrideReason = "", issueKind = "original" }) => {
  await fs.mkdir(CERTIFICATE_STORAGE, { recursive: true });
  const session = await mongoose.startSession();
  let result;
  let generatedPath = "";
  try {
    await session.withTransaction(async () => {
      const request = await CertificateRequest.findOne({
        _id: requestId,
        ...tenantFilter(tenant),
      }).session(session);
      if (!request) throwHttp("Certificate request not found.", 404);
      if (request.status === "issued") {
        result = { request, alreadyIssued: true };
        return;
      }
      if (request.status !== "approved") throwHttp("Approve the request before issuing a certificate.", 409);
      const checks = await getCertificateChecksForRequest({ request, tenant });
      const feeCheck = checks.checks.find((check) => check.key === "fees");
      const libraryCheck = checks.checks.find((check) => check.key === "library");
      const transportCheck = checks.checks.find((check) => check.key === "transport");
      if (request.type === "transfer" && (!feeCheck.passed || !libraryCheck.passed || !transportCheck.passed)) {
        if (user.roleName !== "Branch Admin" || String(overrideReason).trim().length < 5) {
          throwHttp("Pending fees, books, Library fines, or Transport dues block a Transfer Certificate. A Branch Admin must provide an override reason.", 409, "DUES_BLOCK");
        }
      }
      const validation = {
        ...request.tcDetails?.toObject?.() || request.tcDetails || {},
        ...tcDetails,
      };
      if (request.type === "transfer") {
        if (!validation.dateOfLeaving || !validation.reason || !validation.conduct || !validation.lastClassStudied ||
            !validation.promotionStatus || !validation.feePaidUpTo) {
          throwHttp("Complete all Transfer Certificate details before issuing.", 400);
        }
      }
      const templates = await ensureCertificateTemplates(tenant);
      const template = templates.find((item) => item.type === request.type);
      if (!template || !template.isActive) throwHttp("This certificate template is unavailable.", 409);
      const schoolSettings = await SchoolSettings.findOne({
        organizationId: tenant.organizationId,
        branchId: tenant.branchId,
      }).session(session).lean();
      if (!schoolSettings) throwHttp("Configure School Settings before issuing certificates.", 409);
      const data = await getStudentCertificateData({ studentId: request.studentId, tenant, session });
      const certificateNo = await allocateCertificateNumber({ tenant, type: request.type, session });
      const issuedAt = new Date();
      const verificationToken = crypto.randomBytes(32).toString("base64url");
      const variables = {
        ...data.variables,
        ...Object.fromEntries(Object.entries(validation).map(([key, value]) => [
          key,
          key === "dateOfLeaving" ? formatDate(value) : value,
        ])),
        issueDate: formatDate(issuedAt),
        certificateNo,
        schoolName: schoolSettings.schoolName || "",
        principalName: schoolSettings.principalName || "",
      };
      const verificationUrl = `${process.env.PUBLIC_APP_URL || process.env.CLIENT_URL || "http://localhost:5173"}/verify/${verificationToken}`;
      const buffer = await buildCertificatePdf({
        template,
        variables,
        schoolSettings,
        certificateNo,
        verificationUrl,
      });
      generatedPath = path.join(CERTIFICATE_STORAGE, `${crypto.randomUUID()}.pdf`);
      await fs.writeFile(generatedPath, buffer);
      request.status = "issued";
      request.issuedAt = issuedAt;
      request.issuedBy = user.id;
      request.certificateNo = certificateNo;
      request.verificationTokenHash = crypto.createHash("sha256").update(verificationToken).digest("hex");
      request.documentFilename = path.basename(generatedPath);
      request.templateSnapshot = {
        title: template.title,
        bodyText: template.bodyText,
        header: template.header,
        footer: template.footer,
        paper: template.paper,
        variables,
        schoolName: schoolSettings.schoolName || "",
        principalName: schoolSettings.principalName || "",
      };
      request.checkSnapshot = {
        checks: checks.checks,
        overrideReason: String(overrideReason || "").trim(),
      };
      request.issueKind = issueKind;
      request.tcDetails = validation;
      await request.save({ session });

      if (request.type === "transfer") {
        const leaveDate = new Date(validation.dateOfLeaving);
        const effectiveNow = leaveDate <= issuedAt;
        const student = await Student.findOne({
          _id: request.studentId,
          ...branchFilter(tenant),
        }).session(session);
        const [enrollment, portalUser] = await Promise.all([
          StudentEnrollment.findOne({
            studentId: student._id,
            academicYearId: tenant.academicYearId,
            status: { $in: ["enrolled", "promoted", "repeated"] },
          }).session(session),
          User.findById(student.userId).session(session),
        ]);
        request.tcStateSnapshot = {
          studentStatus: student.status,
          leavingDate: student.leavingDate || null,
          enrollmentStatus: enrollment?.status || null,
          enrollmentEndedAt: enrollment?.endedAt || null,
          loginEnabled: portalUser?.loginEnabled !== false,
          portalAccessUntil: portalUser?.portalAccessUntil || null,
        };
        student.status = effectiveNow ? "inactive" : "active";
        student.leavingDate = leaveDate;
        await student.save({ session });
        if (effectiveNow) {
          await StudentEnrollment.updateMany(
            {
              studentId: student._id,
              academicYearId: tenant.academicYearId,
              status: { $in: ["enrolled", "promoted", "repeated"] },
            },
            { $set: { status: "left", endedAt: leaveDate } },
            { session },
          );
          const activeTransport = await TransportAssignment.find({
            ...branchFilter(tenant),
            academicYearId: tenant.academicYearId,
            memberType: "student",
            memberId: student._id,
            status: "active",
          }).session(session);
          for (const assignment of activeTransport) {
            assignment.status = "stopped";
            assignment.endDate = leaveDate;
            assignment.stoppedAt = issuedAt;
            assignment.feeStatus = assignment.feePlanId ? "stopped" : "not_applicable";
            await assignment.save({ session });
            if (assignment.feePlanId) {
              const [plan, transportSettings] = await Promise.all([
                TransportFeePlan.findOne({
                  _id: assignment.feePlanId,
                  ...branchFilter(tenant),
                }).session(session).lean(),
                TransportSettings.findOne(branchFilter(tenant)).session(session).lean(),
              ]);
              const periods = plan && leaveDate >= assignment.startDate
                ? transportFeePeriods({
                  startDate: assignment.startDate,
                  endDate: leaveDate,
                  frequency: plan.frequency,
                  amount: plan.amount,
                  prorate: transportSettings?.prorateFees !== false,
                })
                : [];
              const amountsByPeriod = new Map(periods.map((period) => [period.key, period.amount]));
              const invoices = await Fee.find({
                ...tenantFilter(tenant),
                transportAssignmentId: assignment._id,
                transportInvoicePeriod: { $type: "string" },
              }).session(session);
              for (const invoice of invoices) {
                if (invoice.payments.length) continue;
                const grossAmount = amountsByPeriod.get(invoice.transportInvoicePeriod) || 0;
                const oldGross = Number(invoice.grossAmount ?? invoice.amount);
                const concessionRate = oldGross > 0
                  ? Number(invoice.concessionAmount || 0) / oldGross
                  : 0;
                invoice.grossAmount = grossAmount;
                invoice.concessionAmount = Math.round(grossAmount * concessionRate * 100) / 100;
                invoice.amount = Math.max(0, grossAmount - invoice.concessionAmount);
                invoice.description = grossAmount
                  ? `${invoice.description || "Transport fee"} · prorated to ${formatDate(leaveDate)}`
                  : `${invoice.description || "Transport fee"} · cancelled after transport ended`;
                await invoice.save({ session });
              }
            }
          }
        }
        if (portalUser) {
          if (effectiveNow) portalUser.loginEnabled = false;
          else portalUser.portalAccessUntil = leaveDate;
          await portalUser.save({ session });
        }
        if (effectiveNow) request.leaveAppliedAt = issuedAt;
        await request.save({ session });
      }
      if (request.replacementOf) {
        await CertificateRequest.updateOne(
          {
            _id: request.replacementOf,
            ...tenantFilter(tenant),
            status: "issued",
          },
          {
            $set: {
              status: "cancelled",
              cancelledAt: issuedAt,
              cancellationReason: request.reason,
            },
          },
          { session },
        );
      }
      result = { request, alreadyIssued: false, verificationToken, checks: checks.checks };
    });
  } catch (error) {
    if (generatedPath) await fs.unlink(generatedPath).catch((cleanupError) => {
      if (cleanupError.code !== "ENOENT") console.error("Certificate PDF cleanup failed:", cleanupError.message);
    });
    throw error;
  } finally {
    await session.endSession();
  }
  return result;
};

const applyDueTransferCertificateLeaves = async () => {
  const { withTenantContext } = require("../plugins/tenantScope");
  return withTenantContext(null, async () => {
    const now = new Date();
    const dueRequests = await CertificateRequest.find({
      type: "transfer",
      status: "issued",
      "tcDetails.dateOfLeaving": { $lte: now },
      leaveAppliedAt: null,
    }).select("studentId organizationId branchId academicYearId tcDetails.dateOfLeaving").lean();
    let updated = 0;
    for (const request of dueRequests) {
      const student = await Student.findOne(
        {
          _id: request.studentId,
          organizationId: request.organizationId,
          branchId: request.branchId,
          leavingDate: { $lte: now },
        },
      ).select("_id userId").lean();
      if (!student) continue;
      await Student.updateOne({ _id: student._id }, { $set: { status: "inactive" } });
      await StudentEnrollment.updateMany(
        {
          studentId: student._id,
          academicYearId: request.academicYearId,
          status: { $in: ["enrolled", "promoted", "repeated"] },
        },
        { $set: { status: "left", endedAt: request.tcDetails.dateOfLeaving } },
      );
      await User.updateOne(
        { _id: student.userId, organizationId: request.organizationId, branchId: request.branchId },
        { $set: { loginEnabled: false, portalAccessUntil: null } },
      );
      await CertificateRequest.updateOne(
        { _id: request._id, organizationId: request.organizationId, branchId: request.branchId },
        { $set: { leaveAppliedAt: now } },
      );
      updated += 1;
    }
    return updated;
  });
};

module.exports = {
  CERTIFICATE_STORAGE,
  applyDueTransferCertificateLeaves,
  allocateCertificateNumber,
  branchFilter,
  ensureCertificateTemplates,
  buildCertificatePdf,
  getCertificateChecks,
  getCertificateChecksForRequest,
  getStudentCertificateData,
  issueCertificate,
  renderTemplateBody,
  tenantFilter,
  throwHttp,
  typeByKey,
  validateCertificateBody,
};
