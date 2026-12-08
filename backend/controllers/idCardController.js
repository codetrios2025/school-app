const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const Branch = require("../models/Branch");
const IDCardRecord = require("../models/IDCardRecord");
const IDCardTemplate = require("../models/IDCardTemplate");
const SchoolSettings = require("../models/SchoolSettings");
const Student = require("../models/Student");
const Class = require("../models/Class");
const User = require("../models/User");
const AcademicYear = require("../models/AcademicYear");
const Fee = require("../models/Fee");
const ParentStudentLink = require("../models/ParentStudentLink");
const { uploadDirectory: studentPhotoDirectory } = require("../middleware/studentUpload");
const { uploadDirectory: teacherPhotoDirectory } = require("../middleware/teacherUpload");
const { uploadDirectory: schoolLogoDirectory } = require("../middleware/schoolLogoUpload");
const PDFDocument = require("pdfkit");
const QRCode = require("qrcode");
const { writeAuditEntry } = require("../services/auditService");

const privatePhotoDirectory = path.resolve(__dirname, "..", "private-storage", "id-cards");
const sourcePhotoDirectories = {
  students: studentPhotoDirectory,
  teachers: teacherPhotoDirectory,
  id_cards: privatePhotoDirectory,
};
const fieldNames = [
  "name", "photo", "cardNumber", "admissionNo", "rollNumber", "className", "section",
  "dateOfBirth", "bloodGroup", "guardianName", "contactNumber", "employeeId",
  "designation", "department", "joiningDate", "schoolName", "branchName", "academicYear",
  "schoolAddress", "schoolPhone", "principalName", "returnInstructions", "signature", "seal",
  "issueDate", "validUntil",
];
const templateFields = fieldNames;

const tenant = (req) => ({
  organizationId: req.user.organizationId,
  branchId: req.user.branchId || req.user.schoolId,
  academicYearId: req.academicYear?._id,
});
const getPortalStudentIds = async (req, scope) => {
  if (req.user.role === "student") {
    const student = await Student.findOne({
      userId: req.user.id,
      organizationId: scope.organizationId,
      branchId: scope.branchId,
    }).select("_id").lean();
    return student ? [student._id] : [];
  }
  if (req.user.role !== "parent") return null;
  const [links, emailMatches] = await Promise.all([
    ParentStudentLink.find({ parentUserId: req.user.id }).select("studentId").lean(),
    Student.find({
      organizationId: scope.organizationId,
      branchId: scope.branchId,
      parentEmail: String(req.user.email || "").toLowerCase(),
    }).select("_id").lean(),
  ]);
  const linkedIds = [...new Set([
    ...links.map((link) => String(link.studentId)),
    ...emailMatches.map((student) => String(student._id)),
  ])];
  if (!linkedIds.length) return [];
  const children = await Student.find({
    _id: { $in: linkedIds },
    organizationId: scope.organizationId,
    branchId: scope.branchId,
  }).select("_id").lean();
  return children.map((student) => student._id);
};

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const audit = (req, action, entityType, entityId, summary, after = {}) => writeAuditEntry({
  organizationId: req.user.organizationId,
  branchId: req.user.branchId || req.user.schoolId,
  actorId: req.user.id,
  actorName: req.user.name,
  actorRole: req.user.roleName,
  ipAddress: req.ip,
  userAgent: req.get?.("user-agent") || "",
}, {
  action,
  module: "id_cards",
  entityType,
  entityId,
  summary,
  after,
});

const safePhotoPath = (source, filename) => {
  if (!sourcePhotoDirectories[source] || !filename || path.basename(filename) !== filename) return null;
  return path.join(sourcePhotoDirectories[source], filename);
};

const photoExists = (photo) => {
  const filename = typeof photo === "string" ? photo : photo?.filename;
  const source = typeof photo === "string" ? null : photo?.source;
  const candidates = source ? [safePhotoPath(source, filename)] : [
    safePhotoPath("students", filename),
    safePhotoPath("teachers", filename),
  ];
  return candidates.some((candidate) => {
    try {
      return candidate && fs.statSync(candidate).isFile();
    } catch {
      return false;
    }
  });
};

const personPhoto = (person, memberType) => {
  const photo = memberType === "student"
    ? person.photo
    : person.teacherProfile?.photo;
  if (!photo?.filename || !photoExists(photo.filename)) return null;
  const source = memberType === "student" ? "students" : "teachers";
  return {
    source,
    filename: path.basename(photo.filename),
    originalName: String(photo.originalName || "photo").slice(0, 255),
    mimeType: photo.mimeType,
    size: photo.size,
  };
};

const getPerson = async ({ memberType, memberId, organizationId, branchId }) => {
  if (memberType === "student") {
    const student = await Student.findOne({
      _id: memberId,
      organizationId,
      branchId,
      status: "active",
    }).lean();
    if (!student) return null;
    const [user, classRecord] = await Promise.all([
      User.findOne({ _id: student.userId, organizationId }).select("name").lean(),
      Class.findOne({ _id: student.classId, organizationId, branchId }).select("className section").lean(),
    ]);
    return {
      id: student._id,
      name: user?.name || "Student",
      admissionNo: student.admissionNo || "",
      rollNumber: student.rollNumber || "",
      className: classRecord?.className || "",
      section: classRecord?.section || "",
      dateOfBirth: student.dateOfBirth || null,
      bloodGroup: student.bloodGroup || "",
      guardianName: student.guardianName || student.parentName || student.fatherName || "",
      contactNumber: student.contactNumber || student.guardianContactNumber || "",
      photo: personPhoto(student, memberType),
    };
  }

  if (memberType === "staff") {
    const person = await User.findOne({
      _id: memberId,
      organizationId,
      $or: [{ branchId }, { schoolId: branchId }, { branchIds: branchId }],
      role: { $in: ["teacher", "admin"] },
      status: "active",
    }).select("name teacherProfile").lean();
    if (!person) return null;
    return {
      id: person._id,
      name: person.name,
      employeeId: person.teacherProfile?.employeeId || "",
      designation: person.teacherProfile?.designation || "",
      department: person.teacherProfile?.department || "",
      joiningDate: person.teacherProfile?.joiningDate || null,
      contactNumber: person.teacherProfile?.phone || "",
      photo: personPhoto(person, memberType),
    };
  }
  return null;
};

