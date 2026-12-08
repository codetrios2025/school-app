const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server");

const storageRoot = fs.mkdtempSync(path.join(os.tmpdir(), "school-admissions-"));
process.env.ADMISSIONS_STORAGE_DIR = storageRoot;
process.env.JWT_SECRET = "admissions-test-secret";
require("../plugins/registerTenantPlugin");

const AdmissionApplication = require("../models/AdmissionApplication");
const AdmissionFollowUp = require("../models/AdmissionFollowUp");
const AdmissionParent = require("../models/AdmissionParent");
const AdmissionSeatCapacity = require("../models/AdmissionSeatCapacity");
const AdmissionsSettings = require("../models/AdmissionsSettings");
const AcademicYear = require("../models/AcademicYear");
const AuditEntry = require("../models/AuditEntry");
const Branch = require("../models/Branch");
const Class = require("../models/Class");
const CommunicationAlertSetting = require("../models/CommunicationAlertSetting");
const DeliveryLog = require("../models/DeliveryLog");
const Enquiry = require("../models/Enquiry");
const Fee = require("../models/Fee");
const ModuleCatalog = require("../models/ModuleCatalog");
const Organization = require("../models/Organization");
const ParentPreference = require("../models/ParentPreference");
const Plan = require("../models/Plan");
const Role = require("../models/Role");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const Subscription = require("../models/Subscription");
const User = require("../models/User");
const UserNotification = require("../models/UserNotification");
const routes = require("../routes/admissionsRoutes");
const { withTenantContext } = require("../plugins/tenantScope");
const { admitApplication, removeDocumentFile, runFollowUpReminders } = require("../services/admissions");
const { ensureCommunicationDefaults } = require("../services/communication");
const feeRoutes = require("../routes/feeRoutes");

let mongo;
let server;
let baseUrl;
let app;
let school;
let branch;
let otherBranch;
let otherOrganization;
let foreignBranch;
let year;
let otherYear;
let plan;
let classRecord;
let orgAdmin;
let branchAdmin;
let admissionOfficer;
let otherBranchOfficer;
let teacher;
const systemRoles = {};

const permissions = (modules) => modules.flatMap((module) =>
  ["view", "create", "edit", "delete", "export"].map((action) => ({ module, action })));

const makeRole = async (name, rolePermissions, organizationId = null) =>
  Role.create({
    name,
    isSystem: true,
    organizationId,
    schoolId: null,
    permissions: rolePermissions,
  });

const makeUser = async ({ name, email, role, roleId, organizationId, branchId, branchIds }) =>
  User.create({
    name,
    email,
    password: "Admissions-Test-Password",
    role,
    roleId,
    organizationId,
    branchId,
    schoolId: branchId,
    branchIds: branchIds || [branchId],
    defaultBranchId: branchId,
    mustChangePassword: false,
  });

const tokenFor = (user, branchId = user.branchId) =>
  jwt.sign({ id: String(user._id), userType: "tenant", branchId: String(branchId) }, process.env.JWT_SECRET);

