const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { pipeline } = require("node:stream/promises");
const mongoose = require("mongoose");
const DataOperationJob = require("../models/DataOperationJob");
const BackupSettings = require("../models/BackupSettings");
const Subscription = require("../models/Subscription");
const Plan = require("../models/Plan");
const { writeAuditEntry } = require("./auditService");
const { createZip, readZip } = require("../utils/zipArchive");
require("../models/CertificateRequest");
require("../models/CertificateTemplate");
require("../models/CertificateNumberSeries");
require("../models/IDCardRecord");
require("../models/IDCardTemplate");
require("../models/EmployeeSalary");
require("../models/PayrollAdvance");
require("../models/PayrollRun");
require("../models/PayrollSettings");
require("../models/PayrollStatutorySettings");
require("../models/SalaryComponent");
require("../models/LibraryBook");
require("../models/LibraryCopy");
require("../models/LibrarySettings");
require("../models/LibraryLoan");
require("../models/LibraryReservation");
require("../models/LibraryFine");
require("../models/LibraryTransaction");
require("../models/LibraryStocktake");
require("../models/LibraryAccessionCounter");
require("../models/TransportVehicle");
require("../models/TransportStaffProfile");
require("../models/TransportStop");
require("../models/TransportRoute");
require("../models/TransportFeePlan");
require("../models/TransportAssignment");
require("../models/TransportAssignmentGuard");
require("../models/TransportTrip");
require("../models/TransportChangeRequest");
require("../models/TransportSettings");
require("../models/TransportMaintenance");
require("../models/TransportFuelEntry");
require("../models/TransportIncident");

