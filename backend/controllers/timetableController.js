const Class = require("../models/Class");
const PeriodTemplate = require("../models/PeriodTemplate");
const SchoolSettings = require("../models/SchoolSettings");
const Subject = require("../models/Subject");
const Substitution = require("../models/Substitution");
const ClassSubject = require("../models/ClassSubject");
const TimetableEntry = require("../models/TimetableEntry");
const User = require("../models/User");
const { DAY_LABELS, dayFromDate, validatePeriods } = require("../services/timetableRules");

const timetableClassScope = (req) => ({
  organizationId: req.user.organizationId,
  branchId: req.user.branchId || null,
});
const scopeFor = (req) => ({
  schoolId: req.user.branchId || req.user.schoolId || null,
  academicYearId: req.academicYear._id,
});
const sendError = (res, error, fallback) => {
  const duplicateMessage = error.code === 11000
    ? error.keyPattern?.teacherId
      ? "This teacher already has a class in that period"
      : error.keyPattern?.classId
        ? "This class already has an entry in that period"
        : "A matching timetable record already exists"
    : null;
  return res.status(error.status || (error.code === 11000 ? 409 : 500)).json({
    success: false,
    message: duplicateMessage || error.message || fallback,
  });
};
const isAdministrator = (req) =>
  ["Super Admin", "Admin", "Org Admin", "Branch Admin", "Principal"].includes(req.user.roleName);
const assertAdministrator = (req) => {
  if (!isAdministrator(req)) {
    throw Object.assign(new Error("Only an Admin or Principal can edit the timetable"), { status: 403 });
  }
};
const activeTeacherFilter = () => ({
  role: "teacher",
  $or: [{ status: "active" }, { status: { $exists: false } }],
});
const dateOnly = (value) => String(value).slice(0, 10);
const normalizedDate = (value) => new Date(`${dateOnly(value)}T00:00:00.000Z`);
const entryPopulate = [
  { path: "subjectId", select: "name" },
  { path: "teacherId", select: "name email" },
  { path: "classId", select: "className section" },
  { path: "templateId", select: "name periods workingDays" },
];
const populatedEntryQuery = (query) => query
  .populate(entryPopulate[0])
  .populate(entryPopulate[1])
  .populate(entryPopulate[2])
  .populate(entryPopulate[3]);

const validateTemplateBody = (body) => {
  if (!Array.isArray(body.workingDays) || body.workingDays.length !== new Set(body.workingDays).size) {
    throw Object.assign(new Error("Working days must be a non-empty list without duplicates"), { status: 400 });
  }
  const periods = validatePeriods(body.periods);
  return periods;
};

const findTemplate = async (req, templateId) => {
  const template = templateId
    ? await PeriodTemplate.findOne({ _id: templateId, ...scopeFor(req) })
    : await PeriodTemplate.findOne({ ...scopeFor(req), isDefault: true });
  if (!template) throw Object.assign(new Error("Period template not found"), { status: 404 });
  return template;
};

const findClass = async (req, classId) => {
  const schoolClass = await Class.findById(classId).populate("classTeacherId", "name");
  if (!schoolClass) throw Object.assign(new Error("Class not found"), { status: 404 });
  return schoolClass;
};

const assertClassViewAccess = async (req, schoolClass) => {
  if (req.user.role !== "teacher") return;
  const assigned = await ClassSubject.exists({
    teacherId: req.user.id,
    classId: schoolClass._id,
    sectionId: schoolClass.section,
    academicYearId: req.academicYear._id,
  });
  if (!assigned && String(schoolClass.classTeacherId?._id) !== String(req.user.id)) {
    throw Object.assign(new Error("You can only view timetables for your assigned classes"), { status: 403 });
  }
};

const teacherForEntry = async (req, teacherId) => {
  const teacher = await User.findOne({ _id: teacherId, ...activeTeacherFilter() })
    .select("name role status");
  if (!teacher) throw Object.assign(new Error("Select an active teacher"), { status: 400 });
  return teacher;
};

const assertClassSubjectTeacher = async (req, { teacherId, classId, sectionId, subjectId }) => {
  const assigned = await ClassSubject.exists({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId || null,
    teacherId,
    classId,
    sectionId,
    subjectId,
    academicYearId: req.academicYear._id,
  });
  if (!assigned) {
    throw Object.assign(new Error("Assign this subject and teacher to the class before scheduling it"), { status: 400 });
  }
};

