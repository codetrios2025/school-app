require("../plugins/registerTenantPlugin");
const mongoose = require("mongoose");
const fs = require("node:fs/promises");
const path = require("node:path");
const PDFDocument = require("pdfkit");
const Vehicle = require("../models/TransportVehicle");
const TransportStaffProfile = require("../models/TransportStaffProfile");
const Stop = require("../models/TransportStop");
const Route = require("../models/TransportRoute");
const FeePlan = require("../models/TransportFeePlan");
const Assignment = require("../models/TransportAssignment");
const AssignmentGuard = require("../models/TransportAssignmentGuard");
const Settings = require("../models/TransportSettings");
const Trip = require("../models/TransportTrip");
const ChangeRequest = require("../models/TransportChangeRequest");
const Maintenance = require("../models/TransportMaintenance");
const FuelEntry = require("../models/TransportFuelEntry");
const Incident = require("../models/TransportIncident");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const SchoolClass = require("../models/Class");
const User = require("../models/User");
const Staff = require("../models/Staff");
const ParentStudentLink = require("../models/ParentStudentLink");
const AcademicYear = require("../models/AcademicYear");
const Fee = require("../models/Fee");
const FeeConcession = require("../models/FeeConcession");
const { calculateFeeAmounts, selectFeeConcession } = require("../services/feeConcessions");
const { getDaysOff } = require("../services/calendarEvents");
const { queueAutomaticAlert } = require("../services/communication");
const { writeAuditEntry } = require("../services/auditService");
const { transportRoot } = require("../middleware/transportDocumentUpload");
const {
  assertCapacity,
  assignmentDateRangesOverlap,
  isTransportDocumentExpired,
  shiftConflicts,
  transportFeePeriods,
} = require("../services/transportRules");

const respond = (res, data, status = 200) => res.status(status).json({ success: true, data });
const idOf = (value) => String(value?._id || value || "");
const tenant = (req) => ({ organizationId: req.user.organizationId, branchId: req.user.branchId || null });
const httpError = (message, status = 400, code) => Object.assign(new Error(message), { status, code });
const validId = (value, label) => {
  if (!mongoose.Types.ObjectId.isValid(value)) throw httpError(`Choose a valid ${label}`);
  return value;
};
const handler = (fallback, action) => async (req, res) => {
  try {
    return await action(req, res);
  } catch (error) {
    if ((error.status || 500) >= 500) console.error(`[transport] ${fallback}: ${error.name || "Error"}`);
    return res.status(error.status || 500).json({
      success: false,
      message: error.status ? error.message : fallback,
      ...(error.code ? { code: error.code } : {}),
    });
  }
};
const audit = (req, action, entityType, entityId, summary, after = null) =>
  writeAuditEntry({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId || null,
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.roleName,
    ipAddress: req.ip,
    userAgent: req.get?.("user-agent") || "",
  }, {
    action,
    module: "transport",
    entityType,
    entityId,
    summary,
    after,
  });
const branchAdmin = (req) => ["Branch Admin", "Org Admin", "Super Admin"].includes(req.user.roleName);
const transportManager = (req) => req.user.roleName === "Transport Manager";
const dateOnly = (value) => new Date(value).toISOString().slice(0, 10);
const modelSafe = (document) => document?.toObject ? document.toObject() : document;
const settingsFor = async (req) => {
  const identity = tenant(req);
  const found = await Settings.findOne(identity);
  if (found) return found;
  try {
    return await Settings.create(identity);
  } catch (error) {
    if (error.code !== 11000) throw error;
    const concurrent = await Settings.findOne(identity);
    if (!concurrent) throw error;
    return concurrent;
  }
};
const requireTenantRecord = async (Model, id, label, req) => {
  const record = await Model.findOne({ _id: validId(id, label), ...tenant(req) });
  if (!record) throw httpError(`${label} not found in this branch`, 404);
  return record;
};

const findMember = async (req, memberType, memberId) => {
  const scope = tenant(req);
  const academicYearId = req.academicYear?._id;
  if (memberType === "student") {
    const student = await Student.findOne({
      _id: memberId,
      ...scope,
      status: "active",
      $or: [{ leavingDate: null }, { leavingDate: { $exists: false } }, { leavingDate: { $gte: new Date() } }],
    }).populate("userId", "name").populate("classId", "className section").lean();
    if (!student) throw httpError("Student is inactive or is not in this branch", 403);
    const enrollment = await StudentEnrollment.findOne({
      ...scope,
      studentId: student._id,
      academicYearId,
      status: { $in: ["enrolled", "promoted", "repeated"] },
    }).lean();
    if (!enrollment) throw httpError("Student must be enrolled in the current academic year", 400, "ACTIVE_ENROLLMENT_REQUIRED");
    const classRecord = await SchoolClass.findOne({ _id: enrollment.classId, ...scope }).select("className section").lean();
    return {
      memberType,
      memberId: student._id,
      name: student.userId?.name || "Student",
      className: [classRecord?.className, classRecord?.section].filter(Boolean).join(" - "),
      phone: student.fatherContactNumber || student.guardianContactNumber || student.contactNumber || "",
      student,
    };
  }
  if (memberType === "teacher") {
    const teacher = await User.findOne({
      _id: memberId,
      ...scope,
      role: "teacher",
      status: { $ne: "inactive" },
    }).select("name phone teacherProfile.designation").lean();
    if (!teacher) throw httpError("Teacher is inactive or is not in this branch", 403);
    return { memberType, memberId: teacher._id, name: teacher.name, className: teacher.teacherProfile?.designation || "Teacher", phone: teacher.phone || "" };
  }
  if (memberType === "staff") {
    const staff = await Staff.findOne({
      _id: memberId,
      ...scope,
      status: "active",
      $or: [{ leavingDate: null }, { leavingDate: { $exists: false } }, { leavingDate: { $gte: new Date() } }],
    }).select("name designation phone userId").lean();
    if (!staff) throw httpError("Staff member is inactive or has left this branch", 403);
    return { memberType, memberId: staff._id, name: staff.name, className: staff.designation, phone: staff.phone || "", staff };
  }
  throw httpError("Choose Student, Teacher, or Staff");
};

const validateVehicleDocuments = (vehicle, profile, overrideReason) => {
  const expiredDocuments = (vehicle.documents || []).filter((document) =>
    isTransportDocumentExpired(document.expiresAt),
  );
  const expiredLicence = profile?.licenceExpiry && isTransportDocumentExpired(profile.licenceExpiry);
  if ((expiredDocuments.length || expiredLicence) && !String(overrideReason || "").trim()) {
    throw httpError("Expired vehicle or driving-licence documents require an override reason", 409, "TRANSPORT_DOCUMENT_EXPIRED");
  }
  return expiredDocuments.length > 0 || Boolean(expiredLicence);
};

const verifyRouteStops = async (req, stopIds) => {
  const uniqueIds = [...new Set(stopIds.map(idOf))];
  if (!uniqueIds.length) throw httpError("Add at least one route stop");
  const stops = await Stop.find({ ...tenant(req), _id: { $in: uniqueIds }, isActive: true }).lean();
  if (stops.length !== uniqueIds.length) throw httpError("Every route stop must be active and belong to this branch");
  return stops;
};