const getBranding = async (organizationId, branchId, academicYearId) => {
  const [settings, branch, academicYear] = await Promise.all([
    SchoolSettings.findOne({ organizationId, branchId, key: "school" }).lean(),
    Branch.findOne({ _id: branchId, organizationId }).select("name logo").lean(),
    AcademicYear.findOne({ _id: academicYearId, organizationId }).select("name").lean(),
  ]);
  const assetPath = (filename) => filename && path.basename(filename) === filename
    ? path.join(schoolLogoDirectory, filename)
    : null;
  const logoPath = assetPath(settings?.logo?.filename);
  return {
    schoolName: settings?.schoolName || "",
    branchName: branch?.name || "",
    academicYear: academicYear?.name || "",
    schoolAddress: settings?.address || "",
    schoolPhone: settings?.phone || "",
    principalName: settings?.principalName || "",
    returnInstructions: "If found, please return this card to the school office.",
    primaryColor: settings?.primaryColor || "#1F4F99",
    accentColor: settings?.accentColor || "#D8A33A",
    logoPath: logoPath && fs.existsSync(logoPath) ? logoPath : null,
    signaturePath: assetPath(settings?.signature?.filename),
    sealPath: assetPath(settings?.seal?.filename),
  };
};

const printableValue = (field, value) => {
  if (value == null || value === "") return "";
  if (["dateOfBirth", "joiningDate", "issueDate", "validUntil"].includes(field)) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-GB", { timeZone: "UTC" });
  }
  if (typeof value === "object") return "";
  return String(value);
};

const createPdfLegacy = async (cards, logoPath = null) => {
  const mm = 72 / 25.4;
  const width = 85.6 * mm;
  const height = 53.98 * mm;
  const document = new PDFDocument({ size: [width, height], margin: 0, autoFirstPage: false });
  const chunks = [];
  document.on("data", (chunk) => chunks.push(chunk));
  const finished = new Promise((resolve, reject) => {
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);
  });
  const labels = {
    admissionNo: "Admission No",
    rollNumber: "Roll No",
    className: "Class",
    section: "Section",
    dateOfBirth: "Date of Birth",
    bloodGroup: "Blood Group",
    guardianName: "Guardian",
    contactNumber: "Contact",
    employeeId: "Employee ID",
    designation: "Designation",
    department: "Department",
    joiningDate: "Joined",
    academicYear: "Academic Year",
    issueDate: "Issued",
    validUntil: "Valid Until",
  };
  const drawPhoto = (card, doc) => {
    const x = 14;
    const y = 44;
    const photoWidth = 48;
    const photoHeight = 62;
    const photoPath = safePhotoPath(card.photo?.source, card.photo?.filename);
    let usedPhoto = false;
    if (photoPath && photoExists(card.photo)) {
      try {
        doc.image(photoPath, x, y, { fit: [photoWidth, photoHeight], align: "center", valign: "center" });
        usedPhoto = true;
      } catch {
        usedPhoto = false;
      }
    }
    if (!usedPhoto) {
      const initialsText = card.fields?.photo?.initials || initials(card.fields?.name || "Student");
      doc.roundedRect(x, y, photoWidth, photoHeight, 5).fill("#E8EEF8");
      doc.fillColor("#243B64").font("Helvetica-Bold").fontSize(18)
        .text(initialsText, x, y + 20, { width: photoWidth, align: "center" });
    }
  };

  for (const card of cards) {
    const fields = card.fields || {};
    const frontFields = card.printLayout?.frontFields || ["photo", "name", "cardNumber"];
    const backFields = card.printLayout?.backFields || ["schoolName", "academicYear", "issueDate", "validUntil"];

    document.addPage({ size: [width, height], margin: 0 });
    document.rect(0, 0, width, 27).fill("#243B64");
    if (logoPath && fs.existsSync(logoPath)) {
      try {
        document.image(logoPath, 8, 5, { fit: [16, 16] });
      } catch {
        logoPath = null;
      }
    }
    document.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(8)
      .text(fields.schoolName || "School", logoPath ? 27 : 12, 9, { width: width - (logoPath ? 37 : 24), align: "center", ellipsis: true });
    if (frontFields.includes("photo")) drawPhoto(card, document);
    const detailX = frontFields.includes("photo") ? 72 : 14;
    let detailY = 38;
    for (const field of frontFields) {
      if (field === "photo" || field === "schoolName") continue;
      const value = printableValue(field, fields[field]);
      if (!value) continue;
      document.fillColor(field === "name" ? "#172A4D" : "#26364F")
        .font(field === "name" ? "Helvetica-Bold" : "Helvetica").fontSize(field === "name" ? 9 : 6.5)
        .text(field === "name" ? value : `${labels[field] || field}: ${value}`, detailX, detailY, {
          width: width - detailX - 10,
          ellipsis: true,
        });
      detailY += field === "name" ? 14 : 11;
    }
    document.fillColor("#243B64").font("Helvetica").fontSize(5)
      .text("OFFICIAL IDENTIFICATION", 12, height - 12, { width: width - 24, align: "center" });

    document.addPage({ size: [width, height], margin: 0 });
    document.rect(0, 0, width, height).fill("#F8FAFD");
    document.rect(0, 0, width, 17).fill("#243B64");
    document.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(7)
      .text("IDENTIFICATION CARD", 12, 5, { width: width - 24, align: "center" });
    let backY = 25;
    for (const field of backFields) {
      if (field === "photo" || field === "name" || field === "schoolName") continue;
      const value = printableValue(field, fields[field]);
      if (!value) continue;
      document.fillColor("#26364F").font("Helvetica").fontSize(6)
        .text(`${labels[field] || field}: ${value}`, 12, backY, { width: width - 68, ellipsis: true });
      backY += 11;
    }
    const qr = await QRCode.toBuffer(card.qrToken, { type: "png", width: 144, margin: 1 });
    document.image(qr, width - 55, height - 55, { width: 43, height: 43 });
    document.fillColor("#26364F").font("Helvetica").fontSize(5)
      .text(fields.cardNumber || card.cardNumber, width - 65, height - 10, { width: 60, align: "center", ellipsis: true });
  }
  document.end();
  return finished;
};