const validateEntry = async (req, values, excludeId = null) => {
  const [schoolClass, template, subject, teacher] = await Promise.all([
    findClass(req, values.classId),
    findTemplate(req, values.templateId),
    Subject.findById(values.subjectId),
    teacherForEntry(req, values.teacherId),
  ]);
  if (!subject) throw Object.assign(new Error("Subject not found"), { status: 404 });
  if (!template.workingDays.includes(values.day)) {
    throw Object.assign(new Error(`${DAY_LABELS[values.day]} is not a working day in this period template`), { status: 400 });
  }
  const period = template.periods.find((item) => item.order === Number(values.periodOrder));
  if (!period || period.type !== "class") {
    throw Object.assign(new Error("Choose a class period from the selected template"), { status: 400 });
  }
  await assertClassSubjectTeacher(req, {
    teacherId: teacher._id,
    classId: schoolClass._id,
    sectionId: schoolClass.section,
    subjectId: subject._id,
  });

  const filter = { ...scopeFor(req), day: values.day, periodOrder: Number(values.periodOrder) };
  if (excludeId) filter._id = { $ne: excludeId };
  const [classConflict, teacherConflict] = await Promise.all([
    TimetableEntry.exists({ ...filter, classId: schoolClass._id }),
    TimetableEntry.exists({ ...filter, teacherId: teacher._id }),
  ]);
  if (classConflict) {
    throw Object.assign(new Error("This class already has a subject in that period"), { status: 409 });
  }
  if (teacherConflict) {
    throw Object.assign(new Error("This teacher is already scheduled in another class in that period"), { status: 409 });
  }
  return { schoolClass, template, subject, teacher, period };
};

const schoolBranding = async () => {
  const settings = await SchoolSettings.findOne({ key: "school" }).select("schoolName logo.filename").lean();
  return {
    schoolName: settings?.schoolName || "School",
    logoUrl: settings?.logo?.filename ? "/timetable/logo" : null,
  };
};

exports.listTemplates = async (req, res) => {
  try {
    const data = await PeriodTemplate.find(scopeFor(req)).sort({ isDefault: -1, name: 1 }).lean();
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load period templates");
  }
};

exports.listTimetableClasses = async (req, res) => {
  try {
    const classScope = timetableClassScope(req);
    const [classes, mappedClassIds] = await Promise.all([
      Class.find(classScope)
        .populate("classTeacherId", "name")
        .sort({ className: 1, section: 1 })
        .lean(),
      ClassSubject.distinct("classId", {
        ...classScope,
        academicYearId: req.academicYear._id,
      }),
    ]);
    const mappedClasses = new Set(mappedClassIds.map(String));
    return res.json({
      success: true,
      data: classes.map((schoolClass) => ({
        ...schoolClass,
        hasSubjects: mappedClasses.has(String(schoolClass._id)),
      })),
    });
  } catch (error) {
    return sendError(res, error, "Unable to load timetable classes");
  }
};

exports.createTemplate = async (req, res) => {
  try {
    const periods = validateTemplateBody(req.body);
    const scope = scopeFor(req);
    const makeDefault = req.body.isDefault ||
      !(await PeriodTemplate.exists({ ...scope, isDefault: true }));
    const template = await PeriodTemplate.create({
      ...scope,
      name: req.body.name,
      workingDays: req.body.workingDays,
      periods,
      isDefault: false,
    });
    if (makeDefault) {
      await PeriodTemplate.updateMany({ ...scope, _id: { $ne: template._id } }, { $set: { isDefault: false } });
      template.isDefault = true;
      await template.save();
    }
    return res.status(201).json({ success: true, data: template });
  } catch (error) {
    return sendError(res, error, "Unable to create period template");
  }
};

