const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const mongoose = require("mongoose");
const multer = require("multer");
const AdmissionApplication = require("../models/AdmissionApplication");
const AdmissionFollowUp = require("../models/AdmissionFollowUp");
const AdmissionSeatCapacity = require("../models/AdmissionSeatCapacity");
const AdmissionsSettings = require("../models/AdmissionsSettings");
const AcademicYear = require("../models/AcademicYear");
const Branch = require("../models/Branch");
const CalendarEvent = require("../models/CalendarEvent");
const Class = require("../models/Class");
const Enquiry = require("../models/Enquiry");
const ModuleCatalog = require("../models/ModuleCatalog");
const Organization = require("../models/Organization");
const Plan = require("../models/Plan");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const SchoolSettings = require("../models/SchoolSettings");
const Subscription = require("../models/Subscription");
const User = require("../models/User");
const { withTenantContext } = require("../plugins/tenantScope");
const { uploadDirectory: schoolLogoDirectory } = require("../middleware/schoolLogoUpload");
const { createUserNotifications } = require("../services/userNotifications");
const {
  admitApplication,
  createRegistrationApplicationInvoices,
  DOCUMENT_DIR,
  ensureSettings,
  getOverview,
  listAdmissionsStaff,
  notifyAdmissionsStaff,
  notifyExternalContact,
  removeDocumentFile,
  resolveClass,
  setStage,
  SOURCES,
  STAGES,
  tenantFilter,
  throwHttp,
  validateEnquiry,
} = require("../services/admissions");
const { writeAuditEntry } = require("../services/auditService");
const clean = (value) => String(value || "").trim();

fs.mkdirSync(DOCUMENT_DIR, { recursive: true });

const publicUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, DOCUMENT_DIR),
    filename: (_req, file, callback) => callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 8 },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const valid = {
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
      ".pdf": "application/pdf",
    };
    if (valid[extension] !== file.mimetype) return callback(new Error("Only JPG, PNG, and PDF admission documents are accepted."));
    return callback(null, true);
  },
});

const uploadDocuments = (req, res, next) => publicUpload.array("documents", 8)(req, res, (error) => {
  if (error) return res.status(400).json({ success: false, message: error.message });
  return next();
});

const sendError = (res, error, fallback = "Admissions request failed") => {
  const status = error.status || (error.name === "ValidationError" ? 400 : 500);
  if (status >= 500) console.error("[admissions] Request failed:", error.stack || error);
  return res.status(status).json({
    success: false,
    message: status >= 500 ? fallback : error.message,
    ...(error.code && { code: error.code }),
  });
};
const tenantOf = (req) => ({
  organizationId: req.user.organizationId,
  branchId: req.user.branchId,
  academicYearId: req.academicYear._id,
});
const findEnquiry = (req, id) => Enquiry.findOne({
  _id: id,
  ...tenantFilter(tenantOf(req)),
  deletedAt: null,
});
const requireAdmin = (req) => {
  if (!["Org Admin", "Branch Admin", "Admission Officer"].includes(req.user.roleName)) {
    throwHttp("Admissions access is limited to Org Admin, Branch Admin, and Admission Officer roles.", 403);
  }
};
const assertStaff = async (userId, tenant) => {
  if (!userId) return null;
  const staff = (await listAdmissionsStaff(tenant)).find((item) => String(item._id) === String(userId));
  if (!staff) {
    throwHttp("Choose an admissions staff member from this branch.", 400);
  }
  return staff._id;
};

const currentYearForOrg = async (organizationId) => AcademicYear.findOne({
  organizationId,
  isCanonical: { $ne: false },
  isCurrent: true,
}).sort({ startDate: -1 }).lean();

const ensurePublicAdmissionsModule = async (organization) => {
  const module = await ModuleCatalog.findOne({ key: "admissions" }).lean();
  if (!module || module.comingSoon || module.status !== "enabled") {
    throwHttp("This school's enquiry form is not available.", 404);
  }
  const subscription = await Subscription.findOne({ organizationId: organization._id }).sort({ createdAt: -1 }).lean();
  const plan = subscription?.planId ? await Plan.findById(subscription.planId).lean() : null;
  const override = organization.moduleOverrides?.find((item) => item.module === "admissions");
  if (override?.enabled === false || (!override?.enabled &&
      (!plan || (!plan.isUnlimited && !plan.includedModules?.includes("admissions"))))) {
    throwHttp("This school's enquiry form is not available.", 404);
  }
};

const getPublicBranches = async (organization, academicYear) => {
  const branches = await Branch.find({ organizationId: organization._id, status: "active" })
    .select("_id name isMain").sort({ isMain: -1, name: 1 }).lean();
  const available = [];
  for (const branch of branches) {
    const settings = await ensureSettings({
      organizationId: organization._id,
      branchId: branch._id,
      academicYearId: academicYear._id,
    });
    if (settings.publicEnquiryEnabled) available.push(branch);
  }
  return available;
};

const publicTenant = async (slug, requestedBranchId) => {
  const organization = await Organization.findOne({
    slug: String(slug || "").toLowerCase(),
    status: "active",
    deletedAt: null,
  }).lean();
  if (!organization) throwHttp("This school's enquiry form is not available.", 404);
  await ensurePublicAdmissionsModule(organization);
  const academicYear = await currentYearForOrg(organization._id);
  if (!academicYear) throwHttp("Admissions are not open because no current academic year is configured.", 409);
  const branches = await getPublicBranches(organization, academicYear);
  let branch = requestedBranchId
    ? branches.find((item) => String(item._id) === String(requestedBranchId))
    : branches.length === 1 ? branches[0] : branches.find((item) => item.isMain) || branches[0] || null;
  if (!branch) throwHttp("Choose a school branch to continue.", 400, "BRANCH_REQUIRED");
  const settings = await ensureSettings({
    organizationId: organization._id,
    branchId: branch._id,
    academicYearId: academicYear._id,
  });
  if (!settings.publicEnquiryEnabled) throwHttp("This school's enquiry form is currently closed.", 404);
  return { organization, branch, academicYear, settings, branches };
};

