const mongoose = require("mongoose");
const Class = require("../models/Class");
const Exam = require("../models/Exam");
const ExamSchedule = require("../models/ExamSchedule");
const ExamType = require("../models/ExamType");
const ExamResult = require("../models/ExamResult");
const GradingScheme = require("../models/GradingScheme");
const Mark = require("../models/Mark");
const ClassSubject = require("../models/ClassSubject");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const Subject = require("../models/Subject");
const User = require("../models/User");
const { calculateExamResults } = require("../services/examResults");
const { validateEntityName } = require("../utils/contactValidation");
const { createUserNotifications, getClassPortalRecipientIds } = require("../services/userNotifications");
const { getClassRecipients, queueAutomaticAlert } = require("../services/communication");

const yearScope = (req) => ({
  schoolId: req.user.branchId || req.user.schoolId || null,
  academicYearId: req.academicYear._id,
});
const sendError = (res, error, fallback) =>
  res.status(error.status || (error.code === 11000 ? 409 : 500)).json({
    success: false,
    message: error.code === 11000 ? "A record with these details already exists" : error.message || fallback,
  });
const isLeadership = (req) =>
  ["Super Admin", "Admin", "Org Admin", "Branch Admin", "Principal"].includes(req.user.roleName);
const assertLeadership = (req) => {
  if (!isLeadership(req)) {
    throw Object.assign(new Error("Only an Admin or Principal can perform this action"), { status: 403 });
  }
};

const examForRequest = async (req, examId = req.params.id) => {
  const exam = await Exam.findOne({ _id: examId, ...yearScope(req) });
  if (!exam) throw Object.assign(new Error("Exam not found"), { status: 404 });
  return exam;
};

const assertTeacherAssignment = async (req, exam, subjectId) => {
  if (req.user.role !== "teacher") return;
  const assigned = await ClassSubject.exists({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId || null,
    teacherId: req.user.id,
    classId: exam.classId,
    sectionId: exam.section,
    subjectId,
    academicYearId: exam.academicYearId,
  });
  if (!assigned) {
    throw Object.assign(new Error("You can only enter marks for your assigned classes and subjects"), { status: 403 });
  }
};
const assertClassSubject = async (req, exam, subjectId) => {
  const assigned = await ClassSubject.exists({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId || null,
    academicYearId: req.academicYear._id,
    classId: exam.classId,
    sectionId: exam.section,
    subjectId,
  });
  if (!assigned) {
    throw Object.assign(new Error("Assign this subject to the selected class before scheduling it"), { status: 400 });
  }
};

const defaultRanges = [
  { grade: "A1", minPercentage: 91, maxPercentage: 100, gradePoint: 10 },
  { grade: "A2", minPercentage: 81, maxPercentage: 90, gradePoint: 9 },
  { grade: "B1", minPercentage: 71, maxPercentage: 80, gradePoint: 8 },
  { grade: "B2", minPercentage: 61, maxPercentage: 70, gradePoint: 7 },
  { grade: "C1", minPercentage: 51, maxPercentage: 60, gradePoint: 6 },
  { grade: "C2", minPercentage: 41, maxPercentage: 50, gradePoint: 5 },
  { grade: "D", minPercentage: 33, maxPercentage: 40, gradePoint: 4 },
  { grade: "E", minPercentage: 0, maxPercentage: 32, gradePoint: 0 },
];

