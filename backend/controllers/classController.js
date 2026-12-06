const Class = require("../models/Class");
const ClassSubject = require("../models/ClassSubject");
const AcademicYear = require("../models/AcademicYear");
const Subject = require("../models/Subject");
const User = require("../models/User");
const { validateEntityName } = require("../utils/contactValidation");

const classSubjectScope = (req) => ({
  organizationId: req.user.organizationId,
  branchId: req.user.branchId || null,
  academicYearId: req.academicYear._id,
});

const populateClassSubject = (query) => query
  .populate("subjectId", "name")
  .populate("teacherId", "name email");

const loadClassSubjectInputs = async (req, schoolClass, subjectId, teacherId) => {
  const [subject, teacher, academicYear] = await Promise.all([
    Subject.findById(subjectId),
    User.findOne({
      _id: teacherId,
      role: "teacher",
      $or: [{ status: "active" }, { status: { $exists: false } }],
    }),
    AcademicYear.findOne({
      _id: req.academicYear._id,
      organizationId: req.user.organizationId,
      isCanonical: { $ne: false },
    }),
  ]);
  if (!subject) throw Object.assign(new Error("Subject not found in this branch"), { status: 404 });
  if (!teacher) {
    throw Object.assign(new Error("Select an active teacher"), { status: 400 });
  }
  if (!academicYear) throw Object.assign(new Error("Academic year not found in this organization"), { status: 404 });
  return { subject, teacher, academicYear, sectionId: schoolClass.section };
};