exports.updateTemplate = async (req, res) => {
  try {
    const periods = validateTemplateBody(req.body);
    const scope = scopeFor(req);
    const template = await PeriodTemplate.findOne({ _id: req.params.id, ...scope });
    if (!template) return res.status(404).json({ success: false, message: "Period template not found" });
    const entries = await TimetableEntry.find({ ...scope, templateId: template._id }).select("day periodOrder").lean();
    const periodByOrder = new Map(periods.map((period) => [period.order, period]));
    const invalidEntry = entries.find((entry) =>
      !req.body.workingDays.includes(entry.day) ||
      periodByOrder.get(entry.periodOrder)?.type !== "class",
    );
    if (invalidEntry) {
      return res.status(409).json({
        success: false,
        message: "Existing timetable entries use a day or period you are removing. Move those entries first.",
      });
    }
    const makeDefault = req.body.isDefault ?? template.isDefault;
    if (template.isDefault && !makeDefault) {
      const anotherDefault = await PeriodTemplate.exists({ ...scope, _id: { $ne: template._id }, isDefault: true });
      if (!anotherDefault) {
        return res.status(409).json({ success: false, message: "Choose another default period template first" });
      }
    }
    if (makeDefault) {
      await PeriodTemplate.updateMany({ ...scope, _id: { $ne: template._id } }, { $set: { isDefault: false } });
    }
    template.name = req.body.name;
    template.workingDays = req.body.workingDays;
    template.periods = periods;
    template.isDefault = Boolean(makeDefault);
    await template.save();
    return res.json({ success: true, data: template });
  } catch (error) {
    return sendError(res, error, "Unable to update period template");
  }
};

exports.deleteTemplate = async (req, res) => {
  try {
    const scope = scopeFor(req);
    const template = await PeriodTemplate.findOne({ _id: req.params.id, ...scope });
    if (!template) return res.status(404).json({ success: false, message: "Period template not found" });
    if (await TimetableEntry.exists({ ...scope, templateId: template._id })) {
      return res.status(409).json({ success: false, message: "A period template used by a timetable cannot be deleted" });
    }
    const replacement = template.isDefault
      ? await PeriodTemplate.findOne({ ...scope, _id: { $ne: template._id } }).sort({ createdAt: 1, _id: 1 })
      : null;
    if (template.isDefault && !replacement) {
      return res.status(409).json({ success: false, message: "The only period template cannot be deleted" });
    }
    await template.deleteOne();
    if (replacement) {
      replacement.isDefault = true;
      await replacement.save();
    }
    return res.json({ success: true, message: "Period template deleted" });
  } catch (error) {
    return sendError(res, error, "Unable to delete period template");
  }
};

exports.getClassTimetable = async (req, res) => {
  try {
    const schoolClass = await findClass(req, req.query.classId);
    await assertClassViewAccess(req, schoolClass);
    const template = await findTemplate(req, req.query.templateId);
    const [entries, branding] = await Promise.all([
      populatedEntryQuery(TimetableEntry.find({
        ...scopeFor(req),
        classId: schoolClass._id,
        templateId: template._id,
      }))
        .sort({ day: 1, periodOrder: 1 })
        .lean(),
      schoolBranding(),
    ]);
    return res.json({ success: true, data: { class: schoolClass, template, entries, branding } });
  } catch (error) {
    return sendError(res, error, "Unable to load class timetable");
  }
};

exports.getTeacherTimetable = async (req, res) => {
  try {
    let teacherId = req.user.id;
    if (req.user.role !== "teacher") {
      teacherId = req.query.teacherId;
      if (!teacherId) return res.status(400).json({ success: false, message: "Select a teacher" });
    } else if (req.query.teacherId && String(req.query.teacherId) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: "Teachers can only view their own timetable" });
    }
    const teacher = await User.findOne({ _id: teacherId, ...activeTeacherFilter() })
      .select("name email status");
    if (!teacher) return res.status(404).json({ success: false, message: "Teacher not found" });
    const [entries, branding] = await Promise.all([
      populatedEntryQuery(TimetableEntry.find({ ...scopeFor(req), teacherId: teacher._id }))
        .sort({ day: 1, periodOrder: 1 })
        .lean(),
      schoolBranding(),
    ]);
    return res.json({
      success: true,
      data: {
        teacher,
        entries,
        workload: entries.length,
        branding,
      },
    });
  } catch (error) {
    return sendError(res, error, "Unable to load teacher timetable");
  }
};

