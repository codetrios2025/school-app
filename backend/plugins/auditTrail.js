const { getTenantContext } = require("./tenantScope");
const { auditModule, safeChanges, writeAuditEntries, writeAuditEntry } = require("../services/auditService");
const bulkAuditCaptures = new WeakMap();
const MAX_BULK_AUDIT_RECORDS = 1000;

const IGNORED_MODELS = new Set([
  "AuditEntry", "AuditSettings", "DataOperationJob", "UserNotification",
  "Notification", "DeliveryLog", "CommunicationTemplate", "CommunicationAlertSetting",
  "CommunicationSettings", "CommunicationProviderSettings", "ParentPreference",
  "TokenBlacklist", "PlatformAuditLog",
]);
const SECRET_FIELDS = /password|token|secret|credential|key/i;

const actionFor = (modelName, fields, isNew, deleted = false) => {
  if (deleted) return "delete";
  if (isNew) return "create";
  if (/User/.test(modelName) && fields.some((field) => /role|permission/i.test(field))) return "role_change";
  if (/Role/.test(modelName) && fields.some((field) => /permission/i.test(field))) return "role_change";
  if (/User/.test(modelName) && fields.some((field) => /password/i.test(field))) return "password_reset";
  if (/Exam|ExamSchedule|ExamResult/.test(modelName) && fields.some((field) => /publish|status/i.test(field))) return "publish";
  return "update";
};

