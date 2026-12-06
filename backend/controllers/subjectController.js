const Subject = require("../models/Subject");
const ClassSubject = require("../models/ClassSubject");
const { validateEntityName } = require("../utils/contactValidation");

// ➕ Create
exports.createSubject = async (req, res) => {
  try {
    const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
    const nameError = validateEntityName(name, "Subject name");
    if (nameError) return res.status(400).json({ success: false, message: nameError });

    const exists = await Subject.findOne({ name });
    if (exists) {
      return res
        .status(400)
        .json({ success: false, message: "Subject already exists" });
    }

    const data = await Subject.create({ name });
    res.status(201).json({ success: true, data });
  } catch (err) {
    // duplicate key fallback
    if (err.code === 11000) {
      return res
        .status(400)
        .json({ success: false, message: "Subject already exists" });
    }
    res
      .status(500)
      .json({ success: false, message: err.message || "Server error" });
  }
};

// 📄 Get (search + pagination + sorting)
exports.getSubjects = async (req, res) => {
  try {
    let {
      page = 1,
      limit = 6,
      search = "",
      sortField = "createdAt",
      sortOrder = "desc",
    } = req.query;

    page = Number(page);
    limit = Number(limit);

    const allowedSortFields = ["name", "createdAt"];
    if (!allowedSortFields.includes(sortField)) sortField = "createdAt";

    const query = search ? { name: { $regex: search, $options: "i" } } : {};

    const sort = { [sortField]: sortOrder === "asc" ? 1 : -1 };

    const total = await Subject.countDocuments(query);

    const subjects = await Subject.find(query)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit);
    const mappings = subjects.length
      ? await ClassSubject.find({ subjectId: { $in: subjects.map((subject) => subject._id) } })
        .select("subjectId classId sectionId")
        .populate("classId", "className section")
        .lean()
      : [];
    const classNamesBySubject = new Map();
    mappings.forEach((mapping) => {
      if (!mapping.classId) return;
      const subjectKey = String(mapping.subjectId);
      if (!classNamesBySubject.has(subjectKey)) classNamesBySubject.set(subjectKey, new Set());
      classNamesBySubject.get(subjectKey).add(
        `${mapping.classId.className} ${mapping.sectionId || mapping.classId.section}`,
      );
    });
    const data = subjects.map((subject) => ({
      ...subject.toObject(),
      classes: [...(classNamesBySubject.get(String(subject._id)) || [])].sort(),
    }));

    res.json({
      success: true,
      data,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      limit,
    });
  } catch (err) {
    res
      .status(500)
      .json({ success: false, message: err.message || "Server error" });
  }
};

// ✏️ Update
exports.updateSubject = async (req, res) => {
  try {
    const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
    const nameError = validateEntityName(name, "Subject name");
    if (nameError) return res.status(400).json({ success: false, message: nameError });

    const exists = await Subject.findOne({
      name,
      _id: { $ne: req.params.id },
    });
    if (exists) {
      return res
        .status(400)
        .json({ success: false, message: "Subject already exists" });
    }

    const data = await Subject.findByIdAndUpdate(
      req.params.id,
      { name },
      { new: true },
    );

    res.json({ success: true, data });
  } catch (err) {
    res
      .status(500)
      .json({ success: false, message: err.message || "Server error" });
  }
};

// ❌ Delete
exports.deleteSubject = async (req, res) => {
  try {
    await Subject.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: "Deleted successfully" });
  } catch (err) {
    res
      .status(500)
      .json({ success: false, message: err.message || "Server error" });
  }
};