const captchaSecret = () => {
  if (!process.env.JWT_SECRET) throwHttp("Public enquiry verification is unavailable.", 503);
  return crypto.createHash("sha256").update(process.env.JWT_SECRET).digest();
};

const createCaptchaToken = (payload) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", captchaSecret(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload)), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, encrypted].map((part) => part.toString("base64url")).join(".");
};

const readCaptchaToken = (token) => {
  try {
    const [ivPart, tagPart, encryptedPart] = String(token || "").split(".");
    if (!ivPart || !tagPart || !encryptedPart) throw new Error("Invalid token");
    const decipher = crypto.createDecipheriv("aes-256-gcm", captchaSecret(), Buffer.from(ivPart, "base64url"));
    decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(encryptedPart, "base64url")),
      decipher.final(),
    ]).toString("utf8");
    return JSON.parse(plaintext);
  } catch {
    throwHttp("Complete the CAPTCHA challenge to continue.", 400, "CAPTCHA_INVALID");
  }
};

exports.listEnquiries = async (req, res) => {
  try {
    requireAdmin(req);
    const filter = { ...tenantFilter(tenantOf(req)), deletedAt: null };
    if (req.query.stage && STAGES.includes(req.query.stage)) filter.stage = req.query.stage;
    if (req.query.source && SOURCES.includes(req.query.source)) filter.source = req.query.source;
    if (req.query.classId && mongoose.Types.ObjectId.isValid(req.query.classId)) filter.classApplyingFor = req.query.classId;
    if (req.query.assignedTo && mongoose.Types.ObjectId.isValid(req.query.assignedTo)) filter.assignedTo = req.query.assignedTo;
    if (req.query.from || req.query.to) {
      filter.createdAt = {};
      if (req.query.from) filter.createdAt.$gte = new Date(req.query.from);
      if (req.query.to) filter.createdAt.$lte = new Date(req.query.to);
    }
    if (req.query.search) {
      const expression = new RegExp(String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [{ childName: expression }, { parentName: expression }, { phone: expression }, { email: expression }];
    }
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const [data, total] = await Promise.all([
      Enquiry.find(filter)
        .populate("classApplyingFor", "className section")
        .populate("assignedTo", "name")
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Enquiry.countDocuments(filter),
    ]);
    return res.json({ success: true, data, pagination: { page, limit, total } });
  } catch (error) {
    return sendError(res, error, "Unable to load enquiries");
  }
};

exports.createEnquiry = async (req, res) => {
  try {
    requireAdmin(req);
    validateEnquiry(req.body);
    const tenant = tenantOf(req);
    const schoolClass = await resolveClass(req.body.classApplyingFor, tenant);
    const assignedTo = await assertStaff(req.body.assignedTo, tenant);
    const enquiry = await Enquiry.create({
      ...tenant,
      childName: clean(req.body.childName),
      dateOfBirth: new Date(req.body.dateOfBirth),
      gender: ["male", "female", "other"].includes(req.body.gender) ? req.body.gender : "other",
      classApplyingFor: schoolClass._id,
      parentName: clean(req.body.parentName),
      phone: String(req.body.phone).trim(),
      email: String(req.body.email || "").trim().toLowerCase(),
      source: SOURCES.includes(req.body.source) ? req.body.source : "other",
      notes: String(req.body.notes || "").slice(0, 4000),
      message: String(req.body.message || "").slice(0, 2000),
      assignedTo,
      createdBy: req.user.id,
      stageHistory: [{ to: "New", changedBy: req.user.id, note: "Enquiry created" }],
    });
    await notifyExternalContact({ enquiry, stage: "New", tenant, io: req.app.get("io") });
    await notifyAdmissionsStaff({ enquiry, tenant, io: req.app.get("io"), recipientIds: assignedTo ? [assignedTo] : [] });
    return res.status(201).json({ success: true, data: enquiry });
  } catch (error) {
    return sendError(res, error, "Unable to create the enquiry");
  }
};

exports.getEnquiry = async (req, res) => {
  try {
    requireAdmin(req);
    const enquiry = await findEnquiry(req, req.params.id)
      .populate("classApplyingFor", "className section")
      .populate("assignedTo", "name email")
      .lean();
    if (!enquiry) return res.status(404).json({ success: false, message: "Enquiry not found." });
    const [application, followUps] = await Promise.all([
      AdmissionApplication.findOne({ enquiryId: enquiry._id, ...tenantFilter(tenantOf(req)) }).lean(),
      AdmissionFollowUp.find({ enquiryId: enquiry._id, ...tenantFilter(tenantOf(req)) })
        .populate("assignedTo", "name").sort({ dueAt: -1 }).lean(),
    ]);
    return res.json({ success: true, data: { ...enquiry, application, followUps } });
  } catch (error) {
    return sendError(res, error, "Unable to load the enquiry");
  }
};

exports.updateEnquiry = async (req, res) => {
  try {
    requireAdmin(req);
    const enquiry = await findEnquiry(req, req.params.id);
    if (!enquiry) return res.status(404).json({ success: false, message: "Enquiry not found." });
    if (req.body.stage) {
      await setStage({
        enquiry,
        stage: req.body.stage,
        actorId: req.user.id,
        note: req.body.note || "",
        tenant: tenantOf(req),
        io: req.app.get("io"),
      });
      if (req.body.stage === "Applied") {
        const existingApplication = await AdmissionApplication.findOne({
          enquiryId: enquiry._id,
          ...tenantFilter(tenantOf(req)),
        });
        if (!existingApplication) {
          await AdmissionApplication.create({
            ...tenantFilter(tenantOf(req)),
            enquiryId: enquiry._id,
            childName: enquiry.childName,
            dateOfBirth: enquiry.dateOfBirth,
            gender: enquiry.gender,
            classApplyingFor: enquiry.classApplyingFor,
            parentName: enquiry.parentName,
            parentPhone: enquiry.phone,
            parentEmail: enquiry.email,
            createdBy: req.user.id,
          });
        }
      }
      const applicationStatusByStage = {
        Approved: "approved",
        Waitlisted: "waitlisted",
        Rejected: "rejected",
      };
      if (applicationStatusByStage[req.body.stage]) {
        await AdmissionApplication.updateOne(
          {
            enquiryId: enquiry._id,
            ...tenantFilter(tenantOf(req)),
            status: { $ne: "admitted" },
          },
          { $set: { status: applicationStatusByStage[req.body.stage] } },
        );
      }
      if (["Visit scheduled", "Test or interview"].includes(req.body.stage) && req.body.eventDate) {
        const eventDate = String(req.body.eventDate).slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || Number.isNaN(new Date(`${eventDate}T00:00:00Z`).getTime())) {
          throwHttp("Enter a valid appointment date.");
        }
        const eventIdentity = {
          organizationId: req.user.organizationId,
          branchId: req.user.branchId,
          academicYearId: req.academicYear._id,
          title: `${req.body.stage}: ${enquiry.childName}`,
          startDate: eventDate,
          createdBy: req.user.id,
        };
        let event = await CalendarEvent.findOne(eventIdentity);
        if (!event) {
          event = await CalendarEvent.create({
            ...eventIdentity,
            description: "Admissions appointment. Internal staff event.",
            type: "meeting",
            endDate: eventDate,
            allDay: false,
            startTime: String(req.body.eventTime || ""),
            audience: "teachers",
            staffOnly: true,
            staffUserIds: enquiry.assignedTo ? [enquiry.assignedTo] : [],
            status: "scheduled",
          });
        }
        if (enquiry.assignedTo) {
          await createUserNotifications({
            recipientIds: [enquiry.assignedTo],
            category: "admissions",
            title: "Admissions calendar event created",
            message: `${req.body.stage} for ${enquiry.childName} on ${eventDate}.`,
            link: "/events",
            organizationId: req.user.organizationId,
            branchId: req.user.branchId,
            io: req.app.get("io"),
          });
        }
        return res.json({ success: true, data: { enquiry, event } });
      }
    }
    const previousAssignee = String(enquiry.assignedTo || "");
    if (req.body.assignedTo !== undefined) enquiry.assignedTo = await assertStaff(req.body.assignedTo, tenantOf(req));
    if (req.body.notes !== undefined) enquiry.notes = String(req.body.notes).slice(0, 4000);
    if (req.body.childName !== undefined) enquiry.childName = clean(req.body.childName);
    if (req.body.parentName !== undefined) enquiry.parentName = clean(req.body.parentName);
    if (req.body.phone !== undefined) enquiry.phone = String(req.body.phone).trim();
    if (req.body.email !== undefined) enquiry.email = String(req.body.email).trim().toLowerCase();
    await enquiry.save();
    if (String(enquiry.assignedTo || "") && String(enquiry.assignedTo || "") !== previousAssignee) {
      await notifyAdmissionsStaff({
        enquiry,
        tenant: tenantOf(req),
        io: req.app.get("io"),
        recipientIds: [enquiry.assignedTo],
        includeBranchStaff: false,
        title: "Enquiry assigned to you",
        message: `${enquiry.childName} has been assigned to you.`,
        alertKey: null,
      });
    }
    return res.json({ success: true, data: enquiry });
  } catch (error) {
    return sendError(res, error, "Unable to update the enquiry");
  }
};