const createPdf = async (cards, branding = {}, sideMode = "duplex") => {
  const mm = 72 / 25.4;
  const width = 85.6 * mm;
  const height = 53.98 * mm;
  const paperWidth = 595.28;
  const paperHeight = 841.89;
  const xGap = 24;
  const yGap = 8;
  const xStart = (paperWidth - (width * 2 + xGap)) / 2;
  const yStart = (paperHeight - (height * 5 + yGap * 4)) / 2;
  const primaryColor = /^#[0-9A-Fa-f]{6}$/.test(branding.primaryColor || "")
    ? branding.primaryColor
    : "#1F4F99";
  const accentColor = /^#[0-9A-Fa-f]{6}$/.test(branding.accentColor || "")
    ? branding.accentColor
    : "#D8A33A";
  const document = new PDFDocument({ size: "A4", margin: 0, autoFirstPage: false });
  const chunks = [];
  document.on("data", (chunk) => chunks.push(chunk));
  const finished = new Promise((resolve, reject) => {
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);
  });
  const labels = {
    admissionNo: "Admission No",
    rollNumber: "Roll No",
    className: "Class",
    section: "Section",
    dateOfBirth: "Date of Birth",
    bloodGroup: "Blood Group",
    guardianName: "Guardian",
    contactNumber: "Contact",
    employeeId: "Employee ID",
    designation: "Designation",
    department: "Department",
    joiningDate: "Joined",
    academicYear: "Academic Year",
    schoolAddress: "Address",
    schoolPhone: "School phone",
    principalName: "Principal",
    issueDate: "Issued",
    validUntil: "Valid until",
  };
  const drawPhoto = (card) => {
    const photoPath = safePhotoPath(card.photo?.source, card.photo?.filename);
    if (photoPath && photoExists(card.photo)) {
      try {
        document.image(photoPath, 12, 44, { fit: [48, 62], align: "center", valign: "center" });
        return;
      } catch {
        // A stored photo may be corrupt; render initials instead.
      }
    }
    const initialsText = card.fields?.photo?.initials || initials(card.fields?.name || "");
    document.roundedRect(12, 44, 48, 62, 5).fill("#E8EEF8");
    document.fillColor(primaryColor).font("Helvetica-Bold").fontSize(18)
      .text(initialsText, 12, 64, { width: 48, align: "center" });
  };
  const drawCard = async (card, x, y, side) => {
    const fields = card.fields || {};
    const sideFields = side === "front"
      ? card.printLayout?.frontFields || ["photo", "name", "cardNumber"]
      : card.printLayout?.backFields || ["schoolName", "branchName", "academicYear", "issueDate", "validUntil"];
    document.save();
    document.translate(x, y);
    document.roundedRect(0, 0, width, height, 6).fill(side === "front" ? "#FFFFFF" : "#F8FAFD");
    document.rect(0, 0, width, side === "front" ? 27 : 18).fill(primaryColor);
    if (side === "front") {
      if (branding.logoPath && fs.existsSync(branding.logoPath)) {
        try {
          document.image(branding.logoPath, 8, 4, { fit: [18, 18] });
        } catch {
          // Use the school name when the configured image cannot be read.
        }
      }
      document.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(8)
        .text(fields.schoolName || "", branding.logoPath ? 29 : 10, 9, {
          width: width - (branding.logoPath ? 38 : 20),
          align: "center",
          ellipsis: true,
        });
      if (sideFields.includes("photo")) drawPhoto(card);
      let detailY = 39;
      const detailX = sideFields.includes("photo") ? 68 : 12;
      for (const field of sideFields) {
        if (["photo", "schoolName", "signature", "seal", "returnInstructions"].includes(field)) continue;
        const value = printableValue(field, fields[field]);
        if (!value) continue;
        document.fillColor(field === "name" ? "#172A4D" : "#26364F")
          .font(field === "name" ? "Helvetica-Bold" : "Helvetica")
          .fontSize(field === "name" ? 9 : 6.5)
          .text(field === "name" ? value : `${labels[field] || field}: ${value}`, detailX, detailY, {
            width: width - detailX - 10,
            ellipsis: true,
          });
        detailY += field === "name" ? 14 : 11;
      }
      document.fillColor(accentColor).font("Helvetica").fontSize(5)
        .text("OFFICIAL IDENTIFICATION", 10, height - 11, { width: width - 20, align: "center" });
      if (sideMode === "front") {
        const base = process.env.PUBLIC_APP_URL || process.env.CLIENT_URL || "http://localhost:5173";
        const qr = await QRCode.toBuffer(
          `${base}/id-cards/scan?token=${encodeURIComponent(card.qrToken)}`,
          { type: "png", width: 144, margin: 1 },
        );
        document.image(qr, width - 48, height - 48, { width: 36, height: 36 });
      }
    } else {
      document.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(7)
        .text(fields.schoolName || "", 10, 5, { width: width - 20, align: "center", ellipsis: true });
      let backY = 25;
      for (const field of sideFields) {
        if (["photo", "name", "schoolName", "signature", "seal"].includes(field)) continue;
        const value = printableValue(field, fields[field]);
        if (!value) continue;
        document.fillColor("#26364F").font("Helvetica").fontSize(6)
          .text(labels[field] ? `${labels[field]}: ${value}` : value, 10, backY, {
            width: width - 68,
            ellipsis: true,
          });
        backY += 10;
      }
      for (const [field, assetPath] of [["signature", branding.signaturePath], ["seal", branding.sealPath]]) {
        if (!sideFields.includes(field) || !fields[field] || !assetPath || !fs.existsSync(assetPath)) continue;
        try {
          document.image(assetPath, field === "seal" ? width - 55 : 10, height - 42, { fit: [38, 28] });
        } catch {
          // Missing or unreadable optional branding images are omitted.
        }
      }
      const base = process.env.PUBLIC_APP_URL || process.env.CLIENT_URL || "http://localhost:5173";
      const qr = await QRCode.toBuffer(
        `${base}/id-cards/scan?token=${encodeURIComponent(card.qrToken)}`,
        { type: "png", width: 144, margin: 1 },
      );
      document.image(qr, width - 52, height - 52, { width: 42, height: 42 });
      document.fillColor("#26364F").font("Helvetica").fontSize(5)
        .text(fields.cardNumber || card.cardNumber, width - 62, height - 9, { width: 56, align: "center", ellipsis: true });
    }
    document.restore();
  };
  const drawCropMarks = (x, y) => {
    const mark = 7;
    document.save().lineWidth(0.5).strokeColor("#4B5563");
    document.moveTo(x - mark, y).lineTo(x - 1, y).moveTo(x, y - mark).lineTo(x, y - 1);
    document.moveTo(x + width + 1, y).lineTo(x + width + mark, y).moveTo(x + width, y - mark).lineTo(x + width, y - 1);
    document.moveTo(x - mark, y + height).lineTo(x - 1, y + height).moveTo(x, y + height + 1).lineTo(x, y + height + mark);
    document.moveTo(x + width + 1, y + height).lineTo(x + width + mark, y + height).moveTo(x + width, y + height + 1).lineTo(x + width, y + height + mark);
    document.stroke().restore();
  };
  const drawSheetSide = async (batch, side) => {
    document.addPage({ size: "A4", margin: 0 });
    for (let index = 0; index < batch.length; index += 1) {
      const x = xStart + (index % 2) * (width + xGap);
      const y = yStart + Math.floor(index / 2) * (height + yGap);
      await drawCard(batch[index], x, y, side);
      drawCropMarks(x, y);
    }
  };

  for (let start = 0; start < cards.length; start += 10) {
    const batch = cards.slice(start, start + 10);
    if (sideMode !== "back") await drawSheetSide(batch, "front");
    if (sideMode !== "front") await drawSheetSide(batch, "back");
  }
  document.end();
  return finished;
};