const auditTrailPlugin = (schema) => {
  if (!schema.options.timestamps || !schema.path("organizationId") || schema.options.auditTrail === false) return;

  schema.pre("save", async function captureSaveState() {
    const context = getTenantContext();
    if (!context?.organizationId || IGNORED_MODELS.has(this.constructor.modelName)) return;
    const before = this.isNew
      ? null
      : await this.constructor.findOne({ _id: this._id }).lean();
    this.$locals.auditTrail = {
      context,
      isNew: this.isNew,
      changedFields: this.isNew ? [] : this.modifiedPaths(),
      fields: this.isNew
        ? Object.keys(this.toObject()).filter((field) => !SECRET_FIELDS.test(field))
        : this.modifiedPaths().filter((field) => !SECRET_FIELDS.test(field)),
      before,
    };
  });

  schema.post("save", async function writeSavedRecord(doc) {
    const captured = doc.$locals.auditTrail;
    if (!captured) return;
    delete doc.$locals.auditTrail;
    const action = actionFor(doc.constructor.modelName, captured.changedFields, captured.isNew);
    await writeAuditEntry(captured.context, {
      action,
      module: auditModule(doc.constructor.modelName),
      entityType: doc.constructor.modelName,
      entityId: doc._id,
      summary: `${captured.isNew ? "Created" : "Updated"} ${doc.constructor.modelName}`,
      before: captured.before,
      after: doc,
      fields: captured.fields,
    });
  });

  for (const operation of ["updateOne", "updateMany", "findOneAndUpdate", "deleteOne", "deleteMany", "findOneAndDelete"]) {
    schema.pre(operation, async function captureQueryState() {
      const context = getTenantContext();
      if (!context?.organizationId || IGNORED_MODELS.has(this.model.modelName)) return;
      const current = await this.model.findOne(this.getQuery()).setOptions({ skipAudit: true }).lean();
      this._auditTrailCapture = {
        context,
        before: current,
        isUpsert: Boolean(this.getOptions().upsert),
        changedFields: Object.keys(this.getUpdate()?.$set || this.getUpdate() || {}).filter((field) => !field.startsWith("$")),
        fields: Object.keys(this.getUpdate()?.$set || this.getUpdate() || {}).filter((field) => !field.startsWith("$") && !SECRET_FIELDS.test(field)),
        entityId: current?._id,
      };
    });
    schema.post(operation, async function writeQueryAudit(result) {
      const captured = this._auditTrailCapture;
      delete this._auditTrailCapture;
      if (!captured || (!captured.before && !captured.isUpsert)) return;
      const deleted = operation === "deleteOne" || operation === "deleteMany" || operation === "findOneAndDelete";
      if (!captured.isUpsert && !deleted && result?.matchedCount === 0 && result?.n === 0) return;
      const after = deleted
        ? null
        : await this.model.findOne(this.getQuery()).setOptions({ skipAudit: true }).lean();
      if (!captured.before && !after) return;
      await writeAuditEntry(captured.context, {
        action: actionFor(this.model.modelName, captured.changedFields, !captured.before, deleted),
        module: auditModule(this.model.modelName),
        entityType: this.model.modelName,
        entityId: captured.entityId || after?._id,
        summary: `${deleted ? "Deleted" : captured.before ? "Updated" : "Created"} ${this.model.modelName}`,
        before: captured.before,
        after,
        fields: captured.fields,
      });
    });
  }

  schema.pre("bulkWrite", async function captureBulkWrite(operations) {
    const context = getTenantContext();
    if (!context?.organizationId || IGNORED_MODELS.has(this.modelName)) return;
    const captures = [];
    for (const operation of operations) {
      const [kind, definition] = Object.entries(operation)[0] || [];
      if (!kind || !definition) continue;
      if (kind === "insertOne") {
        definition.document._id ||= new this.base.Types.ObjectId();
        captures.push({ kind, document: definition.document });
        continue;
      }
      const filter = definition.filter || {};
      const before = await this.find(filter).limit(MAX_BULK_AUDIT_RECORDS).lean();
      const update = definition.update || definition.replacement || {};
      const changedFields = Object.keys(update.$set || update)
        .filter((field) => !field.startsWith("$"));
      captures.push({
        kind,
        filter,
        before,
        isUpsert: Boolean(definition.upsert),
        changedFields,
        fields: changedFields.filter((field) => !SECRET_FIELDS.test(field)),
      });
    }
    if (!captures.length) return;
    const byModel = bulkAuditCaptures.get(context) || new Map();
    const queue = byModel.get(this.modelName) || [];
    queue.push(captures);
    byModel.set(this.modelName, queue);
    bulkAuditCaptures.set(context, byModel);
  });

  schema.post("bulkWrite", async function writeBulkAudit() {
    const context = getTenantContext();
    if (!context) return;
    const byModel = bulkAuditCaptures.get(context);
    const queue = byModel?.get(this.modelName);
    const captures = queue?.shift();
    if (!captures) return;
    if (!queue.length) byModel.delete(this.modelName);
    if (!byModel.size) bulkAuditCaptures.delete(context);

    const entries = [];
    for (const capture of captures) {
      const deleted = capture.kind === "deleteOne" || capture.kind === "deleteMany";
      let before = capture.before || [];
      let after = [];
      if (capture.kind === "insertOne") {
        after = await this.findOne({ _id: capture.document._id }).lean();
        before = [];
        if (after) {
          entries.push({
            action: "create",
            module: auditModule(this.modelName),
            entityType: this.modelName,
            entityId: after._id,
            summary: `Created ${this.modelName}`,
            after,
          });
        }
        continue;
      }
      if (!deleted && before.length) {
        after = await this.find({ _id: { $in: before.map(({ _id }) => _id) } }).lean();
      } else if (!deleted && capture.isUpsert) {
        const inserted = await this.findOne(capture.filter).lean();
        if (inserted) after = [inserted];
      }
      for (const previous of before.length ? before : after) {
        const current = deleted ? null : after.find(({ _id }) => String(_id) === String(previous._id)) || previous;
        entries.push({
          action: actionFor(this.modelName, capture.changedFields, !before.length, deleted),
          module: auditModule(this.modelName),
          entityType: this.modelName,
          entityId: previous._id,
          summary: `${deleted ? "Deleted" : before.length ? "Updated" : "Created"} ${this.modelName}`,
          before: deleted ? previous : before.length ? previous : null,
          after: current,
          fields: capture.fields,
        });
      }
    }
    await writeAuditEntries(context, entries);
  });
};

module.exports = auditTrailPlugin;
