const fs = require("fs");
const path = require("path");
const AssignmentSubmission = require("../models/AssignmentSubmission");
const PortalAssignment = require("../models/PortalAssignment");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const { getPortalStudent } = require("../services/portalAccess");
const { getTeacherScope } = require("../services/teacherScope");
const {
  uploadDirectory: assignmentUploadDirectory,
  removeUploadedFile,
} = require("../middleware/assignmentUpload");
const { createUserNotifications } = require("../services/userNotifications");

const assignmentScope = (req) => ({
  organizationId: req.user.organizationId,
  branchId: req.user.branchId || null,
  academicYearId: req.academicYear._id,
});
const sendError = (res, error, fallback) =>
  res.status(error.status || 500).json({
    success: false,
    message: error.message || fallback,
  });
const getWritableAssignment = async (req, student, assignmentId) => {
  const assignment = await PortalAssignment.findOne({
    _id: assignmentId,
    ...assignmentScope(req),
    classId: student.enrollment.classId?._id || student.enrollment.classId,
  });
  if (!assignment) {
    throw Object.assign(new Error("Assignment is not available in this student's class"), { status: 403 });
  }
  if (assignment.status === "closed") {
    throw Object.assign(new Error("This assignment is closed"), { status: 409 });
  }
  return assignment;
};
const teacherAssignment = async (req, assignmentId) => {
  const filter = {
    _id: assignmentId,
    ...assignmentScope(req),
    ...(req.user.role === "teacher" ? { createdBy: req.user.id } : {}),
  };
  if (req.user.role === "teacher") {
    const scope = await getTeacherScope(req.user, req.academicYear._id);
    const classIds = scope.teachingMap.map((item) => item.classId?._id || item.classId);
    filter.classId = { $in: classIds };
  }
  const assignment = await PortalAssignment.findOne(filter);
  if (!assignment) {
    throw Object.assign(new Error("Classwork not found"), { status: 404 });
  }
  return assignment;
};
const enrolledStudent = async (req, assignment, studentId) => {
  const enrollment = await StudentEnrollment.findOne({
    ...assignmentScope(req),
    classId: assignment.classId,
    studentId,
    status: { $in: ["enrolled", "repeated", "promoted"] },
  }).select("studentId");
  if (!enrollment) {
    throw Object.assign(new Error("Student is not enrolled in this class and academic year"), { status: 403 });
  }
  const student = await Student.findOne({
    _id: studentId,
    status: { $ne: "inactive" },
  }).populate("userId", "name");
  if (!student) {
    throw Object.assign(new Error("Student not found"), { status: 404 });
  }
  return student;
};
const downloadSubmissionFile = (res, filename, originalName) => {
  if (!filename || path.basename(filename) !== filename) {
    return res.status(404).json({ success: false, message: "Submission attachment not found" });
  }
  return res.download(
    path.join(assignmentUploadDirectory, filename),
    originalName || "submission-attachment",
    (error) => {
      if (error && !res.headersSent) {
        res.status(error.statusCode || 404).json({
          success: false,
          message: "Submission attachment not found",
        });
      }
    },
  );
};