const api = (pathValue, { user, branchId, method = "GET", body, headers = {} } = {}) => fetch(`${baseUrl}${pathValue}`, {
  method,
  headers: {
    ...(user ? { Authorization: `Bearer ${tokenFor(user, branchId)}` } : {}),
    ...(body ? { "Content-Type": "application/json" } : {}),
    ...(user && { "X-Academic-Year-Id": String(year._id) }),
    ...headers,
  },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

const createEnquiryAndApplication = async ({ name, phone, status = "approved", targetBranch = branch, targetYear = year }) => {
  const identity = {
    organizationId: targetBranch.organizationId,
    branchId: targetBranch._id,
    academicYearId: targetYear._id,
  };
  const enquiry = await withTenantContext(identity, () => Enquiry.create({
    ...identity,
    childName: name,
    dateOfBirth: new Date("2014-03-05T00:00:00.000Z"),
    gender: "female",
    classApplyingFor: classRecord._id,
    parentName: `${name} Parent`,
    phone,
    email: "",
    source: "walk-in",
    stage: status === "approved" ? "Approved" : "Applied",
    stageHistory: [{ to: status === "approved" ? "Approved" : "Applied" }],
  }));
  const application = await withTenantContext(identity, () => AdmissionApplication.create({
    ...identity,
    enquiryId: enquiry._id,
    childName: name,
    dateOfBirth: new Date("2014-03-05T00:00:00.000Z"),
    gender: "female",
    classApplyingFor: classRecord._id,
    parentName: `${name} Parent`,
    parentPhone: phone,
    parentEmail: "",
    status,
  }));
  return { enquiry, application };
};

before(async () => {
  mongo = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    instanceOpts: [{ launchTimeout: 60000 }],
  });
  await mongoose.connect(mongo.getUri());
  const models = [
    AdmissionApplication, AdmissionFollowUp, AdmissionParent, AdmissionSeatCapacity,
    AdmissionsSettings, AcademicYear, AuditEntry, Branch, Class,
    CommunicationAlertSetting, DeliveryLog, Enquiry, ModuleCatalog, Organization,
    Fee, ParentPreference, Plan, Role, Student, StudentEnrollment, Subscription,
    User, UserNotification,
  ];
  await Promise.all(models.map((Model) => Model.init()));

  school = await Organization.create({ name: "Admissions School", slug: "admissions-school", type: "group" });
  otherOrganization = await Organization.create({ name: "Other School", slug: "other-school" });
  branch = await Branch.create({ organizationId: school._id, name: "Main", slug: "main", isMain: true });
  otherBranch = await Branch.create({ organizationId: school._id, name: "Other Branch", slug: "other" });
  foreignBranch = await Branch.create({ organizationId: otherOrganization._id, name: "Foreign", slug: "foreign" });
  plan = await Plan.create({
    name: "Admissions Test Plan",
    billingCycle: "monthly",
    price: 0,
    includedModules: ["admissions", "fees"],
    limits: { branches: 10, students: 100, teachers: 10, storageGb: 1, backups: 1 },
  });
  await Subscription.create({
    organizationId: school._id,
    planId: plan._id,
    status: "active",
    startDate: new Date(),
    endDate: new Date(Date.now() + 365 * 86400000),
  });
  await Subscription.create({
    organizationId: otherOrganization._id,
    planId: plan._id,
    status: "active",
    startDate: new Date(),
    endDate: new Date(Date.now() + 365 * 86400000),
  });
  await ModuleCatalog.create({
    key: "admissions",
    name: "Admissions",
    status: "enabled",
    defaultEnabled: true,
    comingSoon: false,
  });
  await ModuleCatalog.create({
    key: "fees",
    name: "Fees",
    status: "enabled",
    defaultEnabled: true,
    comingSoon: false,
  });
  year = await AcademicYear.create({
    organizationId: school._id,
    name: "2026-27",
    startDate: new Date("2026-04-01T00:00:00.000Z"),
    endDate: new Date("2027-03-31T23:59:59.999Z"),
    isCurrent: true,
    status: "active",
  });
  otherYear = await AcademicYear.create({
    organizationId: otherOrganization._id,
    name: "2026-27",
    startDate: new Date("2026-04-01T00:00:00.000Z"),
    endDate: new Date("2027-03-31T23:59:59.999Z"),
    isCurrent: true,
    status: "active",
  });
  classRecord = await Class.create({
    organizationId: school._id,
    branchId: branch._id,
    className: "Grade 1",
    section: "A",
  });
  await Class.create({
    organizationId: school._id,
    branchId: otherBranch._id,
    className: "Grade 1",
    section: "A",
  });
  await Class.create({
    organizationId: otherOrganization._id,
    branchId: foreignBranch._id,
    className: "Grade 1",
    section: "A",
  });
  await AdmissionsSettings.create({
    organizationId: school._id,
    branchId: branch._id,
    academicYearId: year._id,
    publicEnquiryEnabled: true,
  });

  for (const role of ["Student", "Parent"]) {
    systemRoles[role] = await makeRole(role, [], null);
  }
  const orgRole = await makeRole("Org Admin", permissions(["admissions", "backup_export", "fees"]), school._id);
  const branchRole = await makeRole("Branch Admin", permissions(["admissions", "backup_export"]), school._id);
  const officerRole = await makeRole("Admission Officer", permissions(["admissions"]), school._id);
  const teacherRole = await makeRole("Teacher", permissions(["students", "classes"]), school._id);
  orgAdmin = await makeUser({
    name: "Organization Admin",
    email: "org-admin@admissions.example",
    role: "admin",
    roleId: orgRole._id,
    organizationId: school._id,
    branchId: branch._id,
    branchIds: [branch._id, otherBranch._id],
  });
  branchAdmin = await makeUser({
    name: "Branch Admin",
    email: "branch-admin@admissions.example",
    role: "admin",
    roleId: branchRole._id,
    organizationId: school._id,
    branchId: branch._id,
  });
  admissionOfficer = await makeUser({
    name: "Admission Officer",
    email: "officer@admissions.example",
    role: "admin",
    roleId: officerRole._id,
    organizationId: school._id,
    branchId: branch._id,
  });
  otherBranchOfficer = await makeUser({
    name: "Other Branch Admission Officer",
    email: "officer-other@admissions.example",
    role: "admin",
    roleId: officerRole._id,
    organizationId: school._id,
    branchId: otherBranch._id,
  });
  teacher = await makeUser({
    name: "Teacher User",
    email: "teacher@admissions.example",
    role: "teacher",
    roleId: teacherRole._id,
    organizationId: school._id,
    branchId: branch._id,
  });

  app = express();
  app.use(express.json());
  app.use("/api/admissions", routes);
  app.use("/api/fees", feeRoutes);
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (mongoose.connection.readyState) await mongoose.disconnect();
  if (mongo) await mongo.stop();
  await fs.promises.rm(storageRoot, { recursive: true, force: true });
  delete process.env.ADMISSIONS_STORAGE_DIR;
  delete process.env.JWT_SECRET;
});

