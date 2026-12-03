const mongoose = require("mongoose");
const AcademicYear = require("../models/AcademicYear");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const PromotionHistory = require("../models/PromotionHistory");
const Class = require("../models/Class");
const User = require("../models/User");
const Attendance = require("../models/Attendance");
const Fee = require("../models/Fee");
const TeacherAssignment = require("../models/TeacherAssignment");
const { yearScope } = require("../middleware/academicYear");
const { withTenantContext } = require("../plugins/tenantScope");

const getYearScope = (req) => yearScope(req.user);

const yearDates = (startDate, endDate) => ({
  startDate: new Date(`${startDate}T00:00:00.000Z`),
  endDate: new Date(`${endDate}T23:59:59.999Z`),
});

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
    if (new Date(startDate) >= new Date(endDate)) {
      return res.status(400).json({ success: false, message: "End date must be after start date" });
    }
    const year = await AcademicYear.create({
      name,
      ...yearDates(startDate, endDate),
      status,
      isCurrent: false,
      organizationId: req.user.organizationId,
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
    if (new Date(startDate) >= new Date(endDate)) {
      return res.status(400).json({ success: false, message: "End date must be after start date" });
    }
    if (req.body.name !== undefined) year.name = req.body.name;
    if (req.body.status !== undefined && !year.isCurrent) year.status = req.body.status;
    year.startDate = startDate;
    year.endDate = endDate;
    await year.save();
    return res.json({ success: true, data: year });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "An academic year with this name already exists" });
    }
    return res.status(500).json({ success: false, message: "Unable to update academic year" });
  }
};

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
    const students = await Student.find({ _id: { $in: studentIds } });
    const studentById = new Map(students.map((entry) => [String(entry._id), entry]));
    const outcomes = { promoted: 0, repeated: 0, left: 0, failed: [] };
    for (const decision of decisions) {
      const studentId = String(decision.studentId);
      const enrollment = enrollmentByStudent.get(studentId);
      const student = studentById.get(studentId);
      const nextClass = decision.action === "repeat" ? scope.fromClass : scope.toClass;
      const historyFilter = {
        studentId,
        fromYearId: scope.fromYear._id,
        toYearId: scope.toYear._id,
      };
      const expectedEnrollmentStatus =
        decision.action === "left" ? "left" :
          decision.action === "repeat" ? "repeated" : "promoted";
      try {
        if (!student) throw new Error("Student profile was not found");
        const existingHistory = await PromotionHistory.findOne(historyFilter).lean();
        if (existingHistory) {
          if (existingHistory.action !== expectedEnrollmentStatus) {
            throw new Error("A different promotion decision is already recorded");
          }
          outcomes[decision.action === "left" ? "left" : decision.action === "repeat" ? "repeated" : "promoted"] += 1;
          continue;
        }
        if (["promoted", "left"].includes(enrollment.status) &&
            enrollment.status !== expectedEnrollmentStatus) {
          throw new Error("This student already has a different destination-year decision");
        }
        if (decision.action !== "left") {
          const destinationEnrollment = await StudentEnrollment.findOneAndUpdate(
            { studentId, academicYearId: scope.toYear._id },
            {
              $setOnInsert: {
                studentId,
                classId: nextClass._id,
                academicYearId: scope.toYear._id,
                rollNumber: enrollment.rollNumber,
                status: decision.action === "repeat" ? "repeated" : "enrolled",
                schoolId: req.user.branchId || null,
              },
            },
            { upsert: true, new: true, runValidators: true },
          );
          const expectedDestinationStatus =
            decision.action === "repeat" ? "repeated" : "enrolled";
          if (String(destinationEnrollment.classId) !== String(nextClass._id) ||
              destinationEnrollment.status !== expectedDestinationStatus) {
            throw new Error("A conflicting destination-year enrollment already exists");
          }
          student.classId = nextClass._id;
          student.status = "active";
          await student.save();
          await User.updateOne({ _id: student.userId }, { $set: { classId: nextClass._id } });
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
          action: decision.action === "left" ? "left" : decision.action === "repeat" ? "repeated" : "promoted",
          performedBy: req.user.id,
          schoolId: req.user.branchId || null,
        });
        outcomes[decision.action === "left" ? "left" : decision.action === "repeat" ? "repeated" : "promoted"] += 1;
      } catch (error) {
        outcomes.failed.push({ studentId, message: error.code === 11000 ? "A destination enrollment already exists" : error.message });
      }
    }
    return res.json({ success: true, data: outcomes });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to run student promotion" });
  }
};

exports.getPromotionHistory = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const filter = getYearScope(req);
    if (req.query.academicYearId) {
      filter.$or = [
        { fromYearId: req.query.academicYearId },
        { toYearId: req.query.academicYearId },
      ];
    }
    const [total, data] = await Promise.all([
      PromotionHistory.countDocuments(filter),
      PromotionHistory.find(filter)
        .populate("studentId", "admissionNo userId")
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