exports.submitAssignment = async (req, res) => {
  let uploadedFileSaved = false;
  try {
    if (req.user.role !== "student") {
      removeUploadedFile(req.file);
      return res.status(403).json({ success: false, message: "Only students can submit classwork" });
    }
    const owned = await getPortalStudent(req, req.query.studentId);
    const assignment = await getWritableAssignment(req, owned, req.params.id);
    const existing = await AssignmentSubmission.findOne({
      ...assignmentScope(req),
      assignmentId: assignment._id,
      studentId: owned.student._id,
    });
    if (existing?.status === "reviewed") {
      removeUploadedFile(req.file);
      return res.status(409).json({ success: false, message: "This submission has already been reviewed" });
    }
    const text = String(req.body.text || "").trim();
    const done = req.body.done === "true" || req.body.done === true;
    if (text.length > 10000 || (!text && !req.file && !(done && assignment.allowMarkAsDone))) {
      removeUploadedFile(req.file);
      return res.status(400).json({
        success: false,
        message: "Enter a response, attach a file, or use Mark as done when enabled",
      });
    }
    if (done && !assignment.allowMarkAsDone && !text && !req.file) {
      removeUploadedFile(req.file);
      return res.status(400).json({ success: false, message: "Mark as done is not enabled for this assignment" });
    }
    const dueDay = new Date(assignment.dueDate).toISOString().slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);
    const isLate = dueDay < today;
    if (isLate && !assignment.allowLateSubmission) {
      removeUploadedFile(req.file);
      return res.status(409).json({ success: false, message: "Late submissions are not allowed for this assignment" });
    }
    const attachments = req.file
      ? [{
          filename: req.file.filename,
          originalName: req.file.originalname,
          mimetype: req.file.mimetype,
          size: req.file.size,
        }]
      : existing?.attachments || [];
    const submission = existing || new AssignmentSubmission({
      ...assignmentScope(req),
      assignmentId: assignment._id,
      studentId: owned.student._id,
    });
    submission.status = isLate ? "late" : "submitted";
    submission.text = text || (done ? "Marked as done" : "");
    submission.attachments = attachments;
    submission.submittedAt = new Date();
    await submission.save();
    uploadedFileSaved = Boolean(req.file);
    const previousAttachment = req.file ? existing?.attachments?.[0]?.filename : null;
    if (previousAttachment && previousAttachment !== req.file.filename) {
      removeUploadedFile({ path: path.join(assignmentUploadDirectory, previousAttachment) });
    }
    if (assignment.teacherId) {
      await createUserNotifications({
        recipientIds: [assignment.teacherId],
        category: "assignment",
        title: "Classwork submitted",
        message: `${owned.student.userId?.name || "A student"} submitted ${assignment.title}.`,
        link: `/assignments/${assignment._id}/submissions`,
        organizationId: req.user.organizationId,
        branchId: req.user.branchId,
        io: req.app.get("io"),
      });
    }
    return res.status(existing ? 200 : 201).json({ success: true, data: submission });
  } catch (error) {
    if (!uploadedFileSaved) removeUploadedFile(req.file);
    return sendError(res, error, "Unable to submit classwork");
  }
};

exports.getStudentAssignmentSubmission = async (req, res) => {
  try {
    const owned = await getPortalStudent(req, req.query.studentId);
    const assignment = await PortalAssignment.findOne({
      _id: req.params.id,
      ...assignmentScope(req),
      classId: owned.enrollment.classId?._id || owned.enrollment.classId,
    })
      .populate("subjectId", "name")
      .lean();
    if (!assignment) {
      return res.status(403).json({ success: false, message: "Assignment is not available in this student's class" });
    }
    const submission = await AssignmentSubmission.findOne({
      ...assignmentScope(req),
      assignmentId: assignment._id,
      studentId: owned.student._id,
    }).lean();
    return res.json({ success: true, data: { assignment, submission } });
  } catch (error) {
    return sendError(res, error, "Unable to load assignment");
  }
};

exports.getStudentSubmissionAttachment = async (req, res) => {
  try {
    const owned = await getPortalStudent(req, req.query.studentId);
    const submission = await AssignmentSubmission.findOne({
      _id: req.params.submissionId,
      ...assignmentScope(req),
      assignmentId: req.params.id,
    }).lean();
    if (!submission) {
      return res.status(404).json({ success: false, message: "Submission attachment not found" });
    }
    if (String(submission.studentId) !== String(owned.student._id)) {
      return res.status(403).json({ success: false, message: "You cannot access another student's submission" });
    }
    const assignment = await PortalAssignment.findOne({
      _id: req.params.id,
      ...assignmentScope(req),
      classId: owned.enrollment.classId?._id || owned.enrollment.classId,
    });
    if (!assignment) {
      return res.status(403).json({ success: false, message: "Assignment is not available in this student's class" });
    }
    const attachment = submission?.attachments?.find(
      (item) => item.filename === req.params.filename,
    );
    if (!attachment) {
      return res.status(404).json({ success: false, message: "Submission attachment not found" });
    }
    return downloadSubmissionFile(res, attachment.filename, attachment.originalName);
  } catch (error) {
    return sendError(res, error, "Unable to download submission attachment");
  }
};