test("Admissions registers the module and provides public CAPTCHA intake with rate limiting", async () => {
  const teacherResponse = await api("/admissions/enquiries", { user: teacher });
  assert.equal(teacherResponse.status, 403);

  const staffResponse = await api("/admissions/staff", { user: branchAdmin });
  assert.equal(staffResponse.status, 200);
  const staff = (await staffResponse.json()).data;
  assert.deepEqual(staff.map((item) => item.name), [
    "Admission Officer",
    "Branch Admin",
    "Organization Admin",
  ]);
  assert.equal(staff.some((item) => item.name === "Teacher User"), false);
  assert.equal(staff.some((item) => item.name === otherBranchOfficer.name), false);
  assert.equal(staff.find((item) => item.name === admissionOfficer.name)?.role, "Admission Officer");
  const otherBranchStaffResponse = await api("/admissions/staff", {
    user: orgAdmin,
    branchId: otherBranch._id,
    headers: { "X-Branch-Id": String(otherBranch._id) },
  });
  assert.equal(otherBranchStaffResponse.status, 200);
  const otherBranchStaff = (await otherBranchStaffResponse.json()).data;
  assert.deepEqual(otherBranchStaff.map((item) => item.name), [
    "Organization Admin",
    "Other Branch Admission Officer",
  ]);

  await Branch.updateOne({ _id: branch._id }, { $set: { isMain: false } });
  const branchResponse = await api(`/admissions/public/${school.slug}/branches`);
  assert.equal(branchResponse.status, 200);
  assert.equal((await branchResponse.json()).data.some((item) => String(item._id) === String(branch._id)), true);
  const publicInfo = await api(`/admissions/public/${school.slug}`);
  assert.equal(publicInfo.status, 200);
  assert.equal(publicInfo.headers.get("content-type").includes("application/json"), true);
  await Branch.updateOne({ _id: branch._id }, { $set: { isMain: true } });

  const captchaResponse = await api(`/admissions/public/${school.slug}/captcha?branchId=${branch._id}`);
  const captcha = (await captchaResponse.json()).data;
  const [left, right] = captcha.question.match(/\d+/g).map(Number);
  const response = await api(`/admissions/public/${school.slug}/enquiries`, {
    method: "POST",
    body: {
      childName: "Public Applicant",
      dateOfBirth: "2014-05-01",
      gender: "female",
      classApplyingFor: String(classRecord._id),
      parentName: "Public Parent",
      phone: "9876543210",
      email: "",
      branchId: String(branch._id),
      captchaToken: captcha.token,
      captchaAnswer: String(left + right),
    },
  });
  assert.equal(response.status, 201);
  const responseBody = await response.json();
  assert.match(responseBody.data.reference, /^[A-F0-9]{8}$/);
  const publicEnquiry = await Enquiry.findOne({ organizationId: school._id, childName: "Public Applicant" }).lean();
  assert.ok(publicEnquiry);
  assert.equal(publicEnquiry.stageHistory[0].to, "New");
  const staffNotifications = await UserNotification.find({
    title: "New enquiry received",
    message: /Public Applicant/,
    link: `/admissions?enquiry=${publicEnquiry._id}`,
  }).select("userId").lean();
  assert.equal(staffNotifications.length, 3);
  assert.deepEqual(new Set(staffNotifications.map((item) => String(item.userId))), new Set([
    String(orgAdmin._id),
    String(branchAdmin._id),
    String(admissionOfficer._id),
  ]));

  const limited = [];
  for (let index = 0; index < 7; index += 1) {
    limited.push(await api(`/admissions/public/${school.slug}/captcha?branchId=${branch._id}`));
  }
  assert.equal(limited.at(-1).status, 429);
});

