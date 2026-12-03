const ParentStudentLink = require("../models/ParentStudentLink");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");

const ACTIVE_ENROLLMENT_STATUSES = ["enrolled", "repeated", "promoted"];

const portalScope = (req) => ({
  schoolId: req.user.branchId || req.user.schoolId || null,
  academicYearId: req.academicYear._id,
});

const getPortalChildren = async (req) => {
  const scope = portalScope(req);
  let studentIds;
  if (req.user.role === "student") {
    studentIds = await Student.find({ userId: req.user.id }).distinct("_id");
  } else if (req.user.role === "parent") {
    studentIds = await ParentStudentLink.find({
      parentUserId: req.user.id,
      schoolId: scope.schoolId,
    }).distinct("studentId");
  } else {
    const error = new Error("Portal access is only available to students and parents");
    error.status = 403;
    throw error;
  }

  if (!studentIds.length) return [];
  const [students, enrollments] = await Promise.all([
    Student.find({ _id: { $in: studentIds }, status: "active" })
      .populate("userId", "name email")
      .lean(),
    StudentEnrollment.find({
      ...scope,
      studentId: { $in: studentIds },
      status: { $in: ACTIVE_ENROLLMENT_STATUSES },
    })
      .populate("classId", "className section")
      .lean(),
  ]);
  const enrollmentByStudent = new Map(
    enrollments.map((enrollment) => [String(enrollment.studentId), enrollment]),
  );
  return students
    .filter((student) => enrollmentByStudent.has(String(student._id)))
    .map((student) => ({
      student,
      enrollment: enrollmentByStudent.get(String(student._id)),
    }));
};

const getPortalStudent = async (req, requestedStudentId) => {
  const children = await getPortalChildren(req);
  if (!requestedStudentId) {
    if (children.length) return children[0];
    const error = new Error("No active student is linked to this account for the selected academic year");
    error.status = 403;
    throw error;
  }
  const found = children.find(({ student }) => String(student._id) === String(requestedStudentId));
  if (found) return found;
  const exists = await Student.exists({ _id: requestedStudentId });
  const error = new Error(
    exists
      ? "You do not have access to this student's records"
      : "Student not found",
  );
  error.status = exists ? 403 : 404;
  throw error;
};

module.exports = { getPortalChildren, getPortalStudent, portalScope };