const createTransportInvoices = async ({ req, assignment, member, plan, session }) => {
  if (member.memberType !== "student" || !plan) return [];
  const academicYear = req.academicYear || await AcademicYear.findOne({
    _id: assignment.academicYearId,
    organizationId: req.user.organizationId,
  }).session(session).lean();
  if (!academicYear?.endDate) return [];
  const settings = await settingsFor(req);
  const periods = transportFeePeriods({
    startDate: assignment.startDate,
    endDate: academicYear.endDate,
    frequency: plan.frequency,
    amount: plan.amount,
    prorate: settings.prorateFees,
  });
  const concessions = await FeeConcession.find({
    ...tenant(req),
    studentId: member.memberId,
    academicYearId: assignment.academicYearId,
    isActive: true,
  }).session(session).lean();
  const concession = selectFeeConcession(concessions, "Transport fee");
  const invoices = [];
  for (const period of periods) {
    const exists = await Fee.exists({
      ...tenant(req),
      transportAssignmentId: assignment._id,
      transportInvoicePeriod: period.key,
    }).session(session);
    if (exists) continue;
    const amounts = calculateFeeAmounts(period.amount, concession);
    const [invoice] = await Fee.create([{
      ...tenant(req),
      studentId: member.memberId,
      transportAssignmentId: assignment._id,
      transportInvoicePeriod: period.key,
      title: "Transport fee",
      academicYear: academicYear.name,
      academicYearId: assignment.academicYearId,
      schoolId: req.user.branchId || null,
      ...amounts,
      concessionId: concession?._id || null,
      dueDate: period.dueDate,
      description: `Transport fee · ${plan.name} · ${period.key}`,
    }], { session });
    invoices.push(invoice);
  }
  return invoices;
};