test("Admissions routes reject requests when the organization module is disabled", async () => {
  const organization = await Organization.findById(school._id);
  organization.moduleOverrides = [{ module: "admissions", enabled: false }];
  await organization.save();
  try {
    const response = await api("/admissions/enquiries", { user: orgAdmin });
    assert.equal(response.status, 403);
    assert.match((await response.json()).message, /module/i);
  } finally {
    organization.moduleOverrides = [];
    await organization.save();
  }
});

test("Admissions settings GET initializes a missing branch/year record without tenant-filter collisions", async () => {
  const tenant = { organizationId: school._id, branchId: branch._id, academicYearId: year._id };
  await withTenantContext(null, async () => await AdmissionsSettings.deleteOne({
    organizationId: tenant.organizationId,
    branchId: tenant.branchId,
    academicYearId: tenant.academicYearId,
  }));

  const response = await api("/admissions/settings", { user: orgAdmin });
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.equal(data.organizationId, String(school._id));
  assert.equal(data.branchId, String(branch._id));
  assert.equal(data.academicYearId, String(year._id));
  assert.equal(data.admissionNumberPrefix, "ADM");

  const count = await withTenantContext(null, async () => await AdmissionsSettings.countDocuments({
    organizationId: tenant.organizationId,
    branchId: tenant.branchId,
    academicYearId: tenant.academicYearId,
  }));
  assert.equal(count, 1);
});