exports.addNote = async (req, res) => {
  try {
    requireAdmin(req);
    const enquiry = await findEnquiry(req, req.params.id);
    if (!enquiry) return res.status(404).json({ success: false, message: "Enquiry not found." });
    const note = String(req.body.note || "").trim();
    if (!note || note.length > 1000) throwHttp("Enter a note of 1,000 characters or fewer.");
    enquiry.stageHistory.push({
      from: enquiry.stage,
      to: enquiry.stage,
      note,
      changedBy: req.user.id,
    });
    await enquiry.save();
    return res.status(201).json({ success: true, data: enquiry.stageHistory[enquiry.stageHistory.length - 1] });
  } catch (error) {
    return sendError(res, error, "Unable to save the note");
  }
};

exports.deleteEnquiry = async (req, res) => {
  try {
    requireAdmin(req);
    const enquiry = await findEnquiry(req, req.params.id);
    if (!enquiry) return res.status(404).json({ success: false, message: "Enquiry not found." });
    enquiry.deletedAt = new Date();
    await enquiry.save();
    await writeAuditEntry({
      organizationId: req.user.organizationId,
      branchId: req.user.branchId,
      actorId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.roleName,
    }, {
      action: "delete",
      module: "admissions",
      entityType: "Enquiry",
      entityId: enquiry._id,
      summary: `Deleted enquiry for ${enquiry.childName}`,
    });
    return res.json({ success: true, message: "Enquiry deleted." });
  } catch (error) {
    return sendError(res, error, "Unable to delete the enquiry");
  }
};

