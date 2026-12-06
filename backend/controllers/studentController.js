const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const Student = require("../models/Student");
const User = require("../models/User");
const Class = require("../models/Class");
const StudentEnrollment = require("../models/StudentEnrollment");
const ParentStudentLink = require("../models/ParentStudentLink");
const {
  removeUploadedFiles,
  uploadDirectory,
} = require("../middleware/studentUpload");
const { sendEmail } = require("../utils/sendEmail");
const { userWelcomeTemplate } = require("../utils/emailTemplates");
const { getSystemRoleId } = require("../utils/systemRole");
const { validateEmail, validateName, validatePhone } = require("../utils/contactValidation");
const { withTenantContext } = require("../plugins/tenantScope");
const { getTeacherScope } = require("../services/teacherScope");

const credentialEmailFailureReason = (error) => {
  if (String(error.message || "").startsWith("SMTP configuration is incomplete")) {
    return "Email was not sent because server SMTP settings are incomplete.";
  }
  if (error.message === "Email recipient is missing") {
    return "Email was not sent because the account has no recipient email address.";
  }
  if (error.code === "EAUTH") return "Email was not sent because SMTP authentication failed.";
  if (error.code === "EENVELOPE") return "Email was not sent because the recipient address was rejected.";
  if (error.code) return `Email delivery failed (${error.code}).`;
  return "Email delivery failed. Check the server SMTP logs.";
};

const logCredentialEmailError = (context, error) => {
  console.error(context, {
    code: error.code,
    command: error.command,
    responseCode: error.responseCode,
    message: error.message,
  });
};

const saveStudentEnrollment = async (
  student,
  academicYear,
  schoolId,
  { createIfMissing = true } = {},
) => {
  if (!academicYear) return;
  await StudentEnrollment.findOneAndUpdate(
    { studentId: student._id, academicYearId: academicYear._id },
    {
      $set: {
        classId: student.classId,
        rollNumber: student.rollNumber,
        status: student.status === "inactive" ? "left" : "enrolled",
        schoolId: schoolId || null,
      },
      $setOnInsert: {
        studentId: student._id,
        academicYearId: academicYear._id,
        ...(createIfMissing ? { origin: "admission" } : {}),
      },
    },
    { upsert: createIfMissing, new: true, runValidators: true },
  );
};
exports.saveStudentEnrollment = saveStudentEnrollment;

const fileDetails = (file) => ({
  originalName: path.basename(file.originalname.replace(/\\/g, "/")).slice(0, 255),
  filename: file.filename,
  mimeType: file.mimetype,
  size: file.size,
});

const removeStoredFile = (filename) => {
  if (!filename || path.basename(filename) !== filename) return;

  fs.unlink(path.join(uploadDirectory, filename), (error) => {
    if (error && error.code !== "ENOENT") {
      console.error("Unable to remove student upload:", error);
    }
  });
};

const removeFilesFromRequest = (req) => removeUploadedFiles(req.files);
const emailPattern = /^\S+@\S+\.\S+$/;
const importRowValue = (value) =>
  typeof value === "string" ? value.trim() : value;

