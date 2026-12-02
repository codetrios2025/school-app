const express = require("express");
const router = express.Router();

const {
  createClass,
  getClasses,
  updateClass,
  deleteClass,
  updateClassTeacher,
} = require("../controllers/classController");

const validate = require("../middleware/validate");
const { classValidator } = require("../validators/classValidator");
const { protect, authorize } = require("../middleware/authMiddleware");
const { param, body } = require("express-validator");

router.post(
  "/",
  protect,
  authorize("classes", "create"),
  classValidator,
  validate,
  createClass,
);
router.get("/", protect, authorize("classes", "view"), getClasses);
router.patch(
  "/:id/class-teacher",
  protect,
  authorize("classes", "edit"),
  [
    param("id").isMongoId().withMessage("Invalid class ID"),
    body("teacherId")
      .optional({ nullable: true, checkFalsy: true })
      .isMongoId()
      .withMessage("Invalid teacher ID"),
  ],
  validate,
  updateClassTeacher,
);
router.put("/:id", protect, authorize("classes", "edit"), updateClass);
router.delete("/:id", protect, authorize("classes", "delete"), deleteClass);

module.exports = router;
