require("dotenv").config();
const ModuleCatalog = require("../models/ModuleCatalog");
const PlatformRole = require("../models/PlatformRole");
const PlatformSystemSettings = require("../models/PlatformSystemSettings");
const Role = require("../models/Role");
const { PLATFORM_ROLE_DEFINITIONS } = require("../constants/platformPermissions");
const { SYSTEM_ROLE_DEFINITIONS } = require("../constants/rolePermissions");

const moduleDefinitions = [
  ["dashboard", "Dashboard", "School and organization overview.", "Core", "enabled"],
  ["classes", "Classes", "Manage classes and sections.", "Academics", "enabled"],
  ["subjects", "Subjects", "Manage subjects and curriculum.", "Academics", "enabled"],
  ["students", "Students", "Manage student records.", "People", "enabled"],
  ["teachers", "Teachers", "Manage teacher records.", "People", "enabled"],
  ["staff", "Staff", "Manage non-teaching employees.", "People", "enabled"],
  ["assignments", "Assignments", "Create and track class assignments.", "Academics", "enabled"],
  ["attendance", "Attendance", "Record student attendance.", "Academics", "enabled"],
  ["staff_attendance", "Staff Attendance", "Manage staff attendance and shifts.", "People", "enabled"],
  ["leave", "Leave", "Manage staff leave requests and balances.", "People", "enabled"],
  ["attendance_reports", "Attendance Reports", "Review attendance summaries.", "Reports", "enabled"],
  ["fees", "Fees", "Manage student fees and collections.", "Finance", "enabled"],
  ["notifications", "Notifications", "Send and manage school notifications.", "Communication", "enabled"],
  ["settings", "School Settings", "Configure school and branch settings.", "Administration", "enabled"],
  ["roles", "Roles & Permissions", "Manage school roles and permissions.", "Administration", "enabled"],
  ["academic_year", "Academic Year", "Manage organization academic years.", "Academics", "enabled"],
  ["exams", "Exams", "Manage examinations and schedules.", "Academics", "enabled"],
  ["timetable", "Timetable", "Manage class timetables.", "Academics", "enabled"],
  ["portal", "Parent & Student Portal", "Provide portal access to families.", "Portal", "enabled"],
  ["communication", "Communication", "Announcements, scheduled messages, and delivery management.", "Communication", "enabled"],
  ["audit_log", "Audit Log", "Review organization and branch activity history.", "Administration", "enabled"],
  ["backup_export", "Backup & Data Export", "Export school data and manage tenant backups.", "Administration", "enabled"],
  ["admissions", "Admissions", "Manage the admissions workflow.", "People", "enabled"],
  ["certificates", "Certificates", "Request, approve, and issue school certificates.", "People", "enabled"],
  ["id_cards", "ID Cards", "Design and issue student, teacher, and staff ID cards.", "People", "enabled"],
  ["payroll", "Payroll", "Manage salary structures, payroll runs, advances, and payslips.", "Finance", "enabled"],
  ["library", "Library", "Manage the branch library catalog and lending.", "People", "enabled"],
  ["transport", "Transport", "Manage branch vehicles, routes, assignments, trips, and fees.", "Operations", "enabled"],
  ["events", "Events & Holidays", "Manage school events and holidays.", "Academics", "enabled"],
].map(([key, name, description, group, status], order) => ({
  key,
  name,
  description,
  group,
  category: group,
  order,
  sortOrder: order,
  status,
  defaultEnabled: status === "enabled",
  comingSoon: status === "coming_soon",
}));

const defaultSettings = {
  key: "platform",
  platformName: "EduSmart",
  defaultTrialDays: 14,
  gstPercent: 18,
  invoicePrefix: "EDU",
  paymentBankDetails: "Configure bank transfer instructions in System Settings.",
  paymentUpiId: "Configure the UPI ID in System Settings.",
  paymentContact: "Configure payment contact details in System Settings.",
};

const SCHOOL_TEMPLATE_NAMES = new Set([
  "Org Admin",
  "Branch Admin",
  "Admission Officer",
  "Clerk",
  "HR Manager",
  "Staff",
  "Principal",
  "Teacher",
  "Accountant",
  "Librarian",
  "Transport Manager",
  "Student",
  "Parent",
]);

const isMissing = (value) => value === undefined || value === null;

const seedRecord = async (Model, identity, defaults) => {
  const insertDefaults = { ...defaults };
  for (const field of Object.keys(identity)) delete insertDefaults[field];
  const result = await Model.updateOne(
    identity,
    { $setOnInsert: insertDefaults },
    { upsert: true, setDefaultsOnInsert: false },
  );
  if (result.upsertedCount || result.upsertedId) return "created";

  const existing = await Model.findOne(identity).lean();
  if (!existing) {
    throw new Error(`Seed record was not found after upsert: ${JSON.stringify(identity)}`);
  }
  const missing = Object.fromEntries(
    Object.entries(defaults)
      .filter(([field]) => isMissing(existing[field]))
      .map(([field, value]) => [field, value]),
  );
  if (Object.keys(missing).length) {
    await Model.updateOne(identity, { $set: missing });
    return "filled";
  }
  return "skipped";
};

