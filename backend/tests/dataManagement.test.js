const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const storageRoot = fs.mkdtempSync(path.join(os.tmpdir(), "school-data-management-"));
process.env.PRIVATE_STORAGE_DIR = storageRoot;
require("../plugins/registerTenantPlugin");
const Organization = require("../models/Organization");
const Branch = require("../models/Branch");
const SchoolClass = require("../models/Class");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const AuditEntry = require("../models/AuditEntry");
const DataOperationJob = require("../models/DataOperationJob");
const { withTenantContext } = require("../plugins/tenantScope");
const { writeAuditEntry } = require("../services/auditService");
const {
  createBackupArchive,
  cleanupDataFiles,
  csvFor,
  exportRecords,
  readBackupArchive,
  restoreArchive,
  writeExport,
} = require("../services/dataManagement");
const controller = require("../controllers/dataManagementController");
const { createZip, readZip } = require("../utils/zipArchive");

const orgId = new mongoose.Types.ObjectId();
const otherOrgId = new mongoose.Types.ObjectId();
const branchId = new mongoose.Types.ObjectId();
const otherBranchId = new mongoose.Types.ObjectId();
const classId = new mongoose.Types.ObjectId();
const actorId = new mongoose.Types.ObjectId();
let mongo;
const yearId = new mongoose.Types.ObjectId();

const response = () => ({
  statusCode: 200,
  headers: {},
  payload: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.payload = body; return this; },
  setHeader(name, value) { this.headers[name] = value; },
  send(body) { this.payload = body; return this; },
});

before(async () => {
  mongo = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([
    Organization.init(), Branch.init(), SchoolClass.init(), Student.init(),
    StudentEnrollment.init(), AuditEntry.init(), DataOperationJob.init(),
  ]);
  await Organization.create({ _id: orgId, name: "School One", slug: "school-one" });
  await Organization.create({ _id: otherOrgId, name: "School Two", slug: "school-two" });
  await Branch.create({ _id: branchId, organizationId: orgId, name: "North", slug: "north" });
  await Branch.create({ _id: otherBranchId, organizationId: orgId, name: "South", slug: "south" });
  const userId = new mongoose.Types.ObjectId();
  await Student.collection.insertMany([
    { _id: new mongoose.Types.ObjectId(), organizationId: orgId, branchId, userId, classId, rollNumber: "1", admissionNo: "=SUM(1,1)" },
    { _id: new mongoose.Types.ObjectId(), organizationId: orgId, branchId: otherBranchId, userId, classId, rollNumber: "2" },
    { _id: new mongoose.Types.ObjectId(), organizationId: otherOrgId, branchId, userId, classId, rollNumber: "3" },
  ]);
});

after(async () => {
  if (mongo) {
    await mongoose.disconnect();
    await mongo.stop();
  }
  await fs.promises.rm(storageRoot, { recursive: true, force: true });
});

test("central Mongoose audit captures creates and updates, masking sensitive fields", async () => {
  const fixtureSchema = new mongoose.Schema(
    { name: String, password: String, accessToken: String },
    { timestamps: true },
  );
  const Fixture = mongoose.models.AuditFixture || mongoose.model("AuditFixture", fixtureSchema);
  const context = {
    organizationId: orgId,
    branchId,
    actorId,
    actorName: "Amit",
    actorRole: "Org Admin",
    ipAddress: "127.0.0.1",
    userAgent: "test-agent",
  };
  const fixtureId = await withTenantContext(context, async () => {
    const fixture = await Fixture.create({ name: "before", password: "pass-secret", accessToken: "token-secret" });
    fixture.name = "after";
    await fixture.save();
    return fixture._id;
  });
  const entries = await AuditEntry.find({ entityType: "AuditFixture", entityId: String(fixtureId) })
    .sort({ createdAt: 1 }).lean();
  assert.deepEqual(entries.map(({ action }) => action), ["create", "update"]);
  assert.equal(entries[0].actorName, "Amit");
  assert.equal(entries[1].before.name, "before");
  assert.equal(entries[1].after.name, "after");
  assert.doesNotMatch(JSON.stringify(entries), /pass-secret|token-secret|password|accessToken/i);
});

