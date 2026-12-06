const mongoose = require("mongoose");
const AcademicYear = require("../models/AcademicYear");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const PromotionHistory = require("../models/PromotionHistory");
const PromotionRun = require("../models/PromotionRun");
const Class = require("../models/Class");
const User = require("../models/User");
const Attendance = require("../models/Attendance");
const Fee = require("../models/Fee");
const TeacherAssignment = require("../models/TeacherAssignment");
const { yearScope } = require("../middleware/academicYear");
const { withTenantContext } = require("../plugins/tenantScope");

const getYearScope = (req) => yearScope(req.user);

const yearDates = (startDate, endDate) => {
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(startDate))) start.setUTCHours(0, 0, 0, 0);
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(endDate))) end.setUTCHours(23, 59, 59, 999);
  return { startDate: start, endDate: end };
};

const hasOverlappingYear = (req, dates, excludeId) => {
  const filter = {
    ...getYearScope(req),
    isCanonical: { $ne: false },
    startDate: { $lte: dates.endDate },
    endDate: { $gte: dates.startDate },
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  };
  return AcademicYear.exists(filter);
};

exports.listAcademicYears = async (req, res) => {
  try {
    const data = await AcademicYear.find(getYearScope(req))
      .sort({ startDate: -1, _id: -1 })
      .lean();
    return res.json({ success: true, data });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to load academic years" });
  }
};

exports.createAcademicYear = async (req, res) => {
  try {
    const { name, startDate, endDate, status = "upcoming" } = req.body;
    const rawStartDate = new Date(startDate);
    const rawEndDate = new Date(endDate);
    const dates = yearDates(startDate, endDate);
    if (Number.isNaN(rawStartDate.getTime()) || Number.isNaN(rawEndDate.getTime()) ||
        rawStartDate >= rawEndDate) {
      return res.status(400).json({ success: false, message: "End date must be after start date" });
    }
    if (await hasOverlappingYear(req, dates)) {
      return res.status(409).json({ success: false, message: "Academic years cannot overlap within an organization" });
    }
    const year = await AcademicYear.create({
      name,
      ...dates,
      status,
      isCurrent: false,
      organizationId: req.user.organizationId,
      branchId: null,
      isCanonical: true,
      schoolId: null,
    });
    return res.status(201).json({ success: true, data: year });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "An academic year with this name already exists" });
    }
    return res.status(500).json({ success: false, message: "Unable to create academic year" });
  }
};

exports.updateAcademicYear = async (req, res) => {
  try {
    const year = await AcademicYear.findOne({ _id: req.params.id, ...getYearScope(req) });
    if (!year) return res.status(404).json({ success: false, message: "Academic year not found" });
    if (year.status === "closed") {
      return res.status(403).json({ success: false, message: "Closed academic years are read-only" });
    }
    const startDate = req.body.startDate || year.startDate;
    const endDate = req.body.endDate || year.endDate;
    const rawStartDate = new Date(startDate);
    const rawEndDate = new Date(endDate);
    const dates = yearDates(startDate, endDate);
    if (Number.isNaN(rawStartDate.getTime()) || Number.isNaN(rawEndDate.getTime()) ||
        rawStartDate >= rawEndDate) {
      return res.status(400).json({ success: false, message: "End date must be after start date" });
    }
    if (await hasOverlappingYear(req, dates, year._id)) {
      return res.status(409).json({ success: false, message: "Academic years cannot overlap within an organization" });
    }
    if (req.body.name !== undefined) year.name = req.body.name;
    if (req.body.status !== undefined && !year.isCurrent) year.status = req.body.status;
    year.startDate = dates.startDate;
    year.endDate = dates.endDate;
    await year.save();
    return res.json({ success: true, data: year });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "An academic year with this name already exists" });
    }
    return res.status(500).json({ success: false, message: "Unable to update academic year" });
  }
};

exports.hasOverlappingYear = hasOverlappingYear;
exports.yearDates = yearDates;

exports.setCurrentAcademicYear = async (req, res) => {
  try {
    const year = await AcademicYear.findOne({ _id: req.params.id, ...getYearScope(req) });
    if (!year) return res.status(404).json({ success: false, message: "Academic year not found" });
    if (year.status === "closed") {
      return res.status(403).json({ success: false, message: "A closed academic year cannot be current" });
    }
    const scope = { organizationId: year.organizationId };
    await AcademicYear.updateMany(scope, { $set: { isCurrent: false } });
    year.isCurrent = true;
    year.status = "active";
    await year.save();
    return res.json({ success: true, data: year });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "Another current academic year was selected concurrently" });
    }
    return res.status(500).json({ success: false, message: "Unable to set current academic year" });
  }
};