exports.getAssignmentSubmissions = async (req, res) => {
  try {
    const assignment = await teacherAssignment(req, req.params.id);
    const enrollments = await StudentEnrollment.find({
      ...assignmentScope(req),
      classId: assignment.classId,
      status: { $in: ["enrolled", "repeated", "promoted"] },
    })
      .populate({
        path: "studentId",
        select: "userId admissionNo status",
        populate: { path: "userId", select: "name status" },
      })
      .sort({ rollNumber: 1 })
      .lean();
    const studentIds = enrollments.map((item) => item.studentId?._id).filter(Boolean);
    const submissions = await AssignmentSubmission.find({
      ...assignmentScope(req),
      assignmentId: assignment._id,
      studentId: { $in: studentIds },
    }).lean();
    const byStudentId = new Map(submissions.map((item) => [String(item.studentId), item]));
    const data = enrollments
      .filter((enrollment) => enrollment.studentId?.status !== "inactive")
      .map((enrollment) => {
        const student = enrollment.studentId;
        const submission = byStudentId.get(String(student._id)) || null;
        return {
          studentId: student._id,
          name: student.userId?.name || "Student",
          admissionNo: student.admissionNo || "",
          rollNumber: enrollment.rollNumber,
          status: submission?.status || "pending",
          submittedAt: submission?.submittedAt || null,
          text: submission?.text || "",
          attachments: submission?.attachments || [],
          marks: submission?.marks,
          teacherComment: submission?.teacherComment || "",
          submissionId: submission?._id || null,
        };
      });
    return res.json({ success: true, data: { assignment, submissions: data } });
  } catch (error) {
    return sendError(res, error, "Unable to load assignment submissions");
  }
};

exports.getTeacherSubmissionAttachment = async (req, res) => {
  try {
    const assignment = await teacherAssignment(req, req.params.id);
    const student = await enrolledStudent(req, assignment, req.params.studentId);
    const submission = await AssignmentSubmission.findOne({
      ...assignmentScope(req),
      assignmentId: assignment._id,
      studentId: student._id,
    }).lean();
    const attachment = submission?.attachments?.find(
      (item) => item.filename === req.params.filename,
    );
    if (!attachment) {
      return res.status(404).json({ success: false, message: "Submission attachment not found" });
    }
    return downloadSubmissionFile(res, attachment.filename, attachment.originalName);
  } catch (error) {
    return sendError(res, error, "Unable to download submission attachment");
  }
};

exports.reviewAssignmentSubmission = async (req, res) => {
  try {
    const assignment = await teacherAssignment(req, req.params.id);
    const student = await enrolledStudent(req, assignment, req.params.studentId);
    const marks = req.body.marks === "" || req.body.marks == null
      ? undefined
      : Number(req.body.marks);
    const teacherComment = String(req.body.teacherComment || "").trim();
    if (marks !== undefined &&
        (!Number.isFinite(marks) || marks < 0 ||
          (assignment.maxMarks != null && marks > assignment.maxMarks))) {
      return res.status(400).json({ success: false, message: "Enter valid marks within the assignment maximum" });
    }
    if (teacherComment.length > 4000) {
      return res.status(400).json({ success: false, message: "Teacher comment must be 4,000 characters or fewer" });
    }
    const submission = await AssignmentSubmission.findOne({
      ...assignmentScope(req),
      assignmentId: assignment._id,
      studentId: student._id,
    });
    if (!submission) {
      return res.status(409).json({ success: false, message: "This student has not submitted the assignment" });
    }
    submission.status = "reviewed";
    submission.teacherComment = teacherComment;
    submission.marks = marks;
    submission.reviewedAt = new Date();
    await submission.save();
    await createUserNotifications({
      recipientIds: [student.userId?._id || student.userId],
      category: "assignment",
      title: "Classwork reviewed",
      message: `${assignment.title} has been reviewed${marks === undefined ? "" : ` (${marks}${assignment.maxMarks == null ? "" : `/${assignment.maxMarks}`})`}.`,
      link: "/portal/assignments",
      organizationId: req.user.organizationId,
      branchId: req.user.branchId,
      io: req.app.get("io"),
    });
    return res.json({ success: true, data: submission });
  } catch (error) {
    return sendError(res, error, "Unable to review submission");
  }
};

exports.closeAssignment = async (req, res) => {
  try {
    const assignment = await teacherAssignment(req, req.params.id);
    assignment.status = "closed";
    assignment.closedAt = new Date();
    await assignment.save();
    return res.json({ success: true, data: assignment });
  } catch (error) {
    return sendError(res, error, "Unable to close assignment");
  }
};