const STORAGE_ROOT = path.resolve(
  process.env.PRIVATE_STORAGE_DIR || path.join(__dirname, "..", "private-storage"),
);
const MAX_EXPORT_ROWS = 100000;
const MAX_EXPORT_BYTES = 50 * 1024 * 1024;
const MAX_BACKUP_ROWS = 250000;
const MAX_BACKUP_ARCHIVE_BYTES = 500 * 1024 * 1024;
const EXPORTS = {
  students: [{ model: "Student", name: "students" }],
  parents: [{ model: "User", name: "parents", filter: { role: "parent" } }],
  teachers: [{ model: "User", name: "teachers", filter: { role: "teacher" } }],
  classes: [{ model: "Class", name: "classes" }],
  attendance: [{ model: "Attendance", name: "attendance" }],
  fees: [{ model: "Fee", name: "fees" }, { model: "FeeConcession", name: "concessions" }],
  exam_results: [{ model: "ExamResult", name: "exam_results" }, { model: "Mark", name: "marks" }],
  assignments: [{ model: "PortalAssignment", name: "classwork" }, { model: "AssignmentSubmission", name: "submissions" }],
  users: [{ model: "User", name: "users" }],
  admissions_enquiries: [{ model: "Enquiry", name: "enquiries" }],
  admissions_applications: [{ model: "AdmissionApplication", name: "applications" }],
  admissions_followups: [{ model: "AdmissionFollowUp", name: "follow_ups" }],
  certificates: [
    { model: "CertificateRequest", name: "certificate_requests" },
    { model: "CertificateTemplate", name: "certificate_templates" },
    { model: "CertificateNumberSeries", name: "certificate_number_series" },
  ],
  id_cards: [
    { model: "IDCardRecord", name: "id_card_records" },
    { model: "IDCardTemplate", name: "id_card_templates" },
  ],
  staff_hr: [
    { model: "Staff", name: "staff" },
    { model: "StaffAttendance", name: "staff_attendance" },
    { model: "StaffAttendanceMonthLock", name: "staff_attendance_month_locks" },
    { model: "StaffAttendanceSettings", name: "staff_attendance_settings" },
    { model: "LeaveType", name: "leave_types" },
    { model: "LeaveBalance", name: "leave_balances" },
    { model: "LeaveRequest", name: "leave_requests" },
    { model: "LeaveAttachment", name: "leave_attachments" },
    { model: "LeaveSettings", name: "leave_settings" },
  ],
  payroll: [
    { model: "EmployeeSalary", name: "employee_salaries" },
    { model: "PayrollAdvance", name: "payroll_advances" },
    { model: "PayrollRun", name: "payroll_runs" },
    { model: "PayrollSettings", name: "payroll_settings" },
    { model: "PayrollStatutorySettings", name: "payroll_statutory_settings" },
    { model: "SalaryComponent", name: "salary_components" },
  ],
  library: [
    { model: "LibraryBook", name: "books" },
    { model: "LibraryCopy", name: "copies" },
    { model: "LibrarySettings", name: "settings" },
    { model: "LibraryLoan", name: "loans" },
    { model: "LibraryReservation", name: "reservations" },
    { model: "LibraryFine", name: "fines" },
    { model: "LibraryTransaction", name: "transactions" },
    { model: "LibraryStocktake", name: "stocktakes" },
    { model: "LibraryAccessionCounter", name: "accession_counters" },
  ],
  transport: [
    { model: "TransportVehicle", name: "vehicles" },
    { model: "TransportStaffProfile", name: "staff_profiles" },
    { model: "TransportStop", name: "stops" },
    { model: "TransportRoute", name: "routes" },
    { model: "TransportFeePlan", name: "fee_plans" },
    { model: "TransportAssignment", name: "assignments" },
    { model: "TransportTrip", name: "trips" },
    { model: "TransportChangeRequest", name: "change_requests" },
    { model: "TransportSettings", name: "settings" },
    { model: "TransportMaintenance", name: "maintenance" },
    { model: "TransportFuelEntry", name: "fuel_entries" },
    { model: "TransportIncident", name: "incidents" },
  ],
};
const BACKUP_MODELS = [
  "AcademicYear", "AdmissionApplication", "AdmissionFollowUp", "AdmissionParent",
  "AdmissionSeatCapacity", "AdmissionsSettings", "Announcement", "AssignmentSubmission", "Attendance",
  "AttendanceSettings", "AuditEntry", "AuditSettings", "BackupSettings",
  "Branch", "CalendarEvent", "Class", "ClassSubject",
  "CommunicationAlertSetting", "CommunicationProviderSettings", "CommunicationSettings",
  "CommunicationTemplate", "DeliveryLog", "Exam", "ExamResult", "ExamSchedule",
  "ExamType", "Fee", "FeeConcession", "GradingScheme", "Mark", "Notification",
  "CertificateNumberSeries", "CertificateRequest", "CertificateTemplate",
  "IDCardRecord", "IDCardTemplate",
  "ParentPreference", "ParentStudentLink", "PeriodTemplate", "PlanChangeRequest",
  "PromotionHistory", "PromotionRun", "Role", "SchoolSettings", "Student",
  "StudentEnrollment", "Subject", "Substitution", "SupportTicket",
  "PortalAssignment", "Subscription", "TeacherAssignment", "TimetableEntry",
  "Staff", "StaffAttendance", "StaffAttendanceMonthLock", "StaffAttendanceSettings",
  "LeaveAttachment",
  "LeaveType", "LeaveBalance", "LeaveRequest", "LeaveSettings",
  "EmployeeSalary", "PayrollAdvance", "PayrollRun", "PayrollSettings",
  "PayrollStatutorySettings", "SalaryComponent",
  "LibraryBook", "LibraryCopy", "LibrarySettings", "LibraryLoan",
  "LibraryReservation", "LibraryFine", "LibraryTransaction",
  "LibraryStocktake", "LibraryAccessionCounter",
  "TransportVehicle", "TransportStaffProfile", "TransportStop", "TransportRoute",
  "TransportFeePlan", "TransportAssignment", "TransportAssignmentGuard",
  "TransportTrip", "TransportChangeRequest", "TransportSettings",
  "TransportMaintenance", "TransportFuelEntry", "TransportIncident",
  "User", "UserNotification", "Enquiry",
];
const PRIVATE_COLLECTIONS = new Set(["dataoperationjobs"]);