exports.getTodaySchedule = async (req, res) => {
  try {
    if (req.user.role !== "teacher") {
      return res.status(403).json({ success: false, message: "Today's schedule is available to teachers only" });
    }
    const dateString = req.query.date ? dateOnly(req.query.date) : new Date().toISOString().slice(0, 10);
    if (new Date(`${dateString}T12:00:00.000Z`).getUTCDay() === 0) {
      return res.json({ success: true, data: { date: dateString, entries: [] } });
    }
    const day = dayFromDate(dateString);
    const date = normalizedDate(dateString);
    const scope = scopeFor(req);
    const substitutions = await Substitution.find({
      ...scope,
      date,
      $or: [{ originalTeacherId: req.user.id }, { substituteTeacherId: req.user.id }],
    }).select("timetableEntryId originalTeacherId substituteTeacherId");
    const replacedEntryIds = substitutions
      .filter((item) => String(item.originalTeacherId) === String(req.user.id))
      .map((item) => item.timetableEntryId);
    const [normalEntries, substituteEntries] = await Promise.all([
      populatedEntryQuery(TimetableEntry.find({
        ...scope,
        teacherId: req.user.id,
        day,
        _id: { $nin: replacedEntryIds },
      })).lean(),
      Promise.all(substitutions
        .filter((item) => String(item.substituteTeacherId) === String(req.user.id))
        .map(async (item) => {
          const entry = await populatedEntryQuery(TimetableEntry.findOne({ _id: item.timetableEntryId, ...scope })).lean();
          return entry ? { ...entry, isSubstitution: true, originalTeacherId: item.originalTeacherId } : null;
        })),
    ]);
    const entries = [...normalEntries, ...substituteEntries.filter(Boolean)]
      .sort((left, right) => left.periodOrder - right.periodOrder);
    return res.json({
      success: true,
      data: {
        date: dateString,
        entries: entries.map((entry) => ({
          ...entry,
          period: entry.templateId?.periods?.find((period) => period.order === entry.periodOrder) || null,
        })),
      },
    });
  } catch (error) {
    return sendError(res, error, "Unable to load today's schedule");
  }
};

exports.createEntry = async (req, res) => {
  try {
    assertAdministrator(req);
    const { schoolClass, template, subject, teacher, period } = await validateEntry(req, req.body);
    const entry = await TimetableEntry.create({
      ...scopeFor(req),
      templateId: template._id,
      classId: schoolClass._id,
      section: schoolClass.section,
      day: req.body.day,
      periodOrder: period.order,
      subjectId: subject._id,
      teacherId: teacher._id,
      room: req.body.room || "",
    });
    return res.status(201).json({ success: true, data: entry });
  } catch (error) {
    return sendError(res, error, "Unable to save timetable entry");
  }
};

exports.updateEntry = async (req, res) => {
  try {
    assertAdministrator(req);
    const scope = scopeFor(req);
    const entry = await TimetableEntry.findOne({ _id: req.params.id, ...scope });
    if (!entry) return res.status(404).json({ success: false, message: "Timetable entry not found" });
    const { schoolClass, template, subject, teacher, period } = await validateEntry(req, req.body, entry._id);
    Object.assign(entry, {
      templateId: template._id,
      classId: schoolClass._id,
      section: schoolClass.section,
      day: req.body.day,
      periodOrder: period.order,
      subjectId: subject._id,
      teacherId: teacher._id,
      room: req.body.room || "",
    });
    await entry.save();
    return res.json({ success: true, data: entry });
  } catch (error) {
    return sendError(res, error, "Unable to update timetable entry");
  }
};

exports.deleteEntry = async (req, res) => {
  try {
    assertAdministrator(req);
    const scope = scopeFor(req);
    const entry = await TimetableEntry.findOne({ _id: req.params.id, ...scope });
    if (!entry) return res.status(404).json({ success: false, message: "Timetable entry not found" });
    if (await Substitution.exists({ ...scope, timetableEntryId: entry._id })) {
      return res.status(409).json({ success: false, message: "Remove substitutions before deleting this timetable entry" });
    }
    await entry.deleteOne();
    return res.json({ success: true, message: "Timetable entry deleted" });
  } catch (error) {
    return sendError(res, error, "Unable to delete timetable entry");
  }
};