const summarize = () => ({ created: 0, filled: 0, skipped: 0 });

const seedModuleCatalog = async () => {
  const summary = summarize();
  await ModuleCatalog.deleteOne({ key: "staff_payroll" });
  for (const definition of moduleDefinitions) {
    const existing = await ModuleCatalog.findOne({ key: definition.key }).lean();
    const defaults = { ...definition };
    if (["communication", "events", "audit_log", "backup_export", "admissions", "certificates", "id_cards", "staff", "staff_attendance", "leave", "payroll", "library", "transport"].includes(definition.key) && existing) {
      await ModuleCatalog.updateOne(
        { key: definition.key },
        { $set: { status: "enabled", defaultEnabled: true, comingSoon: false } },
      );
    } else if (existing?.comingSoon === true && isMissing(existing.status)) {
      defaults.status = "coming_soon";
      defaults.defaultEnabled = false;
      defaults.comingSoon = true;
    } else if (existing?.comingSoon === false && isMissing(existing.status)) {
      defaults.status = "enabled";
    }
    const outcome = await seedRecord(ModuleCatalog, { key: definition.key }, defaults);
    summary[outcome] += 1;
  }
  return summary;
};

const seedPlatformRoles = async () => {
  const summary = summarize();
  for (const definition of PLATFORM_ROLE_DEFINITIONS) {
    const outcome = await seedRecord(
      PlatformRole,
      { role: definition.role },
      { ...definition, isSystem: true },
    );
    summary[outcome] += 1;
  }
  return summary;
};

const seedSchoolRoleTemplates = async () => {
  const summary = summarize();
  const definitions = SYSTEM_ROLE_DEFINITIONS.filter(({ name }) =>
    SCHOOL_TEMPLATE_NAMES.has(name));
  for (const definition of definitions) {
    const outcome = await seedRecord(
      Role,
      {
        name: definition.name,
        organizationId: null,
        schoolId: null,
        isSystem: true,
      },
      {
        ...definition,
        isSystem: true,
        organizationId: null,
        schoolId: null,
      },
    );
    summary[outcome] += 1;
  }
  const modulePermissions = new Map(
    SYSTEM_ROLE_DEFINITIONS.map((definition) => [
      definition.name,
      definition.permissions.filter((permission) =>
        ["communication", "events", "audit_log", "backup_export", "admissions", "staff", "staff_attendance", "leave", "payroll", "library", "transport"].includes(permission.module)),
    ]),
  );
  const existingRoles = await Role.find({
    name: { $in: [...modulePermissions.keys()] },
  }).select("_id name permissions").lean();
  for (const role of existingRoles) {
    const expected = modulePermissions.get(role.name) || [];
    const removeLibraryPermission = ["Teacher", "Staff", "Student", "Parent"].includes(role.name);
    const current = (role.permissions || []).filter(
      (permission) => permission.module !== "staff_payroll" &&
        !(removeLibraryPermission && permission.module === "library") &&
          !(["Teacher", "Staff", "Student", "Parent"].includes(role.name) && permission.module === "transport"),
    );
    const missing = expected.filter((permission) => !current.some(
      (item) => item.module === permission.module && item.action === permission.action,
    ));
    if (missing.length || current.length !== (role.permissions || []).length) {
      await Role.updateOne(
        { _id: role._id },
        { $set: { permissions: [...current, ...missing] } },
      );
    }
  }
  return summary;
};

const seedPlatform = async () => {
  const modules = await seedModuleCatalog();
  const platformRoles = await seedPlatformRoles();
  const schoolRoleTemplates = await seedSchoolRoleTemplates();
  const settings = await seedRecord(
    PlatformSystemSettings,
    { key: defaultSettings.key },
    defaultSettings,
  );
  return {
    modules,
    platformRoles,
    schoolRoleTemplates,
    systemSettings: { [settings]: 1 },
  };
};

module.exports = {
  moduleDefinitions,
  seedModuleCatalog,
  seedPlatformRoles,
  seedPlatform,
};

if (require.main === module) {
  const mongoose = require("mongoose");
  const { ensurePlatformAdmin } = require("./platformAdminBootstrap");

  const run = async () => {
    if (!process.env.MONGO_URI) throw new Error("Missing required .env setting: MONGO_URI");
    await mongoose.connect(process.env.MONGO_URI);
    const summary = await seedPlatform();
    console.log("Platform seed summary:", JSON.stringify(summary));
    const admin = await ensurePlatformAdmin();
    console.log(`Super Admin bootstrap: ${admin.created ? "created" : "skipped"}.`);
  };

  run()
    .catch((error) => {
      console.error("Platform seed failed:", error.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      if (mongoose.connection.readyState) await mongoose.disconnect();
    });
}