const normalizeTemplate = (body, existing = {}) => {
  const input = { ...existing, ...body };
  const replacementFeeAmount = Number(input.replacementFeeAmount || 0);
  if (!Number.isFinite(replacementFeeAmount) || replacementFeeAmount < 0 ||
      replacementFeeAmount > 10000000 || (input.memberType !== "student" && replacementFeeAmount > 0)) return null;
  const visibility = input.visibleFields instanceof Map
    ? Object.fromEntries(input.visibleFields)
    : input.visibleFields;
  const visibleFields = {};
  for (const field of fieldNames) {
    visibleFields[field] = visibility?.[field] === undefined
      ? true
      : visibility[field] === true;
  }
  const normalizeSide = (values, defaults) => {
    const side = values === undefined ? defaults : values;
    if (!Array.isArray(side) || side.some((field) => !templateFields.includes(field))) return null;
    return [...new Set(side)];
  };
  const frontFields = normalizeSide(input.frontFields, ["photo", "name", "cardNumber", "className", "rollNumber"]);
  const backFields = normalizeSide(input.backFields, ["schoolName", "branchName", "academicYear", "contactNumber", "bloodGroup", "guardianName", "issueDate", "validUntil"]);
  if (!frontFields || !backFields) return null;
  return {
    name: String(input.name || "").trim(),
    memberType: input.memberType,
    visibleFields,
    frontFields,
    backFields,
    isDefault: input.isDefault === true,
    replacementFeeAmount,
    dimensions: { widthMm: 85.6, heightMm: 53.98 },
  };
};

const serializeTemplate = (template) => {
  const data = template.toObject ? template.toObject() : template;
  if (data.visibleFields instanceof Map) data.visibleFields = Object.fromEntries(data.visibleFields);
  return data;
};

const isFieldVisible = (template, field) => {
  const value = template.visibleFields instanceof Map
    ? template.visibleFields.get(field)
    : template.visibleFields?.[field];
  return value !== false;
};