const ensureStorage = async () => fsp.mkdir(STORAGE_ROOT, { recursive: true, mode: 0o700 });
const getPrivatePath = (filename) => {
  const resolved = path.resolve(STORAGE_ROOT, filename);
  const relative = path.relative(STORAGE_ROOT, resolved);
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error("Invalid private file path");
  }
  return resolved;
};
const checksumFile = async (filePath) => {
  const hash = crypto.createHash("sha256");
  await pipeline(fs.createReadStream(filePath), hash);
  return hash.digest("hex");
};
const jsonSafe = (doc) => JSON.parse(JSON.stringify(doc));

const filterFor = (Model, job) => {
  const filter = { organizationId: job.organizationId };
  const paths = Model.schema.paths;
  const branchAdmin = job.filters?.branchId;
  if (paths.branchId) {
    if (branchAdmin) filter.branchId = branchAdmin;
    else if (job.filters?.branchIds?.length) filter.branchId = { $in: job.filters.branchIds };
  }
  if (job.filters?.academicYearId && paths.academicYearId) {
    filter.academicYearId = job.filters.academicYearId;
  }
  if (job.filters?.classId) {
    if (paths.classId) filter.classId = job.filters.classId;
    else if (Model.modelName === "Class") filter._id = job.filters.classId;
  }
  return filter;
};

