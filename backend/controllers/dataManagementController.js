require("../plugins/registerTenantPlugin");
const mongoose = require("mongoose");
const AuditEntry = require("../models/AuditEntry");
const AuditSettings = require("../models/AuditSettings");
const DataOperationJob = require("../models/DataOperationJob");
const BackupSettings = require("../models/BackupSettings");
const Organization = require("../models/Organization");
const Branch = require("../models/Branch");
const { writeAuditEntry } = require("../services/auditService");
const {
  EXPORTS,
  STORAGE_ROOT,
  checksumFile,
  readBackupArchive,
} = require("../services/dataManagement");
const { withTenantContext } = require("../plugins/tenantScope");

const respond = (res, data, status = 200) =>
  res.status(status).json({ success: true, data });

const isOrgAdmin = (user) => user.roleName === "Org Admin";
const isBranchAdmin = (user) => user.roleName === "Branch Admin";
const assertAdminRole = (req, res) => {
  if (!isOrgAdmin(req.user) && !isBranchAdmin(req.user)) {
    res.status(403).json({ success: false, message: "Only organization and branch administrators can access data management" });
    return false;
  }
  return true;
};
const auditBranchFilter = (user) =>
  isBranchAdmin(user) ? { branchId: user.branchId } : {};
const validObjectId = (value) => mongoose.Types.ObjectId.isValid(value);
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const auditFilterFromRequest = (req) => {
  const filter = {
    organizationId: req.user.organizationId,
    ...auditBranchFilter(req.user),
  };
  const { from, to, userId, module, action, entity, search } = req.query;
  if (from || to) {
    filter.createdAt = {};
    if (from && !Number.isNaN(Date.parse(from))) filter.createdAt.$gte = new Date(from);
    if (to && !Number.isNaN(Date.parse(to))) {
      const end = new Date(to);
      end.setHours(23, 59, 59, 999);
      filter.createdAt.$lte = end;
    }
    if (!Object.keys(filter.createdAt).length) delete filter.createdAt;
  }
  if (userId && validObjectId(userId)) filter.actorId = userId;
  if (module) filter.module = module;
  if (action) filter.action = action;
  if (entity) filter.entityType = new RegExp(escapeRegex(entity), "i");
  if (search) {
    const expression = new RegExp(escapeRegex(search).slice(0, 100), "i");
    filter.$or = [
      { summary: expression },
      { actorName: expression },
      { entityType: expression },
      { entityId: expression },
    ];
  }
  return filter;
};

