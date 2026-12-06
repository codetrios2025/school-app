require("dotenv").config();
const mongoose = require("mongoose");
require("../plugins/registerTenantPlugin");
const {
  MODULES,
  SYSTEM_ROLE_DEFINITIONS,
} = require("../constants/rolePermissions");
const { seedModuleCatalog } = require("../seeds/platformSeed");

const MIGRATION_ID = "saas-tenancy-holychild-v1";
const LEGACY_ORGANIZATION = {
  name: "Holy Child Public School",
  slug: "holychild",
  type: "independent",
  status: "active",
};
const DATA_MODELS = [
  "User",
  "Role",
  "Class",
  "Subject",
  "Student",
  "TeacherAssignment",
  "Attendance",
  "Fee",
  "Notification",
  "AttendanceSettings",
  "AcademicYear",
  "Exam",
  "ExamType",
  "ExamSchedule",
  "GradingScheme",
  "Mark",
  "ExamResult",
  "StudentEnrollment",
  "PromotionHistory",
  "PeriodTemplate",
  "TimetableEntry",
  "Substitution",
  "ParentStudentLink",
  "PortalAssignment",
  "SchoolSettings",
];
const OBSOLETE_UNIQUE_INDEXES = {
  User: ["unique_teacher_employee_id"],
  Role: ["schoolId_1_name_1"],
  Class: ["className_1_section_1"],
  Subject: ["name_1"],
  Student: ["rollNumber_1_classId_1", "unique_admission_number"],
  TeacherAssignment: ["teacherId_1_classId_1_subjectId_1"],
  Attendance: ["classId_1_subjectId_1_date_1"],
  SchoolSettings: ["key_1"],
};

const missingField = (field) => ({
  $or: [{ [field]: { $exists: false } }, { [field]: null }],
});

const migrationFilter = (organizationId, branchScoped) => {
  const filters = [missingField("organizationId")];
  if (organizationId && branchScoped) {
    filters.push({
      organizationId,
      ...missingField("branchId"),
    });
  }
  return { $or: filters };
};

const hasCollection = async (db, name) =>
  db.listCollections({ name }, { nameOnly: true }).hasNext();

const hasLogoMetadata = (logo) =>
  Boolean(logo && Object.values(logo).some((value) => value != null && value !== ""));

const matchesIndexDefinition = (existing, [keys, options = {}]) =>
  JSON.stringify(existing.key) === JSON.stringify(keys) &&
  Boolean(existing.unique) === Boolean(options.unique) &&
  Boolean(existing.sparse) === Boolean(options.sparse) &&
  JSON.stringify(existing.partialFilterExpression || null) ===
    JSON.stringify(options.partialFilterExpression || null);

const findOrCreate = async (Model, filter, values) => {
  const existing = await Model.findOne(filter);
  if (existing) return { document: existing, created: false };
  return { document: await Model.create(values), created: true };
};

const getUnlimitedPlan = async (Plan) => {
  const existing = await Plan.findOne({
    name: /^Legacy Unlimited(?:\s|$)/i,
  }).sort({ createdAt: 1 });
  if (existing) {
    let updated = false;
    if (!existing.isSystem) {
      existing.isSystem = true;
      updated = true;
    }
    if (!existing.isUnlimited) {
      existing.isUnlimited = true;
      updated = true;
    }
    if (!existing.isActive) {
      existing.isActive = true;
      updated = true;
    }
    if (updated) await existing.save();
    return { plan: existing, created: false };
  }

  let name = "Legacy Unlimited";
  let suffix = 1;
  while (await Plan.exists({ name, billingCycle: "yearly" })) {
    name = `Legacy Unlimited ${++suffix}`;
  }
  const plan = await Plan.create({
    name,
    description: "Unlimited plan for migrated school data",
    price: 0,
    billingCycle: "yearly",
    trialDays: 0,
    limits: {
      branches: 1000000,
      students: 1000000,
      teachers: 1000000,
      storageGb: 1000000,
    },
    includedModules: MODULES,
    isUnlimited: true,
    isSystem: true,
    isActive: true,
  });
  return { plan, created: true };
};