const exportRecords = async (job) => {
  const records = [];
  let scopedClassIds = null;
  let scopedStudentIds = null;
  if (["students", "parents", "fees"].includes(job.dataset) &&
      (job.filters?.academicYearId || job.filters?.classId)) {
    const Enrollment = mongoose.model("StudentEnrollment");
    const enrollmentFilter = { organizationId: job.organizationId };
    if (job.filters.branchId) enrollmentFilter.branchId = job.filters.branchId;
    if (job.filters.academicYearId) enrollmentFilter.academicYearId = job.filters.academicYearId;
    if (job.filters.classId) enrollmentFilter.classId = job.filters.classId;
    const enrollments = await Enrollment.find(enrollmentFilter).select("studentId").lean();
    scopedStudentIds = [...new Set(enrollments.map(({ studentId }) => String(studentId)))];
  }
  if (job.dataset === "classes" && job.filters?.academicYearId) {
    const Enrollment = mongoose.model("StudentEnrollment");
    const enrollments = await Enrollment.find({
      organizationId: job.organizationId,
      ...(job.filters.branchId ? { branchId: job.filters.branchId } : {}),
      academicYearId: job.filters.academicYearId,
      ...(job.filters.classId ? { classId: job.filters.classId } : {}),
    }).select("classId").lean();
    scopedClassIds = [...new Set(enrollments.map(({ classId }) => String(classId)))];
  }
  let scopedParentIds = null;
  if (job.dataset === "parents" && scopedStudentIds) {
    const ParentStudentLink = mongoose.model("ParentStudentLink");
    const links = await ParentStudentLink.find({
      organizationId: job.organizationId,
      ...(job.filters.branchId ? { branchId: job.filters.branchId } : {}),
      studentId: { $in: scopedStudentIds },
    }).select("parentUserId").lean();
    scopedParentIds = [...new Set(links.map(({ parentUserId }) => String(parentUserId)))];
  }
  let scopedTeacherIds = null;
  if (job.dataset === "teachers" && (job.filters.classId || job.filters.academicYearId)) {
    const assignments = await mongoose.model("TeacherAssignment").find({
      organizationId: job.organizationId,
      ...(job.filters.branchId ? { branchId: job.filters.branchId } : {}),
      ...(job.filters.classId ? { classId: job.filters.classId } : {}),
      ...(job.filters.academicYearId ? { academicYearId: job.filters.academicYearId } : {}),
    }).select("teacherId").lean();
    scopedTeacherIds = [...new Set(assignments.map(({ teacherId }) => String(teacherId)))];
  }
  let scopedAssignmentIds = null;
  if (job.dataset === "assignments" && (job.filters.classId || job.filters.academicYearId)) {
    const assignments = await mongoose.model("PortalAssignment").find({
      organizationId: job.organizationId,
      ...(job.filters.branchId ? { branchId: job.filters.branchId } : {}),
      ...(job.filters.classId ? { classId: job.filters.classId } : {}),
      ...(job.filters.academicYearId ? { academicYearId: job.filters.academicYearId } : {}),
    }).select("_id").lean();
    scopedAssignmentIds = assignments.map(({ _id }) => String(_id));
  }
  for (const definition of EXPORTS[job.dataset]) {
    const Model = mongoose.model(definition.model);
    const filter = { ...filterFor(Model, job), ...(definition.filter || {}) };
    if (job.dataset === "classes" && scopedClassIds) {
      filter._id = { $in: scopedClassIds };
    }
    if (job.dataset === "students" && scopedStudentIds) filter._id = { $in: scopedStudentIds };
    if (job.dataset === "fees" && scopedStudentIds && Model.schema.path("studentId")) {
      filter.studentId = { $in: scopedStudentIds };
    }
    if (job.dataset === "parents" && Model.modelName === "User" && scopedParentIds) {
      filter._id = { $in: scopedParentIds };
    }
    if (job.dataset === "teachers" && Model.modelName === "User" && scopedTeacherIds) {
      filter._id = { $in: scopedTeacherIds };
    }
    if (job.dataset === "assignments" && Model.modelName === "AssignmentSubmission" && scopedAssignmentIds) {
      filter.assignmentId = { $in: scopedAssignmentIds };
    }
    if (job.dataset === "assignments" && Model.modelName === "PortalAssignment" && scopedAssignmentIds) {
      filter._id = { $in: scopedAssignmentIds };
    }
    const schema = Model.schema;
    const excluded = Object.keys(schema.paths).filter((key) =>
      /password|token|secret|credential|api.?key|reset/i.test(key),
    );
    const docs = await Model.find(filter).select(excluded.length ? `-${excluded.join(" -")}` : "")
      .limit(MAX_EXPORT_ROWS + 1).lean();
    if (docs.length > MAX_EXPORT_ROWS) {
      const error = new Error(`Export exceeds the ${MAX_EXPORT_ROWS.toLocaleString()} row limit`);
      error.status = 413;
      throw error;
    }
    records.push(...docs.map((doc) => ({ dataset: definition.name, ...jsonSafe(doc) })));
  }
  if (records.length > MAX_EXPORT_ROWS) {
    const error = new Error(`Export exceeds the ${MAX_EXPORT_ROWS.toLocaleString()} row limit`);
    error.status = 413;
    throw error;
  }
  return records;
};