const createReplacementFee = ({ amount, scope, student, academicYear, cardNumber, reason, issuedAt, session }) => {
  if (!amount) return Promise.resolve(null);
  return Fee.create([{
    ...scope,
    studentId: student._id,
    title: "ID card replacement fee",
    academicYear: academicYear.name,
    amount,
    dueDate: new Date(issuedAt.getTime() + 30 * 24 * 60 * 60 * 1000),
    description: `Replacement card ${cardNumber}: ${reason}`,
  }], { session });
};

exports.getBranding = async (req, res) => {
  const scope = tenant(req);
  const branding = await getBranding(scope.organizationId, scope.branchId, scope.academicYearId);
  return res.json({
    success: true,
    data: {
      schoolName: branding.schoolName,
      branchName: branding.branchName,
      academicYear: branding.academicYear,
      address: branding.schoolAddress,
      phone: branding.schoolPhone,
      principalName: branding.principalName,
      returnInstructions: branding.returnInstructions,
      primaryColor: branding.primaryColor,
      accentColor: branding.accentColor,
      logoUrl: branding.logoPath ? "/school-settings/logo" : "",
    },
  });
};

exports.listTemplates = async (req, res) => {
  const scope = tenant(req);
  let templates = await IDCardTemplate.find(scope).sort({ memberType: 1, name: 1 }).lean();
  const foundTypes = new Set(templates.map((item) => item.memberType));
  const defaults = ["student", "staff"].filter((memberType) => !foundTypes.has(memberType)).map((memberType) => ({
    ...scope,
    name: memberType === "student" ? "Student ID Card" : "Staff ID Card",
    memberType,
    isDefault: true,
  }));
  if (defaults.length) {
    try {
      await IDCardTemplate.insertMany(defaults, { ordered: false });
    } catch (error) {
      if (error.code !== 11000 &&
          !(error.writeErrors?.length && error.writeErrors.every((item) => item.code === 11000))) {
        throw error;
      }
    }
    templates = await IDCardTemplate.find(scope).sort({ memberType: 1, name: 1 }).lean();
  }
  return res.json({ success: true, data: templates.map(serializeTemplate) });
};

exports.listStaff = async (req, res) => {
  const branchId = req.user.branchId || req.user.schoolId;
  const staff = await User.find({
    organizationId: req.user.organizationId,
    status: "active",
    role: { $in: ["admin", "teacher"] },
    $or: [{ branchId }, { schoolId: branchId }, { branchIds: branchId }],
  }).select("name role teacherProfile").sort({ name: 1 }).lean();
  return res.json({
    success: true,
    data: staff.map((person) => ({
      _id: person._id,
      name: person.name,
      role: person.role,
      teacherProfile: person.teacherProfile || {},
    })),
  });
};

exports.createTemplate = async (req, res) => {
  if (req.user.roleName !== "Org Admin") return fail(res, 403, "Only an Org Admin can create ID card templates");
  const scope = tenant(req);
  const template = normalizeTemplate(req.body);
  if (!template || !template.name || template.name.length > 100 ||
      !["student", "staff"].includes(template.memberType)) {
    return fail(res, 400, "Provide a template name, member type, and valid front/back fields");
  }
  const created = await IDCardTemplate.create({ ...scope, ...template });
  await audit(req, "create", "IDCardTemplate", created._id, `Created ${created.name}`, { memberType: created.memberType });
  return res.status(201).json({ success: true, data: serializeTemplate(created) });
};

exports.updateTemplate = async (req, res) => {
  if (req.user.roleName !== "Org Admin") return fail(res, 403, "Only an Org Admin can edit ID card templates");
  const scope = tenant(req);
  const current = await IDCardTemplate.findOne({ _id: req.params.id, ...scope });
  if (!current) return fail(res, 404, "ID card template not found");
  const template = normalizeTemplate(req.body, current.toObject());
  if (!template || !template.name || template.name.length > 100 ||
      !["student", "staff"].includes(template.memberType)) {
    return fail(res, 400, "Provide a template name, member type, and valid front/back fields");
  }
  Object.assign(current, template);
  await current.save();
  await audit(req, "update", "IDCardTemplate", current._id, `Updated ${current.name}`, {
    memberType: current.memberType,
    frontFields: current.frontFields,
    backFields: current.backFields,
  });
  return res.json({ success: true, data: serializeTemplate(current) });
};