test("central Mongoose audit records upsert-created entities without leaking insert secrets", async () => {
  const fixtureSchema = new mongoose.Schema(
    { name: String, password: String },
    { timestamps: true },
  );
  const Fixture = mongoose.models.AuditUpsertFixture || mongoose.model("AuditUpsertFixture", fixtureSchema);
  const fixtureId = new mongoose.Types.ObjectId();
  await withTenantContext({
    organizationId: orgId,
    branchId,
    actorId,
    actorName: "Amit",
    actorRole: "Org Admin",
  }, async () => await Fixture.updateOne(
    { _id: fixtureId },
    { $set: { name: "created by upsert" }, $setOnInsert: { password: "never-log-this" } },
    { upsert: true },
  ));

  const entry = await AuditEntry.findOne({ entityType: "AuditUpsertFixture", entityId: String(fixtureId) }).lean();
  assert.equal(entry.action, "create");
  assert.equal(entry.after.name, "created by upsert");
  assert.doesNotMatch(JSON.stringify(entry), /never-log-this|password/i);
});

test("central Mongoose audit captures model bulk writes", async () => {
  const fixtureSchema = new mongoose.Schema(
    { name: String, password: String },
    { timestamps: true },
  );
  const Fixture = mongoose.models.AuditBulkFixture || mongoose.model("AuditBulkFixture", fixtureSchema);
  const fixtureId = new mongoose.Types.ObjectId();
  await withTenantContext({
    organizationId: orgId,
    branchId,
    actorId,
    actorName: "Amit",
    actorRole: "Org Admin",
  }, async () => {
    await Fixture.bulkWrite([
      { insertOne: { document: { _id: fixtureId, name: "bulk created", password: "bulk-secret" } } },
    ]);
    await Fixture.bulkWrite([
      { updateOne: { filter: { _id: fixtureId }, update: { $set: { name: "bulk changed" } } } },
    ]);
  });

  const entries = await AuditEntry.find({
    entityType: "AuditBulkFixture",
    entityId: String(fixtureId),
  }).sort({ createdAt: 1 }).lean();
  assert.deepEqual(entries.map(({ action }) => action), ["create", "update"]);
  assert.equal(entries[1].before.name, "bulk created");
  assert.equal(entries[1].after.name, "bulk changed");
  assert.doesNotMatch(JSON.stringify(entries), /bulk-secret|password/i);
});

test("audit records are immutable and branch administrators see only their branch", async () => {
  await writeAuditEntry({
    organizationId: orgId, branchId, actorId, actorName: "One", actorRole: "Branch Admin",
  }, { action: "create", module: "students", entityType: "Student", entityId: "a", summary: "first" });
  await writeAuditEntry({
    organizationId: orgId, branchId: otherBranchId, actorId, actorName: "Two", actorRole: "Branch Admin",
  }, { action: "create", module: "students", entityType: "Student", entityId: "b", summary: "second" });
  await writeAuditEntry({
    organizationId: otherOrgId, branchId, actorId, actorName: "Other", actorRole: "Branch Admin",
  }, { action: "create", module: "students", entityType: "Student", entityId: "c", summary: "third" });

  const result = response();
  await controller.listAudit({
    user: { roleName: "Branch Admin", organizationId: orgId, branchId },
    query: {},
  }, result);
  assert.ok(result.payload.data.length > 0);
  assert.ok(result.payload.data.every((entry) =>
    String(entry.organizationId) === String(orgId) && String(entry.branchId) === String(branchId),
  ));

  const entry = result.payload.data[0];
  await assert.rejects(AuditEntry.updateOne({ _id: entry._id }, { $set: { summary: "changed" } }), /append-only/);
  await assert.rejects(AuditEntry.deleteOne({ _id: entry._id }), /append-only/);
});