const resolveImportClass = async (data) => {
  if (data.classId) return Class.findById(data.classId);
  if (!data.className || !data.section) return null;
  return Class.findOne({
    className: new RegExp(
      `^${String(data.className).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
      "i",
    ),
    section: new RegExp(
      `^${String(data.section).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
      "i",
    ),
  });
};

const validateStudentImportRow = (data) => {
  const required = [
    ["admissionNo", "Admission number"],
    ["name", "Student name"],
    ["email", "Student email"],
    ["rollNumber", "Roll number"],
    ["gender", "Gender"],
    ["dateOfBirth", "Date of birth"],
    ["fatherName", "Father name"],
    ["motherName", "Mother name"],
    ["contactNumber", "Parent mobile number"],
    ["emergencyContactName", "Emergency contact name"],
    ["emergencyContactNumber", "Emergency contact number"],
    ["emergencyContactRelation", "Emergency contact relation"],
  ];
  const missing = required.find(([field]) => !data[field]);
  if (missing) return `${missing[1]} is required`;
  const fieldError = [
    validateName(data.name, "Student name"),
    validateName(data.fatherName, "Father name"),
    validateName(data.motherName, "Mother name"),
    validateName(data.emergencyContactName, "Emergency contact name"),
    validateEmail(data.email, "Student email"),
    validateEmail(data.parentEmail || "", "Parent email", true),
    validatePhone(data.contactNumber, "Parent mobile number"),
    validatePhone(data.emergencyContactNumber, "Emergency contact number"),
    validatePhone(data.fatherContactNumber || "", "Father mobile number", true),
    validatePhone(data.motherContactNumber || "", "Mother mobile number", true),
    validatePhone(data.guardianContactNumber || "", "Guardian mobile number", true),
  ].find(Boolean);
  if (fieldError) return fieldError;
  if (!["male", "female", "other"].includes(data.gender)) {
    return "Gender must be male, female, or other";
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.dateOfBirth)) {
    return "Date of birth must use YYYY-MM-DD";
  }
  const dateOfBirth = new Date(`${data.dateOfBirth}T00:00:00.000Z`);
  if (
    Number.isNaN(dateOfBirth.getTime()) ||
    dateOfBirth.toISOString().slice(0, 10) !== data.dateOfBirth ||
    dateOfBirth >= new Date()
  ) {
    return "Date of birth must be a valid date in the past";
  }
  if (data.status && !["active", "inactive"].includes(data.status)) {
    return "Status must be active or inactive";
  }
  if (data.bloodGroup && !["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].includes(data.bloodGroup)) {
    return "Blood group is invalid";
  }
  const addressFields = ["line1", "country", "state", "district", "city", "pincode"];
  const address = data.address || {};
  const missingAddress = addressFields.find((field) => !address[field]);
  if (missingAddress) return `Address ${missingAddress} is required`;
  return null;
};

const validateStudentReferences = async (data, currentStudentId) => {
  const classExists = await Class.exists({ _id: data.classId });
  if (!classExists) return "Selected class and section do not exist";

  const admissionQuery = { admissionNo: data.admissionNo };
  const rollQuery = { rollNumber: data.rollNumber, classId: data.classId };
  if (currentStudentId) {
    admissionQuery._id = { $ne: currentStudentId };
    rollQuery._id = { $ne: currentStudentId };
  }

  const [existingAdmission, existingRoll] = await Promise.all([
    Student.exists(admissionQuery),
    Student.exists(rollQuery),
  ]);

  if (existingAdmission) return "Admission number already exists";
  if (existingRoll) return "Roll number already exists in this class";
  return null;
};

const assignStudentFields = (student, data) => {
  const fields = [
    "admissionNo",
    "rollNumber",
    "classId",
    "gender",
    "dateOfBirth",
    "bloodGroup",
    "category",
    "religion",
    "nationality",
    "aadhaarNumber",
    "apaarId",
    "pen",
    "srnNumber",
    "familyId",
    "fatherName",
    "motherName",
    "parentName",
    "parentEmail",
    "contactNumber",
    "fatherContactNumber",
    "motherContactNumber",
    "guardianName",
    "guardianRelation",
    "guardianContactNumber",
    "emergencyContactName",
    "emergencyContactNumber",
    "emergencyContactRelation",
    "status",
  ];

  fields.forEach((field) => {
    if (data[field] !== undefined) student[field] = data[field];
  });
  if (data.address !== undefined) student.address = data.address;
};

const populateStudent = (query) =>
  query
    .populate("classId", "className section")
    .populate("userId", "name email");

exports.createStudent = async (req, res) => {
  let user;
  let student;
  try {
    const data = req.body;
    const referenceError = await validateStudentReferences(data);
    if (referenceError) {
      removeFilesFromRequest(req);
      return res.status(400).json({ success: false, message: referenceError });
    }

    const existingUser = await User.exists({ email: data.email.toLowerCase() });
    if (existingUser) {
      removeFilesFromRequest(req);
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists",
      });
    }

    const loginEnabled = data.createLogin !== false;
    const password = crypto.randomBytes(9).toString("base64url");
    const roleId = await getSystemRoleId("student");
    user = await User.create({
      name: data.name,
      email: data.email,
      password,
      role: "student",
      roleId,
      loginEnabled,
      classId: data.classId,
      organizationId: req.user.organizationId,
      branchId: req.user.branchId || req.user.schoolId || null,
      branchIds: [req.user.branchId || req.user.schoolId].filter(Boolean),
      defaultBranchId: req.user.branchId || req.user.schoolId || null,
      schoolId: req.user.branchId || req.user.schoolId || null,
      mustChangePassword: true,
    });

    student = new Student({ userId: user._id });
    assignStudentFields(student, data);
    if (!student.parentName) student.parentName = data.fatherName;

    const uploadedPhoto = req.files?.photo?.[0];
    if (uploadedPhoto) student.photo = fileDetails(uploadedPhoto);
    student.documents = (req.files?.documents || []).map(fileDetails);
    await student.save();
    await saveStudentEnrollment(
      student,
      req.academicYear,
      req.user.branchId || req.user.schoolId,
    );

    let emailSent = false;
    if (loginEnabled) {
      emailSent = true;
      try {
        await sendEmail({
          to: data.parentEmail || data.email,
          subject: "Your Child's School Account",
          html: userWelcomeTemplate({
            name: data.name,
            email: data.email,
            password,
            role: "Student",
            loginUrl: `${process.env.FRONTEND_URL}/`,
          }),
        });
      } catch (error) {
        emailSent = false;
        console.error("Unable to send student account email:", error.message);
      }
    }

    const populated = await populateStudent(
      Student.findById(student._id).select("+aadhaarNumber"),
    );
    return res.status(201).json({
      success: true,
      message: emailSent
        ? "Student created and account details sent"
        : "Student created, but the account email could not be sent",
      emailSent,
      loginEnabled,
      data: populated,
    });
  } catch (error) {
    removeFilesFromRequest(req);
    if (student?._id) {
      await Student.findByIdAndDelete(student._id);
    }
    if (user) {
      await User.findByIdAndDelete(user._id);
    }
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern || {})[0];
      const message = {
        email: "An account with this email already exists",
        admissionNo: "Admission number already exists",
        rollNumber: "A student with this roll number already exists in the class",
      }[field] || "A student with this roll number already exists in the class";
      return res.status(409).json({ success: false, message });
    }
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getStudents = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );
    const filter = {};
    const search = String(req.query.search || "").trim();
    const sortFields = [
      "createdAt",
      "admissionNo",
      "rollNumber",
      "gender",
      "status",
    ];
    const sortField = sortFields.includes(req.query.sortField)
      ? req.query.sortField
      : "createdAt";
    const sortOrder = req.query.sortOrder === "asc" ? 1 : -1;

    if (req.query.classId) filter.classId = req.query.classId;
    if (req.query.gender) filter.gender = req.query.gender;
    if (req.query.status) filter.status = req.query.status;
    const teacherScope = req.user.role === "teacher"
      ? await getTeacherScope(req.user, req.academicYear?._id)
      : null;
    const teacherClassIds = teacherScope
      ? [...new Set([
          ...teacherScope.classTeacherOf.map((schoolClass) => String(schoolClass._id)),
          ...teacherScope.teachingMap.map((mapping) => String(mapping.classId?._id || mapping.classId)),
        ])]
      : [];
    if (teacherScope && req.query.classId && !teacherClassIds.includes(String(req.query.classId))) {
      return res.status(403).json({ success: false, message: "You do not have access to this class" });
    }

    if (search) {
      const safeSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const matchingUsers = await User.find({
        role: "student",
        $or: [
          { name: { $regex: safeSearch, $options: "i" } },
          { email: { $regex: safeSearch, $options: "i" } },
        ],
      }).distinct("_id");
      filter.$or = [
        { userId: { $in: matchingUsers } },
        { admissionNo: { $regex: safeSearch, $options: "i" } },
        { rollNumber: { $regex: safeSearch, $options: "i" } },
      ];
    }

    const enrollmentFilter = {
      academicYearId: req.academicYear?._id,
      ...(teacherScope && { classId: { $in: teacherClassIds } }),
      ...(filter.classId && { classId: filter.classId }),
    };
    const enrollments = req.academicYear
      ? await StudentEnrollment.find(enrollmentFilter)
        .populate("classId", "className section")
        .lean()
      : [];
    const enrollmentByStudent = new Map(
      enrollments.map((enrollment) => [String(enrollment.studentId), enrollment]),
    );
    if (req.academicYear) {
      filter._id = { $in: enrollments.map((enrollment) => enrollment.studentId) };
      delete filter.classId;
    }
    if (teacherScope) {
      filter._id = {
        $in: teacherScope.allowedStudentIds.filter((id) =>
          enrollments.some((enrollment) => String(enrollment.studentId) === String(id))),
      };
    }

    const [total, data, activeCount] = await Promise.all([
      Student.countDocuments(filter),
      populateStudent(
        Student.find(filter)
          .select("-aadhaarNumber -photo.filename -documents.filename")
          .sort({ [sortField]: sortOrder, _id: 1 })
          .skip((page - 1) * limit)
          .limit(limit),
      ),
      Student.countDocuments({
        ...filter,
        $and: [
          ...(filter.$and || []),
          {
            $or: [
              { status: "active" },
              { status: { $exists: false } },
            ],
          },
        ],
      }),
    ]);

    return res.json({
      success: true,
      data: data.map((student) => ({
        ...student.toObject(),
        classId: enrollmentByStudent.get(String(student._id))?.classId || student.classId,
        enrollment: enrollmentByStudent.get(String(student._id)) || null,
      })),
      total,
      activeCount,
      page,
      totalPages: Math.ceil(total / limit),
      ...(teacherScope && {
        teacherScope: {
          defaultClassId: teacherScope.classTeacherOf.length === 1
            ? teacherScope.classTeacherOf[0]._id
            : null,
          classes: [...new Map([
            ...teacherScope.classTeacherOf,
            ...teacherScope.teachingMap.map((mapping) => mapping.classId).filter(Boolean),
          ].map((schoolClass) => [String(schoolClass._id), schoolClass])).values()],
        },
      }),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.importStudents = async (req, res) => {
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 500) {
    return res.status(400).json({
      success: false,
      message: "Provide between 1 and 500 student rows",
    });
  }

  const result = { created: 0, updated: 0, failed: 0, emailWarnings: 0, errors: [] };
  const credentialEmails = [];
  const studentRoleId = await getSystemRoleId("student");

  for (const [index, rawRow] of rows.entries()) {
    const rowNumber =
      Number.isInteger(rawRow?.__rowNumber) && rawRow.__rowNumber >= 2
        ? rawRow.__rowNumber
        : index + 2;
    try {
      if (!rawRow || typeof rawRow !== "object" || Array.isArray(rawRow)) {
        throw new Error("Row must contain student fields");
      }

      const data = Object.fromEntries(
        Object.entries(rawRow)
          .filter(
            ([key, value]) =>
              key !== "__rowNumber" &&
              value !== null &&
              value !== undefined &&
              value !== "",
          )
          .map(([key, value]) => [key, importRowValue(value)]),
      );
      data.email = String(data.email || "").toLowerCase();
      if (data.parentEmail) data.parentEmail = String(data.parentEmail).toLowerCase();
      const address = data.address || {};
      const classRecord = await resolveImportClass(data);
      if (!classRecord) {
        throw new Error("Class and section were not found");
      }
      data.classId = classRecord._id;

      const validationError = validateStudentImportRow({ ...data, address });
      if (validationError) throw new Error(validationError);

      const emailUser = await User.findOne({ email: data.email });
      let student = await Student.findOne({ admissionNo: data.admissionNo });
      if (!student && emailUser?.role === "student") {
        student = await Student.findOne({ userId: emailUser._id });
      }
      if (emailUser && (!student || String(student.userId) !== String(emailUser._id))) {
        throw new Error("Student email is already used by another account");
      }

      const referenceError = await validateStudentReferences(
        { ...data, address },
        student?._id,
      );
      if (referenceError) throw new Error(referenceError);

      if (student) {
        const user = emailUser || (await User.findById(student.userId));
        if (!user || user.role !== "student") {
          throw new Error("Student account was not found");
        }
        user.name = data.name;
        user.email = data.email;
        user.classId = data.classId;
        assignStudentFields(student, { ...data, address });
        if (!student.parentName) student.parentName = data.fatherName;
        await student.save();
        await saveStudentEnrollment(
          student,
          req.academicYear,
          req.user.branchId || req.user.schoolId,
          { createIfMissing: false },
        );
        await user.save();
        result.updated += 1;
      } else {
        if (emailUser) throw new Error("Student email is already in use");
        const password = crypto.randomBytes(9).toString("base64url");
        const user = await User.create({
          name: data.name,
          email: data.email,
          password,
          role: "student",
          roleId: studentRoleId,
          classId: data.classId,
          organizationId: req.user.organizationId,
          branchId: req.user.branchId || req.user.schoolId || null,
          branchIds: [req.user.branchId || req.user.schoolId].filter(Boolean),
          defaultBranchId: req.user.branchId || req.user.schoolId || null,
          schoolId: req.user.branchId || req.user.schoolId || null,
          mustChangePassword: true,
        });
        try {
          const createdStudent = new Student({ userId: user._id });
          assignStudentFields(createdStudent, { ...data, address });
          if (!createdStudent.parentName) createdStudent.parentName = data.fatherName;
          await createdStudent.save();
          await saveStudentEnrollment(
            createdStudent,
            req.academicYear,
            req.user.branchId || req.user.schoolId,
          );
        } catch (error) {
          await User.findByIdAndDelete(user._id);
          throw error;
        }
        credentialEmails.push({
          rowNumber,
          to: data.parentEmail || data.email,
          name: data.name,
          email: data.email,
          password,
        });
        result.created += 1;
      }
    } catch (error) {
      result.failed += 1;
      result.errors.push({ row: rowNumber, message: error.message });
    }
  }

  const emailWarnings = [];
  for (let offset = 0; offset < credentialEmails.length; offset += 10) {
    const emailResults = await Promise.all(
      credentialEmails.slice(offset, offset + 10).map(async (details) => {
        try {
          await sendEmail({
            to: details.to,
            subject: "Your Child's School Account",
            html: userWelcomeTemplate({
              name: details.name,
              email: details.email,
              password: details.password,
              role: "Student",
              loginUrl: `${process.env.FRONTEND_URL}/`,
            }),
          });
          return null;
        } catch (error) {
          console.error("Unable to send imported student account email:", error.message);
          return { row: details.rowNumber, message: "Student was imported but account email could not be sent" };
        }
      }),
    );
    emailWarnings.push(...emailResults.filter(Boolean));
  }
  result.emailWarnings = emailWarnings.length;
  return res.json({
    success: true,
    data: result,
    emailWarnings,
  });
};

exports.createPortalAccounts = async (req, res) => {
  const schoolId = req.user.branchId || req.user.schoolId || null;
  const enrollmentScope = {
    classId: req.body.classId,
    academicYearId: req.academicYear._id,
    schoolId,
    ...(req.body.studentIds?.length
      ? { studentId: { $in: req.body.studentIds } }
      : {}),
  };
  const enrollments = await StudentEnrollment.find(enrollmentScope)
    .select("studentId status")
    .lean();
  const enrollmentByStudent = new Map(
    enrollments.map((enrollment) => [String(enrollment.studentId), enrollment]),
  );
  const studentIds = [...new Set((req.body.studentIds || []).map(String))];
  const candidateIds = studentIds.length
    ? studentIds
    : enrollments.map((enrollment) => String(enrollment.studentId));
  const students = await Student.find({ _id: { $in: candidateIds } })
    .populate("userId", "name email role");
  const studentsById = new Map(students.map((student) => [String(student._id), student]));
  const studentRoleId = await getSystemRoleId("student");
  const parentRoleId = await getSystemRoleId("parent");
  const result = {
    created: 0,
    alreadyExisted: 0,
    skipped: [],
    failed: [],
    results: [],
    emailWarnings: [],
    credentials: [],
  };
  const welcomeEmails = [];

  for (const studentId of candidateIds) {
    const student = studentsById.get(String(studentId));
    const studentName = student?.userId?.name || student?.parentName || "Unknown student";
    const studentResult = {
      studentId: String(studentId),
      student: studentName,
      status: "",
      reason: "",
    };
    const skipStudent = (reason) => {
      studentResult.status = "Skipped";
      studentResult.reason = reason;
      result.skipped.push({ student: studentName, studentId: String(studentId), reason });
      result.results.push(studentResult);
    };
    const failStudent = (reason) => {
      studentResult.status = "Failed";
      studentResult.reason = reason;
      result.failed.push({ student: studentName, studentId: String(studentId), reason });
      result.results.push(studentResult);
    };

    if (!student) {
      failStudent("Student record not found");
      continue;
    }
    if (student.status !== "active") {
      skipStudent("Student is inactive");
      continue;
    }
    const enrollment = enrollmentByStudent.get(String(student._id));
    if (!enrollment || !["enrolled", "repeated", "promoted"].includes(enrollment.status)) {
      skipStudent("Student is not enrolled in this class for the selected academic year");
      continue;
    }
    const parentEmail = String(student.parentEmail || "").trim().toLowerCase();
    if (!parentEmail) {
      skipStudent("Parent email missing");
      continue;
    }
    if (!emailPattern.test(parentEmail)) {
      skipStudent("Parent email is invalid");
      continue;
    }
    if (!student.userId || student.userId.role !== "student") {
      skipStudent("Student login account is unavailable");
      continue;
    }

    let newlyCreatedParent = null;
    let existingParentAccount = false;
    try {
      let parent = await withTenantContext({
        organizationId: req.user.organizationId,
        branchId: null,
        organizationWide: true,
      }, () => User.findOne({ email: parentEmail }));
      let password;
      if (parent && parent.role !== "parent") {
        failStudent("Parent email is already used by a non-parent account");
        continue;
      }
      if (parent?.organizationId && String(parent.organizationId) !== String(req.user.organizationId)) {
        failStudent("Parent account belongs to a different organization");
        continue;
      }
      if (parent?.status === "inactive") {
        failStudent("Parent account is inactive");
        continue;
      }
      if (!parent) {
        password = crypto.randomBytes(18).toString("base64url");
        parent = await User.create({
          name: student.parentName || student.fatherName || student.motherName || student.guardianName || parentEmail.split("@")[0],
          email: parentEmail,
          password,
          role: "parent",
          roleId: parentRoleId,
          organizationId: req.user.organizationId,
          branchId: req.user.branchId || schoolId || null,
          branchIds: [req.user.branchId || schoolId].filter(Boolean),
          defaultBranchId: req.user.branchId || schoolId || null,
          schoolId,
          mustChangePassword: true,
        });
        newlyCreatedParent = parent;
        result.created += 1;
      } else {
        existingParentAccount = true;
        result.alreadyExisted += 1;
        let changed = false;
        if (!parent.roleId) {
          parent.roleId = parentRoleId;
          changed = true;
        }
        if (!parent.schoolId && schoolId) {
          parent.schoolId = schoolId;
          changed = true;
        }
        const branchId = req.user.branchId || schoolId;
        if (branchId && !(parent.branchIds || []).some((id) => String(id) === String(branchId))) {
          parent.branchIds = [...(parent.branchIds || []), branchId];
          changed = true;
        }
        if (!parent.defaultBranchId && branchId) {
          parent.defaultBranchId = branchId;
          changed = true;
        }
        if (!parent.organizationId) {
          parent.organizationId = req.user.organizationId;
          changed = true;
        }
        if (changed) {
          await withTenantContext({
            organizationId: req.user.organizationId,
            branchId: parent.branchId || parent.schoolId || branchId || null,
          }, () => parent.save());
        }
      }

      const alreadyLinked = await ParentStudentLink.exists({
        schoolId,
        parentUserId: parent._id,
        studentId: student._id,
      });
      await ParentStudentLink.deleteMany({
        schoolId,
        studentId: student._id,
        parentUserId: { $ne: parent._id },
      });
      await ParentStudentLink.findOneAndUpdate(
        { schoolId, parentUserId: parent._id, studentId: student._id },
        {
          $setOnInsert: {
            schoolId,
            parentUserId: parent._id,
            studentId: student._id,
            relation: student.guardianRelation || "Parent",
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
      if (password) {
        result.credentials.push({
          student: studentName,
          loginId: parent.email,
          temporaryPassword: password,
          accountType: "Parent",
        });
        welcomeEmails.push({
          student: studentName,
          name: parent.name,
          email: parent.email,
          password,
        });
      }
      studentResult.status = password ? "Created" : "Already existed";
      studentResult.reason = alreadyLinked
        ? "Parent account already exists and is already linked"
        : password
          ? "Parent portal account created and linked"
          : "Parent account already exists; student linked";
      result.results.push(studentResult);
    } catch (error) {
      if (newlyCreatedParent) {
        await User.findByIdAndDelete(newlyCreatedParent._id);
        result.created -= 1;
      }
      if (existingParentAccount) result.alreadyExisted -= 1;
      failStudent(error.message || "Unable to create or link the parent account");
    }
  }

  for (const account of welcomeEmails) {
    try {
      await sendEmail({
        to: account.email,
        subject: "Your School Parent Portal Account",
        html: userWelcomeTemplate({
          name: account.name,
          email: account.email,
          password: account.password,
          role: "Parent",
          loginUrl: `${process.env.FRONTEND_URL || ""}/`,
        }),
      });
    } catch (error) {
      logCredentialEmailError("Unable to send parent portal credentials:", error);
      result.emailWarnings.push({
        student: account.student,
        reason: credentialEmailFailureReason(error),
      });
    }
  }

  return res.json({
    success: true,
    data: result,
  });
};

exports.resetPortalPassword = async (req, res) => {
  const schoolId = req.user.branchId || req.user.schoolId || null;
  const enrollment = await StudentEnrollment.exists({
    studentId: req.params.id,
    academicYearId: req.academicYear._id,
    schoolId,
    status: { $in: ["enrolled", "repeated", "promoted"] },
  });
  if (!enrollment) {
    return res.status(404).json({ success: false, message: "Student not found for the selected academic year" });
  }
  const student = await Student.findOne({ _id: req.params.id, status: "active" })
    .populate("userId", "name");
  if (!student) {
    return res.status(404).json({ success: false, message: "Active student not found" });
  }

  let users;
  if (req.body.accountType === "student") {
    const user = await User.findOne({
      _id: student.userId?._id || student.userId,
      role: "student",
      status: "active",
    });
    users = user ? [user] : [];
  } else {
    const parentIds = await ParentStudentLink.find({
      schoolId,
      studentId: student._id,
    }).distinct("parentUserId");
    users = await User.find({
      _id: { $in: parentIds },
      role: "parent",
      status: "active",
    });
  }
  if (!users.length) {
    return res.status(404).json({
      success: false,
      message: `No active ${req.body.accountType} portal account is linked to this student`,
    });
  }

  const emailWarnings = [];
  const credentials = [];
  for (const user of users) {
    const password = crypto.randomBytes(18).toString("base64url");
    user.password = password;
    user.mustChangePassword = true;
    await user.save();
    credentials.push({
      student: student.userId?.name || student.parentName || "Student",
      loginId: user.email,
      temporaryPassword: password,
      accountType: req.body.accountType === "student" ? "Student" : "Parent",
    });
    try {
      if (!user.email) throw new Error("Email recipient is missing");
      await sendEmail({
        to: user.email,
        subject: "Your School Portal Password Was Reset",
        html: userWelcomeTemplate({
          name: user.name,
          email: user.email,
          password,
          role: req.body.accountType === "student" ? "Student" : "Parent",
          loginUrl: `${process.env.FRONTEND_URL || ""}/`,
        }),
      });
    } catch (error) {
      logCredentialEmailError("Unable to send reset portal credentials:", error);
      emailWarnings.push({
        student: student.userId?.name || student.parentName || "Student",
        loginId: user.email || "Unavailable",
        reason: credentialEmailFailureReason(error),
      });
    }
  }
  return res.json({
    success: true,
    message: emailWarnings.length
      ? "Portal password reset. Review email delivery details and save the temporary credentials now."
      : "Portal password reset and credentials sent. Save the temporary credentials now.",
    data: { accountsReset: users.length, emailWarnings, credentials },
  });
};

exports.getStudent = async (req, res) => {
  try {
    const student = await populateStudent(
      Student.findById(req.params.id).select("+aadhaarNumber"),
    );
    if (!student) {
      return res.status(404).json({ success: false, message: "Student not found" });
    }
    if (req.user.role === "teacher") {
      const scope = await getTeacherScope(req.user, req.academicYear?._id);
      if (!scope.allowedStudentIds.some((id) => String(id) === String(student._id))) {
        return res.status(403).json({ success: false, message: "You do not have access to this student" });
      }
    }

    const enrollment = req.academicYear
      ? await StudentEnrollment.findOne({
          studentId: student._id,
          academicYearId: req.academicYear._id,
        }).populate("classId", "className section")
      : null;
    return res.json({
      success: true,
      data: enrollment
        ? { ...student.toObject(), classId: enrollment.classId, rollNumber: enrollment.rollNumber, enrollment }
        : student,
    });
  } catch (error) {
    return res.status(400).json({ success: false, message: "Invalid student ID" });
  }
};

exports.updateStudent = async (req, res) => {
  try {
    const student = await Student.findById(req.params.id).select(
      "+aadhaarNumber",
    );
    if (!student) {
      removeFilesFromRequest(req);
      return res.status(404).json({ success: false, message: "Student not found" });
    }

    const referenceError = await validateStudentReferences(
      req.body,
      student._id,
    );
    if (referenceError) {
      removeFilesFromRequest(req);
      return res.status(400).json({ success: false, message: referenceError });
    }

    const user = await User.findById(student.userId);
    if (!user) {
      removeFilesFromRequest(req);
      return res.status(404).json({
        success: false,
        message: "Student account was not found",
      });
    }

    const email = req.body.email.toLowerCase();
    const duplicateEmail = await User.exists({
      email,
      _id: { $ne: user._id },
    });
    if (duplicateEmail) {
      removeFilesFromRequest(req);
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists",
      });
    }

    const previousPhoto = student.photo?.filename;
    const previousParentEmail = student.parentEmail;
    user.name = req.body.name;
    user.email = email;
    user.classId = req.body.classId;
    assignStudentFields(student, req.body);
    if (!student.parentName) student.parentName = req.body.fatherName;

    const uploadedPhoto = req.files?.photo?.[0];
    if (uploadedPhoto) student.photo = fileDetails(uploadedPhoto);
    student.documents.push(
      ...(req.files?.documents || []).map(fileDetails),
    );

    await user.save();
    await student.save();
    await saveStudentEnrollment(
      student,
      req.academicYear,
      req.user.branchId || req.user.schoolId,
      { createIfMissing: false },
    );
    if (previousParentEmail && previousParentEmail !== student.parentEmail) {
      await ParentStudentLink.deleteMany({
        studentId: student._id,
        schoolId: req.user.branchId || req.user.schoolId || null,
      });
    }
    if (uploadedPhoto) removeStoredFile(previousPhoto);

    const populated = await populateStudent(
      Student.findById(student._id).select("+aadhaarNumber"),
    );
    return res.json({ success: true, data: populated });
  } catch (error) {
    removeFilesFromRequest(req);
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern || {})[0];
      return res.status(409).json({
        success: false,
        message:
          field === "email"
            ? "An account with this email already exists"
            : "Admission or roll number already exists",
      });
    }
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.updateStudentStatus = async (req, res) => {
  try {
    const student = await Student.findByIdAndUpdate(
      req.params.id,
      { status: req.body.status },
      { new: true, runValidators: true },
    )
      .populate("classId", "className section")
      .populate("userId", "name email");

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found",
      });
    }

    return res.json({ success: true, data: student });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message });
  }
};

