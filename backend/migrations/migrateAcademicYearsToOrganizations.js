require("dotenv").config();
require("../plugins/registerTenantPlugin");
const mongoose = require("mongoose");
const AcademicYear = require("../models/AcademicYear");
const Branch = require("../models/Branch");
const Organization = require("../models/Organization");
const User = require("../models/User");

const isObjectId = (value) => value && mongoose.Types.ObjectId.isValid(value);
const groupKey = (organizationId, name) => `${organizationId}:${String(name).trim().toLowerCase()}`;
const includesToday = (year, today) =>
  year.startDate <= today && year.endDate >= today;

const run = async () => {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required to migrate organization academic years.");
  await mongoose.connect(process.env.MONGO_URI);
  try {
    const [branches, defaultOrganization, academicYears] = await Promise.all([
      Branch.find({}).select("_id organizationId isMain legacySchoolIds").lean(),
      Organization.findOne({ slug: "holychild" }).select("_id").lean(),
      AcademicYear.collection.find({}).toArray(),
    ]);
    const branchById = new Map(branches.map((branch) => [String(branch._id), branch]));
    for (const branch of branches) {
      for (const legacyId of branch.legacySchoolIds || []) {
        branchById.set(String(legacyId), branch);
      }
    }
    const mainBranchByOrganization = new Map(
      branches.filter((branch) => branch.isMain)
        .map((branch) => [String(branch.organizationId), String(branch._id)]),
    );
    const organizationFor = (year) => {
      if (year.organizationId) return year.organizationId;
      const branchId = year.branchId || year.schoolId;
      const branch = branchId ? branchById.get(String(branchId)) : null;
      return branch?.organizationId || (!branchId ? defaultOrganization?._id : null) || null;
    };
    const candidates = academicYears
      .map((year) => ({ ...year, resolvedOrganizationId: organizationFor(year) }))
      .filter((year) => year.resolvedOrganizationId);

    const groups = new Map();
    for (const year of candidates) {
      const key = groupKey(year.resolvedOrganizationId, year.name);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(year);
    }

    const today = new Date();
    const canonicalIds = new Set();
    const oldToCanonical = new Map();
    for (const rows of groups.values()) {
      const organizationId = rows[0].resolvedOrganizationId;
      const mainBranchId = mainBranchByOrganization.get(String(organizationId));
      rows.sort((left, right) => {
        const leftIsMain = String(left.branchId || left.schoolId || "") === mainBranchId;
        const rightIsMain = String(right.branchId || right.schoolId || "") === mainBranchId;
        return Number(right.isCurrent) - Number(left.isCurrent) ||
          Number(rightIsMain) - Number(leftIsMain) ||
          Number(includesToday(right, today)) - Number(includesToday(left, today)) ||
          new Date(right.startDate) - new Date(left.startDate) ||
          String(left._id).localeCompare(String(right._id));
      });
      const canonical = rows[0];
      canonicalIds.add(String(canonical._id));
      for (const row of rows) {
        oldToCanonical.set(String(row._id), canonical._id);
      }
    }

    const organizationGroups = new Map();
    for (const rows of groups.values()) {
      const organizationId = String(rows[0].resolvedOrganizationId);
      if (!organizationGroups.has(organizationId)) organizationGroups.set(organizationId, []);
      organizationGroups.get(organizationId).push(rows[0]);
    }
    const organizationCurrent = new Map();
    for (const [organizationId, rows] of organizationGroups) {
      const currentRows = rows.filter((year) => year.isCurrent);
      let chosen = currentRows.find((year) => includesToday(year, today)) ||
        [...currentRows].sort((left, right) => new Date(right.startDate) - new Date(left.startDate))[0];
      if (!chosen) chosen = rows.find((year) => includesToday(year, today));
      if (!chosen) continue;
      organizationCurrent.set(organizationId, oldToCanonical.get(String(chosen._id)));
    }

    const summaries = {};
    for (const year of academicYears) {
      const organizationId = organizationFor(year);
      if (!organizationId) continue;
      const canonicalId = oldToCanonical.get(String(year._id)) || year._id;
      const canonical = canonicalIds.has(String(year._id));
      const isCurrent = canonical && String(organizationCurrent.get(String(organizationId)) || "") === String(year._id);
      const update = {
        organizationId,
        branchId: null,
        schoolId: null,
        isCanonical: canonical,
        isCurrent,
      };
      if (isCurrent && year.status === "upcoming") update.status = "active";
      const result = await AcademicYear.collection.updateOne(
        { _id: year._id },
        { $set: update },
      );
      summaries.academicYears = (summaries.academicYears || 0) + result.modifiedCount;

      if (!canonical || String(canonicalId) !== String(year._id)) {
        for (const [collectionName, collection] of Object.entries(mongoose.connection.collections)) {
          if (collectionName === AcademicYear.collection.collectionName) continue;
          for (const field of ["academicYearId", "fromYearId", "toYearId"]) {
            const result = await collection.updateMany(
              { [field]: year._id },
              { $set: { [field]: canonicalId } },
            );
            if (result.modifiedCount) {
              summaries[collectionName] =
                (summaries[collectionName] || 0) + result.modifiedCount;
            }
          }
        }
      }
    }

    const legacyIndexes = new Set([
      "unique_academic_year_per_school",
      "one_current_academic_year_per_school",
    ]);
    for (const index of await AcademicYear.collection.indexes()) {
      if (legacyIndexes.has(index.name)) {
        await AcademicYear.collection.dropIndex(index.name);
      }
    }
    await AcademicYear.collection.createIndex(
      { organizationId: 1, name: 1 },
      {
        unique: true,
        partialFilterExpression: { isCanonical: true, organizationId: { $type: "objectId" } },
        name: "unique_canonical_academic_year_per_organization",
      },
    );
    await AcademicYear.collection.createIndex(
      { organizationId: 1, isCurrent: 1 },
      {
        unique: true,
        partialFilterExpression: { isCurrent: true, isCanonical: true, organizationId: { $type: "objectId" } },
        name: "one_current_academic_year_per_organization",
      },
    );

    const users = await User.find({
      $and: [
        { $or: [{ branchIds: { $exists: false } }, { branchIds: { $size: 0 } }] },
        { $or: [{ branchId: { $type: "objectId" } }, { schoolId: { $type: "objectId" } }] },
      ],
    }).select("_id branchId schoolId defaultBranchId").lean();
    let usersUpdated = 0;
    for (const user of users) {
      const currentBranch = branchById.get(String(user.branchId || "")) ||
        branchById.get(String(user.schoolId || ""));
      const branchId = currentBranch?._id;
      if (!isObjectId(branchId)) continue;
      const result = await User.collection.updateOne(
        { _id: user._id, $or: [{ branchIds: { $exists: false } }, { branchIds: { $size: 0 } }] },
        {
          $set: {
            branchIds: [branchId],
            ...(user.defaultBranchId ? {} : { defaultBranchId: branchId }),
            ...(user.branchId ? {} : { branchId }),
            ...(currentBranch.organizationId ? { organizationId: currentBranch.organizationId } : {}),
            ...(user.schoolId && String(user.schoolId) !== String(branchId) ? { schoolId: branchId } : {}),
          },
        },
      );
      usersUpdated += result.modifiedCount;
    }

    console.log("Organization academic-year migration complete.", {
      academicYears: summaries.academicYears || 0,
      referencesUpdated: Object.fromEntries(
        Object.entries(summaries).filter(([name]) => name !== "academicYears"),
      ),
      usersUpdated,
      organizations: organizationGroups.size,
    });
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((error) => {
  console.error("Organization academic-year migration failed:", error.message);
  process.exitCode = 1;
});
