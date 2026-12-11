require("../plugins/registerTenantPlugin");
const mongoose = require("mongoose");
const PDFDocument = require("pdfkit");
const QRCode = require("qrcode");
const Book = require("../models/LibraryBook");
const Copy = require("../models/LibraryCopy");
const AccessionCounter = require("../models/LibraryAccessionCounter");
const Settings = require("../models/LibrarySettings");
const Loan = require("../models/LibraryLoan");
const IssueGuard = require("../models/LibraryIssueGuard");
const Reservation = require("../models/LibraryReservation");
const Fine = require("../models/LibraryFine");
const Transaction = require("../models/LibraryTransaction");
const Stocktake = require("../models/LibraryStocktake");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const SchoolClass = require("../models/Class");
const User = require("../models/User");
const Staff = require("../models/Staff");
const Fee = require("../models/Fee");
const AcademicYear = require("../models/AcademicYear");
const ParentStudentLink = require("../models/ParentStudentLink");
const { getDaysOff } = require("../services/calendarEvents");
const { queueAutomaticAlert } = require("../services/communication");
const { writeAuditEntry } = require("../services/auditService");
const {
  activeLoanForTitle,
  calculateOverdueFine,
  formatAccessionNumber,
  validateCopyStatusChange,
} = require("../services/libraryRules");

const respond = (res, data, status = 200) => res.status(status).json({ success: true, data });
const tenant = (req) => ({ organizationId: req.user.organizationId, branchId: req.user.branchId || null });
const idOf = (value) => String(value?._id || value || "");
const httpError = (message, status = 400, code) => Object.assign(new Error(message), { status, code });
const handler = (fallback, action) => async (req, res) => {
  try {
    return await action(req, res);
  } catch (error) {
    if ((error.status || 500) >= 500) console.error(`[library] ${fallback}: ${error.name || "Error"}`);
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
    module: "library",
    entityType,
    entityId,
    summary,
    after,
  });
const validId = (value, label) => {
  if (!mongoose.Types.ObjectId.isValid(value)) throw httpError(`Choose a valid ${label}`);
  return value;
};
const escapeRegex = (value) => String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const searchRegex = (value) => new RegExp(escapeRegex(value).slice(0, 100), "i");
const integer = (value, label, { minimum = 0, maximum = Number.MAX_SAFE_INTEGER } = {}) => {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw httpError(`${label} must be a whole number between ${minimum} and ${maximum}`);
  }
  return parsed;
};
const dateOnly = (value) => {
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) throw httpError("A valid date is required");
  return parsed.toISOString().slice(0, 10);
};
const startOfDay = (value) => new Date(`${dateOnly(value)}T00:00:00.000Z`);
const addDays = (value, days) => {
  const date = startOfDay(value);
  date.setUTCDate(date.getUTCDate() + days);
  return date;
};
const parsePricePaise = (value) => {
  if (value === undefined || value === null || value === "") return 0;
  const match = String(value).trim().match(/^(\d{1,9})(?:\.(\d{1,2}))?$/);
  if (!match) throw httpError("Price must be a non-negative amount with up to two decimals");
  const paise = Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0"));
  return integer(paise, "Price in paise");
};
const activeStudentStatuses = ["enrolled", "promoted", "repeated"];

const settingsFor = async (req) => {
  const scope = tenant(req);
  const found = await Settings.findOne(scope);
  if (found) return found;
  try {
    return await Settings.create(scope);
  } catch (error) {
    if (error.code !== 11000) throw error;
    const concurrent = await Settings.findOne(scope);
    if (!concurrent) throw error;
    return concurrent;
  }
};

