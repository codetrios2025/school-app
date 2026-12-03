const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
require("../plugins/registerTenantPlugin");
const mongoose = require("mongoose");

const { seedSystemRoles } = require("../seeds/roleSeed");
const { MODULES } = require("../constants/rolePermissions");
const { withTenantContext } = require("../plugins/tenantScope");
const Organization = require("../models/Organization");
const Branch = require("../models/Branch");
const Plan = require("../models/Plan");
const Subscription = require("../models/Subscription");
const PlatformInvoice = require("../models/PlatformInvoice");
const SupportTicket = require("../models/SupportTicket");
const User = require("../models/User");
const Role = require("../models/Role");
const Student = require("../models/Student");
const Class = require("../models/Class");
const Subject = require("../models/Subject");
const TeacherAssignment = require("../models/TeacherAssignment");
const AcademicYear = require("../models/AcademicYear");

const TEMP_PASSWORD = "Demo@12345";
const DEMO_YEAR = "2026-27";

const planDefinitions = [
  {
    name: "Trial",
    description: "14-day trial for evaluating the school platform",
    price: 0,
    billingCycle: "monthly",
    trialDays: 14,
    limits: { branches: 1, students: 100, teachers: 20, storageGb: 5 },
    includedModules: MODULES.filter((module) =>
      ["dashboard", "classes", "subjects", "students", "teachers", "assignments", "attendance", "timetable", "fees", "exams", "results", "notifications"].includes(module)),
  },
  {
    name: "Standard",
    description: "Standard school operations across multiple branches",
    price: 4999,
    billingCycle: "monthly",
    trialDays: 14,
    limits: { branches: 5, students: 1500, teachers: 150, storageGb: 25 },
    includedModules: MODULES.filter((module) => !["organization", "subscription", "support", "portal"].includes(module)),
  },
  {
    name: "Premium",
    description: "Unlimited school operations and advanced reporting",
    price: 9999,
    billingCycle: "monthly",
    trialDays: 30,
    limits: { branches: 100, students: 10000, teachers: 1000, storageGb: 250 },
    includedModules: MODULES,
  },
];

const upsertPlan = async (definition) => {
  return Plan.findOneAndUpdate(
    { name: definition.name, billingCycle: definition.billingCycle },
    { $set: { ...definition, isUnlimited: definition.name === "Premium", isActive: true } },
    { upsert: true, returnDocument: "after", runValidators: true },
  );
};

const upsertOrganization = async (values) =>
  Organization.findOneAndUpdate(
    { slug: values.slug },
    { $set: values },
    { upsert: true, returnDocument: "after", runValidators: true },
  );

const upsertBranch = async (organization, values) =>
  Branch.findOneAndUpdate(
    { organizationId: organization._id, slug: values.slug },
    { $set: { ...values, organizationId: organization._id } },
    { upsert: true, returnDocument: "after", runValidators: true },
  );

const findRole = async (organizationId, name) =>
  Role.findOne({ organizationId, name, isSystem: true });

const upsertTenantUser = async ({ organizationId, branchId, email, name, role, roleId, password = TEMP_PASSWORD, teacherProfile }) => {
  let user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    await withTenantContext({ organizationId, branchId }, async () => {
      user = await User.create({
        name,
        email: email.toLowerCase(),
        password,
        role,
        roleId,
        organizationId,
        branchId,
        schoolId: branchId,
        status: "active",
        mustChangePassword: true,
        ...(teacherProfile ? { teacherProfile } : {}),
      });
    });
  } else {
    await withTenantContext({ organizationId, branchId }, async () => {
      user.name = name;
      user.role = role;
      user.roleId = roleId;
      user.organizationId = organizationId;
      user.branchId = branchId;
      user.schoolId = branchId;
      user.status = "active";
      user.mustChangePassword = true;
      user.password = password;
      if (teacherProfile) user.teacherProfile = teacherProfile;
      await user.save();
    });
  }
  return user;
};

const upsertAcademicYear = async (organizationId, branchId) =>
  withTenantContext({ organizationId, branchId }, async () =>
    AcademicYear.findOneAndUpdate(
      { schoolId: branchId, name: DEMO_YEAR },
      {
        $set: {
          organizationId,
          branchId,
          schoolId: branchId,
          name: DEMO_YEAR,
          startDate: new Date("2026-04-01T00:00:00.000Z"),
          endDate: new Date("2027-03-31T23:59:59.000Z"),
          isCurrent: true,
          status: "active",
        },
      },
      { upsert: true, returnDocument: "after", runValidators: true },
    ));

