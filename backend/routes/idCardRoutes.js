const express = require("express");
const { body, param } = require("express-validator");
const { protect, authorize, requireModule } = require("../middleware/authMiddleware");
const { resolveAcademicYear, requireWritableAcademicYear } = require("../middleware/academicYear");
const validate = require("../middleware/validate");
const multer = require("multer");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const controller = require("../controllers/idCardController");

fs.mkdirSync(controller.privatePhotoDirectory, { recursive: true });

const allowedTypes = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, controller.privatePhotoDirectory),
    filename: (_req, file, callback) => callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    if (allowedTypes[extension] !== file.mimetype) {
      return callback(new Error("ID card photo must be a JPG, PNG, or WebP image"));
    }
    return callback(null, true);
  },
});

const uploadPhoto = (req, res, next) => upload.single("photo")(req, res, (error) => {
  if (!error) return next();
  if (req.file?.path) fs.promises.unlink(req.file.path).catch(() => {});
  const message = error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE"
    ? "ID card photo must be 2 MB or smaller"
    : error.message;
  return res.status(400).json({ success: false, message });
});

const staffOnly = (req, res, next) => {
  if (!["admin", "teacher"].includes(req.user.role)) {
    return res.status(403).json({ success: false, message: "ID card management is restricted to staff" });
  }
  return next();
};
const portalOnly = (req, res, next) => {
  if (!["student", "parent"].includes(req.user.role)) {
    return res.status(403).json({ success: false, message: "This endpoint is for student and parent accounts" });
  }
  return next();
};
const access = (action) => [
  protect,
  staffOnly,
  authorize("id_cards", action),
  requireModule("id_cards"),
];
const read = [...access("view"), resolveAcademicYear];
const create = [...access("create"), resolveAcademicYear, requireWritableAcademicYear];
const edit = [...access("edit"), resolveAcademicYear, requireWritableAcademicYear];
const portalRead = [
  protect,
  portalOnly,
  authorize("id_cards", "view"),
  requireModule("id_cards"),
  resolveAcademicYear,
];

const objectId = (field) => param(field).isMongoId();

const router = express.Router();
router.get("/branding", ...read, controller.getBranding);
router.get("/members/staff", ...read, controller.listStaff);
router.get("/templates", ...read, controller.listTemplates);
router.post("/templates", ...create, [
  body("name").isString().trim().isLength({ min: 1, max: 100 }),
  body("memberType").isIn(["student", "staff"]),
  body("replacementFeeAmount").optional().isFloat({ min: 0, max: 10000000 }),
], validate, controller.createTemplate);
router.patch("/templates/:id", ...edit, objectId("id"), body("replacementFeeAmount").optional().isFloat({ min: 0, max: 10000000 }), validate, controller.updateTemplate);
router.get("/missing-photos", ...read, controller.reportMissingPhotos);
router.get("/records/mine", ...portalRead, controller.listMyRecords);
router.get("/records/mine/:id/pdf", ...portalRead, objectId("id"), validate, controller.downloadMyPdf);
router.post("/records/generate", ...create, [
  body("memberType").isIn(["student", "staff"]),
  body("templateId").isMongoId(),
  body("memberId").optional().isMongoId(),
  body("memberIds").optional().isArray({ min: 1, max: 500 }),
  body("memberIds.*").optional().isMongoId(),
  body("validUntil").optional().isISO8601().toDate(),
  body("format").optional().isIn(["json", "pdf"]),
  body("sideMode").optional().isIn(["duplex", "front", "back"]),
], validate, controller.generateCards);
router.get("/records", ...read, controller.listRecords);
router.get("/verify/:token", ...read, param("token").isString().isLength({ min: 20, max: 200 }), validate, controller.verifyCard);
router.get("/records/:id/pdf", ...read, objectId("id"), validate, controller.downloadPdf);
router.get("/records/:id/photo", ...read, objectId("id"), validate, controller.getPhoto);
router.post("/records/:id/photo", ...edit, objectId("id"), validate, uploadPhoto, controller.uploadPhoto);
router.get("/records/:id", ...read, objectId("id"), validate, controller.getRecord);
router.patch("/records/:id/status", ...edit, objectId("id"), body("status").isIn(["active", "lost"]), validate, controller.updateStatus);
router.post("/records/:id/reissue", ...create, objectId("id"), [
  body("reason").isString().trim().isLength({ min: 1, max: 500 }),
  body("validUntil").optional().isISO8601().toDate(),
], validate, controller.reissueCard);

module.exports = router;