test("audit filters and CSV export preserve the same tenant boundary", async () => {
  const result = response();
  await controller.exportAudit({
    user: { id: actorId, name: "Branch Admin", roleName: "Branch Admin", organizationId: orgId, branchId },
    query: { module: "students", search: "first" },
    ip: "127.0.0.1",
    get: () => "test-agent",
  }, result);
  assert.match(result.headers["Content-Type"], /text\/csv/);
  assert.match(result.payload, /first/);
  assert.doesNotMatch(result.payload, /second|third/);
});

test("dataset export applies branch scope and xlsx files contain valid workbook XML", async () => {
  const rows = await exportRecords({
    organizationId: orgId,
    dataset: "students",
    filters: { branchId: String(branchId) },
  });
  assert.equal(rows.length, 1);
  assert.equal(String(rows[0].branchId), String(branchId));

  const job = {
    _id: new mongoose.Types.ObjectId(),
    organizationId: orgId,
    dataset: "students",
    format: "xlsx",
    filters: { branchId: String(branchId) },
  };
  const output = await writeExport(job);
  const workbook = readZip(await fs.promises.readFile(output.filePath));
  assert.ok(workbook.has("[Content_Types].xml"));
  const worksheet = workbook.get("xl/worksheets/sheet1.xml").toString("utf8");
  assert.match(worksheet, /rollNumber/);
  assert.match(worksheet, /SUM\(1,1\)/);
  assert.equal(output.expiresAt.getTime() > Date.now(), true);
});

test("class exports apply academic-year membership rather than silently ignoring the filter", async () => {
  const includedClassId = new mongoose.Types.ObjectId();
  const excludedClassId = new mongoose.Types.ObjectId();
  const otherYearId = new mongoose.Types.ObjectId();
  await SchoolClass.collection.insertMany([
    { _id: includedClassId, organizationId: orgId, branchId, className: "Year One", section: "A" },
    { _id: excludedClassId, organizationId: orgId, branchId, className: "Year Two", section: "A" },
  ]);
  await StudentEnrollment.collection.insertMany([
    {
      _id: new mongoose.Types.ObjectId(),
      organizationId: orgId,
      branchId,
      studentId: actorId,
      classId: includedClassId,
      academicYearId: yearId,
      rollNumber: "1",
      status: "enrolled",
    },
    {
      _id: new mongoose.Types.ObjectId(),
      organizationId: orgId,
      branchId,
      studentId: actorId,
      classId: excludedClassId,
      academicYearId: otherYearId,
      rollNumber: "2",
      status: "enrolled",
    },
  ]);
  const rows = await exportRecords({
    organizationId: orgId,
    dataset: "classes",
    filters: { academicYearId: yearId },
  });
  assert.deepEqual(rows.map(({ _id }) => String(_id)), [String(includedClassId)]);
});