test("Admissions admission transaction is idempotent, enforces capacity, and permits audited Branch Admin override", async () => {
  const tenant = { organizationId: school._id, branchId: branch._id, academicYearId: year._id };
  await AdmissionSeatCapacity.create({ ...tenant, classId: classRecord._id, capacity: 1, occupiedSeats: 0 });
  const first = await createEnquiryAndApplication({ name: "First Applicant", phone: "9876543211" });
  const firstResult = await withTenantContext({
    ...tenant,
    actorId: orgAdmin._id,
    actorName: orgAdmin.name,
    actorRole: "Org Admin",
  }, () => admitApplication({
    applicationId: first.application._id,
    input: { classId: classRecord._id, rollNumber: "1" },
    user: { id: String(orgAdmin._id), name: orgAdmin.name, roleName: "Org Admin" },
    tenant,
  }));
  assert.equal(firstResult.alreadyAdmitted, false);
  assert.equal(await Student.countDocuments({ organizationId: school._id, branchId: branch._id }), 1);
  assert.equal(await Fee.countDocuments({ organizationId: school._id, branchId: branch._id }), 0);
  const repeated = await admitApplication({
    applicationId: first.application._id,
    input: { classId: classRecord._id, rollNumber: "1" },
    user: { id: String(orgAdmin._id), name: orgAdmin.name, roleName: "Org Admin" },
    tenant,
  });
  assert.equal(repeated.alreadyAdmitted, true);
  assert.equal(await StudentEnrollment.countDocuments({ organizationId: school._id, branchId: branch._id }), 1);
  assert.equal(await AdmissionParent.countDocuments({ organizationId: school._id }), 1);

  const second = await createEnquiryAndApplication({ name: "Second Applicant", phone: "9876543212" });
  await assert.rejects(
    admitApplication({
      applicationId: second.application._id,
      input: { classId: classRecord._id, rollNumber: "2" },
      user: { id: String(orgAdmin._id), name: orgAdmin.name, roleName: "Org Admin" },
      tenant,
    }),
    (error) => error.code === "SEAT_CAPACITY_REACHED" && error.status === 409 &&
      /Seat capacity reached \(1 of 1\)/.test(error.message),
  );
  const override = await withTenantContext({
    ...tenant,
    actorId: branchAdmin._id,
    actorName: branchAdmin.name,
    actorRole: "Branch Admin",
  }, () => admitApplication({
    applicationId: second.application._id,
    input: { classId: classRecord._id, rollNumber: "2", capacityOverrideReason: "Approved for sibling intake" },
    user: { id: String(branchAdmin._id), name: branchAdmin.name, roleName: "Branch Admin" },
    tenant,
  }));
  assert.equal(override.alreadyAdmitted, false);
  const seat = await AdmissionSeatCapacity.findOne({ ...tenant, classId: classRecord._id }).lean();
  assert.equal(seat.occupiedSeats, 2);
  assert.equal(await Student.countDocuments({ organizationId: school._id, branchId: branch._id }), 2);
  assert.equal(await AuditEntry.countDocuments({ organizationId: school._id, module: "admissions", summary: /Overrode seat capacity/ }), 1);

  await assert.rejects(
    admitApplication({
      applicationId: first.application._id,
      input: { classId: classRecord._id, rollNumber: "3" },
      user: { id: String(orgAdmin._id), name: orgAdmin.name, roleName: "Org Admin" },
      tenant: { organizationId: otherOrganization._id, branchId: foreignBranch._id, academicYearId: otherYear._id },
    }),
    (error) => error.status === 404,
  );
});

test("Admission fee items are class-scoped, required items stay on the invoice, and concessions reach Fees", async () => {
  const tenant = { organizationId: school._id, branchId: branch._id, academicYearId: year._id };
  const feeClass = await withTenantContext(tenant, () => Class.create({
    organizationId: school._id,
    branchId: branch._id,
    className: "Grade 2",
    section: "A",
  }));
  const settings = await withTenantContext(tenant, () => AdmissionsSettings.findOne(tenant));
  settings.admissionFeeOptions = [
    { name: "Registration fee", classId: feeClass._id, amount: 500, required: true },
    { name: "Admission fee", classId: feeClass._id, amount: 1000, required: false },
  ];
  await withTenantContext(tenant, () => settings.save());
  const { application } = await createEnquiryAndApplication({
    name: "Fee Applicant",
    phone: "9876543216",
  });
  const result = await withTenantContext(tenant, () => admitApplication({
    applicationId: application._id,
    input: {
      classId: feeClass._id,
      rollNumber: "F-1",
      initialFee: {
        optionIds: settings.admissionFeeOptions.map((option) => String(option._id)),
        dueDate: "2027-01-15",
        discountType: "fixed",
        discountValue: 100,
        concessionReason: "Sibling concession",
      },
    },
    user: { id: String(orgAdmin._id), name: orgAdmin.name, roleName: "Org Admin" },
    tenant,
  }));
  const invoices = await Fee.find({ organizationId: school._id, studentId: result.student._id }).lean();
  assert.equal(invoices.length, 2);
  assert.equal(invoices.reduce((sum, fee) => sum + fee.grossAmount, 0), 1500);
  assert.equal(invoices.reduce((sum, fee) => sum + fee.amount, 0), 1400);
  assert.equal(invoices.reduce((sum, fee) => sum + fee.concessionAmount, 0), 100);
  assert.ok(await UserNotification.exists({
    organizationId: school._id,
    branchId: branch._id,
    title: "Admission completed",
  }));

  const second = await createEnquiryAndApplication({
    name: "Missing Required Fee Applicant",
    phone: "9876543217",
  });
  await assert.rejects(
    admitApplication({
      applicationId: second.application._id,
      input: {
        classId: feeClass._id,
        rollNumber: "F-2",
        initialFee: {
          optionIds: [String(settings.admissionFeeOptions[1]._id)],
          dueDate: "2027-01-15",
        },
      },
      user: { id: String(orgAdmin._id), name: orgAdmin.name, roleName: "Org Admin" },
      tenant,
    }),
    /required Registration fee/,
  );
});

