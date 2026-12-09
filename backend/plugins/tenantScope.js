const { AsyncLocalStorage } = require("node:async_hooks");
const mongoose = require("mongoose");

const tenantStorage = new AsyncLocalStorage();

class TenantScopeError extends Error {
  constructor(message = "The requested record is outside your tenant scope") {
    super(message);
    this.name = "TenantScopeError";
    this.status = 404;
  }
}

const getTenantContext = () => tenantStorage.getStore() || null;

const withTenantContext = (context, callback) =>
  tenantStorage.run(context, callback);

const sameId = (left, right) =>
  left != null && right != null && String(left) === String(right);

const sameTenantValue = (left, right) =>
  (left == null && right == null) || sameId(left, right);

const assertTenantValue = (actual, expected) => {
  if (actual != null && !sameId(actual, expected)) throw new TenantScopeError();
};

const tenantFilter = (filter = {}, context = getTenantContext(), options = {}) => {
  if (!context?.organizationId) return filter;

  if (options.globalReadable) {
    if (sameTenantValue(filter.organizationId, context.organizationId)) return filter;
    return {
      $and: [
        filter,
        { $or: [{ organizationId: context.organizationId }, { organizationId: null }] },
      ],
    };
  }

  const tenantPredicate = {};
  if (!sameTenantValue(filter.organizationId, context.organizationId)) {
    tenantPredicate.organizationId = context.organizationId;
  }
  if (options.branchScoped !== false && !context.organizationWide) {
    if (options.branchMembershipField && context.branchId &&
        !sameTenantValue(filter.branchId, context.branchId)) {
      tenantPredicate.$or = [
        { branchId: context.branchId },
        { [options.branchMembershipField]: context.branchId },
      ];
    } else if (!sameTenantValue(filter.branchId, context.branchId || null)) {
      tenantPredicate.branchId = context.branchId || null;
    }
  }
  if (!Object.keys(tenantPredicate).length) return filter;
  return { $and: [filter, tenantPredicate] };
};

const assignTenantFields = (document, context, options = {}) => {
  if (!context?.organizationId) return document;
  assertTenantValue(document.organizationId, context.organizationId);
  document.organizationId = context.organizationId;
  if (options.branchScoped === false) {
    document.branchId = null;
    document.schoolId = null;
    return document;
  }
  const isBranchMember = options.branchMembershipField &&
    context.branchId &&
    Array.isArray(document[options.branchMembershipField]) &&
    document[options.branchMembershipField].some((id) => sameId(id, context.branchId));
  if (
    isBranchMember &&
    ((document.branchId != null && !sameId(document.branchId, context.branchId)) ||
      (document.schoolId != null && !sameId(document.schoolId, context.branchId)))
  ) {
    return document;
  }
  assertTenantValue(document.branchId, context.branchId);
  assertTenantValue(document.schoolId, context.branchId);
  document.branchId = context.branchId || null;
  if (document.schoolId == null && context.branchId) {
    document.schoolId = context.branchId;
  }
  return document;
};

const updateTenantFields = (update, context, options) => {
  if (!context?.organizationId || !update) return update;
  const tenantValues = { organizationId: context.organizationId };
  if (options.branchScoped !== false) {
    if (!options.branchMembershipField) {
      tenantValues.branchId = context.branchId || null;
      if (context.branchId) tenantValues.schoolId = context.branchId;
    }
  } else {
    tenantValues.branchId = null;
    tenantValues.schoolId = null;
  }
  if (Array.isArray(update)) return [...update, { $set: tenantValues }];

  const scoped = {
    ...update,
    ...(update.$unset ? { $unset: { ...update.$unset } } : {}),
  };
  const set = { ...(scoped.$set || {}) };
  const organizationId = set.organizationId ?? scoped.organizationId;
  const branchId = set.branchId ?? scoped.branchId;
  assertTenantValue(organizationId, context.organizationId);

  if (options.branchScoped !== false) {
    assertTenantValue(branchId, context.branchId);
    assertTenantValue(set.schoolId ?? scoped.schoolId, context.branchId);
  }
  delete scoped.organizationId;
  delete scoped.branchId;
  delete scoped.schoolId;
  delete scoped.$set;
  const tenantFields = ["organizationId", "branchId", "schoolId"];
  for (const [operator, values] of Object.entries(scoped)) {
    if (!operator.startsWith("$") || !values || typeof values !== "object" || Array.isArray(values)) continue;
    if (operator === "$rename") {
      for (const [source, target] of Object.entries(values)) {
        if (tenantFields.includes(source) || tenantFields.includes(target)) {
          throw new TenantScopeError();
        }
      }
    }
    for (const field of tenantFields) {
      if (Object.prototype.hasOwnProperty.call(values, field)) {
        if (operator === "$unset") throw new TenantScopeError();
        const expected = field === "organizationId"
          ? context.organizationId
          : options.branchScoped === false
            ? null
            : context.branchId;
        assertTenantValue(values[field], expected);
      }
      delete values[field];
    }
    if (!Object.keys(values).length) delete scoped[operator];
  }
  if (scoped.$unset && !Object.keys(scoped.$unset).length) delete scoped.$unset;
  if (options.branchMembershipField && options.branchScoped !== false) {
    scoped.$setOnInsert = {
      ...(scoped.$setOnInsert || {}),
      branchId: context.branchId || null,
      schoolId: context.branchId || null,
    };
  }
  scoped.$set = { ...set, ...tenantValues };
  return scoped;
};