exports.deleteStudent = async (req, res) => {
  try {
    const student = await Student.findById(req.params.id);
    if (!student) {
      return res.status(404).json({ success: false, message: "Student not found" });
    }

    await Promise.all([
      Student.deleteOne({ _id: student._id }),
      User.deleteOne({ _id: student.userId, role: "student" }),
      ParentStudentLink.deleteMany({ studentId: student._id }),
    ]);
    removeStoredFile(student.photo?.filename);
    student.documents.forEach((document) =>
      removeStoredFile(document.filename),
    );

    return res.json({ success: true, message: "Student deleted" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.downloadStudentFile = async (req, res) => {
  try {
    const student = await Student.findById(req.params.id).select(
      "userId parentEmail photo documents",
    );
    if (!student) {
      return res.status(404).json({ success: false, message: "Student not found" });
    }

    const isAdmin = req.user.role === "admin";
    const isTeacher = req.user.role === "teacher" && (await getTeacherScope(
      req.user,
      req.academicYear?._id,
    )).allowedStudentIds.some((id) => String(id) === String(student._id));
    const isStudent =
      req.user.role === "student" && student.userId.toString() === req.user.id;
    const isParent =
      req.user.role === "parent" &&
      student.parentEmail &&
      (await User.exists({
        _id: req.user.id,
        email: student.parentEmail,
      }));
    if (!isAdmin && !isTeacher && !isStudent && !isParent) {
      return res.status(403).json({ success: false, message: "Forbidden" });
    }

    const file =
      req.params.fileId === "photo"
        ? student.photo
        : student.documents.id(req.params.fileId);
    if (!file?.filename || path.basename(file.filename) !== file.filename) {
      return res.status(404).json({ success: false, message: "File not found" });
    }

    const fullPath = path.join(uploadDirectory, file.filename);
    return res.download(fullPath, file.originalName, (error) => {
      if (error && !res.headersSent) {
        res.status(error.code === "ENOENT" ? 404 : 500).json({
          success: false,
          message:
            error.code === "ENOENT" ? "File not found" : "Unable to download file",
        });
      }
    });
  } catch (error) {
    return res.status(400).json({ success: false, message: "Invalid student file" });
  }
};