// ➕ Create Class
exports.createClass = async (req, res) => {
  try {
    const { className, section } = req.body;
    const nameError = validateEntityName(className, "Class name");
    if (nameError) return res.status(400).json({ success: false, message: nameError });

    const existing = await Class.findOne({ className, section });
    if (existing) {
      return res.status(400).json({
        success: false,
        message: "Class already exists",
      });
    }

    const newClass = await Class.create({ className, section });

    res.status(201).json({
      success: true,
      data: newClass,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 📄 Get All Classes
exports.getClassesold = async (req, res) => {
  try {
    const classes = await Class.find().sort({ className: 1 });

    res.json({ success: true, data: classes });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
exports.getClasses = async (req, res) => {
  try {
    // 🔹 Extract query params safely
    let {
      page = 1,
      limit = 6,
      search = "",
      sortField = "createdAt",
      sortOrder = "desc",
    } = req.query;

    // 🔹 Convert to numbers
    page = Number(page);
    limit = Number(limit);

    // 🔹 Build search query
    const query = search
      ? {
          $or: [
            { className: { $regex: search, $options: "i" } },
            { section: { $regex: search, $options: "i" } },
          ],
        }
      : {};

    // 🔹 Sorting logic
    const sort = {
      [sortField]: sortOrder === "asc" ? 1 : -1,
    };

    // 🔹 Total count
    const total = await Class.countDocuments(query);

    // 🔹 Fetch data
    const data = await Class.find(query)
      .populate("classTeacherId", "name email teacherProfile.employeeId")
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit);

    // 🔹 Response
    res.json({
      success: true,
      data,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      limit,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message || "Server Error",
    });
  }
};

exports.updateClassTeacher = async (req, res) => {
  try {
    const { teacherId } = req.body;
    if (teacherId) {
      const teacher = await User.findOne({
        _id: teacherId,
        role: "teacher",
        $or: [{ status: "active" }, { status: { $exists: false } }],
      });
      if (!teacher) {
        return res.status(400).json({
          success: false,
          message: "Select an active teacher",
        });
      }
    }

    const schoolClass = await Class.findByIdAndUpdate(
      req.params.id,
      { classTeacherId: teacherId || null },
      { new: true, runValidators: true },
    ).populate("classTeacherId", "name email teacherProfile.employeeId");

    if (!schoolClass) {
      return res.status(404).json({
        success: false,
        message: "Class not found",
      });
    }
    return res.json({ success: true, data: schoolClass });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ✏️ Update Class
exports.updateClass = async (req, res) => {
  try {
    if (req.body.className !== undefined) {
      const nameError = validateEntityName(req.body.className, "Class name");
      if (nameError) return res.status(400).json({ success: false, message: nameError });
    }
    const updated = await Class.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
    });

    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ❌ Delete Class
exports.deleteClass = async (req, res) => {
  try {
    await Class.findByIdAndDelete(req.params.id);

    res.json({ success: true, message: "Deleted" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.listClassSubjects = async (req, res) => {
  try {
    const schoolClass = await Class.findById(req.params.id);
    if (!schoolClass) return res.status(404).json({ success: false, message: "Class not found" });
    const data = await populateClassSubject(ClassSubject.find({
      classId: schoolClass._id,
      ...classSubjectScope(req),
    }).sort({ createdAt: 1 }));
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Unable to load class subjects",
    });
  }
};

exports.listMyClassSubjects = async (req, res) => {
  try {
    const filter = {
      ...classSubjectScope(req),
      ...(req.user.role === "teacher" ? { teacherId: req.user.id } : {}),
    };
    const data = await ClassSubject.find(filter)
      .populate("classId", "className section")
      .populate("subjectId", "name")
      .sort({ classId: 1, subjectId: 1 })
      .lean();
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Unable to load assigned classes",
    });
  }
};

exports.createClassSubject = async (req, res) => {
  try {
    const schoolClass = await Class.findById(req.params.id);
    if (!schoolClass) return res.status(404).json({ success: false, message: "Class not found" });
    const { subject, teacher, academicYear, sectionId } =
      await loadClassSubjectInputs(req, schoolClass, req.body.subjectId, req.body.teacherId);
    const data = await ClassSubject.create({
      ...classSubjectScope(req),
      schoolId: req.user.branchId || null,
      classId: schoolClass._id,
      sectionId,
      subjectId: subject._id,
      teacherId: teacher._id,
      academicYearId: academicYear._id,
      ...(req.body.periodsPerWeek !== undefined && { periodsPerWeek: req.body.periodsPerWeek }),
    });
    await data.populate([
      { path: "subjectId", select: "name" },
      { path: "teacherId", select: "name email" },
    ]);
    return res.status(201).json({ success: true, data });
  } catch (error) {
    const status = error.code === 11000 ? 409 : error.status || 500;
    return res.status(status).json({
      success: false,
      message: error.code === 11000
        ? "This subject is already assigned to the selected class and section for this academic year"
        : error.message || "Unable to assign subject to class",
    });
  }
};

exports.updateClassSubject = async (req, res) => {
  try {
    const schoolClass = await Class.findById(req.params.id);
    if (!schoolClass) return res.status(404).json({ success: false, message: "Class not found" });
    const mapping = await ClassSubject.findOne({
      _id: req.params.mappingId,
      classId: schoolClass._id,
      ...classSubjectScope(req),
    });
    if (!mapping) return res.status(404).json({ success: false, message: "Class subject assignment not found" });
    const { subject, teacher, academicYear, sectionId } =
      await loadClassSubjectInputs(req, schoolClass, req.body.subjectId, req.body.teacherId);
    mapping.sectionId = sectionId;
    mapping.subjectId = subject._id;
    mapping.teacherId = teacher._id;
    mapping.academicYearId = academicYear._id;
    mapping.periodsPerWeek = req.body.periodsPerWeek;
    await mapping.save();
    await mapping.populate([
      { path: "subjectId", select: "name" },
      { path: "teacherId", select: "name email" },
    ]);
    return res.json({ success: true, data: mapping });
  } catch (error) {
    const status = error.code === 11000 ? 409 : error.status || 500;
    return res.status(status).json({
      success: false,
      message: error.code === 11000
        ? "This subject is already assigned to the selected class and section for this academic year"
        : error.message || "Unable to update class subject assignment",
    });
  }
};

exports.deleteClassSubject = async (req, res) => {
  try {
    const mapping = await ClassSubject.findOneAndDelete({
      _id: req.params.mappingId,
      classId: req.params.id,
      ...classSubjectScope(req),
    });
    if (!mapping) return res.status(404).json({ success: false, message: "Class subject assignment not found" });
    return res.json({ success: true, message: "Class subject assignment removed" });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Unable to remove class subject assignment",
    });
  }
};