exports.createApplication = async (req, res) => {
  try {
    requireAdmin(req);
    const enquiry = await findEnquiry(req, req.params.id);
    if (!enquiry) return res.status(404).json({ success: false, message: "Enquiry not found." });
    const tenant = tenantOf(req);
    const applicationInput = {
      childName: clean(req.body.childName || enquiry.childName),
      dateOfBirth: req.body.dateOfBirth || enquiry.dateOfBirth,
      gender: req.body.gender || enquiry.gender,
      classApplyingFor: req.body.classApplyingFor || enquiry.classApplyingFor,
      parentName: clean(req.body.parentName || enquiry.parentName),
      phone: String(req.body.parentPhone || enquiry.phone).trim(),
      email: String(req.body.parentEmail || enquiry.email || "").trim().toLowerCase(),
    };
    validateEnquiry(applicationInput);
    await resolveClass(applicationInput.classApplyingFor, tenant);
    const siblingStudentId = req.body.siblingStudentId || null;
    if (siblingStudentId) {
      const sibling = await Student.findOne({
        _id: siblingStudentId,
        organizationId: tenant.organizationId,
        branchId: tenant.branchId,
      }).select("_id").lean();
      if (!sibling) throwHttp("The selected sibling is not available in this branch.", 400);
    }
    let application = await AdmissionApplication.findOne({ enquiryId: enquiry._id, ...tenantFilter(tenant) });
    if (!application) {
      application = await AdmissionApplication.create({
        ...tenant,
        enquiryId: enquiry._id,
        childName: applicationInput.childName,
        dateOfBirth: new Date(applicationInput.dateOfBirth),
        gender: applicationInput.gender,
        classApplyingFor: applicationInput.classApplyingFor,
        parentName: applicationInput.parentName,
        parentPhone: applicationInput.phone,
        parentEmail: applicationInput.email,
        assignedTo: enquiry.assignedTo || null,
        ...(req.body.previousSchool !== undefined && { previousSchool: String(req.body.previousSchool).slice(0, 200) }),
        ...(req.body.address && { address: req.body.address }),
        ...(siblingStudentId && { siblingStudentId }),
        createdBy: req.user.id,
      });
    }
    await createRegistrationApplicationInvoices({ application, tenant });
    if (enquiry.stage !== "Applied") {
      await setStage({ enquiry, stage: "Applied", actorId: req.user.id, tenant, io: req.app.get("io") });
    }
    return res.status(201).json({ success: true, data: application });
  } catch (error) {
    return sendError(res, error, "Unable to create the application");
  }
};

exports.listApplications = async (req, res) => {
  try {
    requireAdmin(req);
    const filter = tenantFilter(tenantOf(req));
    if (req.query.status) filter.status = req.query.status;
    const data = await AdmissionApplication.find(filter)
      .populate("enquiryId", "childName parentName phone stage")
      .populate("classApplyingFor", "className section")
      .populate({ path: "assignedTo", select: "name roleId", populate: { path: "roleId", select: "name" } })
      .sort({ updatedAt: -1 })
      .limit(Math.min(100, Math.max(1, Number(req.query.limit) || 50)))
      .lean();
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load applications");
  }
};

exports.getApplication = async (req, res) => {
  try {
    requireAdmin(req);
    const application = await AdmissionApplication.findOne({
      _id: req.params.id,
      ...tenantFilter(tenantOf(req)),
    })
      .populate("enquiryId", "childName parentName phone stage assignedTo")
      .populate("classApplyingFor", "className section")
      .populate({ path: "assignedTo", select: "name roleId", populate: { path: "roleId", select: "name" } })
      .lean();
    if (!application) return res.status(404).json({ success: false, message: "Application not found." });
    return res.json({ success: true, data: application });
  } catch (error) {
    return sendError(res, error, "Unable to load the application");
  }
};

exports.updateApplication = async (req, res) => {
  try {
    requireAdmin(req);
    const application = await AdmissionApplication.findOne({
      _id: req.params.id,
      ...tenantFilter(tenantOf(req)),
    });
    if (!application) return res.status(404).json({ success: false, message: "Application not found." });
    if (application.status === "admitted") throwHttp("An admitted application can no longer be changed.", 409);
    const previousAssignee = String(application.assignedTo || "");
    if (req.body.assignedTo !== undefined) application.assignedTo = await assertStaff(req.body.assignedTo, tenantOf(req));
    if (req.body.childName !== undefined) application.childName = clean(req.body.childName);
    if (req.body.dateOfBirth !== undefined) application.dateOfBirth = new Date(req.body.dateOfBirth);
    if (req.body.gender !== undefined && ["male", "female", "other"].includes(req.body.gender)) application.gender = req.body.gender;
    if (req.body.classApplyingFor !== undefined) {
      await resolveClass(req.body.classApplyingFor, tenantOf(req));
      application.classApplyingFor = req.body.classApplyingFor;
    }
    if (req.body.parentName !== undefined) application.parentName = clean(req.body.parentName);
    if (req.body.parentPhone !== undefined) application.parentPhone = String(req.body.parentPhone).trim();
    if (req.body.parentEmail !== undefined) application.parentEmail = String(req.body.parentEmail).trim().toLowerCase();
    if (req.body.previousSchool !== undefined) application.previousSchool = String(req.body.previousSchool).slice(0, 200);
    if (req.body.address && typeof req.body.address === "object") application.address = req.body.address;
    if (req.body.siblingStudentId !== undefined) {
      if (req.body.siblingStudentId) {
        const sibling = await Student.findOne({
          _id: req.body.siblingStudentId,
          organizationId: req.user.organizationId,
          branchId: req.user.branchId,
        }).select("_id").lean();
        if (!sibling) throwHttp("The selected sibling is not available in this branch.", 400);
        application.siblingStudentId = sibling._id;
      } else {
        application.siblingStudentId = null;
      }
    }
    if (req.body.documentChecklist && typeof req.body.documentChecklist === "object") {
      Object.keys(application.documentChecklist.toObject()).forEach((key) => {
        if (typeof req.body.documentChecklist[key] === "boolean") {
          application.documentChecklist[key] = req.body.documentChecklist[key];
        }
      });
    }
    await application.save();
    if (String(application.assignedTo || "") && String(application.assignedTo || "") !== previousAssignee) {
      const enquiry = await Enquiry.findOne({ _id: application.enquiryId, ...tenantFilter(tenantOf(req)) })
        .select("_id childName").lean();
      if (enquiry) await notifyAdmissionsStaff({
        enquiry,
        tenant: tenantOf(req),
        recipientIds: [application.assignedTo],
        includeBranchStaff: false,
        title: "Application assigned to you",
        message: `${application.childName}'s application has been assigned to you.`,
        alertKey: null,
        io: req.app.get("io"),
      });
    }
    return res.json({ success: true, data: application });
  } catch (error) {
    return sendError(res, error, "Unable to update the application");
  }
};