exports.closeAcademicYear = async (req, res) => {
  try {
    const year = await AcademicYear.findOne({ _id: req.params.id, ...getYearScope(req) });
    if (!year) return res.status(404).json({ success: false, message: "Academic year not found" });
    if (year.isCurrent) {
      return res.status(409).json({ success: false, message: "Set another academic year as current before closing this year" });
    }
    year.status = "closed";
    await year.save();
    return res.json({ success: true, data: year });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to close academic year" });
  }
};

exports.deleteAcademicYear = async (req, res) => {
  try {
    const year = await AcademicYear.findOne({ _id: req.params.id, ...getYearScope(req) });
    if (!year) return res.status(404).json({ success: false, message: "Academic year not found" });
    if (year.isCurrent) {
      return res.status(409).json({ success: false, message: "The current academic year cannot be deleted" });
    }
    const [attendance, fees, assignments, enrollments, promotions] = await withTenantContext(
      { organizationId: req.user.organizationId, branchId: null, organizationWide: true },
      () => Promise.all([
        Attendance.exists({ academicYearId: year._id }),
        Fee.exists({ academicYearId: year._id }),
        TeacherAssignment.exists({ academicYearId: year._id }),
        StudentEnrollment.exists({ academicYearId: year._id }),
        PromotionHistory.exists({ $or: [{ fromYearId: year._id }, { toYearId: year._id }] }),
      ]),
    );
    if (attendance || fees || assignments || enrollments || promotions) {
      return res.status(409).json({ success: false, message: "Academic years with linked records cannot be deleted; close the year instead" });
    }
    await year.deleteOne();
    return res.json({ success: true, message: "Academic year deleted" });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to delete academic year" });
  }
};

const validatePromotionScope = async (req, res) => {
  const { fromYearId, fromClassId, toYearId, toClassId } = req.query;
  if (![fromYearId, fromClassId, toYearId, toClassId].every(mongoose.Types.ObjectId.isValid)) {
    res.status(400).json({ success: false, message: "Select valid source and destination years and classes" });
    return null;
  }
  const scope = getYearScope(req);
  const [fromYear, toYear, fromClass, toClass] = await Promise.all([
    AcademicYear.findOne({ _id: fromYearId, ...scope }),
    AcademicYear.findOne({ _id: toYearId, ...scope }),
    Class.findById(fromClassId),
    Class.findById(toClassId),
  ]);
  if (!fromYear || !toYear || !fromClass || !toClass) {
    res.status(404).json({ success: false, message: "A selected year or class was not found" });
    return null;
  }
  if (String(fromYear.organizationId || "") !== String(toYear.organizationId || "")) {
    res.status(400).json({ success: false, message: "Promotion years must belong to the same organization" });
    return null;
  }
  if (fromYear.status === "closed" || toYear.status === "closed") {
    res.status(403).json({ success: false, message: "Closed academic years cannot be used for promotion" });
    return null;
  }
  if (String(fromYear._id) === String(toYear._id)) {
    res.status(400).json({ success: false, message: "Choose two different academic years" });
    return null;
  }
  return { fromYear, toYear, fromClass, toClass };
};