exports.generateCards = async (req, res) => {
  const scope = tenant(req);
  const { memberType, memberId, memberIds, templateId } = req.body;
  const format = req.body.format || "json";
  const ids = [...new Set([memberId, ...(Array.isArray(memberIds) ? memberIds : [])].filter(Boolean).map(String))];
  if (!["student", "staff"].includes(memberType) || !ids.length || ids.length > 500) {
    return fail(res, 400, "Provide a student/staff type and between 1 and 500 member IDs");
  }
  if (!["json", "pdf"].includes(format)) return fail(res, 400, "Output format must be json or pdf");
  const template = await IDCardTemplate.findOne({
    _id: templateId,
    ...scope,
    memberType,
  }).lean();
  if (!template) return fail(res, 404, "Matching ID card template not found");

  const branding = await getBranding(scope.organizationId, scope.branchId, scope.academicYearId);
  const created = [];
  const missingPhotos = [];
  const skipped = [];
  for (const id of ids) {
    const person = await getPerson({ memberType, memberId: id, ...scope });
    if (!person) {
      skipped.push({ memberId: id, reason: "Member not found in the active branch" });
      continue;
    }
    if (!person.photo) missingPhotos.push({ memberType, memberId: id, name: person.name });
    const activeRecord = await IDCardRecord.findOne({
      ...scope,
      memberType,
      memberId: person.id,
      status: "active",
    }).select("_id cardNumber").lean();
    if (activeRecord) {
      skipped.push({ memberId: id, reason: "An active card already exists", cardNumber: activeRecord.cardNumber });
      continue;
    }
    const cardNumber = `ID-${new Date().getFullYear()}-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    const issuedAt = new Date();
    const validUntil = req.body.validUntil || req.academicYear.endDate;
    const allFields = {
      ...person,
      photo: person.photo || { placeholder: "initials", initials: initials(person.name) },
      ...branding,
      cardNumber,
      issueDate: issuedAt,
      validUntil,
      signature: Boolean(branding.signaturePath && fs.existsSync(branding.signaturePath)),
      seal: Boolean(branding.sealPath && fs.existsSync(branding.sealPath)),
    };
    const fields = Object.fromEntries(
      fieldNames
        .filter((field) => isFieldVisible(template, field))
        .map((field) => [field, allFields[field] ?? ""]),
    );
    const record = await IDCardRecord.create({
      ...scope,
      templateId: template._id,
      memberType,
      memberId: person.id,
      cardNumber,
      issuedAt,
      validUntil,
      qrToken: crypto.randomBytes(32).toString("base64url"),
      fields,
      photo: person.photo,
    });
    const data = record.toObject();
    data.qrToken = record.qrToken;
    created.push({
      ...data,
      printLayout: {
        widthMm: 85.6,
        heightMm: 53.98,
        frontFields: template.frontFields.filter((field) => fields[field] !== undefined),
        backFields: template.backFields.filter((field) => fields[field] !== undefined),
      },
    });
  }
  if (format === "pdf") {
    const pdf = await createPdf(created, branding, req.body.sideMode || "duplex");
    if (created.length) {
      await audit(req, "issue", "IDCardRecord", null, `Generated ${created.length} ID cards`, {
        memberType,
        ids: created.map((item) => String(item._id)),
        missingPhotos: missingPhotos.length,
      });
    }
    res.set("Content-Type", "application/pdf");
    res.set("Content-Disposition", 'attachment; filename="id-cards.pdf"');
    res.set("X-ID-Cards-Generated", String(created.length));
    res.set("X-ID-Cards-Missing-Photos", String(missingPhotos.length));
    res.set("X-ID-Cards-Skipped", String(skipped.length));
    return res.send(pdf);
  }
  if (created.length) {
    await audit(req, "issue", "IDCardRecord", null, `Generated ${created.length} ID cards`, {
      memberType,
      ids: created.map((item) => String(item._id)),
      missingPhotos: missingPhotos.length,
    });
  }
  return res.status(201).json({
    success: true,
    data: created.map((record) => {
      const safeRecord = { ...record };
      delete safeRecord.qrToken;
      return safeRecord;
    }),
    missingPhotos,
    skipped,
    rendering: {
      format: "json",
      pdfAvailable: true,
      qrAvailable: true,
      message: "Request format=pdf to download a duplex CR80 PDF; cards without photos use initials placeholders.",
    },
  });
};

exports.listRecords = async (req, res) => {
  const scope = tenant(req);
  const query = { ...scope };
  if (req.query.status && ["active", "lost", "replaced"].includes(req.query.status)) query.status = req.query.status;
  if (req.query.memberType && ["student", "staff"].includes(req.query.memberType)) query.memberType = req.query.memberType;
  const records = await IDCardRecord.find(query).sort({ issuedAt: -1 }).lean();
  return res.json({ success: true, data: records });
};

exports.getRecord = async (req, res) => {
  const record = await IDCardRecord.findOne({ _id: req.params.id, ...tenant(req) }).lean();
  if (!record) return fail(res, 404, "ID card record not found");
  return res.json({ success: true, data: record });
};

exports.verifyCard = async (req, res) => {
  const token = String(req.params.token || "");
  if (token.length < 20 || token.length > 200) return fail(res, 404, "ID card not found");
  const record = await IDCardRecord.findOne({
    ...tenant(req),
    qrToken: token,
    status: "active",
  }).select("cardNumber memberType fields issuedAt validUntil").lean();
  if (!record) return fail(res, 404, "Active ID card not found in this branch");
  await audit(req, "review", "IDCardRecord", record._id, `Verified ID card ${record.cardNumber}`, {
    cardNumber: record.cardNumber,
  });
  return res.json({
    success: true,
    data: {
      cardNumber: record.cardNumber,
      memberType: record.memberType,
      name: record.fields?.name || "",
      className: record.fields?.className || "",
      section: record.fields?.section || "",
      admissionNo: record.fields?.admissionNo || "",
      designation: record.fields?.designation || "",
      status: "active",
      issuedAt: record.issuedAt,
      validUntil: record.validUntil,
    },
  });
};

exports.downloadPdf = async (req, res) => {
  const scope = tenant(req);
  const record = await IDCardRecord.findOne({ _id: req.params.id, ...scope }).select("+qrToken").lean();
  if (!record) return fail(res, 404, "ID card record not found");
  const template = await IDCardTemplate.findOne({ _id: record.templateId, ...scope }).lean();
  if (!template) return fail(res, 404, "ID card template not found");
  const branding = await getBranding(scope.organizationId, scope.branchId, scope.academicYearId);
  const card = {
    ...record,
    printLayout: {
      widthMm: 85.6,
      heightMm: 53.98,
      frontFields: template.frontFields.filter((field) => record.fields?.[field] !== undefined),
      backFields: template.backFields.filter((field) => record.fields?.[field] !== undefined),
    },
  };
  const pdf = await createPdf([card], branding);
  await audit(req, "download", "IDCardRecord", record._id, `Downloaded ID card ${record.cardNumber}`, {
    cardNumber: record.cardNumber,
  });
  res.set("Content-Type", "application/pdf");
  res.set("Content-Disposition", `attachment; filename="${record.cardNumber}.pdf"`);
  return res.send(pdf);
};

exports.updateStatus = async (req, res) => {
  const status = req.body.status;
  if (!["active", "lost"].includes(status)) return fail(res, 400, "Card status must be active or lost");
  const record = await IDCardRecord.findOneAndUpdate(
    { _id: req.params.id, ...tenant(req), status: { $ne: "replaced" } },
    { $set: { status } },
    { new: true, runValidators: true },
  );
  if (!record) return fail(res, 404, "ID card record not found");
  await audit(req, "update", "IDCardRecord", record._id, `Changed ID card status to ${status}`, { status });
  return res.json({ success: true, data: record });
};

exports.reissueCard = async (req, res) => {
  const reason = String(req.body.reason || "").trim();
  if (!reason || reason.length > 500) return fail(res, 400, "A reissue reason of 1 to 500 characters is required");
  const scope = tenant(req);
  const session = await mongoose.startSession();
  let oldRecord;
  let newRecord;
  try {
    await session.withTransaction(async () => {
      oldRecord = await IDCardRecord.findOne({
        _id: req.params.id,
        ...scope,
        status: { $in: ["active", "lost"] },
      }).session(session);
      if (!oldRecord) throw Object.assign(new Error("Active or lost ID card record not found"), { status: 404 });
      const template = await IDCardTemplate.findOne({ _id: oldRecord.templateId, ...scope }).session(session).lean();
      if (!template) throw Object.assign(new Error("ID card template not found"), { status: 404 });
      const replacementFeeAmount = Number(template.replacementFeeAmount || 0);
      let student = null;
      let academicYear = null;
      if (replacementFeeAmount > 0) {
        if (oldRecord.memberType !== "student") {
          throw Object.assign(new Error("Replacement fees are only supported for student cards"), { status: 400 });
        }
        [student, academicYear] = await Promise.all([
          Student.findOne({
            _id: oldRecord.memberId,
            organizationId: scope.organizationId,
            branchId: scope.branchId,
            status: "active",
          }).session(session).select("_id").lean(),
          AcademicYear.findOne({ _id: scope.academicYearId, organizationId: scope.organizationId })
            .session(session).select("name").lean(),
        ]);
        if (!student || !academicYear) {
          throw Object.assign(new Error("Unable to create the replacement fee for this student"), { status: 404 });
        }
      }
      const issuedAt = new Date();
      const validUntil = req.body.validUntil || oldRecord.validUntil;
      const cardNumber = `ID-${issuedAt.getFullYear()}-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
      const fields = { ...oldRecord.fields };
      if (Object.prototype.hasOwnProperty.call(fields, "cardNumber")) fields.cardNumber = cardNumber;
      if (Object.prototype.hasOwnProperty.call(fields, "issueDate")) fields.issueDate = issuedAt;
      if (Object.prototype.hasOwnProperty.call(fields, "validUntil")) fields.validUntil = validUntil;
      oldRecord.status = "replaced";
      await oldRecord.save({ session });
      newRecord = new IDCardRecord({
        ...scope,
        templateId: oldRecord.templateId,
        memberType: oldRecord.memberType,
        memberId: oldRecord.memberId,
        cardNumber,
        issuedAt,
        validUntil,
        qrToken: crypto.randomBytes(32).toString("base64url"),
        fields,
        photo: oldRecord.photo,
        reissueReason: reason,
        replacedRecordId: oldRecord._id,
      });
      await newRecord.save({ session });
      if (replacementFeeAmount > 0) {
        await createReplacementFee({
          amount: replacementFeeAmount,
          scope,
          student,
          academicYear,
          cardNumber,
          reason,
          issuedAt,
          session,
        });
      }
    });
  } finally {
    await session.endSession();
  }
  const data = newRecord.toObject();
  await audit(req, "issue", "IDCardRecord", newRecord._id, `Reissued ID card ${newRecord.cardNumber}`, {
    replacedRecordId: String(oldRecord._id),
    reason,
  });
  return res.status(201).json({ success: true, data });
};