test("CSV output neutralizes spreadsheet formulas", () => {
  const csv = csvFor([{ name: "=HYPERLINK(\"https://example.test\")" }]);
  assert.match(csv, /'=/);
});

test("backup archive has a tenant-bound manifest and rejects corrupt ZIP contents", async () => {
  const backupJob = { _id: new mongoose.Types.ObjectId(), organizationId: orgId, branchId: null };
  const backup = await createBackupArchive(backupJob);
  const parsed = await readBackupArchive(backup.filePath);
  assert.equal(parsed.manifest.formatVersion, 1);
  assert.equal(parsed.manifest.organizationId, String(orgId));
  assert.equal(parsed.manifest.organizationName, "School One");
  assert.equal(parsed.manifest.counts.branches, 2);
  assert.throws(() => readZip(Buffer.from("not a zip")), /ZIP end record is missing/);
});

test("merge restore inserts missing tenant records without overwriting existing or importing another organization", async () => {
  const existingId = new mongoose.Types.ObjectId();
  const incomingId = new mongoose.Types.ObjectId();
  const foreignId = new mongoose.Types.ObjectId();
  await Student.collection.insertOne({
    _id: existingId, organizationId: orgId, branchId, userId: actorId,
    classId, rollNumber: "existing", admissionNo: "original",
  });
  const filePath = path.join(storageRoot, "merge-restore.zip");
  const manifest = { formatVersion: 1, organizationId: String(orgId) };
  await fs.promises.writeFile(filePath, createZip([
    { name: "manifest.json", content: JSON.stringify(manifest) },
    { name: "data/students.json", content: JSON.stringify([
      { _id: String(existingId), organizationId: String(orgId), branchId: String(branchId), userId: String(actorId), classId: String(classId), rollNumber: "updated", admissionNo: "backup" },
      { _id: String(incomingId), organizationId: String(orgId), branchId: String(branchId), userId: String(actorId), classId: String(classId), rollNumber: "new", admissionNo: "new" },
      { _id: String(foreignId), organizationId: String(otherOrgId), branchId: String(branchId), userId: String(actorId), classId: String(classId), rollNumber: "foreign", admissionNo: "foreign" },
    ]) },
  ]));

  await restoreArchive({ organizationId: orgId, branchId: null, filePath, mode: "merge" });
  const existing = await Student.collection.findOne({ _id: existingId });
  const incoming = await Student.collection.findOne({ _id: incomingId });
  assert.equal(existing.admissionNo, "original");
  assert.equal(incoming.admissionNo, "new");
  assert.equal(await Student.collection.findOne({ _id: foreignId }), null);
});

test("replace restore deletes only its branch and preserves other branch records", async () => {
  const initialBranchCount = await Student.collection.countDocuments({ organizationId: orgId, branchId });
  const otherBranchCount = await Student.collection.countDocuments({ organizationId: orgId, branchId: otherBranchId });
  const replacementId = new mongoose.Types.ObjectId();
  const filePath = path.join(storageRoot, "branch-restore.zip");
  await fs.promises.writeFile(filePath, createZip([
    { name: "manifest.json", content: JSON.stringify({ formatVersion: 1, organizationId: String(orgId), branchId: String(branchId) }) },
    { name: "data/students.json", content: JSON.stringify([
      { _id: String(replacementId), organizationId: String(orgId), branchId: String(branchId), userId: String(actorId), classId: String(classId), rollNumber: "replacement", admissionNo: "replacement" },
    ]) },
  ]));

  await restoreArchive({ organizationId: orgId, branchId, filePath, mode: "replace" });
  assert.equal(await Student.collection.countDocuments({ organizationId: orgId, branchId }), 1);
  assert.equal(await Student.collection.countDocuments({ organizationId: orgId, branchId: otherBranchId }), otherBranchCount);
  assert.ok(initialBranchCount >= 1);
});

test("replace restore keeps existing audit entries append-only", async () => {
  const existingAuditId = new mongoose.Types.ObjectId();
  const incomingAuditId = new mongoose.Types.ObjectId();
  await AuditEntry.collection.insertOne({
    _id: existingAuditId,
    organizationId: orgId,
    branchId,
    actorId,
    actorName: "Amit",
    actorRole: "Org Admin",
    action: "update",
    module: "students",
    entityType: "Student",
    entityId: "student-1",
    summary: "original audit summary",
    createdAt: new Date(),
  });
  const filePath = path.join(storageRoot, "audit-preservation.zip");
  await fs.promises.writeFile(filePath, createZip([
    { name: "manifest.json", content: JSON.stringify({ formatVersion: 1, organizationId: String(orgId) }) },
    { name: "data/auditentries.json", content: JSON.stringify([
      {
        _id: String(existingAuditId),
        organizationId: String(orgId),
        branchId: String(branchId),
        actorId: String(actorId),
        actorName: "Amit",
        actorRole: "Org Admin",
        action: "update",
        module: "students",
        entityType: "Student",
        entityId: "student-1",
        summary: "attempted rewrite",
        createdAt: new Date().toISOString(),
      },
      {
        _id: String(incomingAuditId),
        organizationId: String(orgId),
        branchId: String(branchId),
        actorName: "Historical",
        actorRole: "Org Admin",
        action: "create",
        module: "students",
        entityType: "Student",
        entityId: "student-2",
        summary: "imported historical entry",
        createdAt: new Date().toISOString(),
      },
    ]) },
  ]));

  await restoreArchive({ organizationId: orgId, branchId: null, filePath, mode: "replace" });
  const existing = await AuditEntry.collection.findOne({ _id: existingAuditId });
  const incoming = await AuditEntry.collection.findOne({ _id: incomingAuditId });
  assert.equal(existing.summary, "original audit summary");
  assert.equal(incoming.summary, "imported historical entry");
});

test("branch backup preview and replace queue remain scoped and create a branch safety backup", async () => {
  const source = await createBackupArchive({ _id: new mongoose.Types.ObjectId(), organizationId: orgId, branchId });
  const backup = await DataOperationJob.create({
    organizationId: orgId,
    branchId,
    requestedBy: actorId,
    kind: "backup",
    format: "zip",
    status: "ready",
    filePath: source.filePath,
    fileName: source.fileName,
    fileSize: source.fileSize,
    checksum: source.checksum,
    manifest: source.manifest,
  });
  const previewResponse = response();
  await controller.previewRestore({
    user: { roleName: "Org Admin", organizationId: orgId },
    params: { id: String(backup._id) },
    body: { mode: "replace" },
  }, previewResponse);
  assert.equal(previewResponse.payload.data.manifest.branchId, String(branchId));
  assert.equal(previewResponse.payload.data.mode, "replace");

  const restoreResponse = response();
  await controller.restoreBackup({
    user: { id: actorId, name: "Amit", roleName: "Org Admin", organizationId: orgId, branchId },
    params: { id: String(backup._id) },
    body: { mode: "replace", confirmation: "School One" },
    ip: "127.0.0.1",
    get: () => "test-agent",
  }, restoreResponse);
  const restoreJob = restoreResponse.payload.data;
  assert.equal(String(restoreJob.branchId), String(branchId));
  const safetyId = restoreJob.filters.safetyBackupJobId;
  const safetyJob = await DataOperationJob.findById(safetyId).lean();
  assert.equal(String(safetyJob.branchId), String(branchId));

  const deleteResponse = response();
  await controller.deleteBackup({
    user: { id: actorId, name: "Amit", roleName: "Org Admin", organizationId: orgId },
    params: { id: String(backup._id) },
  }, deleteResponse);
  assert.equal(deleteResponse.statusCode, 409);
});

test("backup preview rejects a backup from another organization", async () => {
  const source = await createBackupArchive({ _id: new mongoose.Types.ObjectId(), organizationId: otherOrgId, branchId: null });
  const backup = await DataOperationJob.create({
    organizationId: otherOrgId,
    kind: "backup",
    format: "zip",
    status: "ready",
    filePath: source.filePath,
    fileName: source.fileName,
    checksum: source.checksum,
  });
  const result = response();
  await controller.previewRestore({
    user: { roleName: "Org Admin", organizationId: orgId },
    params: { id: String(backup._id) },
    body: {},
  }, result);
  assert.equal(result.statusCode, 404);
});

test("backup preview rejects an archive whose checksum no longer matches", async () => {
  const source = await createBackupArchive({ _id: new mongoose.Types.ObjectId(), organizationId: orgId, branchId: null });
  const backup = await DataOperationJob.create({
    organizationId: orgId,
    kind: "backup",
    format: "zip",
    status: "ready",
    filePath: source.filePath,
    fileName: source.fileName,
    checksum: source.checksum,
  });
  await fs.promises.appendFile(source.filePath, "modified");
  const result = response();
  await controller.previewRestore({
    user: { roleName: "Org Admin", organizationId: orgId },
    params: { id: String(backup._id) },
    body: {},
  }, result);
  assert.equal(result.statusCode, 400);
  assert.match(result.payload.message, /checksum/i);
});

test("expired private export downloads return 410", async () => {
  const job = await DataOperationJob.create({
    organizationId: orgId,
    branchId,
    kind: "export",
    dataset: "students",
    format: "csv",
    status: "ready",
    filePath: path.join(storageRoot, "expired.csv"),
    fileName: "expired.csv",
    expiresAt: new Date(Date.now() - 1000),
  });
  const result = response();
  await controller.downloadJob({
    user: { roleName: "Branch Admin", organizationId: orgId, branchId },
    params: { id: String(job._id) },
  }, result);
  assert.equal(result.statusCode, 410);
});

test("export permission is checked for the selected dataset", async () => {
  const result = response();
  await controller.createExport({
    user: {
      id: actorId,
      name: "Branch Admin",
      roleName: "Branch Admin",
      organizationId: orgId,
      branchId,
      permissions: [{ module: "backup_export", action: "create" }],
    },
    body: { dataset: "students", format: "csv" },
    ip: "127.0.0.1",
    get: () => "test-agent",
  }, result);
  assert.equal(result.statusCode, 403);
  assert.match(result.payload.message, /export permission/);
});

test("authorized export requests queue a tenant-scoped background job", async () => {
  const result = response();
  await controller.createExport({
    user: {
      id: actorId,
      name: "Org Admin",
      roleName: "Org Admin",
      organizationId: orgId,
      branchId: null,
      permissions: [
        { module: "backup_export", action: "create" },
        { module: "students", action: "export" },
      ],
    },
    body: {
      dataset: "students",
      format: "csv",
      branchId: String(branchId),
      academicYearId: String(classId),
      classId: String(classId),
    },
    ip: "127.0.0.1",
    get: () => "test-agent",
  }, result);
  assert.equal(result.statusCode, 202);
  const job = await DataOperationJob.findById(result.payload.data._id).lean();
  assert.equal(String(job.organizationId), String(orgId));
  assert.equal(String(job.branchId), String(branchId));
  assert.equal(job.status, "queued");
  assert.equal(String(job.filters.academicYearId), String(classId));
  assert.equal(String(job.filters.classId), String(classId));
});

test("export filters reject malformed identifiers instead of silently ignoring them", async () => {
  const result = response();
  await controller.createExport({
    user: {
      id: actorId,
      name: "Org Admin",
      roleName: "Org Admin",
      organizationId: orgId,
      permissions: [
        { module: "backup_export", action: "create" },
        { module: "students", action: "export" },
      ],
    },
    body: { dataset: "students", classId: "not-an-object-id" },
  }, result);
  assert.equal(result.statusCode, 400);
  assert.match(result.payload.message, /valid class/);
});

test("user exports reject class and academic-year filters that cannot be applied", async () => {
  const result = response();
  await controller.createExport({
    user: {
      id: actorId,
      roleName: "Org Admin",
      organizationId: orgId,
      permissions: [
        { module: "backup_export", action: "create" },
        { module: "roles", action: "export" },
      ],
    },
    body: { dataset: "users", academicYearId: String(yearId) },
  }, result);
  assert.equal(result.statusCode, 400);
  assert.match(result.payload.message, /not supported for user exports/);
});

test("private downloads do not expose another organization's jobs", async () => {
  const job = await DataOperationJob.create({
    organizationId: otherOrgId,
    kind: "export",
    dataset: "students",
    format: "csv",
    status: "ready",
    filePath: path.join(storageRoot, "other-tenant.csv"),
    fileName: "other-tenant.csv",
  });
  const result = response();
  await controller.downloadJob({
    user: { roleName: "Org Admin", organizationId: orgId },
    params: { id: String(job._id) },
  }, result);
  assert.equal(result.statusCode, 404);
});

test("audit cleanup applies the default 12-month retention without requiring a settings row", async () => {
  const oldEntryId = new mongoose.Types.ObjectId();
  const recentEntryId = new mongoose.Types.ObjectId();
  await AuditEntry.collection.insertMany([
    {
      _id: oldEntryId,
      organizationId: orgId,
      branchId,
      actorName: "System",
      action: "create",
      module: "students",
      summary: "old entry",
      createdAt: new Date(Date.now() - 2 * 365 * 24 * 60 * 60 * 1000),
    },
    {
      _id: recentEntryId,
      organizationId: orgId,
      branchId,
      actorName: "System",
      action: "create",
      module: "students",
      summary: "recent entry",
      createdAt: new Date(),
    },
  ]);
  await cleanupDataFiles();
  assert.equal(await AuditEntry.collection.findOne({ _id: oldEntryId }), null);
  assert.ok(await AuditEntry.collection.findOne({ _id: recentEntryId }));
});
