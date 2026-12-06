const dropGlobalAcademicYearIndexes = async (collection) => {
  const indexes = await collection.indexes().catch((error) => {
    if (error.codeName === "NamespaceNotFound") return [];
    throw error;
  });

  for (const index of indexes) {
    const fields = Object.keys(index.key || {});
    const globalUniqueKey = fields.length === 1 &&
      ["name", "isCurrent"].includes(fields[0]) &&
      index.key[fields[0]] === 1;
    if (index.unique && globalUniqueKey) {
      await collection.dropIndex(index.name);
    }
  }
};

const ensureOrganizationAcademicYearIndexes = async (collection) => {
  await collection.createIndex(
    { organizationId: 1, name: 1 },
    {
      unique: true,
      partialFilterExpression: { isCanonical: true, organizationId: { $type: "objectId" } },
      name: "unique_canonical_academic_year_per_organization",
    },
  );
  await collection.createIndex(
    { organizationId: 1, isCurrent: 1 },
    {
      unique: true,
      partialFilterExpression: { isCurrent: true, isCanonical: true, organizationId: { $type: "objectId" } },
      name: "one_current_academic_year_per_organization",
    },
  );
};

module.exports = {
  dropGlobalAcademicYearIndexes,
  ensureOrganizationAcademicYearIndexes,
};