exports.reportMissingPhotos = async (req, res) => {
  const scope = tenant(req);
  const [students, staff, activeRecords] = await Promise.all([
    Student.find({ organizationId: scope.organizationId, branchId: scope.branchId, status: "active" })
      .select("_id userId photo").lean(),
    User.find({
      organizationId: scope.organizationId,
      $or: [{ branchId: scope.branchId }, { branchIds: scope.branchId }],
      role: { $in: ["teacher", "admin"] },
      status: "active",
    }).select("_id name teacherProfile").lean(),
    IDCardRecord.find({ ...scope, status: "active" }).select("memberType memberId photo").lean(),
  ]);
  const cardPhotos = new Map(
    activeRecords.filter((record) => photoExists(record.photo))
      .map((record) => [`${record.memberType}:${record.memberId}`, record.photo]),
  );
  const studentUserIds = students.map((student) => student.userId);
  const studentUsers = await User.find({ _id: { $in: studentUserIds }, organizationId: scope.organizationId })
    .select("name").lean();
  const userNames = new Map(studentUsers.map((user) => [String(user._id), user.name]));
  const missing = [
    ...students
      .filter((student) => !photoExists(student.photo) && !cardPhotos.has(`student:${student._id}`))
      .map((student) => ({
        memberType: "student",
        memberId: student._id,
        name: userNames.get(String(student.userId)) || "Student",
        initials: initials(userNames.get(String(student.userId)) || "Student"),
      })),
    ...staff
      .filter((person) => !photoExists(person.teacherProfile?.photo) && !cardPhotos.has(`staff:${person._id}`))
      .map((person) => ({
        memberType: "staff",
        memberId: person._id,
        name: person.name,
        initials: initials(person.name),
      })),
  ];
  return res.json({ success: true, count: missing.length, data: missing });
};

