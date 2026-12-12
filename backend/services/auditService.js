const AuditEntry = require("../models/AuditEntry");

const SECRET_KEY = /(password|token|secret|credential|api.?key|authorization|cookie|private.?key)/i;
const OMIT_KEY = /^(__v|updatedAt|createdAt)$/;

const safeValue = (value) => {
  if (value == null || typeof value === "boolean" || typeof value === "number") return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.slice(0, 20).map(safeValue);
  if (typeof value === "object") {
    if (value._id) return String(value._id);
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !SECRET_KEY.test(key) && !OMIT_KEY.test(key))
        .slice(0, 50)
        .map(([key, item]) => [key, safeValue(item)]),
    );
  }
  const text = String(value);
  return text.length > 500 ? `${text.slice(0, 497)}...` : text;
};

const safeChanges = (value, fields) => {
  if (!value) return null;
  const source = typeof value.toObject === "function" ? value.toObject() : value;
  const keys = fields?.length
    ? [...new Set(fields.map((field) => field.split(".")[0]))]
    : Object.keys(source);
  return Object.fromEntries(
    keys
      .filter((key) => !SECRET_KEY.test(key) && !OMIT_KEY.test(key) && source[key] !== undefined)
      .slice(0, 50)
      .map((key) => [key, safeValue(source[key])]),
  );
};

const auditModule = (modelName) => {
  if (/Student|ParentStudent|Enrollment/i.test(modelName)) return "students";
  if (/TeacherAssignment|Assignment|Classwork|PortalAssignment/i.test(modelName)) return "assignments";
  if (/Attendance/i.test(modelName)) return "attendance";
  if (/Fee|Payment|Concession/i.test(modelName)) return "fees";
  if (/Library/i.test(modelName)) return "library";
  if (/Transport/i.test(modelName)) return "transport";
  if (/Exam|Mark|Result|Grading/i.test(modelName)) return "exams";
  if (/Role|Permission/i.test(modelName)) return "roles";
  if (/Branch/i.test(modelName)) return "branches";
  if (/Subscription|PlanChangeRequest/i.test(modelName)) return "my_subscription";
  if (/AcademicYear|Promotion/i.test(modelName)) return "academic_year";
  if (/SchoolSettings/i.test(modelName)) return "school_settings";
  if (/CalendarEvent/i.test(modelName)) return "events";
  if (/Admission|Enquiry|FollowUp/i.test(modelName)) return "admissions";
  if (/Announcement|Communication/i.test(modelName)) return "communication";
  if (/Class/i.test(modelName)) return "classes";
  if (/Subject/i.test(modelName)) return "subjects";
  return "users";
};

const toAuditEntry = (context, input) => {
  if (!context?.organizationId) return null;
  return {
    organizationId: context.organizationId,
    branchId: context.branchId || null,
    actorId: context.actorId || null,
    actorName: context.actorName || "System",
    actorRole: context.actorRole || "",
    action: input.action,
    module: input.module,
    entityType: input.entityType || "",
    entityId: String(input.entityId || ""),
    summary: input.summary,
    before: safeChanges(input.before, input.fields),
    after: safeChanges(input.after, input.fields),
    ipAddress: context.ipAddress || "",
    userAgent: context.userAgent || "",
  };
};

const writeAuditEntry = async (context, input) => {
  const data = toAuditEntry(context, input);
  return data ? AuditEntry.create(data) : null;
};

const writeAuditEntries = async (context, inputs) => {
  if (!context?.organizationId || !inputs.length) return [];
  return AuditEntry.insertMany(inputs.map((input) => toAuditEntry(context, input)));
};

module.exports = { auditModule, safeChanges, writeAuditEntries, writeAuditEntry };