const ensureDefaults = async (req) => {
  const scope = yearScope(req);
  if (!(await GradingScheme.exists({ ...scope, isDefault: true }))) {
    const existing = await GradingScheme.findOne(scope);
    if (existing) {
      await GradingScheme.updateMany(scope, { $set: { isDefault: false } });
      await GradingScheme.updateOne({ _id: existing._id }, { $set: { isDefault: true } });
    } else {
      await GradingScheme.updateOne(
        { ...scope, isDefault: true },
        {
          $setOnInsert: {
            ...scope,
            name: "Standard grading",
            ranges: defaultRanges,
            passPercentage: 33,
            isDefault: true,
          },
        },
        { upsert: true },
      );
    }
  }
  if (!(await ExamType.exists(scope))) {
    try {
      await ExamType.insertMany([
        { ...scope, name: "Unit Test 1", weightage: 20, order: 1, isActive: true },
        { ...scope, name: "Half Yearly", weightage: 30, order: 2, isActive: true },
        { ...scope, name: "Final", weightage: 50, order: 3, isActive: true },
      ]);
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  }
};

const validateRanges = (ranges) => {
  if (!Array.isArray(ranges) || ranges.length < 1 || ranges.length > 12) {
    throw Object.assign(new Error("Add between 1 and 12 grade ranges"), { status: 400 });
  }
  const ordered = [...ranges].sort((a, b) => Number(a.minPercentage) - Number(b.minPercentage));
  for (let index = 0; index < ordered.length; index += 1) {
    const current = ordered[index];
    const minPercentage = Number(current.minPercentage);
    const maxPercentage = Number(current.maxPercentage);
    if (!current.grade?.trim() ||
        !Number.isFinite(minPercentage) ||
        !Number.isFinite(maxPercentage) ||
        minPercentage > maxPercentage) {
      throw Object.assign(new Error("Each grade needs a label and a valid percentage range"), { status: 400 });
    }
    if (index && minPercentage <= Number(ordered[index - 1].maxPercentage)) {
      throw Object.assign(new Error("Grade ranges cannot overlap"), { status: 400 });
    }
  }
};

const validateScheduleTimes = (startTime, endTime) => {
  if (startTime && endTime && endTime <= startTime) {
    throw Object.assign(new Error("End time must be after start time"), { status: 400 });
  }
};

exports.getExamSettings = async (req, res) => {
  try {
    await ensureDefaults(req);
    const scope = yearScope(req);
    const [gradingSchemes, examTypes] = await Promise.all([
      GradingScheme.find(scope).sort({ isDefault: -1, name: 1 }).lean(),
      ExamType.find(scope).sort({ order: 1, name: 1 }).lean(),
    ]);
    return res.json({ success: true, data: { gradingSchemes, examTypes } });
  } catch (error) {
    return sendError(res, error, "Unable to load exam settings");
  }
};

exports.createGradingScheme = async (req, res) => {
  try {
    const nameError = validateEntityName(req.body.name, "Grading scheme name");
    if (nameError) return res.status(400).json({ success: false, message: nameError });
    validateRanges(req.body.ranges);
    const scope = yearScope(req);
    const scheme = await GradingScheme.create({
      ...scope,
      name: req.body.name,
      ranges: req.body.ranges,
      passPercentage: req.body.passPercentage,
      isDefault: false,
    });
    if (req.body.isDefault) {
      await GradingScheme.updateMany({ ...scope, _id: { $ne: scheme._id } }, { $set: { isDefault: false } });
      scheme.isDefault = true;
      await scheme.save();
    }
    return res.status(201).json({ success: true, data: scheme });
  } catch (error) {
    return sendError(res, error, "Unable to create grading scheme");
  }
};

exports.updateGradingScheme = async (req, res) => {
  try {
    const nameError = validateEntityName(req.body.name, "Grading scheme name");
    if (nameError) return res.status(400).json({ success: false, message: nameError });
    validateRanges(req.body.ranges);
    const scope = yearScope(req);
    const scheme = await GradingScheme.findOne({ _id: req.params.id, ...scope });
    if (!scheme) return res.status(404).json({ success: false, message: "Grading scheme not found" });
    if (req.body.isDefault) {
      await GradingScheme.updateMany({ ...scope, _id: { $ne: scheme._id } }, { $set: { isDefault: false } });
    }
    scheme.name = req.body.name;
    scheme.ranges = req.body.ranges;
    scheme.passPercentage = req.body.passPercentage;
    scheme.isDefault = Boolean(req.body.isDefault);
    await scheme.save();
    return res.json({ success: true, data: scheme });
  } catch (error) {
    return sendError(res, error, "Unable to update grading scheme");
  }
};

exports.deleteGradingScheme = async (req, res) => {
  try {
    const scheme = await GradingScheme.findOne({ _id: req.params.id, ...yearScope(req) });
    if (!scheme) return res.status(404).json({ success: false, message: "Grading scheme not found" });
    if (scheme.isDefault) return res.status(409).json({ success: false, message: "Choose another default scheme before deleting this one" });
    await scheme.deleteOne();
    return res.json({ success: true, message: "Grading scheme deleted" });
  } catch (error) {
    return sendError(res, error, "Unable to delete grading scheme");
  }
};

const validateWeightage = async (req, currentId = null) => {
  const conditions = { ...yearScope(req), isActive: true };
  if (currentId) conditions._id = { $ne: currentId };
  const existingTotal = await ExamType.aggregate([
    { $match: conditions },
    { $group: { _id: null, total: { $sum: "$weightage" } } },
  ]);
  if ((existingTotal[0]?.total || 0) + (req.body.isActive === false ? 0 : Number(req.body.weightage)) > 100) {
    throw Object.assign(new Error("Active exam type weightages cannot exceed 100%"), { status: 400 });
  }
};

exports.createExamType = async (req, res) => {
  try {
    const nameError = validateEntityName(req.body.name, "Exam type name");
    if (nameError) return res.status(400).json({ success: false, message: nameError });
    await validateWeightage(req);
    const type = await ExamType.create({
      ...yearScope(req),
      name: req.body.name,
      weightage: req.body.weightage,
      order: req.body.order || 0,
      isActive: req.body.isActive !== false,
    });
    return res.status(201).json({ success: true, data: type });
  } catch (error) {
    return sendError(res, error, "Unable to create exam type");
  }
};

exports.updateExamType = async (req, res) => {
  try {
    const nameError = validateEntityName(req.body.name, "Exam type name");
    if (nameError) return res.status(400).json({ success: false, message: nameError });
    const scope = yearScope(req);
    const type = await ExamType.findOne({ _id: req.params.id, ...scope });
    if (!type) return res.status(404).json({ success: false, message: "Exam type not found" });
    await validateWeightage(req, type._id);
    type.name = req.body.name;
    type.weightage = req.body.weightage;
    type.order = req.body.order || 0;
    type.isActive = req.body.isActive !== false;
    await type.save();
    return res.json({ success: true, data: type });
  } catch (error) {
    return sendError(res, error, "Unable to update exam type");
  }
};

exports.deleteExamType = async (req, res) => {
  try {
    const type = await ExamType.findOne({ _id: req.params.id, ...yearScope(req) });
    if (!type) return res.status(404).json({ success: false, message: "Exam type not found" });
    if (await Exam.exists({ examTypeId: type._id })) {
      return res.status(409).json({ success: false, message: "Exam types used by an exam cannot be deleted" });
    }
    await type.deleteOne();
    return res.json({ success: true, message: "Exam type deleted" });
  } catch (error) {
    return sendError(res, error, "Unable to delete exam type");
  }
};

exports.listExams = async (req, res) => {
  try {
    const scope = yearScope(req);
    const filter = { ...scope };
    if (req.query.classId) filter.classId = req.query.classId;
    if (req.query.status) filter.status = req.query.status;
    if (req.user.role === "teacher") {
      const classIds = await ClassSubject.distinct("classId", {
        teacherId: req.user.id,
        academicYearId: req.academicYear._id,
      });
      filter.classId = { $in: classIds };
    } else if (["student", "parent"].includes(req.user.role)) {
      const user = await User.findById(req.user.id).select("email");
      const students = req.user.role === "student"
        ? await Student.find({ userId: req.user.id }).distinct("_id")
        : await Student.find({ parentEmail: user?.email }).distinct("_id");
      const classIds = await StudentEnrollment.distinct("classId", {
        ...scope,
        studentId: { $in: students },
        status: { $in: ["enrolled", "repeated"] },
      });
      filter.classId = { $in: classIds };
    }
    if (req.query.search) {
      filter.name = { $regex: String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    }
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));
    const [total, data] = await Promise.all([
      Exam.countDocuments(filter),
      Exam.find(filter)
        .populate("examTypeId", "name weightage")
        .populate("classId", "className section")
        .sort({ startDate: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);
    return res.json({ success: true, data, total, page, totalPages: Math.ceil(total / limit) });
  } catch (error) {
    return sendError(res, error, "Unable to load exams");
  }
};

exports.createExam = async (req, res) => {
  try {
    const nameError = validateEntityName(req.body.name, "Exam name");
    if (nameError) return res.status(400).json({ success: false, message: nameError });
    if (req.body.status === "marks_entry") {
      return res.status(400).json({ success: false, message: "Exam status changes to marks entry after marks are saved" });
    }
    const [schoolClass, examType] = await Promise.all([
      Class.findById(req.body.classId),
      ExamType.findOne({ _id: req.body.examTypeId, ...yearScope(req), isActive: true }),
    ]);
    if (!schoolClass) return res.status(404).json({ success: false, message: "Class not found" });
    if (!examType) return res.status(404).json({ success: false, message: "Active exam type not found" });
    const startDate = new Date(req.body.startDate);
    const endDate = new Date(req.body.endDate);
    if (startDate > endDate) {
      return res.status(400).json({ success: false, message: "End date must be on or after the start date" });
    }
    if (startDate < req.academicYear.startDate || endDate > req.academicYear.endDate) {
      return res.status(400).json({ success: false, message: "Exam dates must fall within the selected academic year" });
    }
    const exam = await Exam.create({
      ...yearScope(req),
      name: req.body.name,
      examTypeId: examType._id,
      classId: schoolClass._id,
      section: schoolClass.section,
      startDate,
      endDate,
      status: req.body.status || "draft",
      createdBy: req.user.id,
    });
    return res.status(201).json({ success: true, data: exam });
  } catch (error) {
    return sendError(res, error, "Unable to create exam");
  }
};

exports.updateExam = async (req, res) => {
  try {
    const nameError = validateEntityName(req.body.name, "Exam name");
    if (nameError) return res.status(400).json({ success: false, message: nameError });
    const exam = await examForRequest(req);
    if (exam.status === "published") return res.status(403).json({ success: false, message: "Published exams are locked; unlock them before editing" });
    if (req.body.status === "marks_entry" && exam.status !== "marks_entry") {
      return res.status(409).json({ success: false, message: "Exam status changes to marks entry after marks are saved" });
    }
    if (exam.status === "marks_entry" && req.body.status !== "marks_entry") {
      return res.status(409).json({ success: false, message: "An exam with entered marks cannot return to setup status" });
    }
    const [schoolClass, examType] = await Promise.all([
      Class.findById(req.body.classId),
      ExamType.findOne({ _id: req.body.examTypeId, ...yearScope(req), isActive: true }),
    ]);
    if (!schoolClass || !examType) return res.status(404).json({ success: false, message: "Select a valid class and active exam type" });
    const startDate = new Date(req.body.startDate);
    const endDate = new Date(req.body.endDate);
    if (startDate > endDate) {
      return res.status(400).json({ success: false, message: "End date must be on or after the start date" });
    }
    if (startDate < req.academicYear.startDate || endDate > req.academicYear.endDate) {
      return res.status(400).json({ success: false, message: "Exam dates must fall within the selected academic year" });
    }
    const hasMarks = await Mark.exists({ ...yearScope(req), examId: exam._id });
    if (hasMarks && (
      String(exam.classId) !== String(schoolClass._id) ||
      String(exam.examTypeId) !== String(examType._id)
    )) {
      return res.status(409).json({ success: false, message: "Class and exam type cannot change after marks have been entered" });
    }
    const outOfRangeSchedule = await ExamSchedule.exists({
      ...yearScope(req),
      examId: exam._id,
      $or: [{ date: { $lt: startDate } }, { date: { $gt: endDate } }],
    });
    if (outOfRangeSchedule) {
      return res.status(409).json({ success: false, message: "Update scheduled subject dates before changing the exam date range" });
    }
    Object.assign(exam, {
      name: req.body.name,
      examTypeId: examType._id,
      classId: schoolClass._id,
      section: schoolClass.section,
      startDate,
      endDate,
      status: exam.status === "marks_entry" ? exam.status : req.body.status || exam.status,
    });
    await exam.save();
    return res.json({ success: true, data: exam });
  } catch (error) {
    return sendError(res, error, "Unable to update exam");
  }
};

exports.deleteExam = async (req, res) => {
  try {
    const exam = await examForRequest(req);
    if (exam.status === "published") return res.status(403).json({ success: false, message: "Published exams cannot be deleted" });
    if (await Mark.exists({ examId: exam._id })) return res.status(409).json({ success: false, message: "Exams with entered marks cannot be deleted" });
    await ExamSchedule.deleteMany({ examId: exam._id, ...yearScope(req) });
    await exam.deleteOne();
    return res.json({ success: true, message: "Exam deleted" });
  } catch (error) {
    return sendError(res, error, "Unable to delete exam");
  }
};

exports.listSchedule = async (req, res) => {
  try {
    const exam = await examForRequest(req);
    const data = await ExamSchedule.find({ ...yearScope(req), examId: exam._id })
      .populate("subjectId", "name")
      .sort({ date: 1, startTime: 1 })
      .lean();
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load exam schedule");
  }
};

exports.createSchedule = async (req, res) => {
  try {
    const exam = await examForRequest(req);
    if (exam.status === "published") return res.status(403).json({ success: false, message: "Published exams are locked" });
    const subject = await Subject.findById(req.body.subjectId);
    if (!subject) return res.status(404).json({ success: false, message: "Subject not found" });
    await assertClassSubject(req, exam, subject._id);
    const date = new Date(req.body.date);
    if (date < exam.startDate || date > exam.endDate) {
      return res.status(400).json({ success: false, message: "Schedule date must fall within the exam date range" });
    }
    if (req.body.passMarks > req.body.maxMarks) {
      return res.status(400).json({ success: false, message: "Pass marks cannot exceed maximum marks" });
    }
    validateScheduleTimes(req.body.startTime, req.body.endTime);
    const schedule = await ExamSchedule.create({
      ...yearScope(req),
      examId: exam._id,
      subjectId: subject._id,
      date,
      startTime: req.body.startTime || "",
      endTime: req.body.endTime || "",
      maxMarks: req.body.maxMarks,
      passMarks: req.body.passMarks,
    });
    await ExamResult.deleteMany({ examId: exam._id, ...yearScope(req) });
    try {
      const recipients = await getClassRecipients({
        organizationId: req.user.organizationId,
        branchId: req.user.branchId,
        academicYearId: exam.academicYearId,
        classId: exam.classId,
      });
      await queueAutomaticAlert({
        organizationId: req.user.organizationId,
        branchId: req.user.branchId,
        academicYearId: exam.academicYearId,
        key: "exam_schedule_created",
        alertKey: `exam-schedule:${exam._id}`,
        recipients,
        title: "Exam schedule created",
        variables: { className: exam.name },
        io: req.app.get("io"),
      });
    } catch (error) {
      console.error("Unable to queue exam schedule communication alert:", error.message);
    }
    return res.status(201).json({ success: true, data: schedule });
  } catch (error) {
    return sendError(res, error, "Unable to add schedule entry");
  }
};

exports.updateSchedule = async (req, res) => {
  try {
    const exam = await examForRequest(req);
    if (exam.status === "published") return res.status(403).json({ success: false, message: "Published exams are locked" });
    const schedule = await ExamSchedule.findOne({
      _id: req.params.scheduleId,
      examId: exam._id,
      ...yearScope(req),
    });
    if (!schedule) return res.status(404).json({ success: false, message: "Schedule entry not found" });
    const subject = await Subject.findById(req.body.subjectId);
    if (!subject) return res.status(404).json({ success: false, message: "Subject not found" });
    await assertClassSubject(req, exam, subject._id);
    const hasMarks = await Mark.exists({ ...yearScope(req), scheduleId: schedule._id });
    if (hasMarks && String(schedule.subjectId) !== String(subject._id)) {
      return res.status(409).json({ success: false, message: "Subject cannot change after marks have been entered" });
    }
    const date = new Date(req.body.date);
    if (date < exam.startDate || date > exam.endDate) {
      return res.status(400).json({ success: false, message: "Schedule date must fall within the exam date range" });
    }
    if (req.body.passMarks > req.body.maxMarks) {
      return res.status(400).json({ success: false, message: "Pass marks cannot exceed maximum marks" });
    }
    validateScheduleTimes(req.body.startTime, req.body.endTime);
    const overMaximum = await Mark.exists({
      scheduleId: schedule._id,
      marksObtained: { $gt: req.body.maxMarks },
    });
    if (overMaximum) return res.status(409).json({ success: false, message: "Maximum marks cannot be reduced below marks already entered" });
    schedule.date = date;
    schedule.subjectId = subject._id;
    schedule.startTime = req.body.startTime || "";
    schedule.endTime = req.body.endTime || "";
    schedule.maxMarks = req.body.maxMarks;
    schedule.passMarks = req.body.passMarks;
    await schedule.save();
    await ExamResult.deleteMany({ examId: exam._id, ...yearScope(req) });
    return res.json({ success: true, data: schedule });
  } catch (error) {
    return sendError(res, error, "Unable to update schedule entry");
  }
};

exports.deleteSchedule = async (req, res) => {
  try {
    const exam = await examForRequest(req);
    if (exam.status === "published") return res.status(403).json({ success: false, message: "Published exams are locked" });
    const schedule = await ExamSchedule.findOne({ _id: req.params.scheduleId, examId: exam._id, ...yearScope(req) });
    if (!schedule) return res.status(404).json({ success: false, message: "Schedule entry not found" });
    if (await Mark.exists({ scheduleId: schedule._id, ...yearScope(req) })) {
      return res.status(409).json({ success: false, message: "Schedule entries with marks cannot be deleted" });
    }
    await schedule.deleteOne();
    await ExamResult.deleteMany({ examId: exam._id, ...yearScope(req) });
    return res.json({ success: true, message: "Schedule entry deleted" });
  } catch (error) {
    return sendError(res, error, "Unable to delete schedule entry");
  }
};

exports.getMarksEntry = async (req, res) => {
  try {
    const exam = await examForRequest(req);
    if (!mongoose.Types.ObjectId.isValid(req.query.subjectId)) {
      return res.status(400).json({ success: false, message: "Select a valid subject" });
    }
    await assertTeacherAssignment(req, exam, req.query.subjectId);
    const schedule = await ExamSchedule.findOne({
      examId: exam._id,
      subjectId: req.query.subjectId,
      ...yearScope(req),
    }).populate("subjectId", "name");
    if (!schedule) return res.status(404).json({ success: false, message: "Subject is not scheduled for this exam" });
    const enrollments = await StudentEnrollment.find({
      ...yearScope(req),
      classId: exam.classId,
      status: { $in: ["enrolled", "repeated"] },
    })
      .populate({ path: "studentId", select: "admissionNo status userId", populate: { path: "userId", select: "name" } })
      .sort({ rollNumber: 1, _id: 1 })
      .lean();
    const marks = await Mark.find({ ...yearScope(req), examId: exam._id, scheduleId: schedule._id }).lean();
    const markByStudent = new Map(marks.map((mark) => [String(mark.studentId), mark]));
    const data = enrollments.filter((entry) => entry.studentId).map((entry) => {
      const mark = markByStudent.get(String(entry.studentId._id));
      return {
        studentId: entry.studentId._id,
        name: entry.studentId.userId?.name || "Student",
        admissionNo: entry.studentId.admissionNo || "",
        rollNumber: entry.rollNumber,
        marksObtained: mark?.marksObtained ?? "",
        isAbsent: Boolean(mark?.isAbsent),
        remarks: mark?.remarks || "",
      };
    });
    return res.json({
      success: true,
      data,
      exam: { _id: exam._id, name: exam.name, status: exam.status, classId: exam.classId },
      schedule,
    });
  } catch (error) {
    return sendError(res, error, "Unable to load mark entry");
  }
};

exports.saveMarks = async (req, res) => {
  try {
    const exam = await examForRequest(req);
    if (exam.status === "published") return res.status(403).json({ success: false, message: "Published exams are locked; ask an Admin or Principal to unlock the exam" });
    const { subjectId, entries } = req.body;
    await assertTeacherAssignment(req, exam, subjectId);
    const schedule = await ExamSchedule.findOne({ ...yearScope(req), examId: exam._id, subjectId });
    if (!schedule) return res.status(404).json({ success: false, message: "Subject is not scheduled for this exam" });
    const eligible = await StudentEnrollment.find({
      ...yearScope(req),
      classId: exam.classId,
      status: { $in: ["enrolled", "repeated"] },
    }).distinct("studentId");
    const eligibleIds = new Set(eligible.map(String));
    const seen = new Set();
    const operations = [];
    for (const entry of entries) {
      if (!entry || !mongoose.Types.ObjectId.isValid(entry.studentId) ||
          !eligibleIds.has(String(entry.studentId)) ||
          seen.has(String(entry.studentId))) {
        return res.status(400).json({ success: false, message: "Marks include an invalid, duplicate, or un-enrolled student" });
      }
      seen.add(String(entry.studentId));
      const isAbsent = Boolean(entry.isAbsent);
      if (!isAbsent && (entry.marksObtained === "" || entry.marksObtained === null || entry.marksObtained === undefined)) continue;
      const marksObtained = isAbsent ? 0 : Number(entry.marksObtained);
      if (!Number.isFinite(marksObtained) || marksObtained < 0 || marksObtained > schedule.maxMarks) {
        return res.status(400).json({ success: false, message: `Marks must be between 0 and ${schedule.maxMarks}` });
      }
      operations.push({
        updateOne: {
          filter: { ...yearScope(req), scheduleId: schedule._id, studentId: entry.studentId },
          update: {
            $set: {
              examId: exam._id,
              subjectId,
              marksObtained,
              isAbsent,
              remarks: String(entry.remarks || "").trim(),
              enteredBy: req.user.id,
            },
          },
          upsert: true,
        },
      });
    }
    if (!operations.length) return res.status(400).json({ success: false, message: "Enter marks or mark a student absent before saving" });
    await Mark.bulkWrite(operations, { ordered: true });
    await ExamResult.deleteMany({ ...yearScope(req), examId: exam._id });
    exam.status = "marks_entry";
    await exam.save();
    const savedCount = await Mark.countDocuments({ ...yearScope(req), examId: exam._id, scheduleId: schedule._id });
    return res.json({ success: true, data: { saved: operations.length, entered: savedCount, total: eligibleIds.size } });
  } catch (error) {
    return sendError(res, error, "Unable to save marks");
  }
};

exports.changeExamState = async (req, res) => {
  try {
    const exam = await examForRequest(req);
    if (req.params.action === "unlock" || req.params.action === "unpublish") assertLeadership(req);
    if (req.params.action === "publish") {
      assertLeadership(req);
      if (exam.status !== "marks_entry") {
        return res.status(409).json({ success: false, message: "Enter marks before publishing this exam" });
      }
      await calculateExamResults(exam);
      exam.status = "published";
    } else if (req.params.action === "unlock" || req.params.action === "unpublish") {
      if (exam.status !== "published") return res.status(409).json({ success: false, message: "Only a published exam can be unlocked" });
      exam.status = "marks_entry";
      if (req.params.action === "unpublish") {
        await ExamResult.deleteMany({ ...yearScope(req), examId: exam._id });
      }
    } else {
      return res.status(400).json({ success: false, message: "Invalid exam action" });
    }
    await exam.save();
    if (req.params.action === "publish") {
      const recipients = await getClassPortalRecipientIds({
        organizationId: req.user.organizationId,
        branchId: req.user.branchId,
        academicYearId: exam.academicYearId,
        classId: exam.classId,
      });
      await createUserNotifications({
        recipientIds: recipients,
        category: "exam",
        title: "Exam results published",
        message: `${exam.name} results are now available.`,
        link: "/portal/results",
        organizationId: req.user.organizationId,
        branchId: req.user.branchId,
        io: req.app.get("io"),
      });
      try {
        const recipients = await getClassRecipients({
          organizationId: req.user.organizationId,
          branchId: req.user.branchId,
          academicYearId: exam.academicYearId,
          classId: exam.classId,
        });
        await queueAutomaticAlert({
          organizationId: req.user.organizationId,
          branchId: req.user.branchId,
          academicYearId: exam.academicYearId,
          key: "results_published",
          alertKey: `results-published:${exam._id}`,
          recipients,
          title: "Exam results published",
          variables: { className: exam.name },
          externalOnly: true,
          io: req.app.get("io"),
        });
      } catch (error) {
        console.error("Unable to queue exam result communication alert:", error.message);
      }
    }
    return res.json({ success: true, data: exam });
  } catch (error) {
    return sendError(res, error, "Unable to change exam status");
  }
};

