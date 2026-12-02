const mongoose = require("mongoose");
const AcademicYear = require("../models/AcademicYear");

const yearScope = (user) =>
  user.roleName === "Super Admin"
    ? {}
    : { schoolId: user.schoolId || null };

exports.getAcademicYear = async (req) => {
  const requestedId =
    req.get?.("x-academic-year-id") ||
    req.query?.academicYearId ||
    req.body?.academicYearId;
  const scope = yearScope(req.user);

  if (requestedId) {
    if (!mongoose.Types.ObjectId.isValid(requestedId)) {
      const error = new Error("Invalid academic year");
      error.status = 400;
      throw error;
    }
    const year = await AcademicYear.findOne({ _id: requestedId, ...scope });
    if (!year) {
      const error = new Error("Academic year not found");
      error.status = 404;
      throw error;
    }
    return year;
  }

  return AcademicYear.findOne({ ...scope, isCurrent: true });
};

exports.resolveAcademicYear = async (req, res, next) => {
  try {
    req.academicYear = await exports.getAcademicYear(req);
    if (!req.academicYear) {
      return res.status(409).json({
        success: false,
        message: "No current academic year is configured",
      });
    }
    return next();
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: error.status ? error.message : "Unable to resolve academic year",
    });
  }
};

exports.requireWritableAcademicYear = (req, res, next) => {
  if (req.academicYear?.status === "closed") {
    return res.status(403).json({
      success: false,
      message: "This academic year is closed and read-only",
    });
  }
  return next();
};

exports.yearScope = yearScope;
