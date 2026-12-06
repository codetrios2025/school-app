const mongoose = require("mongoose");
const FeeConcession = require("../models/FeeConcession");
const StudentEnrollment = require("../models/StudentEnrollment");

const validateConcession = async (req) => {
  const { studentId, feeHead = "", discountType, value, reason } = req.body;
  if (!mongoose.Types.ObjectId.isValid(studentId)) return "Select a valid student";
  if (!["percent", "fixed"].includes(discountType)) return "Choose a percentage or fixed discount";
  if (!Number.isFinite(Number(value)) || Number(value) <= 0 ||
    (discountType === "percent" && Number(value) > 100)) {
    return discountType === "percent"
      ? "Percentage must be greater than 0 and no more than 100"
      : "Fixed discount must be greater than 0";
  }
  if (typeof feeHead !== "string" || feeHead.trim().length > 100) return "Fee head cannot exceed 100 characters";
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 500) {
    return "Reason is required and must be 500 characters or fewer";
  }
  const enrolled = await StudentEnrollment.exists({
    studentId,
    academicYearId: req.academicYear._id,
    status: { $in: ["enrolled", "repeated"] },
  });
  return enrolled ? "" : "Select a student enrolled in the active academic year";
};

exports.getConcessions = async (req, res) => {
  try {
    const data = await FeeConcession.find({ academicYearId: req.academicYear._id })
      .populate({
        path: "studentId",
        select: "rollNumber userId classId",
        populate: [
          { path: "userId", select: "name" },
          { path: "classId", select: "className section" },
        ],
      })
      .populate("approvedBy", "name")
      .sort({ createdAt: -1 })
      .lean();
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || "Unable to load concessions" });
  }
};

exports.createConcession = async (req, res) => {
  try {
    const validationError = await validateConcession(req);
    if (validationError) return res.status(400).json({ success: false, message: validationError });
    const data = await FeeConcession.create({
      studentId: req.body.studentId,
      academicYearId: req.academicYear._id,
      schoolId: req.user.branchId || req.user.schoolId || null,
      feeHead: req.body.feeHead?.trim() || "",
      discountType: req.body.discountType,
      value: Number(req.body.value),
      reason: req.body.reason.trim(),
      approvedBy: req.user.id,
      isActive: true,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || "Unable to create concession" });
  }
};

exports.updateConcession = async (req, res) => {
  try {
    const validationError = await validateConcession(req);
    if (validationError) return res.status(400).json({ success: false, message: validationError });
    const data = await FeeConcession.findOne({
      _id: req.params.id,
      academicYearId: req.academicYear._id,
    });
    if (!data) return res.status(404).json({ success: false, message: "Concession not found" });
    Object.assign(data, {
      studentId: req.body.studentId,
      feeHead: req.body.feeHead?.trim() || "",
      discountType: req.body.discountType,
      value: Number(req.body.value),
      reason: req.body.reason.trim(),
      approvedBy: req.user.id,
      isActive: req.body.isActive !== false,
    });
    await data.save();
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || "Unable to update concession" });
  }
};

exports.deleteConcession = async (req, res) => {
  try {
    const data = await FeeConcession.findOneAndDelete({
      _id: req.params.id,
      academicYearId: req.academicYear._id,
    });
    if (!data) return res.status(404).json({ success: false, message: "Concession not found" });
    return res.json({ success: true, message: "Concession removed" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || "Unable to remove concession" });
  }
};