const initials = (name = "") =>
  String(name).trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("");

exports.uploadPhoto = async (req, res) => {
  if (!req.file) return fail(res, 400, "A photo file is required");
  const photoPath = req.file.path;
  try {
    const bytes = await fs.promises.readFile(photoPath);
    const validContent = req.file.mimetype === "image/jpeg"
      ? bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      : req.file.mimetype === "image/png"
        ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : req.file.mimetype === "image/webp" &&
          bytes.length >= 12 &&
          bytes.toString("ascii", 0, 4) === "RIFF" &&
          bytes.toString("ascii", 8, 12) === "WEBP";
    if (!validContent) {
      await fs.promises.unlink(photoPath);
      return fail(res, 400, "Photo content does not match the declared image type");
    }
    const record = await IDCardRecord.findOne({ _id: req.params.id, ...tenant(req), status: { $ne: "replaced" } });
    if (!record) {
      await fs.promises.unlink(photoPath);
      return fail(res, 404, "ID card record not found");
    }
    const previousPath = record.photo?.source === "id_cards"
      ? safePhotoPath("id_cards", record.photo.filename)
      : null;
    record.photo = {
      source: "id_cards",
      originalName: path.basename(req.file.originalname.replace(/\\/g, "/")).slice(0, 255),
      filename: path.basename(req.file.filename),
      mimeType: req.file.mimetype,
      size: req.file.size,
    };
    await record.save();
    if (previousPath && previousPath !== photoPath) await fs.promises.unlink(previousPath).catch(() => {});
    await audit(req, "update", "IDCardRecord", record._id, "Uploaded ID card photo", {
      filename: record.photo.filename,
    });
    return res.json({ success: true, data: { recordId: record._id, photoUrl: `/id-cards/records/${record._id}/photo` } });
  } catch (error) {
    await fs.promises.unlink(photoPath).catch(() => {});
    return fail(res, 500, "Unable to save ID card photo");
  }
};

exports.getPhoto = async (req, res) => {
  const record = await IDCardRecord.findOne({ _id: req.params.id, ...tenant(req) }).select("photo").lean();
  const filename = record?.photo?.filename;
  const photoPath = safePhotoPath(record?.photo?.source, filename);
  if (!photoPath || !photoExists(record.photo)) return fail(res, 404, "ID card photo not found");
  res.type(record.photo.mimeType);
  res.set("Cache-Control", "private, no-store");
  return fs.createReadStream(photoPath).pipe(res);
};

exports.listMyRecords = async (req, res) => {
  const scope = tenant(req);
  const studentIds = await getPortalStudentIds(req, scope);
  if (studentIds === null) return fail(res, 403, "This endpoint is for student and parent accounts");
  if (!studentIds.length) return res.json({ success: true, data: [] });
  const records = await IDCardRecord.find({
    ...scope,
    memberType: "student",
    memberId: { $in: studentIds },
    status: { $in: ["active", "lost"] },
  }).sort({ issuedAt: -1 }).lean();
  return res.json({
    success: true,
    data: records.map((record) => ({
      _id: record._id,
      cardNumber: record.cardNumber,
      status: record.status,
      issuedAt: record.issuedAt,
      validUntil: record.validUntil,
      fields: {
        name: record.fields?.name || "",
        className: record.fields?.className || "",
        section: record.fields?.section || "",
        admissionNo: record.fields?.admissionNo || "",
        academicYear: record.fields?.academicYear || "",
      },
    })),
  });
};

exports.downloadMyPdf = async (req, res) => {
  const scope = tenant(req);
  const studentIds = await getPortalStudentIds(req, scope);
  if (studentIds === null) return fail(res, 403, "This endpoint is for student and parent accounts");
  const record = await IDCardRecord.findOne({
    _id: req.params.id,
    ...scope,
    memberType: "student",
    memberId: { $in: studentIds },
    status: { $in: ["active", "lost"] },
  }).select("+qrToken").lean();
  if (!record) return fail(res, 404, "ID card record not found");
  const template = await IDCardTemplate.findOne({ _id: record.templateId, ...scope }).lean();
  if (!template) return fail(res, 404, "ID card template not found");
  const branding = await getBranding(scope.organizationId, scope.branchId, scope.academicYearId);
  const card = {
    ...record,
    printLayout: {
      widthMm: 85.6,
      heightMm: 53.98,
      frontFields: template.frontFields.filter((field) => record.fields?.[field] !== undefined),
      backFields: template.backFields.filter((field) => record.fields?.[field] !== undefined),
    },
  };
  const pdf = await createPdf([card], branding);
  await audit(req, "download", "IDCardRecord", record._id, `Downloaded ID card ${record.cardNumber}`, {
    cardNumber: record.cardNumber,
  });
  res.set("Content-Type", "application/pdf");
  res.set("Content-Disposition", `attachment; filename="${record.cardNumber}.pdf"`);
  return res.send(pdf);
};

exports.privatePhotoDirectory = privatePhotoDirectory;
exports.createPdf = createPdf;
exports.createPdfLegacy = createPdfLegacy;
exports.createReplacementFee = createReplacementFee;
exports.normalizeTemplate = normalizeTemplate;