const auditCsv = (entries) => {
  const headers = ["when", "user", "role", "module", "action", "entityType", "entityId", "summary", "before", "after", "ipAddress"];
  const quote = (value) => {
    let text = String(value == null ? "" : typeof value === "object" ? JSON.stringify(value) : value);
    if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return [
    headers.join(","),
    ...entries.map((entry) => headers.map((header) => quote(
      header === "when" ? entry.createdAt : entry[header] ?? (header === "user" ? entry.actorName : header === "role" ? entry.actorRole : ""),
    )).join(",")),
  ].join("\r\n");
};

exports.listAudit = async (req, res) => {
  if (!assertAdminRole(req, res)) return;
  const filter = auditFilterFromRequest(req);
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
  const entries = await AuditEntry.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
  return respond(res, entries);
};

exports.recordHistory = async (req, res) => {
  if (!assertAdminRole(req, res)) return;
  const allowedTypes = new Set(["Student", "Fee", "Exam", "ExamResult"]);
  if (!allowedTypes.has(req.params.entityType) || !validObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Choose a supported record and valid ID" });
  }
  const entries = await AuditEntry.find({
    organizationId: req.user.organizationId,
    ...auditBranchFilter(req.user),
    entityType: req.params.entityType,
    entityId: req.params.id,
  }).sort({ createdAt: -1 }).limit(200).lean();
  return respond(res, entries);
};

exports.exportAudit = async (req, res) => {
  if (!assertAdminRole(req, res)) return;
  const entries = await AuditEntry.find(auditFilterFromRequest(req))
    .sort({ createdAt: -1 })
    .limit(10000)
    .lean();
  const csv = auditCsv(entries);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="audit-log.csv"');
  await writeAuditEntry({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId,
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.roleName,
    ipAddress: req.ip,
    userAgent: req.get("user-agent"),
  }, {
    action: "export",
    module: "audit_log",
    entityType: "AuditEntry",
    summary: `Exported ${entries.length} audit entries`,
    after: { count: entries.length },
  });
  return res.status(200).send(csv);
};

exports.getRetention = async (req, res) => {
  if (!assertAdminRole(req, res)) return;
  const filter = {
    organizationId: req.user.organizationId,
    branchId: isBranchAdmin(req.user) ? req.user.branchId : null,
  };
  let settings = await AuditSettings.findOne(filter).lean();
  if (!settings) {
    settings = await AuditSettings.create({ ...filter, retentionMonths: 12 });
    settings = settings.toObject();
  }
  return respond(res, settings);
};

exports.updateRetention = async (req, res) => {
  if (!assertAdminRole(req, res)) return;
  const retentionMonths = Number(req.body?.retentionMonths);
  if (!Number.isInteger(retentionMonths) || retentionMonths < 1 || retentionMonths > 120) {
    return res.status(400).json({ success: false, message: "Retention must be between 1 and 120 months" });
  }
  const filter = {
    organizationId: req.user.organizationId,
    branchId: isBranchAdmin(req.user) ? req.user.branchId : null,
  };
  const settings = await AuditSettings.findOneAndUpdate(
    filter,
    { $set: { retentionMonths } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  return respond(res, settings);
};

const assertOwnBranch = async (req, branchId) => {
  if (!branchId) return null;
  if (!validObjectId(branchId)) return false;
  if (isBranchAdmin(req.user)) return String(req.user.branchId) === String(branchId) ? branchId : false;
  const branch = await Branch.findOne({ _id: branchId, organizationId: req.user.organizationId }).select("_id").lean();
  return branch?._id || false;
};

const datasetPermission = {
  students: "students:export",
  parents: "roles:export",
  teachers: "teachers:export",
  classes: "classes:export",
  attendance: "attendance:export",
  fees: "fees:export",
  exam_results: "results:export",
  assignments: "assignments:export",
  users: "roles:export",
  admissions_enquiries: "admissions:export",
  admissions_applications: "admissions:export",
  admissions_followups: "admissions:export",
  payroll: "payroll:export",
  library: "library:export",
  transport: "transport:export",
};

exports.createExport = async (req, res) => {
  const { dataset, format = "csv", branchId, academicYearId, classId } = req.body || {};
  if (!["payroll", "library", "transport"].includes(dataset) && !assertAdminRole(req, res)) return;
  if (!Object.prototype.hasOwnProperty.call(EXPORTS, dataset)) {
    return res.status(400).json({ success: false, message: "Choose a supported export dataset" });
  }
  if (!["csv", "xlsx"].includes(format)) {
    return res.status(400).json({ success: false, message: "Format must be CSV or Excel" });
  }
  for (const [label, value] of [["branch", branchId], ["academic year", academicYearId], ["class", classId]]) {
    if (value && !validObjectId(value)) {
      return res.status(400).json({ success: false, message: `Choose a valid ${label}` });
    }
  }
  if (dataset === "users" && (academicYearId || classId)) {
    return res.status(400).json({
      success: false,
      message: "Academic year and class filters are not supported for user exports",
    });
  }
  const permitted = new Set((req.user.permissions || []).map(({ module, action }) => `${module}:${action}`));
  if (!permitted.has("*") && !permitted.has(datasetPermission[dataset])) {
    return res.status(403).json({ success: false, message: `You do not have export permission for ${dataset.replace(/_/g, " ")}` });
  }
  const resolvedBranch = isBranchAdmin(req.user) ||
      (["payroll", "library", "transport"].includes(dataset) && !isOrgAdmin(req.user))
    ? req.user.branchId
    : await assertOwnBranch(req, branchId);
  if (resolvedBranch === false) {
    return res.status(403).json({ success: false, message: "The selected branch is outside your organization" });
  }
  const job = await DataOperationJob.create({
    organizationId: req.user.organizationId,
    branchId: resolvedBranch || null,
    requestedBy: req.user.id,
    kind: "export",
    dataset,
    format,
    filters: {
      ...(resolvedBranch ? { branchId: resolvedBranch } : {}),
      ...(academicYearId && validObjectId(academicYearId) ? { academicYearId } : {}),
      ...(classId && validObjectId(classId) ? { classId } : {}),
    },
  });
  await writeAuditEntry({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId,
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.roleName,
    ipAddress: req.ip,
    userAgent: req.get("user-agent"),
  }, {
    action: "export",
    module: dataset === "payroll" ? "payroll" : "backup_export",
    entityType: dataset,
    entityId: job._id,
    summary: `Queued ${dataset} export (${format.toUpperCase()})`,
    after: { filters: job.filters },
  });
  return respond(res, job, 202);
};

const jobFilter = (req, kind) => ({
  organizationId: req.user.organizationId,
  ...(isBranchAdmin(req.user) ? { branchId: req.user.branchId } : {}),
  ...(kind ? { kind } : {}),
});

exports.listJobs = async (req, res) => {
  if (!assertAdminRole(req, res)) return;
  return respond(res, await DataOperationJob.find(jobFilter(req, req.query.kind))
    .sort({ createdAt: -1 }).limit(200).select("-filePath").lean());
};

exports.createBackup = async (req, res) => {
  if (!assertAdminRole(req, res)) return;
  const branchId = isOrgAdmin(req.user)
    ? await assertOwnBranch(req, req.body?.branchId)
    : req.user.branchId;
  if (branchId === false) {
    return res.status(403).json({ success: false, message: "The selected branch is outside your organization" });
  }
  const job = await DataOperationJob.create({
    organizationId: req.user.organizationId,
    branchId: branchId || null,
    requestedBy: req.user.id,
    kind: "backup",
    format: "zip",
  });
  await writeAuditEntry({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId,
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.roleName,
    ipAddress: req.ip,
    userAgent: req.get("user-agent"),
  }, {
    action: "export",
    module: "backup_export",
    entityType: "DataOperationJob",
    entityId: job._id,
    summary: "Queued organization backup",
    after: { branchId: job.branchId },
  });
  return respond(res, job, 202);
};

const getBackup = async (req, backupId) => {
  if (!validObjectId(backupId)) return null;
  return DataOperationJob.findOne({
    _id: backupId,
    organizationId: req.user.organizationId,
    kind: "backup",
    ...(isBranchAdmin(req.user) ? { branchId: req.user.branchId } : {}),
  }).lean();
};

exports.downloadJob = async (req, res) => {
  if (!assertAdminRole(req, res)) return;
  const job = await DataOperationJob.findOne({
    _id: req.params.id,
    organizationId: req.user.organizationId,
    ...(isBranchAdmin(req.user) ? { branchId: req.user.branchId } : {}),
  }).lean();
  if (!job || job.status !== "ready" || !job.filePath) {
    return res.status(404).json({ success: false, message: "The private file is not available" });
  }
  if (job.expiresAt && job.expiresAt <= new Date()) {
    return res.status(410).json({ success: false, message: "The download link has expired" });
  }
  const resolved = pathFromPrivate(job.filePath);
  return res.download(resolved, job.fileName);
};

const pathFromPrivate = (candidate) => {
  const path = require("node:path");
  const resolved = path.resolve(candidate);
  const relative = path.relative(STORAGE_ROOT, resolved);
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    const error = new Error("Private file path is invalid");
    error.status = 404;
    throw error;
  }
  return resolved;
};

exports.previewRestore = async (req, res) => {
  if (!assertAdminRole(req, res)) return;
  if (!isOrgAdmin(req.user)) {
    return res.status(403).json({ success: false, message: "Only an Org Admin can restore organization data" });
  }
  const backup = await getBackup(req, req.params.id);
  if (!backup || backup.status !== "ready" || !backup.filePath) {
    return res.status(404).json({ success: false, message: "Select a completed backup to preview" });
  }
  if (backup.checksum && await checksumFile(backup.filePath) !== backup.checksum) {
    return res.status(400).json({ success: false, message: "Backup checksum validation failed" });
  }
  const { manifest, collections } = await readBackupArchive(backup.filePath);
  if (String(manifest.organizationId) !== String(req.user.organizationId)) {
    return res.status(403).json({ success: false, message: "This backup belongs to another organization" });
  }
  const preview = {
    manifest,
    counts: Object.fromEntries(Object.entries(collections).map(([name, docs]) => [name, docs.length])),
    mode: req.body?.mode === "replace" ? "replace" : "merge",
  };
  await DataOperationJob.updateOne({ _id: backup._id }, { $set: { preview } });
  return respond(res, preview);
};

exports.restoreBackup = async (req, res) => {
  if (!assertAdminRole(req, res)) return;
  if (!isOrgAdmin(req.user)) {
    return res.status(403).json({ success: false, message: "Only an Org Admin can restore organization data" });
  }
  const backup = await getBackup(req, req.params.id);
  if (!backup || backup.status !== "ready" || !backup.filePath) {
    return res.status(404).json({ success: false, message: "Select a completed backup to restore" });
  }
  const organization = await Organization.findById(req.user.organizationId).select("name").lean();
  if (req.body?.confirmation !== organization?.name) {
    return res.status(400).json({ success: false, message: "Type the organization name to confirm the restore" });
  }
  if (backup.checksum && await checksumFile(backup.filePath) !== backup.checksum) {
    return res.status(400).json({ success: false, message: "Backup checksum validation failed" });
  }
  const { manifest } = await readBackupArchive(backup.filePath);
  if (String(manifest.organizationId) !== String(req.user.organizationId) || manifest.formatVersion !== 1) {
    return res.status(400).json({ success: false, message: "Backup organization or format version does not match" });
  }
  const mode = req.body?.mode === "replace" ? "replace" : "merge";
  let safetyBackupJobId = null;
  if (mode === "replace") {
    const safety = await DataOperationJob.create({
      organizationId: req.user.organizationId,
      branchId: backup.branchId || null,
      requestedBy: req.user.id,
      kind: "backup",
      format: "zip",
    });
    safetyBackupJobId = safety._id;
  }
  const restore = await DataOperationJob.create({
    organizationId: req.user.organizationId,
    branchId: backup.branchId || null,
    requestedBy: req.user.id,
    kind: "restore",
    format: "zip",
    filePath: backup.filePath,
    checksum: backup.checksum,
    mode,
    filters: { backupId: backup._id, ...(safetyBackupJobId ? { safetyBackupJobId } : {}) },
  });
  await writeAuditEntry({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId,
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.roleName,
    ipAddress: req.ip,
    userAgent: req.get("user-agent"),
  }, {
    action: "restore",
    module: "backup_export",
    entityType: "DataOperationJob",
    entityId: restore._id,
    summary: `Queued ${mode} restore`,
    after: { backupId: backup._id, safetyBackupJobId },
  });
  return respond(res, restore, 202);
};

exports.deleteBackup = async (req, res) => {
  if (!assertAdminRole(req, res)) return;
  const backup = await getBackup(req, req.params.id);
  if (!backup) return res.status(404).json({ success: false, message: "Backup was not found" });
  const activeRestore = await DataOperationJob.exists({
    organizationId: backup.organizationId,
    kind: "restore",
    status: { $in: ["queued", "running"] },
    "filters.backupId": backup._id,
  });
  if (activeRestore) {
    return res.status(409).json({ success: false, message: "This backup cannot be deleted while a restore is queued or running" });
  }
  if (backup.filePath) {
    await require("node:fs/promises").unlink(pathFromPrivate(backup.filePath)).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
  await DataOperationJob.deleteOne({ _id: backup._id });
  await writeAuditEntry({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId,
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.roleName,
    ipAddress: req.ip,
    userAgent: req.get("user-agent"),
  }, {
    action: "delete",
    module: "backup_export",
    entityType: "DataOperationJob",
    entityId: backup._id,
    summary: "Deleted a private backup",
  });
  return respond(res, { deleted: true });
};

exports.getBranchOptions = async (req, res) => {
  if (!assertAdminRole(req, res)) return;
  if (isBranchAdmin(req.user)) {
    return respond(res, [{ _id: req.user.branchId, name: req.user.branches?.find((item) => String(item._id) === String(req.user.branchId))?.name || "My branch" }]);
  }
  const branches = await withTenantContext({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId,
    organizationWide: true,
  }, () => Branch.find({ organizationId: req.user.organizationId, status: "active" }).select("_id name").sort({ name: 1 }).lean());
  return respond(res, branches);
};

exports.getBackupSettings = async (req, res) => {
  if (!assertAdminRole(req, res)) return;
  const branchId = isBranchAdmin(req.user)
    ? req.user.branchId
    : await assertOwnBranch(req, req.query.branchId);
  if (branchId === false) {
    return res.status(403).json({ success: false, message: "The selected branch is outside your organization" });
  }
  const filter = { organizationId: req.user.organizationId, branchId: branchId || null };
  let settings = await BackupSettings.findOne(filter).lean();
  if (!settings) settings = {
    ...filter,
    schedule: "disabled",
    dayOfWeek: 0,
    lastRunAt: null,
  };
  return respond(res, settings);
};

exports.updateBackupSettings = async (req, res) => {
  if (!assertAdminRole(req, res)) return;
  const schedule = req.body?.schedule;
  const dayOfWeek = Number(req.body?.dayOfWeek ?? 0);
  if (!["disabled", "daily", "weekly"].includes(schedule) ||
      !Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
    return res.status(400).json({ success: false, message: "Choose daily, weekly, or disabled and a valid weekday" });
  }
  const branchId = isBranchAdmin(req.user)
    ? req.user.branchId
    : await assertOwnBranch(req, req.body?.branchId);
  if (branchId === false) {
    return res.status(403).json({ success: false, message: "The selected branch is outside your organization" });
  }
  const settings = await BackupSettings.findOneAndUpdate(
    { organizationId: req.user.organizationId, branchId: branchId || null },
    { $set: { schedule, dayOfWeek } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  return respond(res, settings);
};

exports.validExportDatasets = Object.keys(EXPORTS);