exports.copyClassTimetable = async (req, res) => {
  try {
    assertAdministrator(req);
    const scope = scopeFor(req);
    const [sourceClass, targetClass] = await Promise.all([
      findClass(req, req.body.sourceClassId),
      findClass(req, req.body.targetClassId),
    ]);
    if (String(sourceClass._id) === String(targetClass._id)) {
      return res.status(400).json({ success: false, message: "Choose a different target class" });
    }
    const sourceTemplate = await findTemplate(req, req.body.templateId);
    const targetTemplate = sourceTemplate;
    const destinationFilter = {
      ...timetableClassScope(req),
      ...scope,
      classId: targetClass._id,
      section: targetClass.section,
    };
    const destinationEntries = await TimetableEntry.find(destinationFilter).lean();
    if (destinationEntries.length && req.body.replaceExisting !== true) {
      return res.status(409).json({
        success: false,
        code: "TIMETABLE_TARGET_NOT_EMPTY",
        existingCount: destinationEntries.length,
        message: `The target class already has ${destinationEntries.length} timetable entries.`,
      });
    }
    const sourceEntries = await TimetableEntry.find({
      ...timetableClassScope(req),
      ...scope,
      classId: sourceClass._id,
      section: sourceClass.section,
      templateId: sourceTemplate._id,
    }).lean();
    if (!sourceEntries.length) {
      return res.status(404).json({ success: false, message: "The source class has no timetable entries to copy" });
    }
    const copied = [];
    for (const source of sourceEntries) {
      const period = targetTemplate.periods.find((item) => item.order === source.periodOrder);
      if (!period || period.type !== "class" || !targetTemplate.workingDays.includes(source.day)) {
        return res.status(409).json({ success: false, message: "The target template does not contain every source class period" });
      }
      await assertClassSubjectTeacher(req, {
        teacherId: source.teacherId,
        classId: targetClass._id,
        sectionId: targetClass.section,
        subjectId: source.subjectId,
      });
      if (await TimetableEntry.exists({
        ...timetableClassScope(req),
        ...scope,
        day: source.day,
        periodOrder: source.periodOrder,
        teacherId: source.teacherId,
        ...(req.body.replaceExisting === true ? { classId: { $ne: targetClass._id } } : {}),
      })) {
        return res.status(409).json({
          success: false,
          message: `Teacher conflict: a teacher from the source timetable is already scheduled on ${DAY_LABELS[source.day]} in period ${source.periodOrder}`,
        });
      }
      copied.push({
        ...scope,
        templateId: targetTemplate._id,
        classId: targetClass._id,
        section: targetClass.section,
        day: source.day,
        periodOrder: source.periodOrder,
        subjectId: source.subjectId,
        teacherId: source.teacherId,
        room: source.room,
      });
    }
    if (req.body.replaceExisting === true && destinationEntries.length) {
      await TimetableEntry.deleteMany(destinationFilter);
    }
    let data;
    try {
      data = await TimetableEntry.insertMany(copied, { ordered: true });
    } catch (insertError) {
      if (req.body.replaceExisting === true && destinationEntries.length) {
        try {
          await TimetableEntry.deleteMany(destinationFilter);
          await TimetableEntry.insertMany(destinationEntries, { ordered: true });
        } catch (restoreError) {
          console.error("Unable to restore the previous timetable after a failed copy:", restoreError);
          return res.status(500).json({
            success: false,
            message: "Copy failed and the previous timetable could not be restored. Contact support.",
          });
        }
      }
      throw insertError;
    }
    return res.status(201).json({ success: true, data, message: `${data.length} timetable periods copied` });
  } catch (error) {
    return sendError(res, error, "Unable to copy class timetable");
  }
};

exports.getFreeTeachers = async (req, res) => {
  try {
    assertAdministrator(req);
    const scope = scopeFor(req);
    const entry = await TimetableEntry.findOne({ _id: req.query.entryId, ...scope });
    if (!entry) return res.status(404).json({ success: false, message: "Timetable period not found" });
    const day = dayFromDate(dateOnly(req.query.date));
    if (day !== entry.day) {
      return res.status(400).json({ success: false, message: "Choose a date that matches the timetable period's day" });
    }
    const date = normalizedDate(req.query.date);
    const [scheduledTeacherIds, substitutedTeacherIds] = await Promise.all([
      TimetableEntry.find({
        ...scope,
        day,
        periodOrder: entry.periodOrder,
        _id: { $ne: entry._id },
      }).distinct("teacherId"),
      Substitution.find({
        ...scope,
        date,
        periodOrder: entry.periodOrder,
        ...(req.query.excludeId ? { _id: { $ne: req.query.excludeId } } : {}),
      }).distinct("substituteTeacherId"),
    ]);
    const excluded = new Set([
      String(entry.teacherId),
      ...scheduledTeacherIds.map(String),
      ...substitutedTeacherIds.map(String),
    ]);
    const teachers = await User.find(activeTeacherFilter())
      .select("name email")
      .sort({ name: 1 })
      .lean();
    return res.json({
      success: true,
      data: teachers.filter((teacher) => !excluded.has(String(teacher._id))),
    });
  } catch (error) {
    return sendError(res, error, "Unable to find free teachers");
  }
};