test("Registration fees can be invoiced on application creation and appear in Fees without duplicating on retry", async () => {
  const tenant = { organizationId: school._id, branchId: branch._id, academicYearId: year._id };
  const registrationClass = await withTenantContext(tenant, () => Class.create({
    organizationId: school._id,
    branchId: branch._id,
    className: "Grade 3",
    section: "C",
  }));
  const settings = await withTenantContext(tenant, () => AdmissionsSettings.findOne(tenant));
  settings.admissionFeeOptions = [{
    name: "Registration fee",
    classId: registrationClass._id,
    amount: 250,
    required: true,
    invoiceOnApplication: true,
  }];
  await withTenantContext(tenant, () => settings.save());
  const enquiry = await withTenantContext(tenant, () => Enquiry.create({
    ...tenant,
    childName: "Pre-admission Invoice Applicant",
    dateOfBirth: new Date("2014-03-05T00:00:00.000Z"),
    gender: "female",
    classApplyingFor: registrationClass._id,
    parentName: "Invoice Parent",
    phone: "9876543218",
    email: "",
    source: "walk-in",
    stage: "New",
    stageHistory: [{ to: "New" }],
  }));
  const createApplication = () => api(`/admissions/enquiries/${enquiry._id}/application`, {
    user: orgAdmin,
    method: "POST",
    body: {
      childName: enquiry.childName,
      dateOfBirth: "2014-03-05",
      gender: "female",
      classApplyingFor: String(registrationClass._id),
      parentName: enquiry.parentName,
      parentPhone: enquiry.phone,
    },
  });
  const firstResponse = await createApplication();
  assert.equal(firstResponse.status, 201);
  const application = (await firstResponse.json()).data;
  const invoice = await Fee.findOne({ organizationId: school._id, applicationId: application._id }).lean();
  assert.ok(invoice);
  assert.equal(invoice.studentId, null);
  assert.equal(invoice.title, "Registration fee");
  assert.equal(invoice.amount, 250);

  const retryResponse = await createApplication();
  assert.equal(retryResponse.status, 201);
  assert.equal(await Fee.countDocuments({ organizationId: school._id, applicationId: application._id }), 1);

  const feesResponse = await api("/fees", { user: orgAdmin });
  const feesPayload = await feesResponse.json();
  assert.equal(feesResponse.status, 200, JSON.stringify(feesPayload));
  const listedFees = feesPayload.data;
  assert.equal(listedFees.find((fee) => fee._id === String(invoice._id))?.applicationId?.childName, application.childName);
  const reminderResponse = await api(`/fees/${invoice._id}/reminder`, {
    user: orgAdmin,
    method: "POST",
  });
  assert.equal(reminderResponse.status, 409);

  await withTenantContext(tenant, () =>
    AdmissionApplication.updateOne({ _id: application._id }, { $set: { status: "approved" } }));
  const admission = await withTenantContext({
    ...tenant,
    actorId: orgAdmin._id,
    actorName: orgAdmin.name,
    actorRole: orgAdmin.role,
  }, () => admitApplication({
    applicationId: application._id,
    input: {
      classId: registrationClass._id,
      rollNumber: "PRE-1",
      initialFee: {
        optionIds: [String(settings.admissionFeeOptions[0]._id)],
        dueDate: "2027-01-15",
      },
    },
    user: { id: String(orgAdmin._id), name: orgAdmin.name, roleName: "Org Admin" },
    tenant,
  }));
  const transferredInvoice = await Fee.findById(invoice._id).lean();
  assert.equal(String(transferredInvoice.studentId), String(admission.student._id));
  assert.equal(transferredInvoice.applicationId || null, null);
  assert.equal(await Fee.countDocuments({ organizationId: school._id, studentId: admission.student._id }), 1);
});

