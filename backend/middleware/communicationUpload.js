const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const multer = require("multer");

const uploadDirectory = path.join(__dirname, "..", "uploads", "communication");
fs.mkdirSync(uploadDirectory, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, uploadDirectory),
    filename: (_req, file, callback) => {
      const extension = path.extname(file.originalname).toLowerCase();
      callback(null, `${crypto.randomUUID()}${extension}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    const allowed = {
      ".pdf": "application/pdf",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
      ".webp": "image/webp",
    };
    if (allowed[path.extname(file.originalname).toLowerCase()] !== file.mimetype) {
      return callback(Object.assign(new Error("Attachment must be a PDF, JPG, PNG, or WebP file."), { status: 400 }));
    }
    return callback(null, true);
  },
});

module.exports = (req, res, next) => {
  upload.single("attachment")(req, res, (error) => {
    if (!error) return next();
    if (req.file?.path) {
      fs.unlink(req.file.path, (unlinkError) => {
        if (unlinkError && unlinkError.code !== "ENOENT") {
          console.error("Communication attachment cleanup failed:", unlinkError.message);
        }
      });
    }
    return res.status(400).json({
      success: false,
      message: error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE"
        ? "Communication attachment must be 10 MB or smaller."
        : error.message,
    });
  });
};