const validateSubstitution = async (req, values, excludeId = null) => {
  const scope = scopeFor(req);
  const entry = await TimetableEntry.findOne({ _id: values.entryId, ...scope });
  if (!entry) throw Object.assign(new Error("Timetable entry not found"), { status: 404 });
  const date = normalizedDate(values.date);
  if (dayFromDate(values.date) !== entry.day) {
    throw Object.assign(new Error("The selected date does not match this timetable period's day"), { status: 400 });
  }
  if (String(entry.teacherId) === String(values.substituteTeacherId)) {
    throw Object.assign(new Error("The original teacher cannot substitute for themselves"), { status: 400 });
  }
  const teacher = await teacherForEntry(req, values.substituteTeacherId);
  const query = {
    ...scope,
    day: entry.day,
    periodOrder: entry.periodOrder,
    teacherId: teacher._id,
  };
  if (excludeId) query._id = { $ne: entry._id };
  const scheduleConflict = await TimetableEntry.exists(query);
  const substitutionQuery = {
    ...scope,
    date,
    periodOrder: entry.periodOrder,
    substituteTeacherId: teacher._id,
  };
  if (excludeId) substitutionQuery._id = { $ne: excludeId };
  const substitutionConflict = await Substitution.exists(substitutionQuery);
  if (scheduleConflict || substitutionConflict) {
    throw Object.assign(new Error("The selected substitute is not free during this period"), { status: 409 });
  }
  return { entry, teacher, date };
};

exports.listSubstitutions = async (req, res) => {
  try {
    const query = { ...scopeFor(req) };
    if (req.query.date) query.date = normalizedDate(req.query.date);
    if (req.user.role === "teacher") {
      query.$or = [
        { originalTeacherId: req.user.id },
        { substituteTeacherId: req.user.id },
      ];
    } else if (req.query.teacherId) {
      query.$or = [
        { originalTeacherId: req.query.teacherId },
        { substituteTeacherId: req.query.teacherId },
      ];
    }
    const data = await Substitution.find(query)
      .populate({
        path: "timetableEntryId",
        populate: [
          { path: "classId", select: "className section" },
          { path: "subjectId", select: "name" },
        ],
      })
      .populate("originalTeacherId", "name")
      .populate("substituteTeacherId", "name")
      .sort({ date: -1, periodOrder: 1 })
      .lean();
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load substitutions");
  }
};

exports.createSubstitution = async (req, res) => {
  try {
    assertAdministrator(req);
    const { entry, teacher, date } = await validateSubstitution(req, {
      entryId: req.body.entryId,
      date: req.body.date,
      substituteTeacherId: req.body.substituteTeacherId,
    });
    const substitution = await Substitution.create({
      ...scopeFor(req),
      date,
      timetableEntryId: entry._id,
      periodOrder: entry.periodOrder,
      originalTeacherId: entry.teacherId,
      substituteTeacherId: teacher._id,
      reason: req.body.reason || "",
    });
    return res.status(201).json({ success: true, data: substitution });
  } catch (error) {
    return sendError(res, error, "Unable to create substitution");
  }
};

exports.updateSubstitution = async (req, res) => {
  try {
    assertAdministrator(req);
    const scope = scopeFor(req);
    const substitution = await Substitution.findOne({ _id: req.params.id, ...scope });
    if (!substitution) return res.status(404).json({ success: false, message: "Substitution not found" });
    const { entry, teacher, date } = await validateSubstitution(req, {
      entryId: req.body.entryId,
      date: req.body.date,
      substituteTeacherId: req.body.substituteTeacherId,
    }, substitution._id);
    substitution.date = date;
    substitution.timetableEntryId = entry._id;
    substitution.periodOrder = entry.periodOrder;
    substitution.originalTeacherId = entry.teacherId;
    substitution.substituteTeacherId = teacher._id;
    substitution.reason = req.body.reason || "";
    await substitution.save();
    return res.json({ success: true, data: substitution });
  } catch (error) {
    return sendError(res, error, "Unable to update substitution");
  }
};

exports.deleteSubstitution = async (req, res) => {
  try {
    assertAdministrator(req);
    const substitution = await Substitution.findOneAndDelete({ _id: req.params.id, ...scopeFor(req) });
    if (!substitution) return res.status(404).json({ success: false, message: "Substitution not found" });
    return res.json({ success: true, message: "Substitution deleted" });
  } catch (error) {
    return sendError(res, error, "Unable to delete substitution");
  }
};