test("Follow-up reminders notify the assignee once and stage messages respect parent channel opt-out", async () => {
  const tenant = { organizationId: school._id, branchId: branch._id, academicYearId: year._id };
  const parentRole = systemRoles.Parent;
  const parent = await makeUser({
    name: "Opted Out Parent",
    email: "opted-out@admissions.example",
    role: "parent",
    roleId: parentRole._id,
    organizationId: school._id,
    branchId: branch._id,
  });
  await ParentPreference.create({
    organizationId: school._id,
    branchId: branch._id,
    userId: parent._id,
    optedOutChannels: ["email"],
  });
  await ensureCommunicationDefaults(school._id, branch._id);
  await withTenantContext(tenant, () => CommunicationAlertSetting.updateOne(
    { ...tenant, key: "admission_enquiry_received" },
    { $set: { enabled: true, channels: ["email"] } },
  ));
  const response = await api("/admissions/enquiries", {
    user: admissionOfficer,
    method: "POST",
    body: {
      childName: "Opt-out Applicant",
      dateOfBirth: "2014-06-01",
      gender: "other",
      classApplyingFor: String(classRecord._id),
      parentName: parent.name,
      phone: parent.phone || "9876543213",
      email: parent.email,
      source: "walk-in",
    },
  });
  assert.equal(response.status, 201);
  assert.equal(await DeliveryLog.countDocuments({ organizationId: school._id, recipientId: parent._id, channel: "email" }), 0);

  const enquiry = await Enquiry.findOne({ organizationId: school._id, childName: "Opt-out Applicant" }).lean();
  await AdmissionFollowUp.create({
    ...tenant,
    enquiryId: enquiry._id,
    dueAt: new Date(Date.now() - 60000),
    assignedTo: admissionOfficer._id,
    createdBy: admissionOfficer._id,
  });
  const firstRun = await runFollowUpReminders({ now: new Date(), io: null });
  const secondRun = await runFollowUpReminders({ now: new Date(), io: null });
  assert.equal(firstRun, 1);
  assert.equal(secondRun, 0);
  assert.equal(await UserNotification.countDocuments({
    userId: admissionOfficer._id,
    category: "admissions",
    title: "Admissions follow-up due today",
  }), 1);
});

test("Branch-scoped private document upload is authenticated and remains inaccessible from another branch", async () => {
  const { application } = await createEnquiryAndApplication({
    name: "Document Applicant",
    phone: "9876543214",
    status: "submitted",
  });
  const form = new FormData();
  form.append("documents", new Blob(["private applicant record"], { type: "application/pdf" }), "birth-certificate.pdf");
  const uploadResponse = await fetch(`${baseUrl}/admissions/applications/${application._id}/documents`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${tokenFor(branchAdmin)}`,
      "X-Academic-Year-Id": String(year._id),
    },
    body: form,
  });
  assert.equal(uploadResponse.status, 201);
  const uploaded = (await uploadResponse.json()).data[0];
  const downloadResponse = await api(`/admissions/applications/${application._id}/documents/${uploaded._id}`, { user: branchAdmin });
  assert.equal(downloadResponse.status, 200);
  assert.equal(await downloadResponse.text(), "private applicant record");
  assert.equal(fs.existsSync(path.join(storageRoot, uploaded.filename)), true);

  const otherBranchResponse = await api(`/admissions/applications/${application._id}/documents/${uploaded._id}`, {
    user: branchAdmin,
    headers: { "X-Branch-Id": String(otherBranch._id) },
  });
  assert.equal(otherBranchResponse.status, 403);
  await removeDocumentFile(uploaded.filename);
});

