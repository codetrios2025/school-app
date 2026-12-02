const express = require("express");
const router = express.Router();

const {
  createSubject,
  getSubjects,
  updateSubject,
  deleteSubject,
} = require("../controllers/subjectController");

const validate = require("../middleware/validate");
const { subjectValidator } = require("../validators/subjectValidator");
const { protect, authorize } = require("../middleware/authMiddleware");

router.post(
  "/",
  protect,
  authorize("subjects", "create"),
  subjectValidator,
  validate,
  createSubject,
);
router.get("/", protect, authorize("subjects", "view"), getSubjects);
router.put(
  "/:id",
  protect,
  authorize("subjects", "edit"),
  subjectValidator,
  validate,
  updateSubject,
);
router.delete("/:id", protect, authorize("subjects", "delete"), deleteSubject);

module.exports = router;