const nextAccession = async (req, settings) => {
  const scope = { ...tenant(req), key: "copy" };
  let counter;
  try {
    counter = await AccessionCounter.findOneAndUpdate(
      scope,
      { $inc: { sequence: 1 }, $setOnInsert: { ...tenant(req), key: "copy" } },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    counter = await AccessionCounter.findOneAndUpdate(
      scope,
      { $inc: { sequence: 1 } },
      { returnDocument: "after" },
    );
  }
  if (!counter) throw new Error("Unable to allocate an accession number");
  return formatAccessionNumber(settings.accessionPrefix, counter.sequence, settings.accessionPadding);
};

const appendTransaction = (req, fields) => Transaction.create({
  ...tenant(req),
  academicYearId: req.academicYear?._id || null,
  createdBy: req.user.id,
  ...fields,
});

const memberById = async (req, memberType, memberId) => {
  const scope = tenant(req);
  const today = dateOnly(new Date());
  if (memberType === "student") {
    const [student, enrollment] = await Promise.all([
      Student.findOne({ _id: memberId, ...scope, status: "active" })
        .select("userId admissionNo classId contactNumber parentEmail leavingDate photo")
        .populate("userId", "name status email phone")
        .populate("classId", "className section")
        .lean(),
      StudentEnrollment.findOne({
        ...scope,
        studentId: memberId,
        academicYearId: req.academicYear._id,
        status: { $in: activeStudentStatuses },
      }).select("_id classId").populate("classId", "className section").lean(),
    ]);
    if (!student || !enrollment || student.userId?.status === "inactive" ||
        student.leavingDate && dateOnly(student.leavingDate) < today) {
      throw httpError("This student is inactive, has left, or is not actively enrolled for the current year.", 403);
    }
    return {
      memberType,
      memberId: student._id,
      name: student.userId?.name || "Student",
      memberNo: student.admissionNo || "",
      phone: student.contactNumber || "",
      email: student.parentEmail || student.userId?.email || "",
      className: [enrollment.classId?.className, enrollment.classId?.section].filter(Boolean).join(" - "),
      classValue: enrollment.classId?.className || "",
      section: enrollment.classId?.section || "",
      hasPhoto: Boolean(student.photo?.mimeType),
      userId: student.userId?._id || null,
    };
  }
  if (memberType === "teacher") {
    const user = await User.findOne({
      _id: memberId,
      ...scope,
      role: "teacher",
      $and: [
        { $or: [{ status: "active" }, { status: { $exists: false } }] },
        { $or: [{ "teacherProfile.leavingDate": null }, { "teacherProfile.leavingDate": { $gte: startOfDay(new Date()) } }] },
      ],
    }).select("name email phone status teacherProfile.employeeId teacherProfile.phone teacherProfile.designation teacherProfile.photo").lean();
    if (!user) throw httpError("Teacher is inactive or is not in this branch.", 403);
    return {
      memberType,
      memberId: user._id,
      name: user.name,
      memberNo: user.teacherProfile?.employeeId || "",
      phone: user.teacherProfile?.phone || "",
      email: user.email || "",
      className: user.teacherProfile?.designation || "Teacher",
      hasPhoto: Boolean(user.teacherProfile?.photo?.mimeType),
      userId: user._id,
    };
  }
  if (memberType === "staff") {
    const staff = await Staff.findOne({
      _id: memberId,
      ...scope,
      status: "active",
      $or: [{ leavingDate: null }, { leavingDate: { $gte: startOfDay(new Date()) } }],
    }).select("name employeeId phone email designation userId photo").lean();
    if (!staff) throw httpError("Staff member is inactive or has left this branch.", 403);
    const linkedUser = staff.userId
      ? await User.findOne({ _id: staff.userId, ...scope }).select("_id email phone").lean()
      : null;
    return {
      memberType,
      memberId: staff._id,
      name: staff.name,
      memberNo: staff.employeeId,
      phone: staff.phone || "",
      email: staff.email || linkedUser?.email || "",
      className: staff.designation || "Staff",
      hasPhoto: Boolean(staff.photo?.mimeType),
      userId: linkedUser?._id || null,
    };
  }
  throw httpError("Choose a student, teacher, or staff member");
};

const memberSearch = async (req, query) => {
  const scope = tenant(req);
  const regex = searchRegex(query);
  const enrollments = await StudentEnrollment.find({
    ...scope,
    academicYearId: req.academicYear._id,
    status: { $in: activeStudentStatuses },
  }).select("studentId classId").lean();
  const enrolledIds = enrollments.map(({ studentId }) => studentId);
  const [matchingUsers, teachers, staff] = await Promise.all([
    User.find({
      ...scope,
      role: "student",
      status: { $ne: "inactive" },
      name: regex,
    }).select("_id").limit(200).lean(),
    User.find({
      ...scope,
      role: "teacher",
      $and: [
        { $or: [{ status: "active" }, { status: { $exists: false } }] },
        { $or: [{ name: regex }, { "teacherProfile.employeeId": regex }] },
      ],
    }).select("name teacherProfile").limit(50).lean(),
    Staff.find({
      ...scope,
      status: "active",
      $or: [{ name: regex }, { employeeId: regex }],
    }).select("name employeeId phone designation leavingDate userId").limit(50).lean(),
  ]);
  const userIds = matchingUsers.map(({ _id }) => _id);
  const students = enrolledIds.length ? await Student.find({
      ...scope,
      status: "active",
      _id: { $in: enrolledIds },
      $or: [
        { admissionNo: regex },
        { rollNumber: regex },
        ...(userIds.length ? [{ userId: { $in: userIds } }] : []),
      ],
    }).select("userId admissionNo rollNumber contactNumber classId").populate("userId", "name status").populate("classId", "className section").limit(50).lean() : [];
  const activeEnrollmentIds = new Set(enrollments.map(({ studentId }) => idOf(studentId)));
  const studentRows = students.filter((student) =>
    activeEnrollmentIds.has(idOf(student._id)) && student.userId?.status !== "inactive" &&
      (regex.test(student.admissionNo || "") || regex.test(student.rollNumber || "") || regex.test(student.userId?.name || "")),
  ).map((student) => ({
    id: idOf(student._id),
    memberType: "student",
    name: student.userId?.name || "Student",
    memberNo: student.admissionNo || "",
    phone: student.contactNumber || "",
    className: [student.classId?.className, student.classId?.section].filter(Boolean).join(" - "),
  }));
  return [
    ...studentRows,
    ...teachers.map((user) => ({
      id: idOf(user._id), memberType: "teacher", name: user.name,
      memberNo: user.teacherProfile?.employeeId || "", phone: user.teacherProfile?.phone || "",
      className: user.teacherProfile?.designation || "Teacher",
    })),
    ...staff.filter((item) => !item.leavingDate || dateOnly(item.leavingDate) >= dateOnly(new Date())).map((item) => ({
      id: idOf(item._id), memberType: "staff", name: item.name, memberNo: item.employeeId,
      phone: item.phone || "", className: item.designation || "Staff",
    })),
  ].slice(0, 100);
};

const activeStudentEnrollmentFilter = (req) => ({
  ...tenant(req),
  academicYearId: req.academicYear._id,
  status: { $in: activeStudentStatuses },
});

const activeStudentFilter = (req) => ({
  ...tenant(req),
  status: "active",
  $or: [
    { leavingDate: null },
    { leavingDate: { $exists: false } },
    { leavingDate: { $gte: startOfDay(new Date()) } },
  ],
});

const memberSearchByType = async (req, memberType, query) => {
  const regex = searchRegex(query);
  const scope = tenant(req);
  if (memberType === "student") {
    const classValue = String(req.query.className || "").trim();
    const section = String(req.query.section || "").trim();
    if (!classValue || !section) return [];
    const schoolClass = await SchoolClass.findOne({ ...scope, className: classValue, section })
      .select("_id className section").lean();
    if (!schoolClass) return [];
    const enrollments = await StudentEnrollment.find({
      ...activeStudentEnrollmentFilter(req),
      classId: schoolClass._id,
    }).select("studentId").lean();
    const studentIds = enrollments.map(({ studentId }) => studentId);
    if (!studentIds.length) return [];
    const matchingUsers = await User.find({
      ...scope,
      role: "student",
      status: { $ne: "inactive" },
      name: regex,
    }).select("_id").limit(100).lean();
    const students = await Student.find({
      ...activeStudentFilter(req),
      _id: { $in: studentIds },
      classId: schoolClass._id,
      $or: [
        { admissionNo: regex },
        { rollNumber: regex },
        ...(matchingUsers.length ? [{ userId: { $in: matchingUsers.map(({ _id }) => _id) } }] : []),
      ],
    }).select("userId admissionNo rollNumber contactNumber classId")
      .populate("userId", "name status")
      .populate("classId", "className section")
      .sort({ admissionNo: 1 })
      .limit(50)
      .lean();
    return students
      .filter((student) => student.userId?.status !== "inactive")
      .map((student) => ({
        id: idOf(student._id),
        memberType,
        name: student.userId?.name || "Student",
        memberNo: student.admissionNo || "",
        phone: student.contactNumber || "",
        className: student.classId?.className || "",
        section: student.classId?.section || "",
      }));
  }
  if (memberType === "teacher") {
    const teachers = await User.find({
      ...scope,
      role: "teacher",
      $and: [
        { $or: [{ status: "active" }, { status: { $exists: false } }] },
        { $or: [{ name: regex }, { "teacherProfile.employeeId": regex }] },
        { $or: [{ "teacherProfile.leavingDate": null }, { "teacherProfile.leavingDate": { $gte: startOfDay(new Date()) } }] },
      ],
    }).select("name teacherProfile").sort({ name: 1 }).limit(50).lean();
    return teachers.map((user) => ({
      id: idOf(user._id),
      memberType,
      name: user.name,
      memberNo: user.teacherProfile?.employeeId || "",
      className: user.teacherProfile?.designation || "Teacher",
    }));
  }
  if (memberType === "staff") {
    const staff = await Staff.find({
      ...scope,
      status: "active",
      $or: [{ name: regex }, { employeeId: regex }],
      $and: [
        { $or: [{ leavingDate: null }, { leavingDate: { $exists: false } }, { leavingDate: { $gte: startOfDay(new Date()) } }] },
      ],
    }).select("name employeeId phone designation").sort({ name: 1 }).limit(50).lean();
    return staff.map((item) => ({
      id: idOf(item._id),
      memberType,
      name: item.name,
      memberNo: item.employeeId,
      className: item.designation || "Staff",
    }));
  }
  throw httpError("Choose a student, teacher, or staff member");
};

const activeClassRows = async (req) => {
  const enrollments = await StudentEnrollment.find(activeStudentEnrollmentFilter(req))
    .select("studentId classId").lean();
  if (!enrollments.length) return [];
  const activeStudents = await Student.find({
    ...activeStudentFilter(req),
    _id: { $in: enrollments.map(({ studentId }) => studentId) },
  }).select("_id classId").lean();
  const activeClassesByStudent = new Map(activeStudents.map(({ _id, classId }) => [idOf(_id), idOf(classId)]));
  const classIds = [...new Set(enrollments
    .filter(({ studentId, classId }) => activeClassesByStudent.get(idOf(studentId)) === idOf(classId))
    .map(({ classId }) => idOf(classId)))];
  if (!classIds.length) return [];
  return SchoolClass.find({ ...tenant(req), _id: { $in: classIds } })
    .select("className section")
    .sort({ className: 1, section: 1 })
    .lean();
};

const memberBorrowingStatus = async (req, member, session) => {
  const settings = await settingsFor(req);
  const rule = settings.memberRules[member.memberType];
  if (!rule) throw httpError("Library borrowing rules are not configured for this member", 409);
  const activeLoansQuery = Loan.find({
      ...tenant(req),
      memberType: member.memberType,
      memberId: member.memberId,
      status: "issued",
    }).populate("bookId", "title").populate("copyId", "accessionNumber").select("bookId copyId dueAt").sort({ dueAt: 1 });
  const outstandingFinesQuery = Fine.find({
      ...tenant(req),
      memberType: member.memberType,
      memberId: member.memberId,
      status: { $in: ["unpaid", "invoiced"] },
    }).select("amountPaise");
  if (session) {
    activeLoansQuery.session(session);
    outstandingFinesQuery.session(session);
  }
  const [activeLoans, outstandingFines] = await Promise.all([
    activeLoansQuery.lean(),
    outstandingFinesQuery.lean(),
  ]);
  const outstandingFinePaise = outstandingFines.reduce((sum, fine) => sum + fine.amountPaise, 0);
  const errors = [];
  if (activeLoans.length >= rule.maxBooks) errors.push(`Borrowing limit reached (${rule.maxBooks} books).`);
  if (outstandingFinePaise > settings.maxUnpaidFinePaise) {
    errors.push("Unpaid Library fines exceed the borrowing limit. Please clear the balance first.");
  }
  return {
    eligible: errors.length === 0,
    errors,
    activeLoans,
    issuedCount: activeLoans.length,
    limit: rule.maxBooks,
    remainingBookLimit: Math.max(0, rule.maxBooks - activeLoans.length),
    outstandingFinePaise,
    maxUnpaidFinePaise: settings.maxUnpaidFinePaise,
    loanDays: rule.loanDays,
  };
};

const ensureIssueGuard = async (req, member) => {
  const identity = {
    ...tenant(req),
    memberType: member.memberType,
    memberId: member.memberId,
  };
  try {
    await IssueGuard.updateOne(identity, { $setOnInsert: { ...identity, sequence: 0 } }, { upsert: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
  return identity;
};

const makeBookValues = (body) => {
  const title = String(body?.title || "").trim();
  if (!title) throw httpError("Book title is required");
  if (title.length > 200) throw httpError("Book title must be 200 characters or fewer");
  return {
    title,
    author: String(body.author || "").trim(),
    isbn: String(body.isbn || "").trim().toUpperCase(),
    publisher: String(body.publisher || "").trim(),
    edition: String(body.edition || "").trim(),
    language: String(body.language || "").trim(),
    category: String(body.category || "").trim(),
    subject: String(body.subject || "").trim(),
    pricePaise: body.pricePaise !== undefined ? integer(body.pricePaise, "Price in paise") : parsePricePaise(body.price),
    rack: String(body.rack || "").trim(),
    coverUrl: String(body.coverUrl || "").trim(),
    description: String(body.description || "").trim(),
    referenceOnly: Boolean(body.referenceOnly),
    notForIssue: Boolean(body.notForIssue),
  };
};

const addCopies = async (req, bookId, count, condition = "good", rack = "") => {
  const settings = await settingsFor(req);
  const book = await Book.findOne({ _id: bookId, ...tenant(req) }).select("withdrawnAt").lean();
  if (!book) throw httpError("Book not found in this branch", 404);
  if (book.withdrawnAt) throw httpError("This title has been withdrawn and cannot receive new copies", 409);
  const numberOfCopies = integer(count, "Copy count", { minimum: 1, maximum: 500 });
  if (!["new", "good", "fair", "poor"].includes(condition)) throw httpError("Choose a valid copy condition");
  const copies = [];
  for (let index = 0; index < numberOfCopies; index += 1) {
    copies.push({
      ...tenant(req),
      bookId,
      accessionNumber: await nextAccession(req, settings),
      condition,
      rack: String(rack || "").trim(),
      status: "available",
    });
  }
  return Copy.insertMany(copies);
};

const notifyMember = async (req, member, { key, title, message, link, variables = {} }) => {
  const recipientIds = new Set(member.userId ? [String(member.userId)] : []);
  if (member.memberType === "student") {
    const links = await ParentStudentLink.find({
      ...tenant(req),
      studentId: member.memberId,
    }).select("parentUserId").lean();
    links.forEach(({ parentUserId }) => recipientIds.add(String(parentUserId)));
  }
  const linkedUsers = recipientIds.size
    ? await User.find({
      ...tenant(req),
      _id: { $in: [...recipientIds] },
      $or: [{ status: "active" }, { status: { $exists: false } }],
    }).select("_id name email phone role").lean()
    : [];
  const recipients = linkedUsers.map((user) => ({
    userId: user._id,
    name: user.name || member.name,
    phone: user.phone || member.phone,
    email: user.email || member.email,
    role: user.role || member.memberType,
  }));
  if (member.email && !recipients.some((recipient) => recipient.email === member.email)) {
    recipients.push({ email: member.email, name: member.name, phone: member.phone });
  }
  await queueAutomaticAlert({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId || null,
    academicYearId: req.academicYear?._id || null,
    key,
    recipients,
    title,
    variables: { memberName: member.name, message, ...variables },
    link: link || (member.memberType === "student" ? "/portal/library" : "/my-library"),
    io: req.app?.get?.("io"),
  });
};

const notifyLoanMember = async (req, loan, message, key, title) => {
  const member = await memberById(req, loan.memberType, loan.memberId);
  return notifyMember(req, member, {
    key,
    title,
    message,
    variables: { bookTitle: loan.bookId?.title || "", dueDate: dateOnly(loan.dueAt) },
  });
};

const expireReadyReservations = async (req, bookId) => {
  const expired = await Reservation.find({
    ...tenant(req),
    bookId,
    status: "ready",
    heldUntil: { $lt: new Date() },
  }).select("_id heldCopyId").lean();
  for (const reservation of expired) {
    const updated = await Reservation.updateOne(
      { _id: reservation._id, ...tenant(req), status: "ready", heldUntil: { $lt: new Date() } },
      { $set: { status: "expired", activeReservationKey: null } },
    );
    if (updated.modifiedCount && reservation.heldCopyId) {
      const released = await Copy.updateOne(
        { _id: reservation.heldCopyId, ...tenant(req), status: "reserved" },
        { $set: { status: "available" } },
      );
      if (released.modifiedCount) {
        const [copy, book] = await Promise.all([
          Copy.findOne({ _id: reservation.heldCopyId, ...tenant(req) }).lean(),
          Book.findOne({ _id: bookId, ...tenant(req) }).lean(),
        ]);
        if (copy && book) await fulfillNextReservation(req, copy, book, true);
      }
    }
  }
};

const fulfillNextReservation = async (req, copy, book, skipExpiry = false) => {
  if (!skipExpiry) await expireReadyReservations(req, book._id);
  const settings = await settingsFor(req);
  const claimedCopy = await Copy.findOneAndUpdate(
    { _id: copy._id, ...tenant(req), status: "available" },
    { $set: { status: "reserved" } },
    { returnDocument: "after" },
  );
  if (!claimedCopy) return null;
  const reservation = await Reservation.findOneAndUpdate(
    { ...tenant(req), bookId: book._id, status: "queued" },
    {
      $set: {
        status: "ready",
        heldCopyId: copy._id,
        heldUntil: addDays(new Date(), settings.reservationHoldDays),
      },
    },
    { sort: { createdAt: 1 }, returnDocument: "after" },
  );
  if (!reservation) {
    await Copy.updateOne(
      { _id: copy._id, ...tenant(req), status: "reserved" },
      { $set: { status: "available" } },
    );
    return null;
  }
  const member = await memberById(req, reservation.memberType, reservation.memberId);
  await appendTransaction(req, {
    kind: "reservation_ready",
    bookId: book._id,
    copyId: copy._id,
    reservationId: reservation._id,
    memberType: member.memberType,
    memberId: member.memberId,
    memberName: member.name,
    reason: `Hold until ${dateOnly(reservation.heldUntil)}`,
  });
  await notifyMember(req, member, {
    key: "library_reservation_ready",
    title: "Reserved library book ready",
    message: `${book.title} is ready for collection until ${dateOnly(reservation.heldUntil)}.`,
    variables: { bookTitle: book.title, heldUntil: dateOnly(reservation.heldUntil) },
  });
  return reservation;
};

exports.getSettings = handler("Unable to load Library settings", async (req, res) =>
  respond(res, await settingsFor(req).then((settings) => settings.toObject())),
);

exports.updateSettings = handler("Unable to save Library settings", async (req, res) => {
  const settings = await settingsFor(req);
  const numericFields = [
    ["accessionPadding", 1, 12], ["reservationHoldDays", 1, 30],
    ["maxUnpaidFinePaise", 0, 1000000000], ["finePerDayPaise", 0, 100000000],
    ["graceDays", 0, 365], ["maxFinePerBookPaise", 0, 1000000000],
    ["lostBookProcessingFeePaise", 0, 100000000], ["damagedBookFinePaise", 0, 100000000],
  ];
  for (const [field, minimum, maximum] of numericFields) {
    if (req.body?.[field] !== undefined) settings[field] = integer(req.body[field], field, { minimum, maximum });
  }
  if (req.body?.accessionPrefix !== undefined) {
    const prefix = String(req.body.accessionPrefix).trim().toUpperCase();
    if (!/^[A-Z0-9-]{1,12}$/.test(prefix)) throw httpError("Accession prefix may contain letters, numbers, and hyphens only");
    settings.accessionPrefix = prefix;
  }
  if (req.body?.skipHolidays !== undefined) settings.skipHolidays = Boolean(req.body.skipHolidays);
  if (req.body?.allowMultipleCopiesSameTitle !== undefined) {
    settings.allowMultipleCopiesSameTitle = Boolean(req.body.allowMultipleCopiesSameTitle);
  }
  for (const type of ["student", "teacher", "staff"]) {
    if (req.body?.memberRules?.[type] === undefined) continue;
    const rule = req.body.memberRules[type];
    settings.memberRules[type] = {
      maxBooks: integer(rule.maxBooks, `${type} book limit`, { minimum: 0, maximum: 100 }),
      loanDays: integer(rule.loanDays, `${type} loan days`, { minimum: 1, maximum: 365 }),
      renewalCount: integer(rule.renewalCount, `${type} renewal count`, { minimum: 0, maximum: 20 }),
      renewalDays: integer(rule.renewalDays, `${type} renewal days`, { minimum: 1, maximum: 365 }),
    };
  }
  settings.updatedBy = req.user.id;
  await settings.save();
  await audit(req, "update", "LibrarySettings", settings._id, "Updated Library rules", {
    memberRules: settings.memberRules,
    finePerDayPaise: settings.finePerDayPaise,
    accessionPrefix: settings.accessionPrefix,
  });
  return respond(res, settings.toObject());
});

exports.listMembers = handler("Unable to search Library members", async (req, res) => {
  const query = String(req.query.q || "").trim();
  if (query.length < 2) return respond(res, []);
  if (req.query.memberType) {
    return respond(res, await memberSearchByType(req, String(req.query.memberType), query));
  }
  return respond(res, await memberSearch(req, query));
});

exports.listMemberClasses = handler("Unable to load Library student classes", async (req, res) => {
  const classes = await activeClassRows(req);
  return respond(res, [...new Set(classes.map(({ className }) => className))]);
});

exports.listMemberSections = handler("Unable to load Library class sections", async (req, res) => {
  const className = String(req.query.className || "").trim();
  if (!className) throw httpError("Choose a class to load its sections");
  const classes = await activeClassRows(req);
  return respond(res, [...new Set(classes
    .filter((schoolClass) => schoolClass.className === className)
    .map(({ section }) => section))]);
});

exports.getMemberEligibility = handler("Unable to check Library member eligibility", async (req, res) => {
  const memberType = String(req.params.memberType || "");
  const memberId = validId(req.params.memberId, "member");
  const member = await memberById(req, memberType, memberId);
  const borrowing = await memberBorrowingStatus(req, member);
  return respond(res, {
    member: {
      id: idOf(member.memberId),
      memberType: member.memberType,
      name: member.name,
      memberNo: member.memberNo,
      className: member.className,
      classValue: member.classValue || "",
      section: member.section || "",
      hasPhoto: Boolean(member.hasPhoto),
    },
    ...borrowing,
  });
});

exports.listBooks = handler("Unable to load Library catalog", async (req, res) => {
  const scope = tenant(req);
  const search = String(req.query.search || "").trim();
  const regex = search ? searchRegex(search) : null;
  let accessionBookIds = null;
  if (regex) {
    const copies = await Copy.find({ ...scope, accessionNumber: regex }).select("bookId").limit(500).lean();
    accessionBookIds = copies.map(({ bookId }) => bookId);
  }
  const books = await Book.find({
    ...scope,
    ...(req.query.category ? { category: String(req.query.category) } : {}),
    ...(req.query.language ? { language: String(req.query.language) } : {}),
    ...(regex ? {
      $or: [
        { title: regex }, { author: regex }, { isbn: regex },
        { publisher: regex }, { subject: regex },
        ...(accessionBookIds?.length ? [{ _id: { $in: accessionBookIds } }] : []),
      ],
    } : {}),
  }).sort({ title: 1 }).limit(500).lean();
  const ids = books.map(({ _id }) => _id);
  const copies = ids.length ? await Copy.find({ ...scope, bookId: { $in: ids } }).select("bookId status").lean() : [];
  const counts = new Map();
  copies.forEach((copy) => {
    const key = idOf(copy.bookId);
    const count = counts.get(key) || { available: 0, total: 0 };
    count.total += 1;
    if (copy.status === "available") count.available += 1;
    counts.set(key, count);
  });
  let rows = books.map((book) => ({
    ...book,
    ...(counts.get(idOf(book._id)) || { available: 0, total: 0 }),
  }));
  if (req.query.availability === "available") rows = rows.filter((book) => book.available > 0);
  if (req.query.availability === "unavailable") rows = rows.filter((book) => book.available === 0);
  return respond(res, {
    books: rows,
    categories: [...new Set(books.map((book) => book.category).filter(Boolean))].sort(),
    total: rows.length,
  });
});

exports.searchIssueCopies = handler("Unable to search available Library copies", async (req, res) => {
  const query = String(req.query.q || "").trim();
  if (query.length < 2) return respond(res, []);
  const regex = searchRegex(query);
  const scope = tenant(req);
  const books = await Book.find({
    ...scope,
    withdrawnAt: null,
    referenceOnly: { $ne: true },
    notForIssue: { $ne: true },
    $or: [{ title: regex }, { author: regex }, { isbn: regex }],
  }).select("_id").limit(100).lean();
  const bookIds = books.map(({ _id }) => _id);
  const copies = await Copy.find({
    ...scope,
    status: "available",
    $or: [
      ...(bookIds.length ? [{ bookId: { $in: bookIds } }] : []),
      { accessionNumber: regex },
    ],
  }).select("bookId accessionNumber rack condition status")
    .sort({ accessionNumber: 1 })
    .limit(100)
    .lean();
  const relatedBooks = await Book.find({
    ...scope,
    _id: { $in: copies.map(({ bookId }) => bookId) },
    withdrawnAt: null,
    referenceOnly: { $ne: true },
    notForIssue: { $ne: true },
  }).select("title author").lean();
  const booksById = new Map(relatedBooks.map((book) => [idOf(book._id), book]));
  return respond(res, copies.flatMap((copy) => {
    const book = booksById.get(idOf(copy.bookId));
    return book ? [{ ...copy, bookId: book }] : [];
  }));
});

exports.createBook = handler("Unable to add book to catalog", async (req, res) => {
  const bookValues = makeBookValues(req.body);
  const scope = tenant(req);
  if (bookValues.isbn) {
    const duplicate = await Book.findOne({ ...scope, isbn: bookValues.isbn }).select("_id title").lean();
    if (duplicate) return res.status(409).json({
      success: false,
      code: "DUPLICATE_ISBN",
      message: "A book with this ISBN already exists. Add copies to the existing title instead.",
      existingBook: duplicate,
    });
  }
  const book = await Book.create({ ...scope, ...bookValues, createdBy: req.user.id });
  const copies = await addCopies(req, book._id, req.body.copyCount || 1, req.body.condition || "good", book.rack);
  await audit(req, "create", "LibraryBook", book._id, "Added a Library book title", {
    title: book.title,
    isbn: book.isbn,
    copies: copies.length,
  });
  return respond(res, { ...book.toObject(), copies }, 201);
});

exports.updateBook = handler("Unable to update Library book", async (req, res) => {
  const book = await Book.findOne({ _id: validId(req.params.bookId, "book"), ...tenant(req) });
  if (!book) throw httpError("Book not found in this branch", 404);
  const values = makeBookValues(req.body);
  if (values.isbn) {
    const duplicate = await Book.findOne({
      ...tenant(req),
      isbn: values.isbn,
      _id: { $ne: book._id },
    }).select("_id title").lean();
    if (duplicate) return res.status(409).json({
      success: false,
      code: "DUPLICATE_ISBN",
      message: "A book with this ISBN already exists. Add copies to the existing title instead.",
      existingBook: duplicate,
    });
  }
  const before = {
    title: book.title,
    author: book.author,
    isbn: book.isbn,
    publisher: book.publisher,
    edition: book.edition,
    language: book.language,
    category: book.category,
    subject: book.subject,
    pricePaise: book.pricePaise,
    rack: book.rack,
    coverUrl: book.coverUrl,
    description: book.description,
    referenceOnly: book.referenceOnly,
    notForIssue: book.notForIssue,
  };
  Object.assign(book, values);
  await book.save();
  await audit(req, "update", "LibraryBook", book._id, "Updated Library book details", {
    before,
    after: values,
  });
  return respond(res, book);
});

exports.addCopies = handler("Unable to add book copies", async (req, res) => {
  const book = await Book.findOne({ _id: validId(req.params.bookId, "book"), ...tenant(req) });
  if (!book) throw httpError("Book not found in this branch", 404);
  if (book.withdrawnAt) throw httpError("This title has been withdrawn and cannot receive new copies", 409);
  const copies = await addCopies(req, book._id, req.body?.count, req.body?.condition || "good", book.rack);
  await audit(req, "create", "LibraryCopy", copies[0]?._id, `Added ${copies.length} copy/copies`, {
    bookId: idOf(book._id),
    accessionNumbers: copies.map(({ accessionNumber }) => accessionNumber),
  });
  return respond(res, copies, 201);
});

exports.updateCopy = handler("Unable to update Library copy", async (req, res) => {
  const bookId = validId(req.params.bookId, "book");
  const copyId = validId(req.params.copyId, "copy");
  const copy = await Copy.findOne({ _id: copyId, bookId, ...tenant(req) });
  if (!copy) throw httpError("Copy not found for this title in this branch", 404);
  const body = req.body || {};
  const before = { condition: copy.condition, rack: copy.rack, status: copy.status };
  const updates = {};
  if (body.condition !== undefined) {
    if (!["new", "good", "fair", "poor"].includes(body.condition)) {
      throw httpError("Choose a valid copy condition");
    }
    updates.condition = body.condition;
  }
  if (body.rack !== undefined) {
    if (typeof body.rack !== "string" || body.rack.trim().length > 80) {
      throw httpError("Rack must be 80 characters or fewer");
    }
    updates.rack = body.rack.trim();
  }
  if (body.status !== undefined) {
    try {
      validateCopyStatusChange(copy.status, body.status);
    } catch (error) {
      throw httpError(error.message, 400);
    }
    updates.status = body.status;
  }
  if (!Object.keys(updates).length) throw httpError("Provide at least one copy field to update");
  Object.assign(copy, updates);
  await copy.save();
  await audit(req, "update", "LibraryCopy", copy._id, "Updated Library copy details", {
    bookId: idOf(bookId),
    accessionNumber: copy.accessionNumber,
    before,
    after: updates,
  });
  return respond(res, copy);
});

exports.withdrawBook = handler("Unable to withdraw Library title", async (req, res) => {
  const book = await Book.findOne({ _id: validId(req.params.bookId, "book"), ...tenant(req) });
  if (!book) throw httpError("Book not found in this branch", 404);
  if (book.withdrawnAt) throw httpError("This title has already been withdrawn", 409);
  const activeCopies = await Copy.find({
    ...tenant(req),
    bookId: book._id,
    status: { $in: ["issued", "reserved"] },
  }).select("_id accessionNumber status").lean();
  const activeReservations = await Reservation.exists({
    ...tenant(req),
    bookId: book._id,
    status: { $in: ["queued", "ready"] },
  });
  if (activeCopies.length || activeReservations) {
    throw httpError("Cannot withdraw this title while copies are issued or reserved. Return or cancel the active loans and reservations first.", 409);
  }

  const withdrawnAt = new Date();
  const markedBook = await Book.findOneAndUpdate(
    { _id: book._id, ...tenant(req), withdrawnAt: null },
    { $set: { withdrawnAt, withdrawnBy: req.user.id } },
    { returnDocument: "after" },
  );
  if (!markedBook) throw httpError("This title has already been withdrawn", 409);

  const racedActiveCopy = await Copy.exists({
    ...tenant(req),
    bookId: book._id,
    status: { $in: ["issued", "reserved"] },
  });
  const racedReservation = await Reservation.exists({
    ...tenant(req),
    bookId: book._id,
    status: { $in: ["queued", "ready"] },
  });
  if (racedActiveCopy || racedReservation) {
    await Book.updateOne(
      { _id: book._id, ...tenant(req), withdrawnAt },
      { $set: { withdrawnAt: null, withdrawnBy: null } },
    );
    throw httpError("A copy became issued or reserved while withdrawing. Refresh and try again.", 409);
  }

  const copies = await Copy.find({
    ...tenant(req),
    bookId: book._id,
    status: { $in: ["available", "damaged", "lost"] },
  }).select("_id accessionNumber status").lean();
  const ids = copies.map(({ _id }) => _id);
  if (ids.length) {
    const result = await Copy.updateMany(
      { ...tenant(req), _id: { $in: ids }, status: { $in: ["available", "damaged", "lost"] } },
      { $set: { status: "withdrawn" } },
    );
    if (result.modifiedCount !== ids.length) {
      await Promise.all(copies.map((copy) => Copy.updateOne(
        { _id: copy._id, ...tenant(req), status: "withdrawn" },
        { $set: { status: copy.status } },
      )));
      await Book.updateOne(
        { _id: book._id, ...tenant(req), withdrawnAt },
        { $set: { withdrawnAt: null, withdrawnBy: null } },
      );
      throw httpError("A copy became issued or reserved while withdrawing. Refresh and try again.", 409);
    }
  }
  await audit(req, "update", "LibraryBook", book._id, "Withdrew Library title and copies", {
    withdrawnAt,
    copies: copies.map(({ _id, accessionNumber, status }) => ({
      copyId: idOf(_id),
      accessionNumber,
      previousStatus: status,
      status: "withdrawn",
    })),
  });
  return respond(res, markedBook);
});

exports.importPreview = handler("Unable to preview Library import", async (req, res) => {
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > 500) throw httpError("Provide 1 to 500 CSV rows");
  const scope = tenant(req);
  const seen = new Map();
  const preview = [];
  for (const [index, raw] of rows.entries()) {
    try {
      const row = makeBookValues(raw);
      const existing = row.isbn ? await Book.findOne({ ...scope, isbn: row.isbn }).select("_id title").lean() : null;
      const earlier = row.isbn ? seen.get(row.isbn) : null;
      if (row.isbn) seen.set(row.isbn, index + 1);
      preview.push({
        row: index + 1,
        title: row.title,
        isbn: row.isbn,
        copyCount: integer(raw.copyCount || 1, "Copy count", { minimum: 1, maximum: 500 }),
        duplicate: existing || null,
        duplicateRow: earlier || null,
        valid: !earlier,
        warning: earlier ? `Duplicate ISBN in row ${earlier}` : existing ? "ISBN already exists; choose add copies to existing title" : "",
      });
    } catch (error) {
      preview.push({ row: index + 1, valid: false, warning: error.message });
    }
  }
  return respond(res, preview);
});

exports.importBooks = handler("Unable to import Library catalog", async (req, res) => {
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > 500) throw httpError("Provide 1 to 500 CSV rows");
  const result = { titlesCreated: 0, copiesAdded: 0, skipped: 0, errors: [] };
  for (const [index, raw] of rows.entries()) {
    try {
      const values = makeBookValues(raw);
      let book = values.isbn
        ? await Book.findOne({ ...tenant(req), isbn: values.isbn })
        : null;
      if (book) {
        if (raw.duplicateAction !== "add_copies") {
          result.skipped += 1;
          result.errors.push({ row: index + 1, message: "Duplicate ISBN skipped; set duplicateAction to add_copies to attach copies." });
          continue;
        }
      } else {
        book = await Book.create({ ...tenant(req), ...values, createdBy: req.user.id });
        result.titlesCreated += 1;
      }
      const copies = await addCopies(req, book._id, raw.copyCount || 1, raw.condition || "good", book.rack);
      result.copiesAdded += copies.length;
    } catch (error) {
      result.skipped += 1;
      result.errors.push({ row: index + 1, message: error.message });
    }
  }
  await audit(req, "create", "LibraryBook", "import", "Imported Library catalog CSV", result);
  return respond(res, result);
});

exports.getBook = handler("Unable to load book details", async (req, res) => {
  const book = await Book.findOne({ _id: validId(req.params.bookId, "book"), ...tenant(req) }).lean();
  if (!book) throw httpError("Book not found in this branch", 404);
  const [copies, history] = await Promise.all([
    Copy.find({ ...tenant(req), bookId: book._id }).sort({ accessionNumber: 1 }).lean(),
    Transaction.find({ ...tenant(req), bookId: book._id }).sort({ createdAt: -1 }).limit(100).lean(),
  ]);
  await audit(req, "read", "LibraryBook", book._id, "Viewed Library title and copy history", { title: book.title });
  return respond(res, { book, copies, history });
});

exports.printLabels = handler("Unable to create Library barcode labels", async (req, res) => {
  const copyIds = Array.isArray(req.body?.copyIds) ? req.body.copyIds.slice(0, 300) : [];
  if (!copyIds.length || copyIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
    throw httpError("Select valid book copies for label printing");
  }
  const copies = await Copy.find({ ...tenant(req), _id: { $in: copyIds } })
    .populate("bookId", "title").sort({ accessionNumber: 1 }).lean();
  if (copies.length !== copyIds.length) throw httpError("One or more selected copies are unavailable in this branch", 404);
  const document = new PDFDocument({ size: "A4", margin: 28 });
  const chunks = [];
  document.on("data", (chunk) => chunks.push(chunk));
  const finished = new Promise((resolve, reject) => {
    document.on("end", resolve);
    document.on("error", reject);
  });
  for (let index = 0; index < copies.length; index += 1) {
    const copy = copies[index];
    const x = 28 + (index % 3) * 185;
    const y = 28 + Math.floor(index / 3) * 130;
    if (y + 120 > 790) document.addPage();
    const labelY = y > 790 ? 28 : y;
    const qr = await QRCode.toDataURL(copy.accessionNumber, { margin: 1, width: 110 });
    document.rect(x, labelY, 170, 112).stroke("#9ca3af");
    document.image(qr, x + 7, labelY + 9, { width: 72, height: 72 });
    document.fontSize(8).text(copy.bookId?.title || "Library book", x + 84, labelY + 14, { width: 78, height: 50 });
    document.fontSize(9).text(copy.accessionNumber, x + 84, labelY + 72, { width: 78 });
  }
  document.end();
  await finished;
  const pdf = Buffer.concat(chunks);
  await audit(req, "export", "LibraryCopy", "labels", "Printed Library QR labels", { count: copies.length });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", 'attachment; filename="library-labels.pdf"');
  return res.status(200).send(pdf);
});

exports.issue = handler("Unable to issue book", async (req, res) => {
  const { memberType } = req.body || {};
  const memberId = validId(req.body?.memberId, "member");
  const member = await memberById(req, memberType, memberId);
  const accessionNumber = String(req.body?.accessionNumber || "").trim().toUpperCase();
  const requestedCopy = await Copy.findOne({
    ...tenant(req),
    ...(req.body?.copyId ? { _id: validId(req.body.copyId, "copy") } : { accessionNumber }),
  });
  if (!requestedCopy) throw httpError("Copy not found in this branch", 404);
  const book = await Book.findOne({ _id: requestedCopy.bookId, ...tenant(req) });
  if (!book) throw httpError("Book title not found in this branch", 404);
  if (book.withdrawnAt) throw httpError("This title has been withdrawn and cannot be issued", 409);
  if (book.referenceOnly || book.notForIssue) throw httpError("This title is reference-only and cannot be issued", 409);
  await expireReadyReservations(req, book._id);
  const copy = await Copy.findOne({ _id: requestedCopy._id, ...tenant(req) });
  if (!copy) throw httpError("Copy not found in this branch", 404);
  const settings = await settingsFor(req);
  const guardIdentity = await ensureIssueGuard(req, member);
  const session = await mongoose.startSession();
  let reservation = null;
  let claimed = null;
  let loan = null;
  try {
    await session.withTransaction(async () => {
      const guard = await IssueGuard.findOneAndUpdate(
        guardIdentity,
        { $inc: { sequence: 1 } },
        { session, returnDocument: "after" },
      );
      if (!guard) throw new Error("Unable to acquire the member issue guard");

      reservation = null;
      if (copy.status === "reserved" && req.body?.reservationId) {
        reservation = await Reservation.findOne({
          _id: validId(req.body.reservationId, "reservation"),
          ...tenant(req),
          heldCopyId: copy._id,
          status: "ready",
          memberType,
          memberId,
          heldUntil: { $gte: new Date() },
        }).session(session);
      }
      if (copy.status !== "available" && !reservation) {
        throw httpError("This copy is not available or is reserved for someone else", 409);
      }

      const borrowing = await memberBorrowingStatus(req, member, session);
      if (!settings.allowMultipleCopiesSameTitle) {
        const sameTitleLoan = activeLoanForTitle(borrowing.activeLoans, book._id);
        if (sameTitleLoan) {
          const heldAccession = sameTitleLoan.copyId?.accessionNumber || "an active copy";
          throw httpError(`${member.name} already has ${book.title} (${heldAccession})`, 409, "TITLE_ALREADY_ISSUED");
        }
      }
      if (borrowing.issuedCount >= borrowing.limit) {
        throw httpError(`Borrowing limit reached (${borrowing.limit} books)`, 409, "BORROW_LIMIT");
      }
      if (borrowing.outstandingFinePaise > borrowing.maxUnpaidFinePaise) {
        throw httpError("Unpaid Library fines exceed the borrowing limit. Please clear the balance first.", 409, "UNPAID_FINE_LIMIT");
      }

      claimed = await Copy.findOneAndUpdate(
        { _id: copy._id, ...tenant(req), status: reservation ? "reserved" : "available" },
        { $set: { status: "issued" } },
        { returnDocument: "after", session },
      );
      if (!claimed) throw httpError("This copy was just issued or reserved. Refresh and try again.", 409);

      [loan] = await Loan.create([{
        ...tenant(req),
        academicYearId: req.academicYear?._id || null,
        bookId: book._id,
        copyId: copy._id,
        memberType,
        memberId,
        memberName: member.name,
        dueAt: addDays(new Date(), borrowing.loanDays),
        issuedBy: req.user.id,
      }], { session });

      if (reservation) {
        const result = await Reservation.updateOne(
          { _id: reservation._id, ...tenant(req), status: "ready" },
          { $set: { status: "fulfilled", activeReservationKey: null } },
          { session },
        );
        if (result.modifiedCount !== 1) throw httpError("This reservation is no longer ready for pickup", 409);
      }
    });
  } catch (error) {
    throw error;
  } finally {
    await session.endSession();
  }
  await appendTransaction(req, {
    kind: "issued",
    loanId: loan._id,
    bookId: book._id,
    copyId: copy._id,
    memberType,
    memberId,
    memberName: member.name,
    reason: `Due ${dateOnly(loan.dueAt)}`,
  });
  await audit(req, "create", "LibraryLoan", loan._id, "Issued a Library copy", {
    copyId: copy._id,
    memberType,
    memberId,
    dueAt: loan.dueAt,
  });
  await notifyMember(req, member, {
    key: "library_issued",
    title: "Library book issued",
    message: `${book.title} is due on ${dateOnly(loan.dueAt)}.`,
    link: "/my-library",
    variables: { bookTitle: book.title, dueDate: dateOnly(loan.dueAt) },
  });
  return respond(res, { loan, book, copy: claimed, member }, 201);
});

exports.issueSlip = handler("Unable to print Library issue slip", async (req, res) => {
  const loan = await Loan.findOne({ _id: validId(req.params.loanId, "loan"), ...tenant(req) })
    .populate("bookId", "title author")
    .populate("copyId", "accessionNumber")
    .lean();
  if (!loan) throw httpError("Library loan not found in this branch", 404);
  const document = new PDFDocument({ size: "A5", margin: 32 });
  const chunks = [];
  document.on("data", (chunk) => chunks.push(chunk));
  const finished = new Promise((resolve, reject) => {
    document.on("end", resolve);
    document.on("error", reject);
  });
  document.fontSize(18).text("Library issue slip", { align: "center" });
  document.moveDown();
  document.fontSize(11).text(`Member: ${loan.memberName}`);
  document.text(`Book: ${loan.bookId?.title || "Library book"}`);
  document.text(`Author: ${loan.bookId?.author || "—"}`);
  document.text(`Accession number: ${loan.copyId?.accessionNumber || "—"}`);
  document.text(`Issued: ${dateOnly(loan.issuedAt)}`);
  document.text(`Due: ${dateOnly(loan.dueAt)}`);
  document.text(`Status: ${loan.status}`);
  document.end();
  await finished;
  await audit(req, "export", "LibraryLoan", loan._id, "Printed Library issue slip", {
    bookId: loan.bookId?._id,
    copyId: loan.copyId?._id,
  });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="library-issue-${loan.copyId?.accessionNumber || loan._id}.pdf"`);
  return res.status(200).send(Buffer.concat(chunks));
});

const createFine = async (req, loan, reason, amountPaise, detail) => {
  if (amountPaise <= 0) return null;
  const fine = await Fine.create({
    ...tenant(req),
    bookId: loan.bookId._id || loan.bookId,
    copyId: loan.copyId._id || loan.copyId,
    loanId: loan._id,
    memberType: loan.memberType,
    memberId: loan.memberId,
    memberName: loan.memberName,
    reason,
    amountPaise,
  });
  await appendTransaction(req, {
    kind: "fine_assessed",
    loanId: loan._id,
    bookId: loan.bookId._id || loan.bookId,
    copyId: loan.copyId._id || loan.copyId,
    fineId: fine._id,
    memberType: loan.memberType,
    memberId: loan.memberId,
    memberName: loan.memberName,
    amountPaise,
    reason: detail || reason,
  });
  const member = await memberById(req, loan.memberType, loan.memberId);
  await notifyMember(req, member, {
    key: "library_fine_added",
    title: "Library fine added",
    message: `A Library fine has been added for ${detail || reason}.`,
    variables: { amount: (amountPaise / 100).toFixed(2), bookTitle: loan.bookId?.title || "" },
  });
  return fine;
};

const settleFine = async (req, fine, mode) => {
  if (mode === "cash") {
    fine.status = "paid";
    fine.collectedAt = new Date();
    fine.collectedBy = req.user.id;
    await fine.save();
    await appendTransaction(req, {
      kind: "fine_paid",
      fineId: fine._id,
      loanId: fine.loanId,
      bookId: fine.bookId,
      copyId: fine.copyId,
      memberType: fine.memberType,
      memberId: fine.memberId,
      memberName: fine.memberName,
      amountPaise: fine.amountPaise,
      reason: "Collected in cash",
    });
    return fine;
  }
  if (mode === "invoice") {
    if (fine.memberType !== "student") throw httpError("Library fines can only be invoiced for a student", 400);
    if (fine.status !== "unpaid") throw httpError("Only unpaid fines can be invoiced", 409);
    const academicYear = req.academicYear || await AcademicYear.findById(fine.academicYearId).lean();
    if (!academicYear?.name) throw httpError("Current academic year was not found", 409);
    const fee = await Fee.create({
      ...tenant(req),
      studentId: fine.memberId,
      libraryFineId: fine._id,
      title: "Library fine",
      academicYear: academicYear.name,
      academicYearId: academicYear._id,
      amount: fine.amountPaise / 100,
      dueDate: addDays(new Date(), 30),
      description: `Library fine ${fine._id}`,
    });
    fine.status = "invoiced";
    fine.feeId = fee._id;
    await fine.save();
    await audit(req, "create", "Fee", fee._id, "Added Library fine to student Fees", { fineId: fine._id });
    return fine;
  }
  throw httpError("Choose cash collection or a student fee invoice");
};

const returnLoanRecord = async (req, loanId, body = {}) => {
  const loan = await Loan.findOne({ _id: validId(loanId, "loan"), ...tenant(req), status: "issued" })
    .populate("bookId", "title pricePaise")
    .populate("copyId", "accessionNumber");
  if (!loan) throw httpError("Active Library loan not found", 404);
  const returnType = body?.returnType || "return";
  if (!["return", "damaged", "lost"].includes(returnType)) throw httpError("Choose return, damaged, or lost");
  const damageReason = String(body?.reason || "").trim();
  if (returnType === "damaged" && damageReason.length < 5) throw httpError("A damage reason of at least five characters is required");
  const returnedAt = new Date();
  const settings = await settingsFor(req);
  const fineDates = settings.skipHolidays
    ? await getDaysOff({
      organizationId: req.user.organizationId,
      branchId: req.user.branchId || null,
      academicYearId: loan.academicYearId || req.academicYear._id,
      fromDate: dateOnly(addDays(loan.dueAt, 1)),
      toDate: dateOnly(returnedAt),
    })
    : new Map();
  const overdue = calculateOverdueFine({
    dueAt: loan.dueAt,
    returnedAt,
    finePerDayPaise: settings.finePerDayPaise,
    graceDays: settings.graceDays,
    maxFinePerBookPaise: settings.maxFinePerBookPaise,
    skippedDates: [...fineDates.keys()],
  });
  loan.returnedAt = returnedAt;
  loan.returnedBy = req.user.id;
  loan.status = returnType === "lost" ? "lost" : "returned";
  await loan.save();
  const copyStatus = returnType === "lost" ? "lost" : returnType === "damaged" ? "damaged" : "available";
  await Copy.updateOne({ _id: loan.copyId._id, ...tenant(req), status: "issued" }, { $set: { status: copyStatus } });
  await appendTransaction(req, {
    kind: returnType === "return" ? "returned" : returnType,
    loanId: loan._id,
    bookId: loan.bookId._id,
    copyId: loan.copyId._id,
    memberType: loan.memberType,
    memberId: loan.memberId,
    memberName: loan.memberName,
    reason: damageReason || "",
  });
  const fines = [];
  const overdueFine = await createFine(req, loan, "overdue", overdue.amountPaise, `${overdue.fineDays} overdue day(s)`);
  if (overdueFine) fines.push(overdueFine);
  if (returnType === "lost") {
    const amount = loan.bookId.pricePaise + settings.lostBookProcessingFeePaise;
    const fine = await createFine(req, loan, "lost", amount, "Lost book and processing fee");
    if (fine) fines.push(fine);
  }
  if (returnType === "damaged") {
    const fine = await createFine(req, loan, "damaged", settings.damagedBookFinePaise, damageReason);
    if (fine) fines.push(fine);
  }
  if (body?.collectCash || body?.invoiceFine) {
    const mode = body.collectCash ? "cash" : "invoice";
    for (const fine of fines) await settleFine(req, fine, mode);
  }
  let reservation = null;
  if (copyStatus === "available") reservation = await fulfillNextReservation(req, loan.copyId, loan.bookId);
  await audit(req, "update", "LibraryLoan", loan._id, `Library copy ${returnType}`, {
    returnType,
    overdueFinePaise: overdue.amountPaise,
    fineDays: overdue.fineDays,
  });
  return { loan, fines, overdue, reservation };
};

exports.returnLoan = handler("Unable to return Library book", async (req, res) => {
  return respond(res, await returnLoanRecord(req, req.params.loanId, req.body));
});

exports.returnAllForMember = handler("Unable to return all Library books", async (req, res) => {
  const memberType = req.body?.memberType;
  if (!["student", "teacher", "staff"].includes(memberType)) throw httpError("Choose a valid member type");
  const memberId = validId(req.body?.memberId, "member");
  const openLoans = await Loan.find({
    ...tenant(req),
    memberType,
    memberId,
    status: "issued",
  }).select("_id").lean();
  const results = [];
  for (const loan of openLoans) {
    results.push(await returnLoanRecord(req, loan._id, {}));
  }
  return respond(res, { returned: results.length, results });
});

exports.renewLoan = handler("Unable to renew Library loan", async (req, res) => {
  const loan = await Loan.findOne({ _id: validId(req.params.loanId, "loan"), ...tenant(req), status: "issued" })
    .populate("bookId", "title");
  if (!loan) throw httpError("Active Library loan not found", 404);
  if (new Date() > loan.dueAt) throw httpError("A book cannot be renewed after its due date", 409);
  const settings = await settingsFor(req);
  const rule = settings.memberRules[loan.memberType];
  if (loan.renewalCount >= rule.renewalCount) throw httpError("This loan has reached its renewal limit", 409);
  const reservation = await Reservation.exists({ ...tenant(req), bookId: loan.bookId._id, status: { $in: ["queued", "ready"] } });
  if (reservation) throw httpError("This title is reserved by another member and cannot be renewed", 409);
  loan.dueAt = addDays(loan.dueAt, rule.renewalDays);
  loan.renewalCount += 1;
  await loan.save();
  await appendTransaction(req, {
    kind: "renewed",
    loanId: loan._id,
    bookId: loan.bookId._id,
    copyId: loan.copyId,
    memberType: loan.memberType,
    memberId: loan.memberId,
    memberName: loan.memberName,
    reason: `Renewed until ${dateOnly(loan.dueAt)}`,
  });
  await audit(req, "update", "LibraryLoan", loan._id, "Renewed Library loan", { dueAt: loan.dueAt, renewalCount: loan.renewalCount });
  return respond(res, loan);
});

const accessiblePortalMembers = async (req) => {
  const scope = tenant(req);
  if (req.user.role === "student") {
    const student = await Student.findOne({ ...scope, userId: req.user.id }).select("_id").lean();
    if (!student) return [];
    const member = await memberById(req, "student", student._id);
    return [member];
  }
  if (req.user.role === "parent") {
    const links = await ParentStudentLink.find({ ...scope, parentUserId: req.user.id }).select("studentId").lean();
    const emailStudents = req.user.email
      ? await Student.find({ ...scope, parentEmail: String(req.user.email).toLowerCase() }).select("_id").lean()
      : [];
    const studentIds = [...new Set([...links.map(({ studentId }) => idOf(studentId)), ...emailStudents.map(({ _id }) => idOf(_id))])];
    const students = studentIds.length
      ? await Student.find({ ...scope, _id: { $in: studentIds } })
        .select("_id userId admissionNo classId contactNumber status")
        .populate("userId", "name")
        .populate("classId", "className section")
        .lean()
      : [];
    const activeEnrollments = studentIds.length
      ? await StudentEnrollment.find({
        ...scope,
        academicYearId: req.academicYear._id,
        studentId: { $in: studentIds },
        status: { $in: activeStudentStatuses },
      }).select("studentId").lean()
      : [];
    const eligibleStudentIds = new Set(activeEnrollments.map(({ studentId }) => idOf(studentId)));
    return students.map((student) => ({
      memberType: "student",
      memberId: student._id,
      name: student.userId?.name || "Student",
      memberNo: student.admissionNo || "",
      phone: student.contactNumber || "",
      className: [student.classId?.className, student.classId?.section].filter(Boolean).join(" - "),
      userId: student.userId?._id || null,
      eligible: student.status === "active" && eligibleStudentIds.has(idOf(student._id)),
    }));
  }
  if (req.user.role === "teacher") return [await memberById(req, "teacher", req.user.id)];
  if (req.user.role === "staff") {
    const staff = await Staff.findOne({ ...scope, userId: req.user.id }).select("_id").lean();
    return staff ? [await memberById(req, "staff", staff._id)] : [];
  }
  throw httpError("Library self-service is only available to members and parents", 403);
};

exports.myLibrary = handler("Unable to load My Library", async (req, res) => {
  const members = await accessiblePortalMembers(req);
  const memberFilters = members.map(({ memberType, memberId }) => ({ memberType, memberId }));
  const [loans, fines, reservations, transactions, books] = await Promise.all([
    Loan.find({ ...tenant(req), $or: memberFilters }).sort({ status: 1, dueAt: 1 })
      .populate("bookId", "title author isbn category").populate("copyId", "accessionNumber").lean(),
    Fine.find({ ...tenant(req), $or: memberFilters }).sort({ createdAt: -1 }).lean(),
    memberFilters.length
      ? Reservation.find({ ...tenant(req), $or: memberFilters })
        .sort({ createdAt: -1 })
        .populate("bookId", "title author")
        .populate("heldCopyId", "accessionNumber")
        .lean()
      : [],
    Transaction.find({ ...tenant(req), $or: memberFilters }).sort({ createdAt: -1 }).limit(100).lean(),
    Book.find({
      ...tenant(req),
      ...(req.query.search ? { $or: [
        { title: searchRegex(req.query.search) }, { author: searchRegex(req.query.search) },
        { isbn: searchRegex(req.query.search) }, { category: searchRegex(req.query.search) },
      ] } : {}),
    }).sort({ title: 1 }).limit(100).lean(),
  ]);
  const bookIds = books.map(({ _id }) => _id);
  const copies = bookIds.length
    ? await Copy.find({ ...tenant(req), bookId: { $in: bookIds } }).select("bookId status").lean()
    : [];
  const copyCountsByBook = new Map();
  copies.forEach((copy) => {
    const key = idOf(copy.bookId);
    const counts = copyCountsByBook.get(key) || { available: 0, total: 0 };
    counts.total += 1;
    if (copy.status === "available") counts.available += 1;
    copyCountsByBook.set(key, counts);
  });
  return respond(res, {
    members,
    loans,
    fines,
    reservations,
    transactions,
    catalog: books.map((book) => ({
      ...book,
      ...(copyCountsByBook.get(idOf(book._id)) || { available: 0, total: 0 }),
    })),
  });
});

exports.reserveForPortal = handler("Unable to reserve Library book", async (req, res) => {
  const bookId = validId(req.body?.bookId, "book");
  const book = await Book.findOne({ _id: bookId, ...tenant(req) }).lean();
  if (!book) throw httpError("Book not found in this branch", 404);
  if (book.withdrawnAt) throw httpError("This title has been withdrawn and cannot be reserved", 409);
  if (book.referenceOnly || book.notForIssue) throw httpError("This title cannot be reserved", 409);
  const members = await accessiblePortalMembers(req);
  const member = members.find((item) => item.memberType === req.body?.memberType && idOf(item.memberId) === idOf(req.body?.memberId));
  if (!member || member.eligible === false) throw httpError("Choose your own active member record or linked child", 403);
  const guardIdentity = await ensureIssueGuard(req, member);
  const session = await mongoose.startSession();
  let reservation;
  try {
    await session.withTransaction(async () => {
      await IssueGuard.findOneAndUpdate(
        guardIdentity,
        { $inc: { sequence: 1 } },
        { session, returnDocument: "after" },
      );
      const activeLoan = await Loan.findOne({
        ...tenant(req),
        bookId,
        memberType: member.memberType,
        memberId: member.memberId,
        status: "issued",
      }).select("_id").session(session);
      if (activeLoan) throw httpError("You already have a copy of this title", 409);
      const activeReservation = await Reservation.findOne({
        ...tenant(req),
        bookId,
        memberType: member.memberType,
        memberId: member.memberId,
        status: { $in: ["queued", "ready"] },
      }).select("_id").session(session);
      if (activeReservation) throw httpError("This member already has an active reservation for the title", 409);
      const available = await Copy.exists({ ...tenant(req), bookId, status: "available" }).session(session);
      if (available) throw httpError("This title has an available copy; reserve only when all copies are unavailable", 409);
      [reservation] = await Reservation.create([{
        ...tenant(req),
        academicYearId: req.academicYear?._id || null,
        bookId,
        memberType: member.memberType,
        memberId: member.memberId,
        memberName: member.name,
        activeReservationKey: `${bookId}:${member.memberType}:${member.memberId}`,
        createdBy: req.user.id,
      }], { session });
    });
  } catch (error) {
    if (error.code === 11000) throw httpError("This member already has an active reservation for the title", 409);
    throw error;
  } finally {
    await session.endSession();
  }
  await appendTransaction(req, {
    kind: "reserved",
    bookId,
    memberType: member.memberType,
    memberId: member.memberId,
    memberName: member.name,
    reservationId: reservation._id,
  });
  await audit(req, "create", "LibraryReservation", reservation._id, "Reserved a Library title", { bookId, memberId: member.memberId });
  const queuePosition = await Reservation.countDocuments({
    ...tenant(req),
    bookId,
    status: "queued",
    createdAt: { $lte: reservation.createdAt },
  });
  return respond(res, { reservation, queuePosition }, 201);
});

exports.cancelPortalReservation = handler("Unable to cancel Library reservation", async (req, res) => {
  const reservationId = validId(req.params.reservationId, "reservation");
  const reservation = await Reservation.findOne({
    _id: reservationId,
    ...tenant(req),
    status: { $in: ["queued", "ready"] },
  });
  if (!reservation) throw httpError("This reservation is no longer active", 404);
  const members = await accessiblePortalMembers(req);
  const accessible = members.some((member) =>
    member.memberType === reservation.memberType
    && idOf(member.memberId) === idOf(reservation.memberId)
    && member.eligible !== false,
  );
  if (!accessible) throw httpError("You cannot cancel this reservation", 403);

  const wasReady = reservation.status === "ready";
  const cancelled = await Reservation.findOneAndUpdate(
    { _id: reservation._id, ...tenant(req), status: reservation.status },
    { $set: { status: "cancelled", activeReservationKey: null } },
    { returnDocument: "after" },
  );
  if (!cancelled) throw httpError("This reservation is no longer active", 409);
  if (wasReady && reservation.heldCopyId) {
    const released = await Copy.updateOne(
      { _id: reservation.heldCopyId, ...tenant(req), status: "reserved" },
      { $set: { status: "available" } },
    );
    if (released.modifiedCount) {
      const [copy, book] = await Promise.all([
        Copy.findOne({ _id: reservation.heldCopyId, ...tenant(req) }).lean(),
        Book.findOne({ _id: reservation.bookId, ...tenant(req) }).lean(),
      ]);
      if (copy && book) await fulfillNextReservation(req, copy, book);
    }
  }
  await audit(req, "update", "LibraryReservation", cancelled._id, "Cancelled a Library reservation");
  return respond(res, cancelled);
});

exports.listLoans = handler("Unable to load Library loans", async (req, res) => {
  const filter = { ...tenant(req), ...(req.query.status ? { status: req.query.status } : {}) };
  if (req.query.memberId && mongoose.Types.ObjectId.isValid(req.query.memberId)) filter.memberId = req.query.memberId;
  if (req.query.memberType) filter.memberType = req.query.memberType;
  const loans = await Loan.find(filter).sort({ status: 1, dueAt: 1 })
    .limit(Math.min(Number(req.query.limit) || 500, 1000))
    .populate("bookId", "title author").populate("copyId", "accessionNumber").lean();
  return respond(res, loans);
});

exports.listReservations = handler("Unable to load Library reservations", async (req, res) => {
  const reservations = await Reservation.find({
    ...tenant(req),
    ...(req.query.status ? { status: req.query.status } : { status: { $in: ["queued", "ready"] } }),
  }).sort({ createdAt: 1 })
    .populate("bookId", "title author")
    .populate("heldCopyId", "accessionNumber")
    .limit(1000)
    .lean();
  return respond(res, reservations);
});

exports.listFines = handler("Unable to load Library fines", async (req, res) => {
  const filter = {
    ...tenant(req),
    ...(req.query.status ? { status: req.query.status } : {}),
    ...(req.query.memberType ? { memberType: req.query.memberType } : {}),
  };
  const fines = await Fine.find(filter).sort({ createdAt: -1 }).limit(1000)
    .populate("bookId", "title").populate("copyId", "accessionNumber").lean();
  return respond(res, fines);
});

exports.collectFine = handler("Unable to collect Library fine", async (req, res) => {
  const fine = await Fine.findOne({ _id: validId(req.params.fineId, "fine"), ...tenant(req) });
  if (!fine) throw httpError("Library fine not found", 404);
  const result = await settleFine(req, fine, req.body?.mode);
  await audit(req, "update", "LibraryFine", fine._id, "Settled Library fine", { mode: req.body?.mode, amountPaise: fine.amountPaise });
  return respond(res, result);
});

exports.waiveFine = handler("Unable to waive Library fine", async (req, res) => {
  if (!["Branch Admin", "Org Admin", "Librarian"].includes(req.user.roleName)) {
    throw httpError("Only a Branch Admin, Org Admin, or Librarian can waive Library fines", 403);
  }
  const reason = String(req.body?.reason || "").trim();
  if (reason.length < 5 || reason.length > 500) throw httpError("A waiver reason of 5 to 500 characters is required");
  const fine = await Fine.findOne({ _id: validId(req.params.fineId, "fine"), ...tenant(req) });
  if (!fine) throw httpError("Library fine not found", 404);
  if (!["unpaid", "invoiced"].includes(fine.status)) throw httpError("Only unpaid or invoiced fines can be waived", 409);
  fine.status = "waived";
  fine.waivedAt = new Date();
  fine.waivedBy = req.user.id;
  fine.waiverReason = reason;
  await fine.save();
  await appendTransaction(req, {
    kind: "fine_waived",
    fineId: fine._id,
    loanId: fine.loanId,
    bookId: fine.bookId,
    copyId: fine.copyId,
    memberType: fine.memberType,
    memberId: fine.memberId,
    memberName: fine.memberName,
    amountPaise: fine.amountPaise,
    reason,
  });
  await audit(req, "update", "LibraryFine", fine._id, "Waived Library fine with reason", { amountPaise: fine.amountPaise, reason });
  return respond(res, fine);
});

exports.listTransactions = handler("Unable to load Library history", async (req, res) => {
  const filter = { ...tenant(req) };
  for (const field of ["copyId", "memberId", "bookId"]) {
    if (req.query[field]) filter[field] = validId(req.query[field], field);
  }
  if (req.query.memberType) filter.memberType = req.query.memberType;
  const rows = await Transaction.find(filter).sort({ createdAt: -1 }).limit(Math.min(Number(req.query.limit) || 200, 1000)).lean();
  return respond(res, rows);
});

exports.reverseTransaction = handler("Unable to reverse Library transaction", async (req, res) => {
  const original = await Transaction.findOne({ _id: validId(req.params.transactionId, "transaction"), ...tenant(req) }).lean();
  if (!original) throw httpError("Library transaction not found", 404);
  if (original.kind === "reversed") throw httpError("A reversal entry cannot itself be reversed", 409);
  if (await Transaction.exists({ ...tenant(req), reversalOf: original._id })) throw httpError("This transaction has already been reversed", 409);
  if (original.sourceFeeId) throw httpError("Reverse the linked Fees payment in the Fees module before reversing this Library transaction", 409);
  const reason = String(req.body?.reason || "").trim();
  if (reason.length < 5 || reason.length > 500) throw httpError("A reversal reason of 5 to 500 characters is required");
  if (original.kind === "issued" || original.kind === "returned") {
    const loan = await Loan.findOne({ _id: original.loanId, ...tenant(req) });
    if (!loan) throw httpError("The related Library loan no longer exists", 409);
    if (original.kind === "issued" && loan.status !== "issued" ||
        original.kind === "returned" && loan.status !== "returned") {
      throw httpError("The loan has since changed; this transaction cannot be reversed directly", 409);
    }
    const copyStatus = original.kind === "issued" ? "available" : "issued";
    loan.status = original.kind === "issued" ? "returned" : "issued";
    loan.returnedAt = original.kind === "issued" ? new Date() : null;
    loan.returnedBy = original.kind === "issued" ? req.user.id : null;
    await loan.save();
    await Copy.updateOne({ _id: original.copyId, ...tenant(req) }, { $set: { status: copyStatus } });
  } else if (original.kind === "fine_paid") {
    const fine = await Fine.findOne({ _id: original.fineId, ...tenant(req), status: "paid" });
    if (!fine) throw httpError("The related payment was changed; it cannot be reversed directly", 409);
    fine.status = "unpaid";
    fine.collectedAt = null;
    fine.collectedBy = null;
    await fine.save();
  }
  const reversal = await appendTransaction(req, {
    kind: "reversed",
    loanId: original.loanId,
    bookId: original.bookId,
    copyId: original.copyId,
    fineId: original.fineId,
    reservationId: original.reservationId,
    memberType: original.memberType,
    memberId: original.memberId,
    memberName: original.memberName,
    amountPaise: original.amountPaise,
    reason,
    reversalOf: original._id,
  });
  await audit(req, "update", "LibraryTransaction", original._id, "Reversed Library transaction", { reversalId: reversal._id, reason });
  return respond(res, reversal, 201);
});

exports.startStocktake = handler("Unable to start stock verification", async (req, res) => {
  const title = String(req.body?.title || "").trim() || `Stock verification ${dateOnly(new Date())}`;
  if (title.length > 120) throw httpError("Stock verification name must be 120 characters or fewer");
  const copies = await Copy.find({ ...tenant(req) }).select("_id").lean();
  const stocktake = await Stocktake.create({
    ...tenant(req),
    title,
    startedBy: req.user.id,
    expectedCopyIds: copies.map(({ _id }) => _id),
  });
  await audit(req, "create", "LibraryStocktake", stocktake._id, "Started Library stock verification", { expectedCopies: copies.length });
  return respond(res, stocktake, 201);
});

exports.listStocktakes = handler("Unable to load stock verification", async (req, res) => {
  const rows = await Stocktake.find(tenant(req)).sort({ createdAt: -1 }).limit(50).lean();
  await audit(req, "read", "LibraryStocktake", "list", "Viewed Library stock verification history", { rowCount: rows.length });
  return respond(res, rows);
});

exports.scanStocktake = handler("Unable to record stock scan", async (req, res) => {
  const stocktake = await Stocktake.findOne({
    _id: validId(req.params.stocktakeId, "stock verification"),
    ...tenant(req),
    status: "open",
  });
  if (!stocktake) throw httpError("Open stock verification not found", 404);
  const accessionNumber = String(req.body?.accessionNumber || "").trim().toUpperCase();
  const copy = await Copy.findOne({ ...tenant(req), accessionNumber }).select("_id accessionNumber").lean();
  if (!copy) throw httpError("Accession number was not found in this branch", 404);
  if (stocktake.foundCopyIds.some((id) => idOf(id) === idOf(copy._id))) {
    return respond(res, { copy, duplicate: true, foundCount: stocktake.foundCopyIds.length });
  }
  stocktake.foundCopyIds.push(copy._id);
  await stocktake.save();
  return respond(res, { copy, duplicate: false, foundCount: stocktake.foundCopyIds.length });
});

exports.closeStocktake = handler("Unable to close stock verification", async (req, res) => {
  const stocktake = await Stocktake.findOne({
    _id: validId(req.params.stocktakeId, "stock verification"),
    ...tenant(req),
    status: "open",
  });
  if (!stocktake) throw httpError("Open stock verification not found", 404);
  stocktake.status = "closed";
  stocktake.closedAt = new Date();
  await stocktake.save();
  const missingIds = stocktake.expectedCopyIds.filter((id) =>
    !stocktake.foundCopyIds.some((found) => idOf(found) === idOf(id)));
  const missing = await Copy.find({ _id: { $in: missingIds }, ...tenant(req) })
    .populate("bookId", "title").lean();
  await audit(req, "update", "LibraryStocktake", stocktake._id, "Closed Library stock verification", { missingCopies: missing.length });
  return respond(res, { stocktake, missing });
});

const validateReportDateRange = (from, to) => {
  const parseDate = (value) => {
    if (value === undefined || value === null || value === "") return null;
    const text = String(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw httpError("Report dates must use YYYY-MM-DD format");
    const date = new Date(`${text}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
      throw httpError("Report dates must be valid calendar dates");
    }
    return date;
  };
  const start = parseDate(from);
  const end = parseDate(to);
  if (start && end && start > end) throw httpError("The report start date must be on or before its end date");
};

const reportData = async (req, name, from, to) => {
  const scope = tenant(req);
  const dateFilter = from || to ? {
    createdAt: {
      ...(from ? { $gte: startOfDay(from) } : {}),
      ...(to ? { $lte: new Date(`${dateOnly(to)}T23:59:59.999Z`) } : {}),
    },
  } : {};
  if (name === "overdue") {
    return Loan.find({ ...scope, status: "issued", dueAt: { $lt: new Date() } })
      .populate("bookId", "title").populate("copyId", "accessionNumber").sort({ dueAt: 1 }).lean();
  }
  if (name === "pending") {
    return Loan.find({ ...scope, status: "issued" }).populate("bookId", "title")
      .populate("copyId", "accessionNumber").sort({ dueAt: 1 }).lean();
  }
  if (name === "fines") return Fine.find({ ...scope, ...dateFilter }).sort({ createdAt: -1 }).lean();
  if (name === "lost_damaged") return Copy.find({ ...scope, status: { $in: ["lost", "damaged"] } })
    .populate("bookId", "title").sort({ updatedAt: -1 }).lean();
  if (name === "stock") {
    const copies = await Copy.find(scope).select("status").lean();
    return [{
      total: copies.length,
      available: copies.filter((copy) => copy.status === "available").length,
      issued: copies.filter((copy) => copy.status === "issued").length,
      reserved: copies.filter((copy) => copy.status === "reserved").length,
      lost: copies.filter((copy) => copy.status === "lost").length,
      damaged: copies.filter((copy) => copy.status === "damaged").length,
      withdrawn: copies.filter((copy) => copy.status === "withdrawn").length,
    }];
  }
  if (name === "most_borrowed" || name === "top_members") {
    const rows = await Transaction.find({ ...scope, kind: "issued", ...dateFilter }).lean();
    const field = name === "most_borrowed" ? "bookId" : "memberId";
    const counts = new Map();
    rows.forEach((row) => {
      const key = idOf(row[field]);
      const entry = counts.get(key) || { id: key, name: name === "most_borrowed" ? "" : row.memberName, count: 0 };
      entry.count += 1;
      counts.set(key, entry);
    });
    const values = [...counts.values()];
    if (name === "most_borrowed") {
      const books = await Book.find({ ...scope, _id: { $in: values.map(({ id }) => id) } }).select("title").lean();
      const titles = new Map(books.map((book) => [idOf(book._id), book.title]));
      values.forEach((item) => { item.name = titles.get(item.id) || "Book"; });
    }
    return values.sort((left, right) => right.count - left.count).slice(0, 100);
  }
  return Loan.find({ ...scope, ...dateFilter }).populate("bookId", "title")
    .populate("copyId", "accessionNumber").sort({ createdAt: -1 }).lean();
};

exports.getReports = handler("Unable to load Library report", async (req, res) => {
  const report = String(req.query.report || "issued_returned");
  const allowed = ["issued_returned", "overdue", "most_borrowed", "top_members", "stock", "lost_damaged", "fines", "pending"];
  if (!allowed.includes(report)) throw httpError("Choose a supported Library report");
  validateReportDateRange(req.query.from, req.query.to);
  const rows = await reportData(req, report, req.query.from, req.query.to);
  await audit(req, "read", "LibraryReport", report, "Viewed Library report", { rowCount: rows.length });
  return respond(res, rows);
});

exports.exportReport = handler("Unable to export Library report", async (req, res) => {
  const report = String(req.query.report || "issued_returned");
  const allowed = ["issued_returned", "overdue", "most_borrowed", "top_members", "stock", "lost_damaged", "fines", "pending"];
  if (!allowed.includes(report)) throw httpError("Choose a supported Library report");
  validateReportDateRange(req.query.from, req.query.to);
  const rows = await reportData(req, report, req.query.from, req.query.to);
  if (!rows.length) rows.push({ message: "No records" });
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const quote = (value) => {
    const text = value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csv = [headers.join(","), ...rows.map((row) => headers.map((header) => quote(row[header])).join(","))].join("\r\n");
  await audit(req, "export", "LibraryReport", report, "Exported Library report", { rowCount: rows.length });
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="library-${report}.csv"`);
  return res.status(200).send(csv);
});

exports.getSummary = handler("Unable to load Library summary", async (req, res) => {
  const now = new Date();
  const today = dateOnly(now);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [issuedToday, dueToday, overdue, collected] = await Promise.all([
    Loan.countDocuments({ ...tenant(req), issuedAt: { $gte: startOfDay(now), $lte: now } }),
    Loan.countDocuments({ ...tenant(req), status: "issued", dueAt: { $gte: startOfDay(now), $lt: addDays(now, 1) } }),
    Loan.countDocuments({ ...tenant(req), status: "issued", dueAt: { $lt: startOfDay(now) } }),
    Fine.find({ ...tenant(req), status: "paid", collectedAt: { $gte: monthStart } }).select("amountPaise").lean(),
  ]);
  return respond(res, {
    issuedToday,
    dueToday,
    overdue,
    finesCollectedThisMonthPaise: collected.reduce((sum, fine) => sum + fine.amountPaise, 0),
    date: today,
  });
});

exports.runDailyAlerts = async ({ io } = {}) => {
  const today = startOfDay(new Date());
  const tomorrow = addDays(today, 1);
  const dueLoans = await Loan.find({
    status: "issued",
    $or: [
      { dueAt: { $gte: tomorrow, $lt: addDays(tomorrow, 1) }, dueTomorrowAlertSentAt: null },
      { dueAt: { $lt: today }, overdueAlertSentAt: null },
    ],
  }).populate("bookId", "title").lean();
  let sent = 0;
  for (const loan of dueLoans) {
    const isDueTomorrow = startOfDay(loan.dueAt).getTime() === tomorrow.getTime();
    const alertField = isDueTomorrow ? "dueTomorrowAlertSentAt" : "overdueAlertSentAt";
    const claim = await Loan.updateOne(
      { _id: loan._id, status: "issued", [alertField]: null },
      { $set: { [alertField]: new Date() } },
    );
    if (!claim.modifiedCount) continue;
    let member;
    try {
      member = await memberById({
        user: { organizationId: loan.organizationId, branchId: loan.branchId },
        academicYear: { _id: loan.academicYearId },
      }, loan.memberType, loan.memberId);
    } catch (error) {
      if (![403, 404].includes(error.status)) throw error;
      member = null;
    }
    if (!member) {
      await Loan.updateOne({ _id: loan._id }, { $set: { [alertField]: null } });
      continue;
    }
    const key = isDueTomorrow ? "library_due_tomorrow" : "library_overdue";
    const parentRecipients = member.memberType === "student"
      ? await ParentStudentLink.find({
        organizationId: loan.organizationId,
        branchId: loan.branchId,
        studentId: loan.memberId,
      }).select("parentUserId").lean()
      : [];
    await queueAutomaticAlert({
      organizationId: loan.organizationId,
      branchId: loan.branchId,
      academicYearId: loan.academicYearId,
      key,
      recipients: [
        ...(member.userId ? [{ userId: member.userId, name: member.name, phone: member.phone, role: member.memberType }] : []),
        ...parentRecipients.map(({ parentUserId }) => ({ userId: parentUserId, name: member.name, role: "parent" })),
      ],
      title: isDueTomorrow ? "Library book due tomorrow" : "Library book overdue",
      variables: { memberName: member.name, bookTitle: loan.bookId?.title || "", dueDate: dateOnly(loan.dueAt) },
      link: loan.memberType === "student" ? "/portal/library" : "/my-library",
      io,
    });
    sent += 1;
  }
  return { sent };
};