const run = async () => {
  const apply = process.argv.includes("--apply");
  const mongoUri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!mongoUri) throw new Error("MONGO_URI (or MONGODB_URI) is required");

  await mongoose.connect(mongoUri);
  const db = mongoose.connection.db;
  const Organization = require("../models/Organization");
  const Branch = require("../models/Branch");
  const Plan = require("../models/Plan");
  const Subscription = require("../models/Subscription");
  const ModuleCatalog = require("../models/ModuleCatalog");
  const SchoolSettings = require("../models/SchoolSettings");
  const Role = require("../models/Role");
  const migrationLogCollection = db.collection("saasmigrationlogs");
  const existingOrganization =
    (await Organization.findOne({ slug: LEGACY_ORGANIZATION.slug })) ||
    (await Organization.findOne({ name: LEGACY_ORGANIZATION.name }));
  const existingMigrationLog = await migrationLogCollection.findOne({
    _id: MIGRATION_ID,
  });
  const legacySettings = await db
    .collection(SchoolSettings.collection.name)
    .findOne({}, { sort: { createdAt: 1 } });

  const recordsToMigrate = {};
  for (const modelName of DATA_MODELS) {
    const Model = require(`../models/${modelName}`);
    const collectionName = Model.collection.name;
    const exists = await hasCollection(db, collectionName);
    recordsToMigrate[collectionName] = exists
      ? await db
          .collection(collectionName)
          .countDocuments(
            migrationFilter(existingOrganization?._id, modelName !== "Role"),
          )
      : 0;
  }

  console.log(
    JSON.stringify(
      {
        mode: apply ? "apply" : "dry-run",
        database: db.databaseName,
        existingMigrationLog: Boolean(existingMigrationLog),
        organizationCount: await db.collection("organizations").countDocuments({}),
        branchCount: await db.collection("branches").countDocuments({}),
        recordsToMigrate,
      },
      null,
      2,
    ),
  );
  if (!apply) {
    console.log("No changes made. Review the counts, back up the database, then rerun with --apply.");
    return;
  }

  const duplicateLegacyRoles = await Role.aggregate([
    {
      $match: {
        $or: [
          { organizationId: { $exists: false } },
          { organizationId: null },
          ...(existingOrganization
            ? [{ organizationId: existingOrganization._id }]
            : []),
        ],
      },
    },
    { $group: { _id: "$name", count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $limit: 1 },
  ]);
  if (duplicateLegacyRoles.length) {
    throw new Error(
      `Duplicate legacy role name "${duplicateLegacyRoles[0]._id}" prevents the unique organization-role index. No role names were changed; resolve the duplicate before retrying.`,
    );
  }
  await Promise.all(
    [Organization, Branch, Plan, Subscription, ModuleCatalog].map((Model) =>
      Model.createIndexes(),
    ),
  );

  const organizationValues = {
    ...LEGACY_ORGANIZATION,
    name: legacySettings?.schoolName || LEGACY_ORGANIZATION.name,
    ...(legacySettings?.email ? { contactEmail: legacySettings.email } : {}),
    ...(legacySettings?.phone ? { contactPhone: legacySettings.phone } : {}),
  };
  const organizationResult = await findOrCreate(
    Organization,
    {
      $or: [
        { slug: LEGACY_ORGANIZATION.slug },
        { name: LEGACY_ORGANIZATION.name },
      ],
    },
    organizationValues,
  );
  const organization = organizationResult.document;

  const existingBranch = await Branch.findOne({
    organizationId: organization._id,
    $or: [{ isMain: true }, { slug: "main-campus" }],
  });
  const branchValues = {
    organizationId: organization._id,
    name: "Main Campus",
    slug: "main-campus",
    isMain: true,
    status: "active",
    ...(legacySettings?.address ? { address: legacySettings.address } : {}),
    ...(legacySettings?.phone ? { phone: legacySettings.phone } : {}),
    ...(legacySettings?.email ? { email: legacySettings.email } : {}),
    ...(hasLogoMetadata(legacySettings?.logo)
      ? { logo: legacySettings.logo }
      : {}),
  };
  const branchResult = existingBranch
    ? { document: existingBranch, created: false }
    : await findOrCreate(
        Branch,
        { organizationId: organization._id, slug: "main-campus" },
        branchValues,
      );
  const branch = branchResult.document;

  const organizationUpdates = {};
  if (!organization.contactEmail && legacySettings?.email) {
    organizationUpdates.contactEmail = legacySettings.email;
  }
  if (!organization.contactPhone && legacySettings?.phone) {
    organizationUpdates.contactPhone = legacySettings.phone;
  }
  if (Object.keys(organizationUpdates).length) {
    Object.assign(organization, organizationUpdates);
    await organization.save();
  }
  const organizationSettingsCopied = [
    ...(organizationResult.created
      ? [
          "name",
          ...(legacySettings?.email ? ["contactEmail"] : []),
          ...(legacySettings?.phone ? ["contactPhone"] : []),
        ]
      : []),
    ...Object.keys(organizationUpdates),
  ];

  const branchUpdates = {};
  if (!branch.address && legacySettings?.address) {
    branchUpdates.address = legacySettings.address;
  }
  if (!branch.phone && legacySettings?.phone) branchUpdates.phone = legacySettings.phone;
  if (!branch.email && legacySettings?.email) branchUpdates.email = legacySettings.email;
  if (!hasLogoMetadata(branch.logo) && hasLogoMetadata(legacySettings?.logo)) {
    branchUpdates.logo = legacySettings.logo;
  }
  if (Object.keys(branchUpdates).length) {
    Object.assign(branch, branchUpdates);
    await branch.save();
  }
  const branchSettingsCopied = branchResult.created
    ? ["address", "logo", "phone", "email"].filter((field) =>
        Object.prototype.hasOwnProperty.call(branchValues, field),
      )
    : Object.keys(branchUpdates);

  const planResult = await getUnlimitedPlan(Plan);
  const plan = planResult.plan;
  let subscriptionCreated = false;
  let subscription = await Subscription.findOne({ organizationId: organization._id })
    .sort({ createdAt: -1 });
  if (!subscription) {
    const startDate = new Date();
    const endDate = new Date("9999-12-31T23:59:59.999Z");
    subscription = await Subscription.create({
      organizationId: organization._id,
      planId: plan._id,
      status: "active",
      startDate,
      endDate,
      renewsAt: endDate,
    });
    subscriptionCreated = true;
  } else {
    const subscriptionUpdates = {};
    if (String(subscription.planId) !== String(plan._id)) {
      subscriptionUpdates.planId = plan._id;
    }
    if (!subscription.status) subscriptionUpdates.status = "active";
    if (!subscription.startDate || Number.isNaN(new Date(subscription.startDate).getTime())) {
      subscriptionUpdates.startDate = subscription.createdAt || new Date();
    }
    const legacyEndDate = new Date("9999-12-31T23:59:59.999Z");
    const currentEndDate = subscription.endDate ? new Date(subscription.endDate) : null;
    if (!currentEndDate || Number.isNaN(currentEndDate.getTime()) || currentEndDate.getUTCFullYear() < 9000) {
      subscriptionUpdates.endDate = legacyEndDate;
      subscriptionUpdates.renewsAt = legacyEndDate;
    }
    if (Object.keys(subscriptionUpdates).length) {
      Object.assign(subscription, subscriptionUpdates);
      await subscription.save();
    }
  }

  const organizationStatusResult = await db.collection(Organization.collection.name).updateMany(
    {
      $or: [
        { status: { $exists: false } },
        { status: null },
        { status: { $nin: ["active", "suspended"] } },
      ],
    },
    { $set: { status: "active" } },
  );
  const subscriptionRepairs = {
    subscriptionsCreated: subscriptionCreated ? 1 : 0,
    statusesSet: 0,
    endDatesCorrected: 0,
    legacyPlansAssigned: 0,
  };
  const subscriptions = await Subscription.find({}).lean();
  const validStatuses = new Set(["trial", "active", "past_due", "suspended", "cancelled"]);
  const legacyEndDate = new Date("9999-12-31T23:59:59.999Z");
  for (const existingSubscription of subscriptions) {
    const updates = {};
    const subscriptionOrganizationId = String(existingSubscription.organizationId);
    const isLegacyOrganization = subscriptionOrganizationId === String(organization._id);
    const associatedPlan = existingSubscription.planId
      ? await Plan.findById(existingSubscription.planId).lean()
      : null;
    const startDate = existingSubscription.startDate && !Number.isNaN(new Date(existingSubscription.startDate).getTime())
      ? new Date(existingSubscription.startDate)
      : new Date(existingSubscription.createdAt || Date.now());
    if (!validStatuses.has(existingSubscription.status)) {
      updates.status = existingSubscription.trialEndsAt && new Date(existingSubscription.trialEndsAt) > new Date()
        ? "trial"
        : "active";
      subscriptionRepairs.statusesSet += 1;
    }
    if (isLegacyOrganization) {
      if (String(existingSubscription.planId) !== String(plan._id)) {
        updates.planId = plan._id;
        subscriptionRepairs.legacyPlansAssigned += 1;
      }
      if (!existingSubscription.endDate || new Date(existingSubscription.endDate).getUTCFullYear() < 9000) {
        updates.endDate = legacyEndDate;
        updates.renewsAt = legacyEndDate;
        subscriptionRepairs.endDatesCorrected += 1;
      }
    } else {
      const endDate = existingSubscription.endDate ? new Date(existingSubscription.endDate) : null;
      const invalidOrLegacyLongDate = !endDate || Number.isNaN(endDate.getTime()) ||
        endDate.getTime() - startDate.getTime() > 10 * 365 * 24 * 60 * 60 * 1000;
      if (invalidOrLegacyLongDate) {
        if (existingSubscription.status === "trial" && existingSubscription.trialEndsAt &&
            !Number.isNaN(new Date(existingSubscription.trialEndsAt).getTime())) {
          updates.endDate = new Date(existingSubscription.trialEndsAt);
        } else {
          const fixedEndDate = new Date(startDate);
          if (associatedPlan?.billingCycle === "yearly") fixedEndDate.setFullYear(fixedEndDate.getFullYear() + 1);
          else fixedEndDate.setMonth(fixedEndDate.getMonth() + 1);
          updates.endDate = fixedEndDate;
        }
        updates.renewsAt = updates.endDate;
        subscriptionRepairs.endDatesCorrected += 1;
      }
    }
    if (!associatedPlan && !isLegacyOrganization) {
      const fallbackPlan = await Plan.findOne({
        isActive: true,
        isSystem: { $ne: true },
        name: { $not: /^Legacy Unlimited/i },
      }).sort({ price: 1, createdAt: 1 });
      if (!fallbackPlan) {
        throw new Error(`Organization ${subscriptionOrganizationId} has no plan and no active non-system plan is available.`);
      }
      updates.planId = fallbackPlan._id;
    }
    if (Object.keys(updates).length) {
      await Subscription.updateOne({ _id: existingSubscription._id }, { $set: updates });
    }
  }

  const allOrganizations = await Organization.find({ deletedAt: null }).select("_id").lean();
  const activeNonSystemPlan = await Plan.findOne({
    isActive: true,
    isSystem: { $ne: true },
    name: { $not: /^Legacy Unlimited/i },
  }).sort({ trialDays: -1, price: 1 });
  for (const existingOrg of allOrganizations) {
    const alreadyHasSubscription = await Subscription.exists({ organizationId: existingOrg._id });
    if (alreadyHasSubscription) continue;
    if (String(existingOrg._id) === String(organization._id)) continue;
    if (!activeNonSystemPlan) {
      throw new Error(`Organization ${existingOrg._id} has no subscription and no active non-system plan is available.`);
    }
    const startDate = new Date();
    const isTrial = activeNonSystemPlan.trialDays > 0;
    const endDate = isTrial
      ? new Date(startDate.getTime() + activeNonSystemPlan.trialDays * 24 * 60 * 60 * 1000)
      : new Date(startDate);
    if (!isTrial) {
      if (activeNonSystemPlan.billingCycle === "yearly") endDate.setFullYear(endDate.getFullYear() + 1);
      else endDate.setMonth(endDate.getMonth() + 1);
    }
    await Subscription.create({
      organizationId: existingOrg._id,
      planId: activeNonSystemPlan._id,
      status: isTrial ? "trial" : "active",
      startDate,
      endDate,
      trialEndsAt: isTrial ? endDate : undefined,
      renewsAt: endDate,
    });
    subscriptionRepairs.subscriptionsCreated += 1;
  }

  const moduleCatalogSummary = await seedModuleCatalog();
  const moduleCatalogCreated = moduleCatalogSummary.created;

  const oldSchoolIds = new Map();
  const updatedDocuments = {};
  const indexesReplaced = {};
  for (const modelName of DATA_MODELS) {
    const Model = require(`../models/${modelName}`);
    const collectionName = Model.collection.name;
    const exists = await hasCollection(db, collectionName);
    if (!exists) {
      updatedDocuments[collectionName] = 0;
      continue;
    }

    const collection = db.collection(collectionName);
    const filter = migrationFilter(organization._id, modelName !== "Role");
    const legacyIds = await collection.distinct("schoolId", {
      $and: [filter, { schoolId: { $type: "objectId" } }],
    });
    oldSchoolIds.set(collectionName, legacyIds);

    const tenantFields = {
      organizationId: { $ifNull: ["$organizationId", organization._id] },
    };
    if (modelName !== "Role") {
      tenantFields.branchId = { $ifNull: ["$branchId", branch._id] };
    }
    const result = await collection.updateMany(filter, [{ $set: tenantFields }]);
    updatedDocuments[collectionName] = result.modifiedCount || 0;

    const obsoleteIndexes = OBSOLETE_UNIQUE_INDEXES[modelName] || [];
    const indexes = await collection.indexes();
    const modelIndexes = Model.schema.indexes();
    let replacedCount = 0;
    for (const index of indexes) {
      if (!obsoleteIndexes.includes(index.name)) continue;
      const desiredIndex = modelIndexes.find(
        ([, options = {}]) => options.name === index.name,
      );
      if (desiredIndex && matchesIndexDefinition(index, desiredIndex)) continue;
      await collection.dropIndex(index.name);
      replacedCount += 1;
    }
    indexesReplaced[collectionName] = replacedCount;
  }

  const legacyIds = [...oldSchoolIds.values()].flat();
  let legacySchoolIdsAdded = 0;
  if (legacyIds.length) {
    const result = await Branch.updateOne(
      { _id: branch._id },
      { $addToSet: { legacySchoolIds: { $each: legacyIds } } },
    );
    legacySchoolIdsAdded = result.modifiedCount || 0;
  }

  const rolesBeforeSeed = await Role.countDocuments({ organizationId: organization._id });
  const existingSystemRoles = await Role.find({
    organizationId: organization._id,
    isSystem: true,
  }).lean();
  const rolesNeedSeeding = SYSTEM_ROLE_DEFINITIONS.some((definition) => {
    const role = existingSystemRoles.find((item) => item.name === definition.name);
    if (!role) return true;
    return definition.permissions.some(
      (permission) =>
        !role.permissions.some(
          (existing) =>
            existing.module === permission.module &&
            existing.action === permission.action,
        ),
    );
  });
  if (rolesNeedSeeding) {
    const { seedSystemRoles } = require("../seeds/roleSeed");
    await seedSystemRoles(organization._id);
  }
  const rolesAfterSeed = await Role.countDocuments({ organizationId: organization._id });
  const roleDocumentsCreated = rolesAfterSeed - rolesBeforeSeed;

  for (const modelName of DATA_MODELS) {
    await require(`../models/${modelName}`).createIndexes();
  }

  const marker = await migrationLogCollection.updateOne(
    { _id: MIGRATION_ID },
    {
      $setOnInsert: {
        migration: MIGRATION_ID,
        database: db.databaseName,
        organizationId: organization._id,
        branchId: branch._id,
        completedAt: new Date(),
      },
    },
    { upsert: true },
  );

  console.log(
    JSON.stringify(
      {
        mode: "apply",
        database: db.databaseName,
        resourcesCreated: {
          organizations: organizationResult.created ? 1 : 0,
          branches: branchResult.created ? 1 : 0,
          plans: planResult.created ? 1 : 0,
          subscriptions: subscriptionRepairs.subscriptionsCreated,
          systemRoles: roleDocumentsCreated,
          moduleCatalogEntries: moduleCatalogCreated,
          moduleCatalog: moduleCatalogSummary,
        },
        settingsCopied: {
          organizationFields: organizationSettingsCopied,
          branchFields: branchSettingsCopied,
        },
        updatedDocuments,
        organizationStatusesRepaired: organizationStatusResult.modifiedCount || 0,
        subscriptionRepairs,
        obsoleteIndexesReplaced: indexesReplaced,
        legacySchoolIdsAdded,
        migrationLogCreated: Boolean(marker.upsertedCount),
      },
      null,
      2,
    ),
  );
};

run()
  .catch((error) => {
    console.error("SaaS tenancy migration failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  });