const csvFor = (rows) => {
  const fields = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const value = (item) => {
    let text = item == null ? "" : typeof item === "object" ? JSON.stringify(item) : String(item);
    if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return [fields.map(value).join(","), ...rows.map((row) => fields.map((field) => value(row[field])).join(","))].join("\r\n");
};

const xmlEscape = (value) => String(value)
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&apos;");
const excelColumn = (number) => {
  let value = number + 1;
  let name = "";
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
};
const xlsxFor = (rows) => {
  const fields = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const table = [fields, ...rows.map((row) => fields.map((field) => row[field]))];
  const sheetRows = table.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => {
      const ref = `${excelColumn(columnIndex)}${rowIndex + 1}`;
      if (typeof value === "number" && Number.isFinite(value)) {
        return `<c r="${ref}"><v>${value}</v></c>`;
      }
      if (typeof value === "boolean") {
        return `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
      }
      const text = value == null
        ? ""
        : typeof value === "object"
          ? JSON.stringify(value)
          : String(value);
      return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`;
    }).join("");
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join("");
  const workbookName = "School Export";
  return createZip([
    {
      name: "[Content_Types].xml",
      content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    },
    {
      name: "_rels/.rels",
      content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    },
    {
      name: "xl/workbook.xml",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${workbookName}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    },
    {
      name: "xl/worksheets/sheet1.xml",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`,
    },
  ]);
};

const writeExport = async (job) => {
  const rows = await exportRecords(job);
  const fileName = `${job.dataset}-${job._id}.${job.format}`;
  const filePath = getPrivatePath(fileName);
  if (job.format === "xlsx") {
    const workbook = xlsxFor(rows);
    if (workbook.length > MAX_EXPORT_BYTES) {
      const error = new Error("Export file exceeds the 50 MB limit");
      error.status = 413;
      throw error;
    }
    await fsp.writeFile(filePath, workbook, { mode: 0o600 });
  } else {
    await fsp.writeFile(filePath, csvFor(rows), { encoding: "utf8", mode: 0o600 });
  }
  const stats = await fsp.stat(filePath);
  if (stats.size > MAX_EXPORT_BYTES) {
    await fsp.unlink(filePath);
    const error = new Error("Export file exceeds the 50 MB limit");
    error.status = 413;
    throw error;
  }
  return {
    fileName,
    filePath,
    fileSize: stats.size,
    checksum: await checksumFile(filePath),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  };
};

const readTenantCollections = async (job) => {
  const collections = {};
  const counts = {};
  let total = 0;
  for (const name of BACKUP_MODELS) {
    if (!mongoose.models[name]) continue;
    const Model = mongoose.model(name);
    if (!Model.schema.path("organizationId")) continue;
    if (job.branchId && !Model.schema.path("branchId") && name !== "Branch") continue;
    const collectionName = Model.collection.name;
    if (PRIVATE_COLLECTIONS.has(collectionName.toLowerCase())) continue;
    const query = { organizationId: job.organizationId };
    if (job.branchId && Model.schema.path("branchId")) query.branchId = job.branchId;
    if (job.branchId && name === "Branch") query._id = job.branchId;
    const docs = await Model.collection.find(query).limit(MAX_BACKUP_ROWS - total + 1).toArray();
    total += docs.length;
    if (total > MAX_BACKUP_ROWS) {
      const error = new Error(`Backup exceeds the ${MAX_BACKUP_ROWS.toLocaleString()} record limit`);
      error.status = 413;
      throw error;
    }
    collections[collectionName] = docs.map(jsonSafe);
    counts[collectionName] = docs.length;
  }
  return { collections, counts, total };
};

const createBackupArchive = async (job) => {
  await ensureStorage();
  const { collections, counts, total } = await readTenantCollections(job);
  const organization = await mongoose.model("Organization").findById(job.organizationId).select("name").lean();
  const manifest = {
    formatVersion: 1,
    organizationId: String(job.organizationId),
    organizationName: organization?.name || "",
    branchId: job.branchId ? String(job.branchId) : null,
    createdAt: new Date().toISOString(),
    counts,
    totalRecords: total,
  };
  const fileName = `backup-${job.organizationId}-${job._id}.zip`;
  const filePath = getPrivatePath(fileName);
  const entries = [{
    name: "manifest.json",
    content: JSON.stringify(manifest),
  }, ...Object.entries(collections).map(([collection, rows]) => ({
    name: `data/${collection}.json`,
    content: JSON.stringify(rows),
  }))];
  const archive = createZip(entries);
  if (archive.length > MAX_BACKUP_ARCHIVE_BYTES) {
    const error = new Error("Backup exceeds the maximum archive size");
    error.status = 413;
    throw error;
  }
  await fsp.writeFile(filePath, archive, { mode: 0o600 });
  const stats = await fsp.stat(filePath);
  return {
    fileName,
    filePath,
    fileSize: stats.size,
    checksum: await checksumFile(filePath),
    manifest,
  };
};

const readBackupArchive = async (filePath) => {
  const stats = await fsp.stat(filePath);
  if (stats.size > MAX_BACKUP_ARCHIVE_BYTES) {
    const error = new Error("Backup exceeds the maximum restore size");
    error.status = 413;
    throw error;
  }
  let content;
  try {
    content = readZip(await fsp.readFile(filePath), {
      maxEntryBytes: MAX_BACKUP_ARCHIVE_BYTES,
      maxTotalBytes: MAX_BACKUP_ARCHIVE_BYTES,
    });
  } catch (cause) {
    const error = new Error(cause.message || "Backup archive is invalid");
    error.status = /exceeds|too large/i.test(error.message) ? 413 : 400;
    throw error;
  }
  if (!content.has("manifest.json")) {
    const error = new Error("Backup manifest is missing");
    error.status = 400;
    throw error;
  }
  let manifest;
  try {
    manifest = JSON.parse(content.get("manifest.json").toString("utf8"));
  } catch {
    const error = new Error("Backup manifest is invalid JSON");
    error.status = 400;
    throw error;
  }
  if (manifest.formatVersion !== 1) {
    const error = new Error("Unsupported backup manifest version");
    error.status = 400;
    throw error;
  }
  const collections = {};
  for (const [name, buffer] of content.entries()) {
    if (name !== "manifest.json" && !/^data\/[a-zA-Z0-9_-]+\.json$/.test(name)) {
      const error = new Error("Backup contains an invalid entry");
      error.status = 400;
      throw error;
    }
    if (!name.startsWith("data/")) continue;
    if (buffer.length > MAX_BACKUP_ARCHIVE_BYTES) {
      const error = new Error("Backup exceeds the maximum restore size");
      error.status = 413;
      throw error;
    }
    try {
      collections[name.slice(5, -5)] = JSON.parse(buffer.toString("utf8"));
    } catch {
      const error = new Error(`Backup collection ${name.slice(5, -5)} is invalid JSON`);
      error.status = 400;
      throw error;
    }
  }
  return { manifest, collections };
};

const castRestoredDocument = (document, Model) => {
  const result = { ...document };
  const applyAtPath = (target, parts, cast) => {
    if (Array.isArray(target)) {
      target.forEach((item) => applyAtPath(item, parts, cast));
      return;
    }
    if (!target || typeof target !== "object") return;
    const [part, ...remaining] = parts;
    if (remaining.length) applyAtPath(target[part], remaining, cast);
    else if (target[part] != null) {
      try {
        target[part] = cast(target[part]);
      } catch {
        throw new Error(`Backup contains an invalid ${parts.join(".")} value`);
      }
    }
  };
  for (const [pathName, schemaType] of Object.entries(Model.schema.paths)) {
    if (schemaType.instance === "ObjectId") {
      applyAtPath(result, pathName.split("."), (value) =>
        value instanceof mongoose.Types.ObjectId ? value : new mongoose.Types.ObjectId(value));
    } else if (schemaType.instance === "Date") {
      applyAtPath(result, pathName.split("."), (value) => new Date(value));
    }
  }
  return result;
};

const restoreArchive = async (job) => {
  if (job.checksum && await checksumFile(job.filePath) !== job.checksum) {
    throw new Error("Backup checksum validation failed");
  }
  const { manifest, collections } = await readBackupArchive(job.filePath);
  if (String(manifest.organizationId) !== String(job.organizationId)) {
    throw new Error("Backup belongs to a different organization");
  }
  if (job.mode === "replace") {
    for (const collectionName of Object.keys(collections)) {
      const model = Object.values(mongoose.models).find((candidate) =>
        candidate.collection.name === collectionName &&
        candidate.schema.path("organizationId"),
      );
      if (!model || model.modelName === "AuditEntry") continue;
      const filter = { organizationId: job.organizationId };
      if (job.branchId && model.schema.path("branchId")) filter.branchId = job.branchId;
      if (job.branchId && model.modelName === "Branch") filter._id = job.branchId;
      await model.collection.deleteMany(filter);
    }
  }
  for (const [collectionName, docs] of Object.entries(collections)) {
    if (!docs.length) continue;
    const model = Object.values(mongoose.models).find((candidate) =>
      candidate.collection.name === collectionName &&
      candidate.schema.path("organizationId"),
    );
    if (!model) continue;
    const safeDocs = docs.filter((doc) =>
      String(doc.organizationId) === String(job.organizationId) &&
      (!job.branchId || !model.schema.path("branchId") ||
        String(doc.branchId || "") === String(job.branchId)) &&
      (!job.branchId || model.modelName !== "Branch" || String(doc._id) === String(job.branchId)),
    ).map((doc) => castRestoredDocument(doc, model));
    if (!safeDocs.length) continue;
    await model.collection.bulkWrite(safeDocs.map((doc) => {
      const { _id, ...fields } = doc;
      const appendOnlyAudit = model.modelName === "AuditEntry";
      return ({
      updateOne: {
        filter: { _id, organizationId: job.organizationId },
        update: job.mode === "replace" && !appendOnlyAudit ? { $set: fields } : { $setOnInsert: doc },
        upsert: true,
      },
    });
    }), { ordered: false });
  }
  return manifest;
};

const processDataJobs = async (limit = 3) => {
  await ensureStorage();
  const jobs = await DataOperationJob.find({ status: "queued" }).sort({ createdAt: 1 }).limit(limit).lean();
  for (const item of jobs) {
    const claimed = await DataOperationJob.findOneAndUpdate(
      { _id: item._id, status: "queued" },
      { $set: { status: "running" } },
      { new: true },
    ).lean();
    if (!claimed) continue;
    try {
      const safetyBackupJobId = claimed.filters?.safetyBackupJobId;
      if (claimed.kind === "restore" && safetyBackupJobId) {
        const safetyBackup = await DataOperationJob.findOne({
          _id: safetyBackupJobId,
          organizationId: claimed.organizationId,
          kind: "backup",
        }).lean();
        if (!safetyBackup || safetyBackup.status !== "ready") {
          await DataOperationJob.updateOne({ _id: claimed._id }, { $set: { status: "queued" } });
          continue;
        }
      }
      let output;
      if (claimed.kind === "export") output = await writeExport(claimed);
      else if (claimed.kind === "backup") output = await createBackupArchive(claimed);
      else output = { manifest: await restoreArchive(claimed) };
      await DataOperationJob.updateOne(
        { _id: claimed._id },
        { $set: { ...output, status: "ready", completedAt: new Date(), error: "" } },
      );
      if (claimed.kind === "restore") {
        await writeAuditEntry({
          organizationId: claimed.organizationId,
          branchId: claimed.branchId,
          actorId: claimed.requestedBy,
        }, {
          action: "restore",
          module: "backup_export",
          entityType: "DataOperationJob",
          entityId: claimed._id,
          summary: `Completed ${claimed.mode} restore`,
          after: { mode: claimed.mode, manifest: output.manifest },
        });
      }
    } catch (error) {
      console.error(`Data job ${claimed._id} failed:`, error);
      await DataOperationJob.updateOne(
        { _id: claimed._id },
        { $set: { status: "failed", error: error.message || "Data operation failed", completedAt: new Date() } },
      );
    }
  }
};

const cleanupDataFiles = async () => {
  const expired = await DataOperationJob.find({
    expiresAt: { $lte: new Date() },
    filePath: { $ne: "" },
  }).select("_id filePath").lean();
  for (const job of expired) {
    await fsp.unlink(getPrivatePath(job.filePath)).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    await DataOperationJob.updateOne({ _id: job._id }, { $set: { filePath: "", fileName: "" } });
  }
  const backups = await DataOperationJob.find({ kind: "backup", status: "ready" })
    .sort({ createdAt: -1 })
    .select("_id organizationId branchId filePath")
    .lean();
  const retained = new Map();
  const limits = new Map();
  for (const backup of backups) {
    const activeRestore = await DataOperationJob.exists({
      organizationId: backup.organizationId,
      kind: "restore",
      status: { $in: ["queued", "running"] },
      "filters.backupId": backup._id,
    });
    if (activeRestore) continue;
    const key = String(backup.organizationId);
    const count = retained.get(key) || 0;
    let limit = limits.get(String(backup.organizationId));
    if (limit == null) {
      limit = await backupRetentionLimit(backup.organizationId);
      limits.set(String(backup.organizationId), limit);
    }
    if (count < limit) {
      retained.set(key, count + 1);
      continue;
    }
    if (backup.filePath) {
      await fsp.unlink(getPrivatePath(backup.filePath)).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
    await DataOperationJob.deleteOne({ _id: backup._id });
  }
  const AuditSettings = mongoose.model("AuditSettings");
  const settings = await AuditSettings.find({}).lean();
  const auditScopes = await mongoose.model("AuditEntry").aggregate([
    { $group: { _id: { organizationId: "$organizationId", branchId: "$branchId" } } },
  ]);
  for (const scope of auditScopes) {
    const organizationId = scope._id.organizationId;
    const branchId = scope._id.branchId || null;
    const branchSettings = settings.find((item) =>
      String(item.organizationId) === String(organizationId) &&
      String(item.branchId || "") === String(branchId || ""));
    const organizationSettings = settings.find((item) =>
      String(item.organizationId) === String(organizationId) && !item.branchId);
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - (branchSettings?.retentionMonths || organizationSettings?.retentionMonths || 12));
    await mongoose.model("AuditEntry").collection.deleteMany({
      organizationId,
      branchId,
      createdAt: { $lt: cutoff },
    });
  }
};

const backupRetentionLimit = async (organizationId) => {
  const subscription = await Subscription.findOne({ organizationId }).sort({ createdAt: -1 }).lean();
  const plan = subscription?.planId ? await Plan.findById(subscription.planId).select("limits.backups").lean() : null;
  return Math.max(1, Number(plan?.limits?.backups) || 7);
};

const runScheduledBackups = async (now = new Date()) => {
  const schedules = await BackupSettings.find({ schedule: { $in: ["daily", "weekly"] } }).lean();
  for (const settings of schedules) {
    const last = settings.lastRunAt ? new Date(settings.lastRunAt) : null;
    const elapsedDays = last ? Math.floor((now.getTime() - last.getTime()) / 86400000) : Infinity;
    const due = settings.schedule === "daily"
      ? elapsedDays >= 1
      : elapsedDays >= 7 && now.getDay() === settings.dayOfWeek;
    if (!due) continue;
    const claimed = await BackupSettings.findOneAndUpdate(
      { _id: settings._id, lastRunAt: settings.lastRunAt || null },
      { $set: { lastRunAt: now } },
      { new: true },
    ).lean();
    if (!claimed) continue;
    const job = await DataOperationJob.create({
      organizationId: settings.organizationId,
      branchId: settings.branchId,
      requestedBy: null,
      kind: "backup",
      format: "zip",
    });
    await writeAuditEntry({
      organizationId: settings.organizationId,
      branchId: settings.branchId,
      actorName: "System",
      actorRole: "system",
    }, {
      action: "export",
      module: "backup_export",
      entityType: "DataOperationJob",
      entityId: job._id,
      summary: `Queued scheduled ${settings.schedule} backup`,
    });
  }
};

module.exports = {
  BACKUP_MODELS,
  EXPORTS,
  MAX_EXPORT_BYTES,
  MAX_EXPORT_ROWS,
  STORAGE_ROOT,
  cleanupDataFiles,
  checksumFile,
  csvFor,
  createBackupArchive,
  ensureStorage,
  exportRecords,
  getPrivatePath,
  processDataJobs,
  readBackupArchive,
  restoreArchive,
  runScheduledBackups,
  writeExport,
  xlsxFor,
};