const seedBranchDemoData = async ({ organization, branch, prefix, index }) => {
  const organizationId = organization._id;
  const branchId = branch._id;
  const academicYear = await upsertAcademicYear(organizationId, branchId);
  const teacherRole = await findRole(organizationId, "Teacher");
  const studentRole = await findRole(organizationId, "Student");
  const subjects = [];
  const classes = [];
  const teachers = [];

  await withTenantContext({ organizationId, branchId }, async () => {
    for (const subjectName of ["Mathematics", "English"]) {
      subjects.push(await Subject.findOneAndUpdate(
        { name: subjectName },
        { $set: { name: subjectName, organizationId, branchId } },
        { upsert: true, returnDocument: "after", runValidators: true },
      ));
    }

    for (let classNumber = 1; classNumber <= 2; classNumber += 1) {
      const className = `Grade ${classNumber}`;
      classes.push(await Class.findOneAndUpdate(
        { className, section: "A" },
        { $set: { className, section: "A", organizationId, branchId } },
        { upsert: true, returnDocument: "after", runValidators: true },
      ));
    }
  });

  for (let teacherNumber = 1; teacherNumber <= 2; teacherNumber += 1) {
    const email = `${prefix}.teacher${teacherNumber}@demo.edusmart.local`;
    const employeeId = `DEMO-${String(index).padStart(2, "0")}-T${teacherNumber}`;
    const teacher = await upsertTenantUser({
      organizationId,
      branchId,
      email,
      name: `Demo Teacher ${index}-${teacherNumber}`,
      role: "teacher",
      roleId: teacherRole._id,
      teacherProfile: {
        employeeId,
        phone: `900000${String(index).padStart(2, "0")}${teacherNumber}`,
        designation: "Subject Teacher",
        employmentType: "full_time",
      },
    });
    teachers.push(teacher);
  }

  await withTenantContext({ organizationId, branchId }, async () => {
    for (let teacherIndex = 0; teacherIndex < 2; teacherIndex += 1) {
      await TeacherAssignment.findOneAndUpdate(
        {
          teacherId: teachers[teacherIndex]._id,
          classId: classes[teacherIndex]._id,
          subjectId: subjects[teacherIndex]._id,
          academicYearId: academicYear._id,
        },
        {
          $set: {
            title: "Demo teaching assignment",
            teacherId: teachers[teacherIndex]._id,
            classId: classes[teacherIndex]._id,
            subjectId: subjects[teacherIndex]._id,
            academicYearId: academicYear._id,
            organizationId,
            branchId,
          },
        },
        { upsert: true, returnDocument: "after", runValidators: true },
      );
    }

    await Class.updateOne(
      { _id: classes[0]._id },
      { $set: { classTeacherId: teachers[0]._id } },
    );
  });

  for (let studentNumber = 1; studentNumber <= 2; studentNumber += 1) {
    const email = `${prefix}.student${studentNumber}@demo.edusmart.local`;
    const studentUser = await upsertTenantUser({
      organizationId,
      branchId,
      email,
      name: `Demo Student ${index}-${studentNumber}`,
      role: "student",
      roleId: studentRole._id,
      password: TEMP_PASSWORD,
    });
    await withTenantContext({ organizationId, branchId }, async () => {
      await Student.findOneAndUpdate(
        { userId: studentUser._id },
        {
          $set: {
            userId: studentUser._id,
            admissionNo: `DEMO-${String(index).padStart(2, "0")}-${studentNumber}`,
            rollNumber: String(studentNumber),
            classId: classes[studentNumber - 1]._id,
            parentName: `Demo Parent ${index}-${studentNumber}`,
            parentEmail: `${prefix}.parent${studentNumber}@demo.edusmart.local`,
            contactNumber: `911000${String(index).padStart(2, "0")}${studentNumber}`,
            status: "active",
            organizationId,
            branchId,
          },
        },
        { upsert: true, returnDocument: "after", runValidators: true },
      );
    });
  }

  return {
    teachers,
    students: [1, 2].map((number) => `${prefix}.student${number}@demo.edusmart.local`),
  };
};