exports.previewPromotion = async (req, res) => {
  try {
    const scope = await validatePromotionScope(req, res);
    if (!scope) return;
    const enrollments = await StudentEnrollment.find({
      academicYearId: scope.fromYear._id,
      classId: scope.fromClass._id,
      status: { $in: ["enrolled", "repeated"] },
      schoolId: req.user.branchId || null,
    })
      .populate({ path: "studentId", select: "userId admissionNo status", populate: { path: "userId", select: "name email" } })
      .sort({ rollNumber: 1, _id: 1 })
      .lean();
    return res.json({
      success: true,
      data: enrollments
        .filter((enrollment) => enrollment.studentId)
        .map((enrollment) => ({
          enrollmentId: enrollment._id,
          studentId: enrollment.studentId._id,
          name: enrollment.studentId.userId?.name || "Student",
          admissionNo: enrollment.studentId.admissionNo || "",
          rollNumber: enrollment.rollNumber,
          action: "promote",
        })),
      fromYear: scope.fromYear,
      toYear: scope.toYear,
      fromClass: scope.fromClass,
      toClass: scope.toClass,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to preview promotion" });
  }
};

exports.runPromotion = async (req, res) => {
  const { fromYearId, fromClassId, toYearId, toClassId, decisions } = req.body;
  if (![fromYearId, fromClassId, toYearId, toClassId].every(mongoose.Types.ObjectId.isValid) ||
      !Array.isArray(decisions) || !decisions.length || decisions.length > 1000 ||
      decisions.some((item) => !item || typeof item !== "object" ||
        !mongoose.Types.ObjectId.isValid(item.studentId) ||
        (item.toClassId && !mongoose.Types.ObjectId.isValid(item.toClassId)) ||
        !["promote", "repeat", "left"].includes(item.action))) {
    return res.status(400).json({ success: false, message: "Promotion details are invalid" });
  }
  try {
    const scope = await validatePromotionScope({ ...req, query: req.body }, res);
    if (!scope) return;
    const studentIds = decisions.map((item) => String(item.studentId));
    if (new Set(studentIds).size !== studentIds.length) {
      return res.status(400).json({ success: false, message: "A student appears more than once" });
    }
    const enrollments = await StudentEnrollment.find({
      studentId: { $in: studentIds },
      academicYearId: scope.fromYear._id,
      classId: scope.fromClass._id,
      status: { $in: ["enrolled", "repeated", "promoted", "left"] },
      schoolId: req.user.branchId || null,
    });
    if (enrollments.length !== decisions.length) {
      return res.status(409).json({ success: false, message: "One or more students are no longer in the selected source class" });
    }
    const enrollmentByStudent = new Map(enrollments.map((entry) => [String(entry.studentId), entry]));
    const students = await Student.find({ _id: { $in: studentIds } }).populate("userId", "name");
    const studentById = new Map(students.map((entry) => [String(entry._id), entry]));
    const selectedCounts = decisions.reduce((counts, decision) => {
      counts[decision.action] += 1;
      return counts;
    }, { promote: 0, repeat: 0, left: 0 });
    const run = await PromotionRun.create({
      fromYearId: scope.fromYear._id,
      toYearId: scope.toYear._id,
      fromClassId: scope.fromClass._id,
      toClassId: scope.toClass._id,
      performedBy: req.user.id,
      schoolId: req.user.branchId || null,
      selectedCounts,
    });
    const outcomes = {
      promoted: 0,
      repeated: 0,
      left: 0,
      failed: [],
      results: [],
      selectedCounts,
    };
    for (const decision of decisions) {
      const studentId = String(decision.studentId);
      const enrollment = enrollmentByStudent.get(studentId);
      const student = studentById.get(studentId);
      const studentName = student?.userId?.name || "Student";
      let nextClass = scope.toClass;
      const historyFilter = {
        studentId,
        fromYearId: scope.fromYear._id,
        toYearId: scope.toYear._id,
      };
      const expectedEnrollmentStatus =
        decision.action === "left" ? "left" :
          decision.action === "repeat" ? "repeated" : "promoted";
      try {
        if (decision.action === "repeat") {
          nextClass = decision.toClassId
            ? await Class.findById(decision.toClassId)
            : scope.fromClass;
        }
        if (!student) throw new Error("Student profile was not found");
        if (!nextClass) throw new Error("The selected repeat class and section was not found");
        if (decision.action === "repeat" && nextClass.className !== scope.fromClass.className) {
          throw new Error("A repeated student must remain in the same class level");
        }
        const existingHistory = await PromotionHistory.findOne(historyFilter).lean();
        if (existingHistory) {
          if (existingHistory.action !== expectedEnrollmentStatus ||
              String(existingHistory.toClassId || "") !==
                String(decision.action === "left" ? "" : nextClass._id)) {
            throw new Error("A different promotion decision is already recorded");
          }
          const outcome = decision.action === "left" ? "left" :
            decision.action === "repeat" ? "repeated" : "promoted";
          outcomes[outcome] += 1;
          outcomes.results.push({
            studentId,
            studentName,
            action: decision.action,
            status: outcome,
            toClassId: decision.action === "left" ? null : nextClass._id,
          });
          continue;
        }
        if (["promoted", "left"].includes(enrollment.status) &&
            enrollment.status !== expectedEnrollmentStatus) {
          throw new Error("This student already has a different destination-year decision");
        }
        if (decision.action !== "left") {
          let destinationEnrollment = await StudentEnrollment.findOne({
            studentId,
            academicYearId: scope.toYear._id,
          });
          const expectedDestinationStatus =
            decision.action === "repeat" ? "repeated" : "enrolled";
          if (destinationEnrollment) {
            if (destinationEnrollment.origin !== "promotion" ||
                String(destinationEnrollment.classId) !== String(nextClass._id) ||
                destinationEnrollment.status !== expectedDestinationStatus) {
              throw new Error("A conflicting destination-year enrollment already exists");
            }
          } else {
            destinationEnrollment = await StudentEnrollment.findOneAndUpdate(
              { studentId, academicYearId: scope.toYear._id },
              {
                $setOnInsert: {
                  studentId,
                  classId: nextClass._id,
                  academicYearId: scope.toYear._id,
                  rollNumber: enrollment.rollNumber,
                  status: expectedDestinationStatus,
                  schoolId: req.user.branchId || null,
                  origin: "promotion",
                },
              },
              { upsert: true, new: true, runValidators: true },
            );
            if (String(destinationEnrollment.classId) !== String(nextClass._id) ||
                destinationEnrollment.status !== expectedDestinationStatus ||
                destinationEnrollment.origin !== "promotion") {
              throw new Error("A conflicting destination-year enrollment already exists");
            }
          }
          student.classId = nextClass._id;
          student.status = "active";
          await student.save();
          await User.updateOne({ _id: student.userId._id || student.userId }, { $set: { classId: nextClass._id } });
        } else {
          student.status = "inactive";
          await student.save();
        }
        enrollment.status = decision.action === "left" ? "left" : decision.action === "repeat" ? "repeated" : "promoted";
        await enrollment.save();
        await PromotionHistory.create({
          studentId,
          fromYearId: scope.fromYear._id,
          toYearId: scope.toYear._id,
          fromClassId: scope.fromClass._id,
          toClassId: decision.action === "left" ? null : nextClass._id,
          action: expectedEnrollmentStatus,
          performedBy: req.user.id,
          schoolId: req.user.branchId || null,
        });
        const outcome = decision.action === "left" ? "left" :
          decision.action === "repeat" ? "repeated" : "promoted";
        outcomes[outcome] += 1;
        outcomes.results.push({
          studentId,
          studentName,
          action: decision.action,
          status: outcome,
          toClassId: decision.action === "left" ? null : nextClass._id,
        });
      } catch (error) {
        const message = error.code === 11000
          ? "A conflicting destination-year enrollment already exists"
          : error.message;
        const failure = { studentId, studentName, message };
        outcomes.failed.push(failure);
        outcomes.results.push({
          studentId,
          studentName,
          action: decision.action,
          status: "failed",
          toClassId: decision.action === "left" ? null : nextClass?._id || null,
          message,
        });
      }
    }
    run.status = outcomes.failed.length ? "completed_with_errors" : "completed";
    run.outcomeCounts = {
      promoted: outcomes.promoted,
      repeated: outcomes.repeated,
      left: outcomes.left,
      failed: outcomes.failed.length,
    };
    run.results = outcomes.results;
    await run.save();
    return res.json({ success: true, data: { ...outcomes, runId: run._id } });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to run student promotion" });
  }
};

exports.getPromotionHistory = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const conditions = [getYearScope(req)];
    if (req.query.academicYearId) {
      conditions.push({
        $or: [
          { fromYearId: req.query.academicYearId },
          { toYearId: req.query.academicYearId },
        ],
      });
    }
    if (req.query.classId) {
      conditions.push({
        $or: [
          { fromClassId: req.query.classId },
          { toClassId: req.query.classId },
          { "results.toClassId": req.query.classId },
        ],
      });
    }
    const filter = conditions.length === 1 ? conditions[0] : { $and: conditions };
    const [total, data] = await Promise.all([
      PromotionRun.countDocuments(filter),
      PromotionRun.find(filter)
        .populate("fromYearId", "name")
        .populate("toYearId", "name")
        .populate("fromClassId", "className section")
        .populate("toClassId", "className section")
        .populate("performedBy", "name")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);
    return res.json({ success: true, data, total, page, totalPages: Math.ceil(total / limit) });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to load promotion history" });
  }
};