const schemaHasIndex = (schema, keys) => schema.indexes().some(([existingKeys]) => {
  const fields = Object.keys(keys);
  return fields.length === Object.keys(existingKeys).length &&
    fields.every((field) => existingKeys[field] === keys[field]);
});

const scopeOperation = function scopeOperation(options) {
  const context = getTenantContext();
  if (!context) return;
  this.setQuery(tenantFilter(this.getQuery(), context, options));
  if (/^(update|findOneAndUpdate|replace)/.test(this.op)) {
    const update = this.getUpdate();
    if (/replace/.test(this.op) && !Array.isArray(update)) {
      this.setUpdate(assignTenantFields(update, context, options));
    } else {
      this.setUpdate(updateTenantFields(update, context, options));
    }
  }
};

const tenantScopePlugin = (schema, options = {}) => {
  if (
    schema.options.tenantScope === false ||
    schema.options._id === false ||
    !schema.options.timestamps
  ) return;

  const pluginOptions = {
    branchScoped: schema.options.tenantBranchScoped !== false,
    globalReadable: Boolean(schema.options.tenantGlobalReadable),
    branchMembershipField: schema.options.tenantBranchMembershipField,
    ...options,
  };
  const tenantFields = {};
  if (!schema.path("organizationId")) {
    tenantFields.organizationId = {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      index: true,
    };
  }
  if (!schema.path("branchId")) {
    tenantFields.branchId = {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      index: true,
    };
  }
  if (Object.keys(tenantFields).length) schema.add(tenantFields);
  const tenantIndex = { organizationId: 1, branchId: 1 };
  if (!schemaHasIndex(schema, tenantIndex)) schema.index(tenantIndex);

  schema.pre("save", function scopeSave() {
    assignTenantFields(this, getTenantContext(), pluginOptions);
  });

  for (const operation of [
    "find",
    "findOne",
    "countDocuments",
    "distinct",
    "updateOne",
    "updateMany",
    "findOneAndUpdate",
    "findOneAndReplace",
    "findOneAndDelete",
    "deleteOne",
    "deleteMany",
    "replaceOne",
  ]) {
    schema.pre(operation, function scopeQuery() {
      scopeOperation.call(this, pluginOptions);
    });
  }

  schema.pre("estimatedDocumentCount", function rejectUnscopedCount() {
    if (getTenantContext()) {
      throw new TenantScopeError("Use a tenant-scoped count query");
    }
  });

  schema.pre("aggregate", function scopeAggregate() {
    const context = getTenantContext();
    if (!context) return;
    const match = tenantFilter({}, context, pluginOptions);
    const pipeline = this.pipeline();
    if (pipeline.some((stage) => stage.$out || stage.$merge)) {
      throw new TenantScopeError("Tenant-scoped aggregation cannot write to another collection");
    }
    if (pipeline[0]?.$geoNear) pipeline.splice(1, 0, { $match: match });
    else pipeline.unshift({ $match: match });
  });

  schema.pre("insertMany", function scopeInsertMany(documents) {
    const context = getTenantContext();
    if (context) documents.forEach((document) =>
      assignTenantFields(document, context, pluginOptions),
    );
  });

  schema.pre("bulkWrite", function scopeBulkWrite(operations) {
    const context = getTenantContext();
    if (context) {
      operations.forEach((operation) => {
        const [name, definition] = Object.entries(operation)[0] || [];
        if (!definition) return;
        if (name === "insertOne") {
          assignTenantFields(definition.document, context, pluginOptions);
        } else {
          definition.filter = tenantFilter(definition.filter, context, pluginOptions);
          if (definition.update) {
            definition.update = updateTenantFields(
              definition.update,
              context,
              pluginOptions,
            );
          }
          if (definition.replacement) {
            assignTenantFields(definition.replacement, context, pluginOptions);
          }
        }
      });
    }
  });
};

module.exports = {
  TenantScopeError,
  assignTenantFields,
  getTenantContext,
  tenantFilter,
  tenantScopePlugin,
  updateTenantFields,
  withTenantContext,
};
