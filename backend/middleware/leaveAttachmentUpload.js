const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");

const storageDirectory = path.join(__dirname, "..", "storage", "leave-attachments");
fs.mkdirSync(storageDirectory, { recursive: true, mode: 0o700 });
const acceptedTypes = new Map([
  [".pdf", "application/pdf"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".png", "image/png"],
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, storageDirectory),
    filename: (_req, file, callback) =>
      callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    if (acceptedTypes.get(extension) !== file.mimetype) {
      return callback(new Error("Attachment must be a PDF, JPG, JPEG, or PNG file"));
    }
    return callback(null, true);
  },
});

const removeUploadedAttachment = (file) => {
  if (!file?.path) return;
  fs.unlink(file.path, (error) => {
    if (error && error.code !== "ENOENT") console.error("Unable to remove leave attachment:", error.message);
  });
};

module.exports = (req, res, next) => {
  upload.single("attachment")(req, res, (error) => {
    if (error) {
      removeUploadedAttachment(req.file);
      return res.status(400).json({
        success: false,
        message: error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE"
          ? "Attachment must be 5 MB or smaller"
          : error.message,
      });
    }
    return next();
  });
};

module.exports.storageDirectory = storageDirectory;
module.exports.removeUploadedAttachment = removeUploadedAttachment;
