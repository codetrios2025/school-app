const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const multer = require("multer");

const storageRoot = path.resolve(
  process.env.PRIVATE_STORAGE_DIR || path.join(__dirname, "..", "private-storage"),
);
const transportRoot = path.join(storageRoot, "transport");

const storage = multer.diskStorage({
  destination(req, _file, callback) {
    const destination = path.join(transportRoot, String(req.user.organizationId), String(req.user.branchId));
    try {
      fs.mkdirSync(destination, { recursive: true, mode: 0o700 });
      callback(null, destination);
    } catch (error) {
      callback(error);
    }
  },
  filename(_req, file, callback) {
    const extension = path.extname(file.originalname).toLowerCase();
    callback(null, `${crypto.randomUUID()}${extension}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter(_req, file, callback) {
    if (!["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
      callback(new Error("Transport documents must be PDF, JPEG, PNG, or WebP files."));
      return;
    }
    callback(null, true);
  },
});

module.exports = { transportRoot, upload };