exports.searchSiblings = async (req, res) => {
  try {
    requireAdmin(req);
    const search = String(req.query.search || "").trim();
    if (search.length < 2 || search.length > 100) return res.json({ success: true, data: [] });
    const expression = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const users = await User.find({
      organizationId: req.user.organizationId,
      role: "student",
      name: expression,
      status: "active",
    }).select("_id name").limit(20).lean();
    const studentUsers = users.map((item) => item._id);
    const data = await Student.find({
      organizationId: req.user.organizationId,
      branchId: req.user.branchId,
      userId: { $in: studentUsers },
    }).select("_id userId admissionNo").populate("userId", "name").limit(20).lean();
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to search siblings");
  }
};

exports.uploadDocuments = async (req, res) => {
  let saved = false;
  try {
    requireAdmin(req);
    const tenant = tenantOf(req);
    const application = await AdmissionApplication.findOne({
      _id: req.params.id,
      ...tenantFilter(tenant),
    });
    if (!application) {
      await Promise.all((req.files || []).map((file) => fs.promises.unlink(file.path).catch(() => {})));
      return res.status(404).json({ success: false, message: "Application not found." });
    }
    const kinds = Array.isArray(req.body.kind) ? req.body.kind : [req.body.kind];
    for (const [index, file] of (req.files || []).entries()) {
      const kind = ["birth_certificate", "transfer_certificate", "photo", "address_proof", "other"].includes(kinds[index])
        ? kinds[index] : "other";
      application.documents.push({
        kind,
        originalName: path.basename(file.originalname.replace(/\\/g, "/")).slice(0, 255),
        filename: path.basename(file.filename),
        mimeType: file.mimetype,
        size: file.size,
      });
      if (Object.prototype.hasOwnProperty.call(application.documentChecklist.toObject(), kind)) {
        application.documentChecklist[kind] = true;
      }
    }
    await application.save();
    saved = true;
    if ((req.files || []).length) {
      const enquiry = await Enquiry.findOne({ _id: application.enquiryId, ...tenantFilter(tenant) })
        .select("_id childName assignedTo").lean();
      if (enquiry) {
        await notifyAdmissionsStaff({
          enquiry,
          tenant,
          recipientIds: [enquiry.assignedTo].filter(Boolean),
          title: "Application documents received",
          message: `New application documents were received for ${application.childName}.`,
          alertKey: null,
          io: req.app.get("io"),
        });
      }
    }
    return res.status(201).json({ success: true, data: application.documents });
  } catch (error) {
    if (!saved) await Promise.all((req.files || []).map((file) => fs.promises.unlink(file.path).catch(() => {})));
    return sendError(res, error, "Unable to upload admission documents");
  }
};

exports.downloadDocument = async (req, res) => {
  try {
    requireAdmin(req);
    const application = await AdmissionApplication.findOne({
      _id: req.params.id,
      ...tenantFilter(tenantOf(req)),
    }).lean();
    const document = application?.documents.find((item) => String(item._id) === req.params.fileId);
    if (!document || path.basename(document.filename) !== document.filename) {
      return res.status(404).json({ success: false, message: "Document not found." });
    }
    return res.download(path.join(DOCUMENT_DIR, document.filename), document.originalName);
  } catch (error) {
    return sendError(res, error, "Unable to download the document");
  }
};

exports.createFollowUp = async (req, res) => {
  try {
    requireAdmin(req);
    const enquiry = await findEnquiry(req, req.params.id);
    if (!enquiry) return res.status(404).json({ success: false, message: "Enquiry not found." });
    const dueAt = new Date(req.body.dueAt);
    if (Number.isNaN(dueAt.getTime())) throwHttp("Enter a valid follow-up date.");
    const followUp = await AdmissionFollowUp.create({
      ...tenantOf(req),
      enquiryId: enquiry._id,
      dueAt,
      note: String(req.body.note || "").slice(0, 1000),
      assignedTo: await assertStaff(req.body.assignedTo || enquiry.assignedTo || req.user.id, tenantOf(req)),
      createdBy: req.user.id,
    });
    return res.status(201).json({ success: true, data: followUp });
  } catch (error) {
    return sendError(res, error, "Unable to create the follow-up");
  }
};

exports.listFollowUps = async (req, res) => {
  try {
    requireAdmin(req);
    const filter = tenantFilter(tenantOf(req));
    if (req.query.done === "true") filter.done = true;
    else filter.done = false;
    const now = new Date();
    if (req.query.bucket === "overdue") filter.dueAt = { $lt: now };
    if (req.query.bucket === "today") {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      filter.dueAt = { $gte: start, $lt: new Date(start.getTime() + 86400000) };
    }
    const data = await AdmissionFollowUp.find(filter)
      .populate("enquiryId", "childName parentName phone")
      .populate("assignedTo", "name")
      .sort({ dueAt: 1 })
      .limit(200)
      .lean();
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load follow-ups");
  }
};

exports.updateFollowUp = async (req, res) => {
  try {
    requireAdmin(req);
    const followUp = await AdmissionFollowUp.findOne({
      _id: req.params.id,
      ...tenantFilter(tenantOf(req)),
    });
    if (!followUp) return res.status(404).json({ success: false, message: "Follow-up not found." });
    if (req.body.done !== undefined) followUp.done = Boolean(req.body.done);
    if (req.body.nextFollowUpAt) {
      const next = new Date(req.body.nextFollowUpAt);
      if (Number.isNaN(next.getTime())) throwHttp("Enter a valid next follow-up date.");
      followUp.nextFollowUpAt = next;
    }
    await followUp.save();
    if (followUp.done && followUp.nextFollowUpAt) {
      await AdmissionFollowUp.create({
        ...tenantOf(req),
        enquiryId: followUp.enquiryId,
        applicationId: followUp.applicationId,
        dueAt: followUp.nextFollowUpAt,
        note: followUp.note,
        assignedTo: followUp.assignedTo,
        createdBy: req.user.id,
      });
    }
    return res.json({ success: true, data: followUp });
  } catch (error) {
    return sendError(res, error, "Unable to update the follow-up");
  }
};