const ensureAssignmentGuard = async (req, memberType, memberId) => {
  const identity = { ...tenant(req), memberType, memberId };
  try {
    await AssignmentGuard.updateOne(identity, { $setOnInsert: { ...identity, sequence: 0 } }, { upsert: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
  return identity;
};

const notifyRouteParents = async (req, route, key, title, message) => {
  const settings = await settingsFor(req);
  if (key !== "transport_route_changed" && !settings.notifyParentsOnTrip) return;
  const assignments = await Assignment.find({
    ...tenant(req),
    routeId: route._id,
    status: "active",
    memberType: "student",
  }).select("memberId").lean();
  const studentIds = assignments.map(({ memberId }) => memberId);
  const [students, links] = await Promise.all([
    Student.find({ ...tenant(req), _id: { $in: studentIds } }).select("userId parentEmail").lean(),
    ParentStudentLink.find({
      organizationId: req.user.organizationId,
      branchId: req.user.branchId,
      studentId: { $in: studentIds },
    }).select("parentUserId").lean(),
  ]);
  const recipients = [
    ...students.map((student) => student.userId ? { userId: student.userId } : null),
    ...links.map((link) => ({ userId: link.parentUserId })),
  ].filter(Boolean);
  await queueAutomaticAlert({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId,
    academicYearId: req.academicYear?._id,
    key,
    recipients,
    title,
    variables: { routeName: route.name, message },
    link: "/portal/transport",
    io: req.app?.get?.("io"),
  });
};

const createAssignmentRecord = async (req, input, { session, allowCapacityOverride = false } = {}) => {
  const member = await findMember(req, input.memberType, validId(input.memberId, "member"));
  const route = await requireTenantRecord(Route, input.routeId, "Route", req);
  if (route.academicYearId.toString() !== req.academicYear?._id?.toString()) {
    throw httpError("Route must belong to the current academic year", 400);
  }
  const stopId = validId(input.stopId, "stop");
  if (!route.stops.some((stop) => idOf(stop.stopId) === idOf(stopId))) {
    throw httpError("Selected stop does not belong to this route", 400, "STOP_NOT_ON_ROUTE");
  }
  const vehicle = await requireTenantRecord(Vehicle, route.vehicleId, "Vehicle", req);
  if (route.status !== "active" || vehicle.status !== "active") throw httpError("Route and vehicle must be active", 409);

  const activeAssignments = await Assignment.find({
    ...tenant(req),
    memberType: member.memberType,
    memberId: member.memberId,
    status: "active",
  }).session(session).lean();
  const incoming = { startDate: new Date(input.startDate), endDate: input.endDate ? new Date(input.endDate) : null };
  if (Number.isNaN(incoming.startDate.getTime()) || (incoming.endDate && incoming.endDate < incoming.startDate)) {
    throw httpError("Enter a valid start date and an end date on or after it");
  }
  const conflict = activeAssignments.find((assignment) =>
    shiftConflicts(assignment.shift, input.shift) && assignmentDateRangesOverlap(assignment, incoming),
  );
  if (conflict) throw httpError(`This member already has an active transport assignment for the ${input.shift} shift`, 409, "ACTIVE_ASSIGNMENT_EXISTS");

  const sameRouteAssignments = await Assignment.find({
    ...tenant(req),
    routeId: route._id,
    status: "active",
    startDate: { $lte: incoming.endDate || new Date("9999-12-31") },
    $or: [{ endDate: null }, { endDate: { $gte: incoming.startDate } }],
  }).session(session).lean();
  const settings = await settingsFor(req);
  assertCapacity({
    currentCount: sameRouteAssignments.length,
    capacity: vehicle.seatingCapacity,
    override: allowCapacityOverride && branchAdmin(req) && Boolean(input.overrideReason),
    reason: input.overrideReason,
  });

  let plan = null;
  if (member.memberType === "student") {
    const stop = await Stop.findOne({ _id: stopId, ...tenant(req) }).lean();
    plan = await FeePlan.findOne({
      ...tenant(req),
      academicYearId: req.academicYear._id,
      isActive: true,
      effectiveFrom: { $lte: incoming.startDate },
      $or: [
        { basis: "stop", stopId },
        { basis: "zone", zone: stop?.zone || "" },
        { basis: "distance", minimumDistanceKm: { $lte: stop?.distanceKm ?? 0 }, maximumDistanceKm: { $gte: stop?.distanceKm ?? 0 } },
      ],
    }).sort({ effectiveFrom: -1 }).session(session).lean();
  }
  const vehicleProfile = await TransportStaffProfile.findOne({
    ...tenant(req),
    _id: route.driverProfileId,
  }).select("+licenceNumber").session(session).lean();
  const expiredOverride = validateVehicleDocuments(vehicle, vehicleProfile, input.overrideReason);
  const assignment = new Assignment({
    ...tenant(req),
    academicYearId: req.academicYear._id,
    memberType: member.memberType,
    memberId: member.memberId,
    memberName: member.name,
    routeId: route._id,
    stopId,
    shift: input.shift,
    startDate: incoming.startDate,
    endDate: incoming.endDate,
    feePlanId: plan?._id || null,
    feeStatus: plan ? "active" : "not_applicable",
    overriddenCapacity: sameRouteAssignments.length >= vehicle.seatingCapacity,
    overrideReason: expiredOverride || sameRouteAssignments.length >= vehicle.seatingCapacity ? input.overrideReason || "" : "",
  });
  await assignment.save({ session });
  const invoices = await createTransportInvoices({ req, assignment, member, plan, session });
  return { assignment, invoices };
};

exports.getSummary = handler("Unable to load Transport summary", async (req, res) => {
  const scope = tenant(req);
  const [vehicles, routes, assignments, expiring, expired] = await Promise.all([
    Vehicle.find({ ...scope, status: "active" }).select("seatingCapacity").lean(),
    Route.countDocuments({ ...scope, academicYearId: req.academicYear._id, status: "active" }),
    Assignment.find({ ...scope, academicYearId: req.academicYear._id, status: "active" }).select("memberType routeId").lean(),
    Vehicle.countDocuments({ ...scope, "documents.expiresAt": { $gte: new Date(), $lte: new Date(Date.now() + 30 * 86400000) } }),
    Vehicle.countDocuments({ ...scope, "documents.expiresAt": { $lt: new Date() }, status: "active" }),
  ]);
  return respond(res, {
    activeVehicles: vehicles.length,
    routes,
    membersUsingTransport: new Set(assignments.map((item) => `${item.memberType}:${item.memberId}`)).size,
    seatsAvailable: Math.max(0, vehicles.reduce((total, item) => total + item.seatingCapacity, 0) - assignments.length),
    documentsExpiringSoon: expiring,
    expiredDocuments: expired,
  });
});

exports.listMembers = handler("Unable to load Transport members", async (req, res) => {
  const memberType = req.query.memberType;
  const query = String(req.query.q || "").trim();
  if (memberType === "student") {
    const enrollments = await StudentEnrollment.find({
      ...tenant(req),
      academicYearId: req.academicYear._id,
      status: { $in: ["enrolled", "promoted", "repeated"] },
      ...(req.query.classId ? { classId: validId(req.query.classId, "class") } : {}),
    }).select("studentId classId").lean();
    const studentIds = enrollments.map(({ studentId }) => studentId);
    const searchRegex = query ? new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : null;
    const matchingUserIds = searchRegex
      ? await User.find({ ...tenant(req), role: "student", name: searchRegex }).distinct("_id")
      : [];
    const students = await Student.find({
      ...tenant(req),
      status: "active",
      _id: { $in: studentIds },
      ...(searchRegex ? { $or: [{ admissionNo: searchRegex }, { userId: { $in: matchingUserIds } }] } : {}),
    }).populate("userId", "name").select("admissionNo classId userId").limit(300).lean();
    return respond(res, students.map((student) => ({
      memberType: "student",
      memberId: student._id,
      name: student.userId?.name || "Student",
      admissionNo: student.admissionNo || "",
      classId: student.classId,
    })));
  }
  if (memberType === "teacher") {
    const teachers = await User.find({
      ...tenant(req),
      role: "teacher",
      status: { $ne: "inactive" },
      ...(query ? { name: new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") } : {}),
    }).select("name teacherProfile.designation").limit(300).lean();
    return respond(res, teachers.map((teacher) => ({ memberType, memberId: teacher._id, name: teacher.name, designation: teacher.teacherProfile?.designation || "Teacher" })));
  }
  if (memberType === "staff") {
    const staff = await Staff.find({
      ...tenant(req),
      status: "active",
      ...(query ? { name: new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") } : {}),
    }).select("name designation employeeId").limit(300).lean();
    return respond(res, staff.map((person) => ({ memberType, memberId: person._id, name: person.name, designation: person.designation, employeeId: person.employeeId })));
  }
  const classes = await StudentEnrollment.distinct("classId", {
    ...tenant(req),
    academicYearId: req.academicYear._id,
    status: { $in: ["enrolled", "promoted", "repeated"] },
  });
  return respond(res, await SchoolClass.find({ ...tenant(req), _id: { $in: classes } }).select("className section").sort({ className: 1, section: 1 }).lean());
});

exports.listVehicles = handler("Unable to load vehicles", async (req, res) => {
  const vehicles = await Vehicle.find(tenant(req)).sort({ registrationNumber: 1 }).lean();
  return respond(res, vehicles);
});

exports.createVehicle = handler("Unable to create vehicle", async (req, res) => {
  const data = req.body || {};
  const vehicle = await Vehicle.create({
    ...tenant(req),
    registrationNumber: String(data.registrationNumber || "").trim().toUpperCase(),
    type: data.type,
    make: data.make || "",
    model: data.model || "",
    seatingCapacity: Number(data.seatingCapacity),
    fuelType: data.fuelType || "diesel",
    gpsDeviceId: data.gpsDeviceId || "",
    documents: Array.isArray(data.documents) ? data.documents.map((item) => ({
      type: item.type,
      fileName: item.fileName || "",
      storageKey: "",
      expiresAt: item.expiresAt || null,
    })) : [],
  });
  await audit(req, "create", "TransportVehicle", vehicle._id, "Added a transport vehicle", {
    registrationNumber: vehicle.registrationNumber,
    type: vehicle.type,
  });
  return respond(res, vehicle, 201);
});

exports.updateVehicle = handler("Unable to update vehicle", async (req, res) => {
  const vehicle = await requireTenantRecord(Vehicle, req.params.vehicleId, "Vehicle", req);
  const fields = ["registrationNumber", "type", "make", "model", "seatingCapacity", "fuelType", "status", "gpsDeviceId"];
  for (const field of fields) if (req.body?.[field] !== undefined) vehicle[field] = field === "registrationNumber"
    ? String(req.body[field]).trim().toUpperCase()
    : req.body[field];
  if (Array.isArray(req.body?.documents)) {
    vehicle.documents = req.body.documents.map((item) => ({
      type: item.type,
      fileName: item.fileName || "",
      storageKey: "",
      expiresAt: item.expiresAt || null,
    }));
  }
  await vehicle.save();
  await audit(req, "update", "TransportVehicle", vehicle._id, "Updated transport vehicle", {
    registrationNumber: vehicle.registrationNumber,
    status: vehicle.status,
  });
  return respond(res, vehicle);
});

exports.uploadVehicleDocument = handler("Unable to upload vehicle document", async (req, res) => {
  if (!req.file) throw httpError("Choose a document to upload");
  const documentType = req.params.type;
  const vehicle = await requireTenantRecord(Vehicle, req.params.vehicleId, "Vehicle", req);
  const existing = vehicle.documents.find((document) => document.type === documentType);
  const oldStorageKey = existing?.storageKey;
  const values = {
    type: documentType,
    fileName: path.basename(req.file.originalname).slice(0, 255),
    storageKey: req.file.filename,
    expiresAt: req.body?.expiresAt || null,
  };
  if (existing) Object.assign(existing, values);
  else vehicle.documents.push(values);
  try {
    await vehicle.save();
  } catch (error) {
    await fs.unlink(req.file.path).catch(() => {});
    throw error;
  }
  if (oldStorageKey && oldStorageKey !== values.storageKey) {
    const oldPath = path.join(transportRoot, String(req.user.organizationId), String(req.user.branchId), oldStorageKey);
    await fs.unlink(oldPath).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
  await audit(req, "update", "TransportVehicle", vehicle._id, `Uploaded ${documentType.replace(/_/g, " ")} document`, {
    registrationNumber: vehicle.registrationNumber,
    documentType,
    expiresAt: values.expiresAt,
  });
  return respond(res, vehicle.documents.map(({ storageKey, ...document }) => document), 201);
});

exports.downloadVehicleDocument = handler("Unable to download vehicle document", async (req, res) => {
  const vehicle = await Vehicle.findOne({ _id: validId(req.params.vehicleId, "vehicle"), ...tenant(req) }).select("+documents.storageKey");
  if (!vehicle) throw httpError("Vehicle not found in this branch", 404);
  const document = vehicle.documents.id(validId(req.params.documentId, "document"));
  if (!document?.storageKey) throw httpError("Vehicle document not found", 404);
  const filePath = path.resolve(transportRoot, String(req.user.organizationId), String(req.user.branchId), document.storageKey);
  const relative = path.relative(transportRoot, filePath);
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw httpError("Vehicle document path is invalid", 400);
  }
  await fs.access(filePath);
  await audit(req, "view", "TransportVehicle", vehicle._id, "Downloaded a private vehicle document", { documentType: document.type });
  return res.download(filePath, document.fileName || `${document.type}.pdf`);
});

exports.listStaffProfiles = handler("Unable to load transport staff", async (req, res) => {
  const records = await TransportStaffProfile.find(tenant(req))
    .populate("staffId", "name designation employeeId phone status")
    .sort({ duty: 1 })
    .lean();
  return respond(res, records.map(({ licenceNumber, ...profile }) => profile));
});

exports.saveStaffProfile = handler("Unable to save transport staff profile", async (req, res) => {
  const staff = await requireTenantRecord(Staff, req.body?.staffId, "Staff member", req);
  if (staff.status !== "active" || (staff.leavingDate && staff.leavingDate < new Date())) {
    throw httpError("Driver or conductor must be an active Staff member", 400);
  }
  const duty = req.body?.duty;
  if (!["driver", "conductor"].includes(duty)) throw httpError("Choose Driver or Conductor");
  let profile = await TransportStaffProfile.findOne({ ...tenant(req), staffId: staff._id, duty });
  const before = profile ? { staffId: profile.staffId, duty: profile.duty, licenceExpiry: profile.licenceExpiry } : null;
  if (!profile) profile = new TransportStaffProfile({ ...tenant(req), staffId: staff._id, duty });
  profile.licenceNumber = String(req.body?.licenceNumber || "").trim();
  profile.licenceExpiry = req.body?.licenceExpiry || null;
  profile.badgeNumber = String(req.body?.badgeNumber || "").trim();
  profile.phone = String(req.body?.phone || "").trim();
  profile.emergencyContactName = String(req.body?.emergencyContactName || "").trim();
  profile.emergencyContact = String(req.body?.emergencyContact || "").trim();
  for (const [label, phone] of [["Phone", profile.phone], ["Emergency contact", profile.emergencyContact]]) {
    if (phone && !/^(?:\+91)?\d{10}$/.test(phone)) throw httpError(`${label} must be 10 digits, with an optional +91 prefix.`);
  }
  if (profile.emergencyContactName && profile.emergencyContactName.length < 2) throw httpError("Emergency contact name must be at least 2 characters.");
  await profile.save();
  await audit(req, before ? "update" : "create", "TransportStaffProfile", profile._id, "Updated driver or conductor profile", {
    duty: profile.duty,
    staffId: staff._id,
    licenceExpiry: profile.licenceExpiry,
  });
  const safe = modelSafe(profile);
  delete safe.licenceNumber;
  return respond(res, safe);
});

exports.listStops = handler("Unable to load stops", async (req, res) =>
  respond(res, await Stop.find(tenant(req)).sort({ name: 1 }).lean()));

exports.saveStop = handler("Unable to save stop", async (req, res) => {
  const data = req.body || {};
  const stop = req.params.stopId
    ? await requireTenantRecord(Stop, req.params.stopId, "Stop", req)
    : new Stop({ ...tenant(req) });
  for (const field of ["name", "area", "zone", "distanceKm", "isActive"]) {
    if (data[field] !== undefined) stop[field] = data[field];
  }
  await stop.save();
  await audit(req, req.params.stopId ? "update" : "create", "TransportStop", stop._id, "Saved transport stop", { name: stop.name });
  return respond(res, stop, req.params.stopId ? 200 : 201);
});

exports.listRoutes = handler("Unable to load routes", async (req, res) => {
  const routes = await Route.find({ ...tenant(req), academicYearId: req.academicYear._id })
    .populate("vehicleId", "registrationNumber type seatingCapacity status documents")
    .populate({ path: "driverProfileId", select: "staffId duty phone licenceExpiry", populate: { path: "staffId", select: "name phone" } })
    .populate({ path: "conductorProfileId", select: "staffId duty phone", populate: { path: "staffId", select: "name phone" } })
    .populate("stops.stopId", "name area zone")
    .sort({ name: 1 })
    .lean();
  return respond(res, routes);
});

exports.saveRoute = handler("Unable to save route", async (req, res) => {
  const data = req.body || {};
  const vehicle = await requireTenantRecord(Vehicle, data.vehicleId, "Vehicle", req);
  if (vehicle.status !== "active") throw httpError("Only active vehicles can be assigned to a route", 409);
  const stops = await verifyRouteStops(req, (data.stops || []).map((item) => item.stopId));
  const stopSet = new Set(stops.map(({ _id }) => idOf(_id)));
  const routeStops = (data.stops || []).map((item, index) => {
    if (!stopSet.has(idOf(item.stopId))) throw httpError("Selected stop is not in this branch");
    return {
      stopId: item.stopId,
      sequence: Number(item.sequence) || index + 1,
      pickupTime: item.pickupTime || "",
      dropTime: item.dropTime || "",
    };
  }).sort((a, b) => a.sequence - b.sequence);
  const driver = data.driverProfileId ? await requireTenantRecord(TransportStaffProfile, data.driverProfileId, "Driver profile", req) : null;
  const conductor = data.conductorProfileId ? await requireTenantRecord(TransportStaffProfile, data.conductorProfileId, "Conductor profile", req) : null;
  if (driver && driver.duty !== "driver") throw httpError("Choose a Driver profile");
  if (conductor && conductor.duty !== "conductor") throw httpError("Choose a Conductor profile");
  const expired = validateVehicleDocuments(vehicle, driver, data.overrideReason);
  const route = req.params.routeId
    ? await requireTenantRecord(Route, req.params.routeId, "Route", req)
    : new Route({ ...tenant(req), academicYearId: req.academicYear._id });
  if (!route.isNew && idOf(route.academicYearId) !== idOf(req.academicYear._id)) {
    throw httpError("Route is not in the current academic year", 404);
  }
  const previous = route.isNew ? null : {
    name: route.name,
    code: route.code,
    vehicleId: route.vehicleId,
    driverProfileId: route.driverProfileId,
    conductorProfileId: route.conductorProfileId,
    shift: route.shift,
    startTime: route.startTime,
    stops: route.stops,
  };
  const conflictRoutes = await Route.find({
    ...tenant(req),
    academicYearId: req.academicYear._id,
    status: "active",
    ...(route.isNew ? {} : { _id: { $ne: route._id } }),
    $or: [
      { vehicleId: vehicle._id },
      ...(driver ? [{ driverProfileId: driver._id }] : []),
      ...(conductor ? [{ conductorProfileId: conductor._id }] : []),
    ],
  }).select("name vehicleId driverProfileId conductorProfileId shift").lean();
  const overlappingRoute = conflictRoutes.find((existing) =>
    shiftConflicts(existing.shift, data.shift || "both")
    && (idOf(existing.vehicleId) === idOf(vehicle._id)
      || (driver && idOf(existing.driverProfileId) === idOf(driver._id))
      || (conductor && idOf(existing.conductorProfileId) === idOf(conductor._id))),
  );
  if (overlappingRoute) throw httpError(`Vehicle or transport staff are already assigned to ${overlappingRoute.name} for an overlapping shift`, 409, "TRANSPORT_RESOURCE_CONFLICT");
  route.name = String(data.name || "").trim();
  route.code = String(data.code || "").trim().toUpperCase();
  route.vehicleId = vehicle._id;
  route.driverProfileId = driver?._id || null;
  route.conductorProfileId = conductor?._id || null;
  route.shift = data.shift || "both";
  route.startTime = data.startTime || "";
  route.status = data.status || route.status || "active";
  route.stops = routeStops;
  if (expired && !branchAdmin(req)) throw httpError("Only a Branch Admin can override expired transport documents", 403);
  await route.save();
  await audit(req, previous ? "update" : "create", "TransportRoute", route._id, "Saved transport route", {
    code: route.code,
    vehicleId: route.vehicleId,
    overrideReason: expired ? data.overrideReason : undefined,
  });
  const routeChanged = previous && (
    previous.name !== route.name
    || previous.code !== route.code
    || idOf(previous.vehicleId) !== idOf(route.vehicleId)
    || idOf(previous.driverProfileId) !== idOf(route.driverProfileId)
    || idOf(previous.conductorProfileId) !== idOf(route.conductorProfileId)
    || previous.shift !== route.shift
    || previous.startTime !== route.startTime
    || JSON.stringify((previous.stops || []).map((stop) => ({
      stopId: idOf(stop.stopId),
      sequence: stop.sequence,
      pickupTime: stop.pickupTime,
      dropTime: stop.dropTime,
    }))) !== JSON.stringify(routeStops.map((stop) => ({
      stopId: idOf(stop.stopId),
      sequence: stop.sequence,
      pickupTime: stop.pickupTime,
      dropTime: stop.dropTime,
    })))
  );
  if (routeChanged) {
    await notifyRouteParents(req, route, "transport_route_changed", "Transport route changed", "Vehicle or route details were updated.");
  }
  return respond(res, route, previous ? 200 : 201);
});

exports.listFeePlans = handler("Unable to load transport fee plans", async (req, res) =>
  respond(res, await FeePlan.find({ ...tenant(req), academicYearId: req.academicYear._id })
    .populate("stopId", "name zone")
    .sort({ effectiveFrom: -1 })
    .lean()));

exports.saveFeePlan = handler("Unable to save transport fee plan", async (req, res) => {
  const data = req.body || {};
  if (data.stopId) await requireTenantRecord(Stop, data.stopId, "Stop", req);
  const plan = req.params.planId
    ? await requireTenantRecord(FeePlan, req.params.planId, "Fee plan", req)
    : new FeePlan({ ...tenant(req), academicYearId: req.academicYear._id });
  if (!plan.isNew && idOf(plan.academicYearId) !== idOf(req.academicYear._id)) {
    throw httpError("Fee plan is not in the current academic year", 404);
  }
  for (const field of ["name", "basis", "stopId", "zone", "minimumDistanceKm", "maximumDistanceKm", "amount", "frequency", "effectiveFrom", "isActive"]) {
    if (data[field] !== undefined) plan[field] = data[field];
  }
  await plan.save();
  await audit(req, req.params.planId ? "update" : "create", "TransportFeePlan", plan._id, "Saved transport fee plan", {
    name: plan.name,
    basis: plan.basis,
    amount: plan.amount,
  });
  return respond(res, plan, req.params.planId ? 200 : 201);
});

exports.listAssignments = handler("Unable to load transport assignments", async (req, res) => {
  const assignments = await Assignment.find({
    ...tenant(req),
    academicYearId: req.academicYear._id,
    ...(req.query.status ? { status: req.query.status } : {}),
    ...(req.query.routeId ? { routeId: validId(req.query.routeId, "route") } : {}),
  }).populate("routeId", "name code vehicleId stops")
    .populate("stopId", "name area")
    .sort({ status: 1, memberName: 1 })
    .limit(2000)
    .lean();
  return respond(res, assignments);
});

exports.createAssignment = handler("Unable to assign transport", async (req, res) => {
  const input = req.body || {};
  if (!["pickup", "dropoff", "both"].includes(input.shift)) throw httpError("Choose pick-up, drop-off, or both");
  if (input.overrideReason && !branchAdmin(req)) throw httpError("Only a Branch Admin can override vehicle capacity or expiry", 403);
  const guard = await ensureAssignmentGuard(req, input.memberType, validId(input.memberId, "member"));
  const routeGuard = await ensureAssignmentGuard(req, "route", validId(input.routeId, "route"));
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      await AssignmentGuard.findOneAndUpdate(guard, { $inc: { sequence: 1 } }, { session, returnDocument: "after" });
      await AssignmentGuard.findOneAndUpdate(routeGuard, { $inc: { sequence: 1 } }, { session, returnDocument: "after" });
      result = await createAssignmentRecord(req, input, { session, allowCapacityOverride: true });
    });
  } finally {
    await session.endSession();
  }
  await audit(req, "create", "TransportAssignment", result.assignment._id, "Assigned a member to a transport route", {
    memberType: result.assignment.memberType,
    memberId: result.assignment.memberId,
    routeId: result.assignment.routeId,
    stopId: result.assignment.stopId,
    shift: result.assignment.shift,
    invoiceCount: result.invoices.length,
    overriddenCapacity: result.assignment.overriddenCapacity,
    overrideReason: result.assignment.overrideReason || undefined,
  });
  return respond(res, result, 201);
});

const stopAssignment = async (req, assignment, endDate) => {
  const date = new Date(endDate);
  if (Number.isNaN(date.getTime()) || date < assignment.startDate) throw httpError("End date must be on or after the assignment start date");
  assignment.endDate = date;
  assignment.status = "stopped";
  assignment.feeStatus = assignment.feePlanId ? "stopped" : "not_applicable";
  assignment.stoppedAt = new Date();
  await assignment.save();
  if (assignment.memberType === "student") {
    const plan = assignment.feePlanId
      ? await FeePlan.findOne({ _id: assignment.feePlanId, ...tenant(req) }).lean()
      : null;
    const settings = await settingsFor(req);
    const periods = plan
      ? transportFeePeriods({
        startDate: assignment.startDate,
        endDate: date,
        frequency: plan.frequency,
        amount: plan.amount,
        prorate: settings.prorateFees,
      })
      : [];
    const amountByPeriod = new Map(periods.map((period) => [period.key, period.amount]));
    const fees = await Fee.find({
      ...tenant(req),
      transportAssignmentId: assignment._id,
      transportInvoicePeriod: { $type: "string" },
    });
    for (const fee of fees) {
      if (fee.payments.length) continue;
      const grossAmount = amountByPeriod.get(fee.transportInvoicePeriod) || 0;
      const previousGross = Number(fee.grossAmount ?? fee.amount);
      const concessionRate = previousGross > 0
        ? Number(fee.concessionAmount || 0) / previousGross
        : 0;
      fee.grossAmount = grossAmount;
      fee.concessionAmount = Math.round(grossAmount * concessionRate * 100) / 100;
      fee.amount = Math.max(0, grossAmount - fee.concessionAmount);
      fee.description = grossAmount
        ? `${fee.description || "Transport fee"} · prorated to ${dateOnly(date)}`
        : `${fee.description || "Transport fee"} · cancelled after transport ended`;
      await fee.save();
    }
  }
  return assignment;
};

exports.stopAssignment = handler("Unable to stop transport", async (req, res) => {
  const assignment = await requireTenantRecord(Assignment, req.params.assignmentId, "Assignment", req);
  if (idOf(assignment.academicYearId) !== idOf(req.academicYear._id)) throw httpError("Assignment is not in the current academic year", 404);
  if (assignment.status !== "active") throw httpError("Transport assignment is already stopped", 409);
  const before = { status: assignment.status, endDate: assignment.endDate };
  await stopAssignment(req, assignment, req.body?.endDate);
  await audit(req, "update", "TransportAssignment", assignment._id, "Stopped transport assignment", {
    before,
    endDate: assignment.endDate,
  });
  return respond(res, assignment);
});

exports.listTrips = handler("Unable to load Transport trips", async (req, res) => {
  const trips = await Trip.find({
    ...tenant(req),
    academicYearId: req.academicYear._id,
    ...(req.query.date ? { tripDate: { $gte: new Date(`${req.query.date}T00:00:00.000Z`), $lt: new Date(`${req.query.date}T23:59:59.999Z`) } } : {}),
  }).populate("routeId", "name code stops")
    .populate("vehicleId", "registrationNumber")
    .populate({ path: "driverProfileId", select: "staffId phone", populate: { path: "staffId", select: "name" } })
    .sort({ tripDate: -1 })
    .limit(500)
    .lean();
  return respond(res, trips);
});

exports.startTrip = handler("Unable to start trip", async (req, res) => {
  const route = await requireTenantRecord(Route, req.body?.routeId, "Route", req);
  if (idOf(route.academicYearId) !== idOf(req.academicYear._id)) throw httpError("Route is not in the current academic year", 404);
  if (!branchAdmin(req) && !transportManager(req)) {
    const staffIds = await Staff.find({ ...tenant(req), userId: req.user.id, status: "active" }).distinct("_id");
    const isOwnDriver = route.driverProfileId && await TransportStaffProfile.exists({
      ...tenant(req),
      _id: route.driverProfileId,
      staffId: { $in: staffIds },
      duty: "driver",
    });
    if (!isOwnDriver) throw httpError("Only the route's driver or Transport Manager can start this trip", 403);
  }
  const tripDate = new Date(`${req.body?.tripDate}T00:00:00.000Z`);
  if (Number.isNaN(tripDate.getTime())) throw httpError("Choose a valid trip date");
  const daysOff = await getDaysOff({
    ...tenant(req),
    academicYearId: req.academicYear._id,
    fromDate: tripDate,
    toDate: tripDate,
  });
  if (daysOff.has(dateOnly(tripDate))) throw httpError("No trips are expected on a holiday or weekly off", 409, "TRANSPORT_NON_SERVICE_DAY");
  const profile = route.driverProfileId
    ? await TransportStaffProfile.findOne({ ...tenant(req), _id: route.driverProfileId }).select("+licenceNumber").lean()
    : null;
  const vehicle = await requireTenantRecord(Vehicle, route.vehicleId, "Vehicle", req);
  validateVehicleDocuments(vehicle, profile, req.body?.overrideReason);
  const shift = req.body?.shift;
  if (!["morning_pickup", "afternoon_drop"].includes(shift)) throw httpError("Choose a trip shift");
  const trip = await Trip.create({
    ...tenant(req),
    academicYearId: req.academicYear._id,
    routeId: route._id,
    vehicleId: vehicle._id,
    driverProfileId: route.driverProfileId,
    tripDate,
    shift,
    status: "started",
    startedAt: new Date(),
    notes: req.body?.notes || "",
    createdBy: req.user.id,
  });
  await audit(req, "create", "TransportTrip", trip._id, "Started transport trip", { routeId: route._id, tripDate, shift });
  await notifyRouteParents(req, route, "transport_bus_started", "Bus has started", "");
  return respond(res, trip, 201);
});

exports.updateTrip = handler("Unable to update trip", async (req, res) => {
  const trip = await requireTenantRecord(Trip, req.params.tripId, "Trip", req);
  if (idOf(trip.academicYearId) !== idOf(req.academicYear._id)) throw httpError("Trip is not in the current academic year", 404);
  const route = await requireTenantRecord(Route, trip.routeId, "Route", req);
  const ownDriver = route.driverProfileId
    ? await TransportStaffProfile.exists({ ...tenant(req), _id: route.driverProfileId, staffId: { $in: await Staff.find({ ...tenant(req), userId: req.user.id }).distinct("_id") } })
    : false;
  if (!branchAdmin(req) && !transportManager(req) && !ownDriver) throw httpError("Only the route's driver or Transport Manager can update this trip", 403);
  const action = req.body?.action;
  if (action === "complete") {
    if (trip.status !== "started") throw httpError("Only a started trip can be completed", 409);
    trip.status = "completed";
    trip.completedAt = new Date();
    trip.notes = String(req.body?.notes || trip.notes || "").slice(0, 1000);
    trip.delayReason = String(req.body?.delayReason || "").slice(0, 500);
  } else if (action === "attendance") {
    if (!Array.isArray(req.body?.boarded)) throw httpError("Trip attendance must be a list");
    trip.boarded = req.body.boarded.map(({ assignmentId, boarded }) => ({ assignmentId: validId(assignmentId, "assignment"), boarded: Boolean(boarded) }));
  } else {
    throw httpError("Choose complete trip or save trip attendance");
  }
  await trip.save();
  await audit(req, "update", "TransportTrip", trip._id, action === "complete" ? "Completed transport trip" : "Recorded trip attendance", {
    status: trip.status,
    routeId: trip.routeId,
    tripDate: trip.tripDate,
  });
  if (action === "complete") {
    await notifyRouteParents(req, route, "transport_bus_reached", "Bus reached the stop area", "");
  }
  return respond(res, trip);
});

exports.listChangeRequests = handler("Unable to load Transport requests", async (req, res) =>
  respond(res, await ChangeRequest.find({ ...tenant(req), academicYearId: req.academicYear._id, ...(req.query.status ? { status: req.query.status } : {}) })
    .populate({ path: "assignmentId", populate: [{ path: "routeId", select: "name" }, { path: "stopId", select: "name" }] })
    .populate("requestedStopId", "name")
    .populate("requestedRouteId", "name")
    .sort({ createdAt: -1 })
    .lean()));

exports.reviewChangeRequest = handler("Unable to review Transport request", async (req, res) => {
  const request = await requireTenantRecord(ChangeRequest, req.params.requestId, "Change request", req);
  if (idOf(request.academicYearId) !== idOf(req.academicYear._id)) throw httpError("Change request is not in the current academic year", 404);
  if (request.status !== "pending") throw httpError("This request has already been reviewed", 409);
  const decision = req.body?.decision;
  const reason = String(req.body?.reason || "").trim();
  if (!["approve", "reject"].includes(decision) || reason.length < 5) throw httpError("Choose approve or reject and provide a reason of at least 5 characters");
  if (decision === "approve") {
    const old = await requireTenantRecord(Assignment, request.assignmentId, "Assignment", req);
    await stopAssignment(req, old, new Date());
    await createAssignmentRecord(req, {
      memberType: old.memberType,
      memberId: old.memberId,
      routeId: request.requestedRouteId || old.routeId,
      stopId: request.requestedStopId,
      shift: old.shift,
      startDate: new Date(),
      overrideReason: "",
    });
  }
  request.status = decision === "approve" ? "approved" : "rejected";
  request.reviewedBy = req.user.id;
  request.reviewReason = reason;
  await request.save();
  await audit(req, "update", "TransportChangeRequest", request._id, `Transport change request ${request.status}`, {
    status: request.status,
    reason,
  });
  return respond(res, request);
});

const accessiblePortalMembers = async (req) => {
  const scope = tenant(req);
  if (req.user.roleName === "Parent" || req.user.role === "parent") {
    const links = await ParentStudentLink.find({
      parentUserId: req.user.id,
      $or: [{ schoolId: req.user.branchId }, { schoolId: null }],
    }).select("studentId").lean();
    const students = await Student.find({ ...scope, _id: { $in: links.map((link) => link.studentId) }, status: "active" })
      .populate("userId", "name").select("_id userId").lean();
    return students.map((student) => ({ memberType: "student", memberId: student._id, name: student.userId?.name || "Student" }));
  }
  if (req.user.role === "student" || req.user.roleName === "Student") {
    const student = await Student.findOne({ ...scope, userId: req.user.id, status: "active" }).select("_id").lean();
    return student ? [{ memberType: "student", memberId: student._id }] : [];
  }
  if (req.user.role === "teacher" || req.user.roleName === "Teacher") {
    return [{ memberType: "teacher", memberId: req.user.id }];
  }
  if (req.user.role === "staff" || req.user.roleName === "Staff") {
    const staff = await Staff.findOne({ ...scope, userId: req.user.id, status: "active" }).select("_id").lean();
    return staff ? [{ memberType: "staff", memberId: staff._id }] : [];
  }
  throw httpError("Transport self-service is only available to students, parents, teachers, and staff", 403);
};

exports.myTransport = handler("Unable to load My Transport", async (req, res) => {
  const members = await accessiblePortalMembers(req);
  const filters = members.map(({ memberType, memberId }) => ({ memberType, memberId }));
  const assignments = filters.length ? await Assignment.find({
    ...tenant(req),
    academicYearId: req.academicYear._id,
    status: "active",
    ...({ $or: filters }),
  }).populate({
    path: "routeId",
    select: "name code vehicleId driverProfileId conductorProfileId stops",
    populate: [
      { path: "vehicleId", select: "registrationNumber type status" },
      { path: "driverProfileId", select: "staffId phone", populate: { path: "staffId", select: "name phone" } },
      { path: "conductorProfileId", select: "staffId phone", populate: { path: "staffId", select: "name phone" } },
      { path: "stops.stopId", select: "name area" },
    ],
  }).populate("stopId", "name area").lean() : [];
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);
  const todayEnd = new Date(todayStart);
  todayEnd.setUTCDate(todayEnd.getUTCDate() + 1);
  const routeIds = assignments.map(({ routeId }) => routeId?._id).filter(Boolean);
  const [trips, fees] = await Promise.all([
    routeIds.length ? Trip.find({ ...tenant(req), academicYearId: req.academicYear._id, routeId: { $in: routeIds }, tripDate: { $gte: todayStart, $lt: todayEnd } })
      .populate("routeId", "name code")
      .select("routeId shift status startedAt completedAt delayReason").lean() : [],
    members.filter((member) => member.memberType === "student").length
      ? Fee.find({ ...tenant(req), academicYearId: req.academicYear._id, studentId: { $in: members.filter((member) => member.memberType === "student").map(({ memberId }) => memberId) }, title: "Transport fee" })
        .select("studentId amount payments dueDate").sort({ dueDate: -1 }).limit(200).lean()
      : [],
  ]);
  return respond(res, { members, assignments, trips, fees });
});

exports.requestChange = handler("Unable to request a Transport change", async (req, res) => {
  const members = await accessiblePortalMembers(req);
  const assignment = await requireTenantRecord(Assignment, req.body?.assignmentId, "Assignment", req);
  if (assignment.status !== "active" || idOf(assignment.academicYearId) !== idOf(req.academicYear._id)) {
    throw httpError("Active transport assignment is not in the current academic year", 404);
  }
  if (!members.some((member) => member.memberType === assignment.memberType && idOf(member.memberId) === idOf(assignment.memberId))) {
    throw httpError("You cannot request a change for this member", 403);
  }
  const stop = await requireTenantRecord(Stop, req.body?.requestedStopId, "Stop", req);
  const route = await requireTenantRecord(Route, req.body?.requestedRouteId || assignment.routeId, "Route", req);
  if (idOf(route.academicYearId) !== idOf(req.academicYear._id)) throw httpError("Route is not in the current academic year", 404);
  if (!route.stops.some((item) => idOf(item.stopId) === idOf(stop._id))) throw httpError("Requested stop does not belong to the selected route", 400);
  const reason = String(req.body?.reason || "").trim();
  if (reason.length < 5) throw httpError("Please explain the requested change");
  const request = await ChangeRequest.create({
    ...tenant(req),
    academicYearId: req.academicYear._id,
    assignmentId: assignment._id,
    requestedBy: req.user.id,
    requestedStopId: stop._id,
    requestedRouteId: route._id,
    reason,
  });
  await audit(req, "create", "TransportChangeRequest", request._id, "Requested a Transport stop change", { assignmentId: assignment._id });
  return respond(res, request, 201);
});

exports.listOperations = handler("Unable to load Transport operations", async (req, res) => {
  const filter = { ...tenant(req), ...(req.query.vehicleId ? { vehicleId: validId(req.query.vehicleId, "vehicle") } : {}) };
  const [maintenance, fuel, incidents, assignments, fees, vehicles] = await Promise.all([
    Maintenance.find(filter).populate("vehicleId", "registrationNumber").sort({ date: -1 }).limit(1000).lean(),
    FuelEntry.find(filter).populate("vehicleId", "registrationNumber").sort({ date: -1 }).limit(1000).lean(),
    Incident.find(filter).populate("vehicleId", "registrationNumber").sort({ date: -1 }).limit(1000).lean(),
    Assignment.find({ ...tenant(req), academicYearId: req.academicYear._id }).select("memberType memberName routeId stopId status").populate("routeId", "name").populate("stopId", "name").lean(),
    Fee.find({ ...tenant(req), transportAssignmentId: { $ne: null } }).select("studentId amount payments transportInvoicePeriod transportAssignmentId").lean(),
    Vehicle.find(tenant(req)).select("documents registrationNumber status").lean(),
  ]);
  const expiring = vehicles.flatMap((vehicle) => (vehicle.documents || [])
    .filter((document) => document.expiresAt && document.expiresAt <= new Date(Date.now() + 30 * 86400000))
    .map((document) => ({
      vehicleId: vehicle._id,
      registrationNumber: vehicle.registrationNumber,
      type: document.type,
      expiresAt: document.expiresAt,
      expired: document.expiresAt < new Date(),
    })));
  const feesSummary = fees.reduce((summary, fee) => {
    summary.invoiced += Number(fee.amount || 0);
    summary.collected += (fee.payments || []).reduce((total, payment) => total + Number(payment.amount || 0), 0);
    return summary;
  }, { invoiced: 0, collected: 0 });
  return respond(res, { maintenance, fuel, incidents, assignments, feesSummary, expiring });
});

exports.createOperation = handler("Unable to save Transport operation", async (req, res) => {
  const kind = req.params.kind;
  const Model = { maintenance: Maintenance, fuel: FuelEntry, incidents: Incident }[kind];
  if (!Model) throw httpError("Unknown Transport operation type", 404);
  const vehicle = await requireTenantRecord(Vehicle, req.body?.vehicleId, "Vehicle", req);
  const data = { ...tenant(req), vehicleId: vehicle._id, ...req.body };
  delete data.organizationId;
  delete data.branchId;
  const record = await Model.create(data);
  await audit(req, "create", `Transport${kind}`, record._id, `Added vehicle ${kind} record`, { vehicleId: vehicle._id, date: record.date, cost: record.cost || record.amount });
  return respond(res, record, 201);
});

exports.exportAssignments = handler("Unable to export Transport assignment report", async (req, res) => {
  const assignments = await Assignment.find({ ...tenant(req), academicYearId: req.academicYear._id, status: "active" })
    .populate("routeId", "name code").populate("stopId", "name").sort({ routeId: 1, memberName: 1 }).lean();
  const escapeCsv = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const csv = [
    ["Member", "Type", "Route", "Stop", "Shift", "Start date", "End date"].map(escapeCsv).join(","),
    ...assignments.map((assignment) => [
      assignment.memberName,
      assignment.memberType,
      assignment.routeId?.name,
      assignment.stopId?.name,
      assignment.shift,
      dateOnly(assignment.startDate),
      assignment.endDate ? dateOnly(assignment.endDate) : "",
    ].map(escapeCsv).join(",")),
  ].join("\r\n");
  await audit(req, "export", "TransportAssignment", "report", "Exported Transport assignment report", { count: assignments.length });
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=\"transport-assignments.csv\"");
  return res.send(csv);
});

exports.routeSheet = handler("Unable to create Transport route sheet", async (req, res) => {
  const route = await requireTenantRecord(Route, req.params.routeId, "Route", req);
  if (idOf(route.academicYearId) !== idOf(req.academicYear._id)) throw httpError("Route is not in the current academic year", 404);
  const assignments = await Assignment.find({ ...tenant(req), routeId: route._id, status: "active" })
    .populate("stopId", "name area")
    .lean();
  const students = await Student.find({ ...tenant(req), _id: { $in: assignments.filter((item) => item.memberType === "student").map((item) => item.memberId) } })
    .populate("userId", "name")
    .populate("classId", "className section")
    .select("userId classId fatherContactNumber guardianContactNumber contactNumber")
    .lean();
  const studentById = new Map(students.map((student) => [idOf(student._id), student]));
  const vehicle = await requireTenantRecord(Vehicle, route.vehicleId, "Vehicle", req);
  await audit(req, "export", "TransportRoute", route._id, "Printed Transport route sheet", { routeId: route._id, studentCount: students.length });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="route-${route.code}.pdf"`);
  const doc = new PDFDocument({ margin: 40 });
  doc.pipe(res);
  doc.fontSize(18).text(`Route sheet · ${route.name} (${route.code})`);
  doc.moveDown().fontSize(11).text(`Vehicle: ${vehicle.registrationNumber}   Shift: ${route.shift}`);
  for (const routeStop of [...route.stops].sort((a, b) => a.sequence - b.sequence)) {
    const stop = await Stop.findOne({ _id: routeStop.stopId, ...tenant(req) }).lean();
    doc.moveDown().fontSize(13).text(`${routeStop.sequence}. ${stop?.name || "Stop"} · ${routeStop.pickupTime || routeStop.dropTime || ""}`);
    assignments.filter((item) => idOf(item.stopId?._id || item.stopId) === idOf(routeStop.stopId)).forEach((assignment) => {
      const student = studentById.get(idOf(assignment.memberId));
      doc.fontSize(10).text(`   ${assignment.memberName}${student ? ` · ${student.classId?.className || ""} ${student.classId?.section || ""} · ${student.fatherContactNumber || student.guardianContactNumber || student.contactNumber || ""}` : ""}`);
    });
  }
  doc.end();
});

exports.listSettings = handler("Unable to load Transport settings", async (req, res) =>
  respond(res, modelSafe(await settingsFor(req))));

exports.updateSettings = handler("Unable to save Transport settings", async (req, res) => {
  const settings = await settingsFor(req);
  for (const field of ["prorateFees", "carryPromotedStudents", "tripAttendanceEnabled", "notifyParentsOnTrip"]) {
    if (req.body?.[field] !== undefined) settings[field] = Boolean(req.body[field]);
  }
  settings.updatedBy = req.user.id;
  await settings.save();
  await audit(req, "update", "TransportSettings", settings._id, "Updated Transport settings", {
    prorateFees: settings.prorateFees,
    carryPromotedStudents: settings.carryPromotedStudents,
    tripAttendanceEnabled: settings.tripAttendanceEnabled,
  });
  return respond(res, modelSafe(settings));
});
