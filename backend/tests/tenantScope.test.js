const assert = require("node:assert/strict");
const test = require("node:test");
const {
  TenantScopeError,
  assignTenantFields,
  tenantFilter,
  updateTenantFields,
  withTenantContext,
} = require("../plugins/tenantScope");

const organizationId = "65a000000000000000000001";
const branchId = "65a000000000000000000002";
const otherId = "65a000000000000000000003";

test("tenant filters preserve query predicates and bind both tenant identifiers", () => {
  const filter = withTenantContext(
    { organizationId, branchId },
    () => tenantFilter({ _id: otherId, active: true }),
  );
  assert.deepEqual(filter, {
    $and: [
      { _id: otherId, active: true },
      { organizationId, branchId },
    ],
  });
});

test("tenant filters do not repeat already-matching scope fields", () => {
  const filter = withTenantContext(
    { organizationId, branchId },
    () => tenantFilter({ organizationId, branchId, name: "Casual" }),
  );
  assert.deepEqual(filter, { organizationId, branchId, name: "Casual" });
});

test("user tenant filters include accounts explicitly assigned to the active branch", () => {
  const filter = withTenantContext(
    { organizationId, branchId },
    () => tenantFilter(
      { role: "teacher" },
      undefined,
      { branchScoped: true, branchMembershipField: "branchIds" },
    ),
  );
  assert.deepEqual(filter, {
    $and: [
      { role: "teacher" },
      {
        organizationId,
        $or: [{ branchId }, { branchIds: branchId }],
      },
    ],
  });
});

test("organization-level role queries allow only the current organization and global roles", () => {
  const filter = withTenantContext(
    { organizationId, branchId },
    () => tenantFilter(
      { name: "Teacher" },
      undefined,
      { branchScoped: false, globalReadable: true },
    ),
  );
  assert.deepEqual(filter, {
    $and: [
      { name: "Teacher" },
      { $or: [{ organizationId }, { organizationId: null }] },
    ],
  });
});

test("tenant document writes assign scope and reject cross-tenant identifiers", () => {
  const context = { organizationId, branchId };
  const document = withTenantContext(context, () =>
    assignTenantFields({ name: "Tenant record" }, context),
  );
  assert.equal(String(document.organizationId), organizationId);
  assert.equal(String(document.branchId), branchId);
  assert.equal(String(document.schoolId), branchId);
  assert.throws(
    () => withTenantContext(context, () =>
      assignTenantFields({ organizationId: otherId }, context),
    ),
    TenantScopeError,
  );
  assert.throws(
    () => withTenantContext(context, () =>
      assignTenantFields({ schoolId: otherId }, context),
    ),
    TenantScopeError,
  );
});

test("assigned users retain their home branch when saved from another allowed branch", () => {
  const context = { organizationId, branchId };
  const user = {
    organizationId,
    branchId: otherId,
    schoolId: otherId,
    branchIds: [otherId, branchId],
  };
  const saved = withTenantContext(context, () =>
    assignTenantFields(user, context, {
      branchScoped: true,
      branchMembershipField: "branchIds",
    }),
  );
  assert.equal(String(saved.branchId), otherId);
  assert.equal(String(saved.schoolId), otherId);
  assert.equal(String(saved.organizationId), organizationId);
  assert.throws(
    () => withTenantContext(context, () =>
      assignTenantFields(
        { organizationId, branchId: otherId, schoolId: otherId, branchIds: [otherId] },
        context,
        { branchScoped: true, branchMembershipField: "branchIds" },
      ),
    ),
    TenantScopeError,
  );
});

test("tenant updates cannot change tenant IDs, including aggregation pipelines", () => {
  const context = { organizationId, branchId };
  const update = withTenantContext(context, () =>
    updateTenantFields(
      {
        $set: { name: "Updated" },
        $setOnInsert: { organizationId, branchId, schoolId: branchId },
      },
      context,
      { branchScoped: true },
    ),
  );
  assert.equal(String(update.$set.organizationId), organizationId);
  assert.equal(String(update.$set.branchId), branchId);
  assert.equal(String(update.$set.schoolId), branchId);
  assert.equal("$setOnInsert" in update, false);
  assert.deepEqual(
    withTenantContext(context, () =>
      updateTenantFields([{ $set: { organizationId: otherId } }], context, { branchScoped: true }),
    ),
    [{ $set: { organizationId: otherId } }, { $set: { organizationId, branchId, schoolId: branchId } }],
  );
  assert.throws(
    () => withTenantContext(context, () =>
      updateTenantFields({ $setOnInsert: { organizationId: otherId } }, context, { branchScoped: true }),
    ),
    TenantScopeError,
  );
  assert.throws(
    () => withTenantContext(context, () =>
      updateTenantFields({ $unset: { branchId: 1 } }, context, { branchScoped: true }),
    ),
    TenantScopeError,
  );
});

test("organization-level records never retain a branch or legacy school ID", () => {
  const context = { organizationId, branchId };
  const document = withTenantContext(context, () =>
    assignTenantFields({ branchId, schoolId: branchId }, context, { branchScoped: false }),
  );
  assert.equal(document.branchId, null);
  assert.equal(document.schoolId, null);
});