exports.getSettings = async (req, res) => {
  try {
    requireAdmin(req);
    const [data, organization] = await Promise.all([
      ensureSettings(tenantOf(req)),
      Organization.findById(req.user.organizationId).select("slug").lean(),
    ]);
    const baseUrl = process.env.FRONTEND_URL || process.env.CLIENT_URL || "http://localhost:5173";
    return res.json({
      success: true,
      data: {
        ...data.toObject(),
        academicYear: { id: req.academicYear._id, name: req.academicYear.name },
        publicUrl: `${baseUrl}/apply/${organization?.slug || ""}?branchId=${req.user.branchId}`,
      },
    });
  } catch (error) {
    return sendError(res, error, "Unable to load admissions settings");
  }
};

exports.updateSettings = async (req, res) => {
  try {
    requireAdmin(req);
    const setting = await ensureSettings(tenantOf(req));
    if (req.body.publicEnquiryEnabled !== undefined) setting.publicEnquiryEnabled = Boolean(req.body.publicEnquiryEnabled);
    if (req.body.admissionNumberPrefix !== undefined) {
      const prefix = String(req.body.admissionNumberPrefix).trim().toUpperCase();
      if (!/^[A-Z0-9-]{1,20}$/.test(prefix)) throwHttp("Admission number prefix may contain letters, numbers, and hyphens.");
      setting.admissionNumberPrefix = prefix;
    }
    if (Array.isArray(req.body.admissionFeeOptions)) {
      if (req.body.admissionFeeOptions.length > 20) throwHttp("Add no more than 20 admission fee options.");
      setting.admissionFeeOptions = await Promise.all(req.body.admissionFeeOptions.map(async (option) => {
        const name = clean(option.name);
        const amount = Number(option.amount);
        const invoiceOnApplication = option.invoiceOnApplication === true;
        if (!name || name.length > 100 || !Number.isFinite(amount) || amount < 0 || amount > 10000000) {
          throwHttp("Each fee structure needs a name and a valid non-negative amount.");
        }
        if (invoiceOnApplication && (name.toLowerCase() !== "registration fee" || amount <= 0)) {
          throwHttp("Only a Registration fee with an amount greater than zero can be invoiced when the application is created.");
        }
        const classId = option.classId && mongoose.Types.ObjectId.isValid(option.classId)
          ? option.classId
          : null;
        if (option.classId && !classId) throwHttp("Choose a valid class for each admission fee.");
        if (classId) await resolveClass(classId, tenantOf(req));
        return {
          ...(mongoose.Types.ObjectId.isValid(option._id) ? { _id: option._id } : {}),
          name,
          classId,
          amount,
          required: option.required !== false,
          invoiceOnApplication,
          description: String(option.description || "").slice(0, 500),
        };
      }));
    }
    await setting.save();
    return res.json({ success: true, data: setting });
  } catch (error) {
    return sendError(res, error, "Unable to save admissions settings");
  }
};

exports.listClasses = async (req, res) => {
  try {
    requireAdmin(req);
    const tenant = tenantOf(req);
    const [classes, capacities, enrollments] = await Promise.all([
      Class.find({ organizationId: tenant.organizationId, branchId: tenant.branchId }).select("_id className section").sort({ className: 1, section: 1 }).lean(),
      AdmissionSeatCapacity.find(tenantFilter(tenant)).lean(),
      StudentEnrollment.aggregate([
        {
          $match: {
            organizationId: tenant.organizationId,
            branchId: tenant.branchId,
            academicYearId: tenant.academicYearId,
            status: { $in: ["enrolled", "repeated", "promoted"] },
          },
        },
        { $group: { _id: "$classId", count: { $sum: 1 } } },
      ]),
    ]);
    const countByClass = new Map(enrollments.map((entry) => [String(entry._id), entry.count]));
    const capacityByClass = new Map(capacities.map((entry) => [String(entry.classId), entry.capacity]));
    return res.json({
      success: true,
      data: classes.map((item) => ({
        ...item,
        enrolled: countByClass.get(String(item._id)) || 0,
        capacity: capacityByClass.get(String(item._id)) ?? null,
      })),
    });
  } catch (error) {
    return sendError(res, error, "Unable to load classes");
  }
};

exports.updateSeatCapacity = async (req, res) => {
  try {
    requireAdmin(req);
    const capacity = Number(req.body.capacity);
    if (!Number.isInteger(capacity) || capacity < 0 || capacity > 10000) throwHttp("Seat capacity must be a whole number between 0 and 10,000.");
    const tenant = tenantOf(req);
    const schoolClass = await resolveClass(req.params.classId, tenant);
    const occupiedSeats = await StudentEnrollment.countDocuments({
      organizationId: tenant.organizationId,
      branchId: tenant.branchId,
      academicYearId: tenant.academicYearId,
      classId: schoolClass._id,
      status: { $in: ["enrolled", "repeated", "promoted"] },
    });
    const identity = { ...tenantFilter(tenant), classId: schoolClass._id };
    let data = await AdmissionSeatCapacity.findOne(identity);
    if (!data) {
      data = new AdmissionSeatCapacity({ ...identity, capacity, occupiedSeats });
    } else {
      data.capacity = capacity;
      data.occupiedSeats = occupiedSeats;
    }
    await data.save();
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to save seat capacity");
  }
};