const run = async () => {
  const mongoUri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!mongoUri) throw new Error("MONGO_URI (or MONGODB_URI) is required");
  if (process.env.NODE_ENV === "production") {
    throw new Error("Demo seeding is disabled in production");
  }

  await mongoose.connect(mongoUri);

  const plans = {};
  for (const definition of planDefinitions) {
    plans[definition.name] = await upsertPlan(definition);
  }

  const demoLogins = [];
  const organizationA = await upsertOrganization({
    name: "Demo School Group",
    slug: "demo-school-group",
    type: "group",
    contactName: "Demo Group Administrator",
    contactEmail: "admin@demo-school-group.local",
    status: "active",
  });
  await seedSystemRoles(organizationA._id);
  const orgAdminRoleA = await findRole(organizationA._id, "Org Admin");
  const orgAdminA = await upsertTenantUser({
    organizationId: organizationA._id,
    branchId: null,
    email: "orgadmin@demo-school-group.local",
    name: "Demo Group Org Admin",
    role: "admin",
    roleId: orgAdminRoleA._id,
  });
  demoLogins.push({ organization: organizationA.name, role: "Org Admin", email: orgAdminA.email });

  const branchesA = [];
  for (const [index, branchValues] of [
    { name: "Main Campus", slug: "demo-main-campus", isMain: true },
    { name: "North Campus", slug: "demo-north-campus", isMain: false },
    { name: "South Campus", slug: "demo-south-campus", isMain: false },
  ].entries()) {
    const branch = await upsertBranch(organizationA, branchValues);
    branchesA.push(branch);
    await seedBranchDemoData({
      organization: organizationA,
      branch,
      prefix: `demo.group${index + 1}`,
      index: index + 1,
    });
  }

  const organizationB = await upsertOrganization({
    name: "Demo Independent School",
    slug: "demo-independent-school",
    type: "independent",
    contactName: "Demo School Administrator",
    contactEmail: "admin@demo-independent.local",
    status: "active",
  });
  await seedSystemRoles(organizationB._id);
  const orgAdminRoleB = await findRole(organizationB._id, "Org Admin");
  const orgAdminB = await upsertTenantUser({
    organizationId: organizationB._id,
    branchId: null,
    email: "orgadmin@demo-independent.local",
    name: "Demo Independent Org Admin",
    role: "admin",
    roleId: orgAdminRoleB._id,
  });
  demoLogins.push({ organization: organizationB.name, role: "Org Admin", email: orgAdminB.email });

  const branchB = await upsertBranch(organizationB, {
    name: "Main Campus",
    slug: "demo-main-campus",
    isMain: true,
  });
  await seedBranchDemoData({
    organization: organizationB,
    branch: branchB,
    prefix: "demo.independent",
    index: 4,
  });

  const now = new Date();
  const standardEnd = new Date(now);
  standardEnd.setFullYear(standardEnd.getFullYear() + 1);
  await Subscription.findOneAndUpdate(
    { organizationId: organizationA._id },
    {
      $set: {
        organizationId: organizationA._id,
        planId: plans.Standard._id,
        status: "active",
        startDate: now,
        endDate: standardEnd,
        renewsAt: standardEnd,
      },
    },
    { upsert: true, returnDocument: "after", runValidators: true },
  );

  const trialEnd = new Date(now);
  trialEnd.setDate(trialEnd.getDate() + 14);
  await Subscription.findOneAndUpdate(
    { organizationId: organizationB._id },
    {
      $set: {
        organizationId: organizationB._id,
        planId: plans.Trial._id,
        status: "trial",
        startDate: now,
        endDate: trialEnd,
        trialEndsAt: trialEnd,
        renewsAt: trialEnd,
      },
    },
    { upsert: true, returnDocument: "after", runValidators: true },
  );

  const invoiceNumber = "DEMO-A-0001";
  const dueDate = new Date(now);
  dueDate.setDate(dueDate.getDate() + 30);
  await PlatformInvoice.findOneAndUpdate(
    { invoiceNumber },
    {
      $set: {
        organizationId: organizationA._id,
        invoiceNumber,
        currency: "INR",
        items: [{
          description: "Demo Standard plan - monthly subscription",
          quantity: 1,
          unitPrice: 4999,
          amount: 4999,
        }],
        subtotal: 4999,
        gstPercent: 18,
        gstAmount: 899.82,
        total: 5898.82,
        status: "pending",
        issuedAt: now,
        dueDate,
      },
    },
    { upsert: true, returnDocument: "after", runValidators: true },
  );

  await SupportTicket.findOneAndUpdate(
    { organizationId: organizationA._id, subject: "Demo: Branch setup assistance" },
    {
      $set: {
        organizationId: organizationA._id,
        branchId: branchesA[0]._id,
        createdBy: orgAdminA._id,
        subject: "Demo: Branch setup assistance",
        priority: "normal",
        category: "setup",
        status: "open",
        messages: [{
          authorId: orgAdminA._id,
          authorName: orgAdminA.name,
          authorType: "tenant",
          body: "Please help us review the setup for our demo branches.",
          createdAt: now,
        }],
      },
    },
    { upsert: true, returnDocument: "after", runValidators: true },
  );

  console.log("\nSaaS demo seed complete.");
  console.log(`Organizations: ${organizationA.name}, ${organizationB.name}`);
  console.log(`Branches: ${branchesA.length + 1}`);
  console.log("Plans: Trial, Standard, Premium");
  console.log("\nDemo login credentials (temporary password for all accounts):");
  for (const login of demoLogins) {
    console.log(`  ${login.organization} | ${login.role} | ${login.email} | ${TEMP_PASSWORD}`);
  }
  for (let branchNumber = 1; branchNumber <= 3; branchNumber += 1) {
    const prefix = `demo.group${branchNumber}`;
    for (let number = 1; number <= 2; number += 1) {
      console.log(`  Demo School Group | Teacher | ${prefix}.teacher${number}@demo.edusmart.local | ${TEMP_PASSWORD}`);
    }
    for (let number = 1; number <= 2; number += 1) {
      console.log(`  Demo School Group | Student | ${prefix}.student${number}@demo.edusmart.local | ${TEMP_PASSWORD}`);
    }
  }
  for (let number = 1; number <= 2; number += 1) {
    console.log(`  Demo Independent School | Teacher | demo.independent.teacher${number}@demo.edusmart.local | ${TEMP_PASSWORD}`);
  }
  for (let number = 1; number <= 2; number += 1) {
    console.log(`  Demo Independent School | Student | demo.independent.student${number}@demo.edusmart.local | ${TEMP_PASSWORD}`);
  }
};

run()
  .catch((error) => {
    console.error("SaaS demo seed failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  });