exports.reports = async (req, res) => {
  try {
    requireAdmin(req);
    const filter = { ...tenantFilter(tenantOf(req)), deletedAt: null };
    const [funnel, bySource, byClass, byMonth, followUps, classes] = await Promise.all([
      Enquiry.aggregate([{ $match: filter }, { $group: { _id: "$stage", count: { $sum: 1 } } }]),
      Enquiry.aggregate([{ $match: filter }, { $group: { _id: "$source", count: { $sum: 1 } } }]),
      Enquiry.aggregate([
        { $match: filter },
        { $group: { _id: "$classApplyingFor", count: { $sum: 1 } } },
        { $lookup: { from: "classes", localField: "_id", foreignField: "_id", as: "class" } },
        { $unwind: { path: "$class", preserveNullAndEmptyArrays: true } },
        { $project: { count: 1, className: "$class.className", section: "$class.section" } },
      ]),
      Enquiry.aggregate([
        { $match: filter },
        { $group: { _id: { year: { $year: "$createdAt" }, month: { $month: "$createdAt" } }, count: { $sum: 1 } } },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
      ]),
      AdmissionFollowUp.aggregate([
        { $match: tenantFilter(tenantOf(req)) },
        { $group: { _id: "$assignedTo", done: { $sum: { $cond: ["$done", 1, 0] } }, total: { $sum: 1 } } },
        { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "staff" } },
        { $unwind: { path: "$staff", preserveNullAndEmptyArrays: true } },
        { $project: { name: "$staff.name", done: 1, total: 1 } },
      ]),
      Class.find({ organizationId: req.user.organizationId, branchId: req.user.branchId }).select("_id className section").lean(),
    ]);
    const enrolledCounts = await StudentEnrollment.aggregate([
      { $match: { organizationId: req.user.organizationId, branchId: req.user.branchId, academicYearId: req.academicYear._id, status: { $in: ["enrolled", "repeated", "promoted"] } } },
      { $group: { _id: "$classId", admitted: { $sum: 1 } } },
    ]);
    const capacities = await AdmissionSeatCapacity.find(tenantFilter(tenantOf(req))).lean();
    const admittedByClass = new Map(enrolledCounts.map((item) => [String(item._id), item.admitted]));
    const capacityByClass = new Map(capacities.map((item) => [String(item.classId), item.capacity]));
    const stageCounts = Object.fromEntries(funnel.map((item) => [item._id, item.count]));
    const total = Object.values(stageCounts).reduce((sum, count) => sum + count, 0);
    const admitted = stageCounts.Admitted || 0;
    const report = {
      funnel: STAGES.map((stage) => ({ stage, count: stageCounts[stage] || 0 })),
      conversionRate: total ? Math.round((admitted / total) * 10000) / 100 : 0,
      bySource,
      byClass,
      byMonth,
      staffFollowUps: followUps,
      seatFill: classes.map((item) => ({
        ...item,
        admitted: admittedByClass.get(String(item._id)) || 0,
        capacity: capacityByClass.get(String(item._id)) ?? null,
      })),
    };
    return res.json({ success: true, data: report });
  } catch (error) {
    return sendError(res, error, "Unable to generate admissions reports");
  }
};

exports.overview = async (req, res) => {
  try {
    requireAdmin(req);
    return res.json({ success: true, data: await getOverview(tenantOf(req)) });
  } catch (error) {
    return sendError(res, error, "Unable to load the admissions overview");
  }
};

exports.previewImport = async (req, res) => {
  try {
    requireAdmin(req);
    const rows = req.body.rows;
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 500) throwHttp("Upload between 1 and 500 enquiry rows.");
    const data = [];
    for (const [index, row] of rows.entries()) {
      try {
        validateEnquiry(row);
        await resolveClass(row.classApplyingFor, tenantOf(req));
        data.push({ row: index + 1, valid: true, childName: clean(row.childName), parentName: clean(row.parentName) });
      } catch (error) {
        data.push({ row: index + 1, valid: false, message: error.message });
      }
    }
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to preview enquiry import");
  }
};

exports.importEnquiries = async (req, res) => {
  try {
    requireAdmin(req);
    const rows = req.body.rows;
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 500) throwHttp("Upload between 1 and 500 enquiry rows.");
    const created = [];
    const errors = [];
    for (const [index, row] of rows.entries()) {
      try {
        validateEnquiry(row);
        const schoolClass = await resolveClass(row.classApplyingFor, tenantOf(req));
        const enquiry = await Enquiry.create({
          ...tenantOf(req),
          childName: clean(row.childName),
          dateOfBirth: new Date(row.dateOfBirth),
          gender: ["male", "female", "other"].includes(row.gender) ? row.gender : "other",
          classApplyingFor: schoolClass._id,
          parentName: clean(row.parentName),
          phone: String(row.phone).trim(),
          email: String(row.email || "").trim().toLowerCase(),
          source: SOURCES.includes(row.source) ? row.source : "other",
          createdBy: req.user.id,
          stageHistory: [{ to: "New", changedBy: req.user.id, note: "Imported from CSV" }],
        });
        created.push(enquiry);
      } catch (error) {
        errors.push({ row: index + 1, message: error.message });
      }
    }
    for (const enquiry of created) {
      await notifyAdmissionsStaff({ enquiry, tenant: tenantOf(req), io: req.app.get("io") });
    }
    return res.status(201).json({ success: true, data: { created: created.length, errors } });
  } catch (error) {
    return sendError(res, error, "Unable to import enquiries");
  }
};

exports.admitApplication = async (req, res) => {
  try {
    requireAdmin(req);
    const result = await admitApplication({
      applicationId: req.params.id,
      input: req.body,
      user: req.user,
      tenant: tenantOf(req),
      io: req.app.get("io"),
    });
    return res.status(result.alreadyAdmitted ? 200 : 201).json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, "Unable to admit the applicant");
  }
};

exports.listStaff = async (req, res) => {
  try {
    requireAdmin(req);
    const data = await listAdmissionsStaff({
      organizationId: req.user.organizationId,
      branchId: req.user.branchId,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load admissions staff");
  }
};

exports.publicBranches = async (req, res) => {
  try {
    const organization = await Organization.findOne({
      slug: String(req.params.slug).toLowerCase(),
      status: "active",
      deletedAt: null,
    }).lean();
    if (!organization) return res.status(404).json({ success: false, message: "School not found." });
    await ensurePublicAdmissionsModule(organization);
    const academicYear = await currentYearForOrg(organization._id);
    if (!academicYear) throwHttp("Admissions are not open because no current academic year is configured.", 409);
    const data = await getPublicBranches(organization, academicYear);
    if (!data.length) throwHttp("This school's enquiry form is currently closed.", 404);
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load school branches");
  }
};

exports.publicInfo = async (req, res) => {
  try {
    const tenant = await publicTenant(req.params.slug, req.query.branchId);
    const [classes, schoolSettings] = await Promise.all([
      Class.find({
        organizationId: tenant.organization._id,
        branchId: tenant.branch._id,
      }).select("_id className section").sort({ className: 1, section: 1 }).lean(),
      withTenantContext({ organizationId: tenant.organization._id, branchId: tenant.branch._id }, () =>
        SchoolSettings.findOne({
          organizationId: tenant.organization._id,
          branchId: tenant.branch._id,
        }).select("schoolName phone email logo").lean()),
    ]);
    return res.json({
      success: true,
      data: {
        name: schoolSettings?.schoolName || tenant.organization.name,
        phone: schoolSettings?.phone || "",
        email: schoolSettings?.email || "",
        logoUrl: schoolSettings?.logo?.filename
          ? `/admissions/public/${encodeURIComponent(req.params.slug)}/logo?branchId=${encodeURIComponent(tenant.branch._id)}`
          : "",
        branch: { id: tenant.branch._id, name: tenant.branch.name },
        branches: tenant.branches.map(({ _id, name }) => ({ id: _id, name })),
        classes,
      },
    });
  } catch (error) {
    return sendError(res, error, "Unable to load the school enquiry form");
  }
};

exports.publicLogo = async (req, res) => {
  try {
    const tenant = await publicTenant(req.params.slug, req.query.branchId);
    const schoolSettings = await withTenantContext(
      { organizationId: tenant.organization._id, branchId: tenant.branch._id },
      () => SchoolSettings.findOne({
        organizationId: tenant.organization._id,
        branchId: tenant.branch._id,
      }).select("logo.filename logo.mimeType").lean(),
    );
    const logo = schoolSettings?.logo;
    const filename = logo?.filename;
    if (!filename || path.basename(filename) !== filename) {
      return res.status(404).json({ success: false, message: "School logo is not available." });
    }
    const logoPath = path.join(schoolLogoDirectory, filename);
    if (!fs.existsSync(logoPath)) {
      return res.status(404).json({ success: false, message: "School logo file is unavailable." });
    }
    return res.sendFile(logoPath, {
      headers: {
        "Content-Type": logo.mimeType || "application/octet-stream",
        "Cache-Control": "public, max-age=3600",
      },
    }, (error) => {
      if (error && !res.headersSent) {
        return res.status(error.code === "ENOENT" ? 404 : 500).json({
          success: false,
          message: error.code === "ENOENT" ? "School logo file is unavailable." : "Unable to load the school logo.",
        });
      }
      return undefined;
    });
  } catch (error) {
    return sendError(res, error, "Unable to load the school logo");
  }
};

exports.publicCaptcha = async (req, res) => {
  try {
    const tenant = await publicTenant(req.params.slug, req.query.branchId);
    const left = crypto.randomInt(2, 10);
    const right = crypto.randomInt(1, 9);
    const token = createCaptchaToken({
      slug: req.params.slug,
      branchId: String(tenant.branch._id),
      answer: left + right,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
    return res.json({ success: true, data: { question: `${left} + ${right} = ?`, token } });
  } catch (error) {
    return sendError(res, error, "Unable to create CAPTCHA");
  }
};

exports.publicEnquiry = async (req, res) => {
  try {
    const captcha = readCaptchaToken(req.body.captchaToken);
    if (captcha.slug !== req.params.slug || captcha.branchId !== String(req.body.branchId) ||
        Number(captcha.expiresAt) < Date.now() || String(captcha.answer) !== String(req.body.captchaAnswer).trim()) {
      throwHttp("Complete the CAPTCHA challenge to continue.", 400, "CAPTCHA_INVALID");
    }
    const publicData = await publicTenant(req.params.slug, req.body.branchId);
    validateEnquiry(req.body);
    const tenant = {
      organizationId: publicData.organization._id,
      branchId: publicData.branch._id,
      academicYearId: publicData.academicYear._id,
    };
    const schoolClass = await resolveClass(req.body.classApplyingFor, tenant);
    const enquiry = await withTenantContext({
      organizationId: tenant.organizationId,
      branchId: tenant.branchId,
      actorName: "Public enquiry form",
      actorRole: "public",
      ipAddress: req.ip,
      userAgent: req.get("user-agent") || "",
    }, () => Enquiry.create({
      ...tenant,
      childName: clean(req.body.childName),
      dateOfBirth: new Date(req.body.dateOfBirth),
      gender: ["male", "female", "other"].includes(req.body.gender) ? req.body.gender : "other",
      classApplyingFor: schoolClass._id,
      parentName: clean(req.body.parentName),
      phone: String(req.body.phone).trim(),
      email: String(req.body.email || "").trim().toLowerCase(),
      source: "website",
      message: String(req.body.message || "").slice(0, 2000),
      stage: "New",
      stageHistory: [{ to: "New", note: "Submitted through public enquiry form" }],
    }));
    await withTenantContext({ organizationId: tenant.organizationId, branchId: tenant.branchId }, () =>
      notifyExternalContact({ enquiry, stage: "New", tenant, io: req.app.get("io") }));
    await withTenantContext({ organizationId: tenant.organizationId, branchId: tenant.branchId }, () =>
      notifyAdmissionsStaff({ enquiry, tenant, io: req.app.get("io") }));
    return res.status(201).json({
      success: true,
      message: "Thank you. Your enquiry has been received.",
      data: { reference: String(enquiry._id).slice(-8).toUpperCase() },
    });
  } catch (error) {
    return sendError(res, error, "Unable to submit the enquiry");
  }
};

exports.uploadMiddleware = uploadDocuments;
