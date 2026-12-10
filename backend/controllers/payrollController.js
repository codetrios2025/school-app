require("../plugins/registerTenantPlugin");
const mongoose = require("mongoose");
const User = require("../models/User");
const Staff = require("../models/Staff");
const StaffAttendance = require("../models/StaffAttendance");
const StaffAttendanceMonthLock = require("../models/StaffAttendanceMonthLock");
const LeaveRequest = require("../models/LeaveRequest");
const SalaryComponent = require("../models/SalaryComponent");
const EmployeeSalary = require("../models/EmployeeSalary");
const PayrollStatutorySettings = require("../models/PayrollStatutorySettings");
const PayrollSettings = require("../models/PayrollSettings");
const PayrollAdvance = require("../models/PayrollAdvance");
const PayrollRun = require("../models/PayrollRun");
const SchoolSettings = require("../models/SchoolSettings");
const { getDaysOff } = require("../services/calendarEvents");
const { writeAuditEntry } = require("../services/auditService");
const { createUserNotifications } = require("../services/userNotifications");
const { getCommunicationSettings, queueAutomaticAlert } = require("../services/communication");
const { calculatePayrollEmployee, isEligibleForPayrollMonth, salaryAmounts } = require("../services/payrollCalculations");
const { createPayslipPdf, createPayslipZip } = require("../services/payrollDocuments");
const { isWithinEmployment } = require("../services/employment");
const { formatPayrollStatus } = require("../services/payrollStatus");

const respond = (res, data, status = 200) =>
  res.status(status).json({ success: true, data });
const idOf = (value) => String(value?._id || value || "");
const tenant = (req) => ({
  organizationId: req.user.organizationId,
  branchId: req.user.branchId || null,
});
const sendError = (res, error, fallback) => {
  const status = error.status || 500;
  if (status >= 500) {
    const location = error instanceof TypeError
      ? error.stack?.split("\n").slice(1, 3).map((line) => line.trim()).join(" <- ")
      : "";
    console.error(`[payroll] ${fallback}: ${error.code || error.name || "Error"}${location ? ` (${location})` : ""}`);
  }
  return res.status(status).json({
    success: false,
    message: status < 500 ? error.message : fallback,
    ...(error.action ? { action: error.action } : {}),
  });
};
const handler = (fallback, action) => async (req, res) => {
  try {
    return await action(req, res);
  } catch (error) {
    return sendError(res, error, fallback);
  }
};
const validationError = (message, status = 400) =>
  Object.assign(new Error(message), { status });
const objectId = (value, label) => {
  if (!mongoose.Types.ObjectId.isValid(value)) throw validationError(`Choose a valid ${label}`);
  return value;
};
const integerPaise = (value, label, { allowZero = true } = {}) => {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < (allowZero ? 0 : 1)) {
    throw validationError(`${label} must be a whole amount in paise`);
  }
  return number;
};
const validMonth = (value) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || ""));
const monthEnd = (month) => `${month}-${String(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()).padStart(2, "0")}`;
const employeeKey = (employeeType, employeeId) => `${employeeType}:${idOf(employeeId)}`;
const audit = (req, input) => writeAuditEntry({
  organizationId: req.user.organizationId,
  branchId: req.user.branchId || null,
  actorId: req.user.id,
  actorName: req.user.name,
  actorRole: req.user.roleName,
  ipAddress: req.ip,
  userAgent: req.get("user-agent"),
}, {
  module: "payroll",
  ...input,
});
const activeUser = { $or: [{ status: "active" }, { status: { $exists: false } }] };
const activeSalaryComponents = [
  { name: "Basic", type: "earning", calculation: "fixed_amount", taxable: true },
  { name: "HRA", type: "earning", calculation: "fixed_amount", taxable: true },
  { name: "Transport allowance", type: "earning", calculation: "fixed_amount", taxable: true },
  { name: "PF (employee)", type: "deduction", calculation: "percent_of_basic", statutoryKey: "pf_employee" },
  { name: "PF (employer)", type: "employer_contribution", calculation: "percent_of_basic", statutoryKey: "pf_employer" },
  { name: "ESI (employee)", type: "deduction", calculation: "percent_of_basic", statutoryKey: "esi_employee" },
  { name: "ESI (employer)", type: "employer_contribution", calculation: "percent_of_basic", statutoryKey: "esi_employer" },
  { name: "Professional tax", type: "deduction", calculation: "fixed_amount", statutoryKey: "professional_tax" },
  { name: "TDS (manual)", type: "deduction", calculation: "fixed_amount", statutoryKey: "tds_manual" },
  { name: "Advance recovery", type: "deduction", calculation: "fixed_amount", statutoryKey: "advance_recovery" },
];

const ensureComponents = async (req) => {
  const scope = tenant(req);
  await Promise.all(activeSalaryComponents.map((component) =>
    SalaryComponent.updateOne(
      { ...scope, name: component.name },
      {
        $setOnInsert: {
          name: component.name,
          type: component.type,
          calculation: component.calculation,
          taxable: component.taxable,
          statutoryKey: component.statutoryKey,
          active: true,
          defaultAmountPaise: 0,
          defaultRateBps: 0,
        },
      },
      { upsert: true, setDefaultsOnInsert: false },
    ),
  ));
  return SalaryComponent.find(scope).sort({ active: -1, name: 1 }).lean();
};

const employeeSnapshot = (employee, employeeType) => {
  const profile = employeeType === "teacher" ? employee.teacherProfile || {} : employee;
  return {
    employeeType,
    employeeId: employee._id,
    name: employee.name,
    employeeCode: profile.employeeId || "",
    designation: profile.designation || (employeeType === "teacher" ? "Teacher" : "Staff"),
    department: profile.department || "",
    joiningDate: profile.joiningDate || employee.joiningDate || null,
    leavingDate: profile.leavingDate || employee.leavingDate || null,
    status: employee.status || "active",
  };
};

const listActiveEmployees = async (req, month) => {
  const scope = tenant(req);
  const [teachers, staff] = await Promise.all([
    User.find({ ...scope, role: "teacher", ...activeUser })
      .select("name status teacherProfile.employeeId teacherProfile.designation teacherProfile.department teacherProfile.joiningDate teacherProfile.leavingDate")
      .sort({ name: 1 }).lean(),
    Staff.find({ ...scope, status: "active" })
      .select("name employeeId designation department joiningDate leavingDate status")
      .sort({ name: 1 }).lean(),
  ]);
  const employees = [
    ...teachers.map((employee) => employeeSnapshot(employee, "teacher")),
    ...staff.map((employee) => employeeSnapshot(employee, "staff")),
  ].filter((employee) => !month || isEligibleForPayrollMonth(employee, month));
  return employees.sort((a, b) => a.name.localeCompare(b.name));
};

const findEmployee = async (req, employeeType, employeeId) => {
  const scope = { ...tenant(req), _id: objectId(employeeId, "employee") };
  if (employeeType === "teacher") {
    const employee = await User.findOne({ ...scope, role: "teacher", ...activeUser })
      .select("name teacherProfile.employeeId teacherProfile.designation teacherProfile.department");
    if (employee) return employeeSnapshot(employee, "teacher");
  } else if (employeeType === "staff") {
    const employee = await Staff.findOne({ ...scope, status: "active" });
    if (employee) return employeeSnapshot(employee, "staff");
  } else {
    throw validationError("Employee type must be teacher or staff");
  }
  throw validationError("Employee not found in this branch", 404);
};

const maskValue = (value) => {
  const text = String(value || "");
  return text ? `****${text.slice(-4)}` : "";
};
const maskSensitiveSalary = (salary) => ({
  ...salary,
  bankAccount: {
    holderName: salary.bankAccount?.holderName || "",
    number: maskValue(salary.bankAccount?.number),
    ifsc: salary.bankAccount?.ifsc || "",
  },
  pan: maskValue(salary.pan),
});
const maskedRun = (run) => ({
  ...run,
  employees: (run.employees || []).map((employee) => ({
    ...employee,
    bankAccount: {
      holderName: employee.bankAccount?.holderName || "",
      number: maskValue(employee.bankAccount?.number),
      ifsc: employee.bankAccount?.ifsc || "",
    },
    pan: maskValue(employee.pan),
  })),
});

const settingsRecord = async (req) => {
  const scope = tenant(req);
  let settings = await PayrollSettings.findOne(scope);
  if (settings) return settings;
  try {
    settings = await PayrollSettings.create(scope);
  } catch (error) {
    if (error.code !== 11000) throw error;
    settings = await PayrollSettings.findOne(scope);
  }
  if (!settings) throw new Error("Payroll settings could not be initialized");
  return settings;
};

const requireAttendanceLock = async (req, month) => {
  const lock = await StaffAttendanceMonthLock.findOne({
    ...tenant(req),
    academicYearId: req.academicYear._id,
    month,
  }).lean();
  if (!lock) {
    throw Object.assign(
      new Error("Lock staff attendance for this month before starting payroll."),
      { status: 409, action: { label: `Lock attendance for ${month}`, path: "/staff-attendance" } },
    );
  }
  return lock;
};

const effectiveStatutorySettings = async (req, month) =>
  PayrollStatutorySettings.findOne({
    ...tenant(req),
    academicYearId: req.academicYear._id,
    effectiveFrom: { $lte: monthEnd(month) },
  }).sort({ effectiveFrom: -1 }).lean();

const auditRead = (req, entityType, entityId, summary, after = {}) =>
  audit(req, {
    action: "read",
    entityType,
    entityId,
    summary,
    after,
  });

exports.listEmployees = handler("Unable to load payroll employees", async (req, res) => {
  const employees = await listActiveEmployees(req);
  return respond(res, employees);
});

exports.listComponents = handler("Unable to load salary components", async (req, res) => {
  const components = await ensureComponents(req);
  await auditRead(req, "SalaryComponent", "catalog", "Viewed payroll salary component catalog", { count: components.length });
  return respond(res, components);
});

exports.saveComponent = handler("Unable to save salary component", async (req, res) => {
  const id = objectId(req.params.id, "salary component");
  const update = {};
  for (const field of ["name", "taxable", "active", "defaultAmountPaise", "defaultRateBps"]) {
    if (req.body?.[field] === undefined) continue;
    if (field === "name") {
      const name = String(req.body.name).trim();
      if (!name || name.length > 80) throw validationError("Component name is required and must be under 80 characters");
      update.name = name;
    } else if (field === "taxable" || field === "active") {
      update[field] = Boolean(req.body[field]);
    } else if (field === "defaultAmountPaise") {
      update[field] = integerPaise(req.body[field], "Default amount");
    } else {
      const rate = integerPaise(req.body[field], "Default rate");
      if (rate > 10000) throw validationError("Default rate cannot exceed 10000 basis points");
      update[field] = rate;
    }
  }
  const component = await SalaryComponent.findOneAndUpdate(
    { _id: id, ...tenant(req) },
    { $set: update },
    { returnDocument: "after", runValidators: true },
  ).lean();
  if (!component) throw validationError("Salary component not found", 404);
  await audit(req, {
    action: "update",
    entityType: "SalaryComponent",
    entityId: id,
    summary: "Updated payroll salary component settings",
    after: { active: component.active, componentType: component.type },
  });
  return respond(res, component);
});

exports.listSalaryStructures = handler("Unable to load salary structures", async (req, res) => {
  const employees = await listActiveEmployees(req);
  const employeeIds = employees.map(({ employeeId }) => employeeId);
  const salaries = employeeIds.length
    ? await EmployeeSalary.find({
      ...tenant(req),
      employeeId: { $in: employeeIds },
      effectiveFrom: { $lte: new Date().toISOString().slice(0, 10) },
    }).sort({ effectiveFrom: -1 }).lean()
    : [];
  const latest = new Map();
  salaries.forEach((salary) => {
    const key = employeeKey(salary.employeeType, salary.employeeId);
    if (!latest.has(key)) latest.set(key, salary);
  });
  const rows = employees.map((employee) => {
    const salary = latest.get(employeeKey(employee.employeeType, employee.employeeId));
    return {
      ...employee,
      status: formatPayrollStatus(salary ? "active" : "structure_missing"),
      effectiveFrom: salary?.effectiveFrom || null,
      grossPaise: salary?.grossPaise ?? null,
      bankAccount: { holderName: salary?.bankAccount?.holderName || "", number: maskValue(salary?.bankAccount?.number), ifsc: salary?.bankAccount?.ifsc || "" },
      pan: maskValue(salary?.pan),
      missingBankDetails: salary
        ? !salary.bankAccount?.holderName || !salary.bankAccount?.number || !salary.bankAccount?.ifsc
        : true,
    };
  });
  await auditRead(req, "EmployeeSalary", "salary-sheet", "Viewed branch salary structure sheet", { employees: rows.length });
  return respond(res, rows);
});

exports.getSalaryHistory = handler("Unable to load employee salary history", async (req, res) => {
  const { employeeType, employeeId } = req.params;
  const employee = await findEmployee(req, employeeType, employeeId);
  const history = await EmployeeSalary.find({
    ...tenant(req),
    employeeType,
    employeeId: employee.employeeId,
  }).sort({ effectiveFrom: -1, createdAt: -1 }).lean();
  await auditRead(req, "EmployeeSalary", employee.employeeId, "Viewed employee salary structure and revision history", { revisions: history.length });
  return respond(res, { employee, history });
});

exports.createSalaryRevision = handler("Unable to save employee salary structure", async (req, res) => {
  const employee = await findEmployee(req, req.body?.employeeType, req.body?.employeeId);
  const effectiveFrom = String(req.body?.effectiveFrom || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom) || Number.isNaN(Date.parse(`${effectiveFrom}T00:00:00Z`))) {
    throw validationError("Choose a valid effective date");
  }
  const grossPaise = integerPaise(req.body?.grossPaise, "Gross salary");
  if (!Array.isArray(req.body?.components) || !req.body.components.length) {
    throw validationError("Add at least one salary component");
  }
  const componentIds = [...new Set(req.body.components.map((item) => objectId(item.componentId, "salary component")))];
  const components = await SalaryComponent.find({
    ...tenant(req),
    _id: { $in: componentIds },
    active: true,
  }).lean();
  if (components.length !== componentIds.length) throw validationError("A salary component is unavailable in this branch");
  const byId = new Map(components.map((component) => [idOf(component._id), component]));
  const salaryComponents = req.body.components.map((item) => {
    const component = byId.get(idOf(item.componentId));
    if (component.calculation === "fixed_amount") {
      return {
        componentId: component._id,
        name: component.name,
        type: component.type,
        calculation: component.calculation,
        amountPaise: integerPaise(item.amountPaise, `${component.name} amount`),
        rateBps: 0,
        taxable: component.taxable,
        statutoryKey: component.statutoryKey,
      };
    }
    const rateBps = integerPaise(item.rateBps, `${component.name} rate`);
    if (rateBps > 10000) throw validationError(`${component.name} rate cannot exceed 10000 basis points`);
    return {
      componentId: component._id,
      name: component.name,
      type: component.type,
      calculation: component.calculation,
      amountPaise: 0,
      rateBps,
      taxable: component.taxable,
      statutoryKey: component.statutoryKey,
    };
  });
  const computedGross = salaryAmounts({ components: salaryComponents }).grossPaise;
  if (computedGross !== grossPaise) {
    throw validationError("Gross salary must equal the total of the earning components");
  }
  const bank = req.body?.bankAccount || {};
  const bankAccount = {
    holderName: String(bank.holderName || "").trim().slice(0, 100),
    number: String(bank.number || "").replace(/\s/g, "").slice(0, 40),
    ifsc: String(bank.ifsc || "").trim().toUpperCase().slice(0, 20),
  };
  const paymentMode = req.body?.paymentMode || "bank_transfer";
  if (!["bank_transfer", "cash", "cheque", "other"].includes(paymentMode)) {
    throw validationError("Choose a supported payment mode");
  }
  const salary = await EmployeeSalary.create({
    ...tenant(req),
    academicYearId: req.academicYear._id,
    employeeType: employee.employeeType,
    employeeId: employee.employeeId,
    effectiveFrom,
    grossPaise,
    components: salaryComponents,
    bankAccount,
    pan: String(req.body?.pan || "").trim().toUpperCase().slice(0, 20),
    pfNumber: String(req.body?.pfNumber || "").trim().slice(0, 40),
    esiNumber: String(req.body?.esiNumber || "").trim().slice(0, 40),
    paymentMode,
    createdBy: req.user.id,
  });
  await audit(req, {
    action: "create",
    entityType: "EmployeeSalary",
    entityId: salary._id,
    summary: "Created employee salary revision",
    after: { employeeId: employee.employeeId, effectiveFrom, componentCount: salaryComponents.length },
  });
  return respond(res, { _id: salary._id, employeeId: employee.employeeId, effectiveFrom }, 201);
});

exports.getStatutorySettings = handler("Unable to load statutory settings", async (req, res) => {
  const settings = await PayrollStatutorySettings.find({
    ...tenant(req),
    academicYearId: req.academicYear._id,
  }).sort({ effectiveFrom: -1 }).lean();
  await auditRead(req, "PayrollStatutorySettings", "settings", "Viewed statutory payroll settings", { revisions: settings.length });
  return respond(res, settings);
});

exports.saveStatutorySettings = handler("Unable to save statutory settings", async (req, res) => {
  const body = req.body || {};
  const effectiveFrom = String(body.effectiveFrom || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom) || Number.isNaN(Date.parse(`${effectiveFrom}T00:00:00Z`))) {
    throw validationError("Choose a valid effective date");
  }
  const rates = {};
  for (const field of ["pfEmployeeRateBps", "pfEmployerRateBps", "esiEmployeeRateBps", "esiEmployerRateBps"]) {
    rates[field] = integerPaise(body[field] ?? 0, field);
    if (rates[field] > 10000) throw validationError(`${field} cannot exceed 10000 basis points`);
  }
  const ceilings = {};
  for (const field of ["pfWageCeilingPaise", "esiWageCeilingPaise"]) {
    ceilings[field] = body[field] === "" || body[field] == null
      ? null
      : integerPaise(body[field], field);
  }
  const slabs = body.professionalTaxSlabs || [];
  if (!Array.isArray(slabs)) throw validationError("Professional tax slabs must be a list");
  const professionalTaxSlabs = slabs.map((slab, index) => {
    const fromPaise = integerPaise(slab.fromPaise, `Slab ${index + 1} lower amount`);
    const toPaise = slab.toPaise === "" || slab.toPaise == null
      ? null
      : integerPaise(slab.toPaise, `Slab ${index + 1} upper amount`);
    if (toPaise != null && toPaise < fromPaise) throw validationError(`Slab ${index + 1} has an invalid upper amount`);
    return {
      fromPaise,
      toPaise,
      amountPaise: integerPaise(slab.amountPaise, `Slab ${index + 1} tax`),
    };
  });
  const settings = await PayrollStatutorySettings.findOneAndUpdate(
    { ...tenant(req), academicYearId: req.academicYear._id, effectiveFrom },
    {
      $set: {
        ...rates,
        ...ceilings,
        professionalTaxSlabs,
        note: "Confirm these rates with your accountant.",
      },
    },
    { upsert: true, returnDocument: "after", runValidators: true },
  ).lean();
  await audit(req, {
    action: "update",
    entityType: "PayrollStatutorySettings",
    entityId: settings._id,
    summary: "Updated effective-dated payroll statutory settings",
    after: { effectiveFrom, professionalTaxSlabCount: professionalTaxSlabs.length },
  });
  return respond(res, settings);
});

exports.getPayrollSettings = handler("Unable to load payroll settings", async (req, res) => {
  const settings = await settingsRecord(req);
  return respond(res, settings);
});

exports.savePayrollSettings = handler("Unable to save payroll settings", async (req, res) => {
  const settings = await PayrollSettings.findOneAndUpdate(
    tenant(req),
    {
      $set: {
        releasePayslipsOnApproval: Boolean(req.body?.releasePayslipsOnApproval),
        bankCsvNarration: String(req.body?.bankCsvNarration || "Salary {month}").trim().slice(0, 100),
      },
    },
    { upsert: true, returnDocument: "after", runValidators: true },
  ).lean();
  await audit(req, {
    action: "update",
    entityType: "PayrollSettings",
    entityId: settings._id,
    summary: "Updated payroll release and bank export settings",
    after: { releasePayslipsOnApproval: settings.releasePayslipsOnApproval },
  });
  return respond(res, settings);
});

exports.listAdvances = handler("Unable to load advances", async (req, res) => {
  const advances = await PayrollAdvance.find({
    ...tenant(req),
    ...(req.query.status && ["active", "closed"].includes(req.query.status)
      ? { status: req.query.status }
      : {}),
  }).sort({ createdAt: -1 }).lean();
  const employees = await listActiveEmployees(req);
  const byKey = new Map(employees.map((employee) => [
    employeeKey(employee.employeeType, employee.employeeId),
    employee,
  ]));
  const rows = advances.map((advance) => ({
    ...advance,
    status: formatPayrollStatus(advance.status),
    employee: byKey.get(employeeKey(advance.employeeType, advance.employeeId)) || null,
  }));
  await auditRead(req, "PayrollAdvance", "advances", "Viewed payroll advances", { count: rows.length });
  return respond(res, rows);
});

exports.createAdvance = handler("Unable to create advance", async (req, res) => {
  const employee = await findEmployee(req, req.body?.employeeType, req.body?.employeeId);
  const amountPaise = integerPaise(req.body?.amountPaise, "Advance amount", { allowZero: false });
  const monthlyInstallmentPaise = integerPaise(req.body?.monthlyInstallmentPaise, "Monthly installment", { allowZero: false });
  if (monthlyInstallmentPaise > amountPaise) throw validationError("Monthly installment cannot exceed the advance amount");
  const startMonth = String(req.body?.startMonth || "");
  if (!validMonth(startMonth)) throw validationError("Choose a valid start month");
  const reason = String(req.body?.reason || "").trim();
  if (!reason || reason.length > 500) throw validationError("Advance reason is required and must be under 500 characters");
  const advance = await PayrollAdvance.create({
    ...tenant(req),
    academicYearId: req.academicYear._id,
    employeeType: employee.employeeType,
    employeeId: employee.employeeId,
    reason,
    amountPaise,
    monthlyInstallmentPaise,
    balancePaise: amountPaise,
    startMonth,
    createdBy: req.user.id,
  });
  await audit(req, {
    action: "create",
    entityType: "PayrollAdvance",
    entityId: advance._id,
    summary: "Created employee advance schedule",
    after: { employeeId: employee.employeeId, startMonth },
  });
  return respond(res, advance, 201);
});

exports.closeAdvance = handler("Unable to close advance", async (req, res) => {
  const reason = String(req.body?.reason || "").trim();
  if (!reason || reason.length > 500) throw validationError("A reason is required to close an advance early");
  const advance = await PayrollAdvance.findOneAndUpdate(
    { _id: objectId(req.params.id, "advance"), ...tenant(req), status: "active" },
    { $set: { status: "closed", balancePaise: 0, closedAt: new Date(), closeReason: reason } },
    { returnDocument: "after", runValidators: true },
  ).lean();
  if (!advance) throw validationError("Active advance not found", 404);
  await audit(req, {
    action: "update",
    entityType: "PayrollAdvance",
    entityId: advance._id,
    summary: "Closed employee advance early",
    after: { employeeId: advance.employeeId, reason },
  });
  return respond(res, advance);
});

exports.listRuns = handler("Unable to load payroll runs", async (req, res) => {
  const runs = await PayrollRun.find({
    ...tenant(req),
    academicYearId: req.academicYear._id,
  }).sort({ month: -1 }).lean();
  await auditRead(req, "PayrollRun", "runs", "Viewed payroll run register", { count: runs.length });
  return respond(res, runs.map(maskedRun));
});

exports.createRun = handler("Unable to start payroll run", async (req, res) => {
  const month = String(req.body?.month || "");
  if (!validMonth(month)) throw validationError("Choose a valid payroll month");
  await requireAttendanceLock(req, month);
  const daysInMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  try {
    const run = await PayrollRun.create({
      ...tenant(req),
      academicYearId: req.academicYear._id,
      month,
      daysInMonth,
      createdBy: req.user.id,
      status: "draft",
    });
    await audit(req, {
      action: "create",
      entityType: "PayrollRun",
      entityId: run._id,
      summary: "Started a payroll run",
      after: { month, status: run.status },
    });
    return respond(res, run, 201);
  } catch (error) {
    if (error.code === 11000) throw validationError("A payroll run already exists for this month", 409);
    throw error;
  }
});

const runForTenant = async (req) => {
  const run = await PayrollRun.findOne({
    _id: objectId(req.params.id, "payroll run"),
    ...tenant(req),
    academicYearId: req.academicYear._id,
  });
  if (!run) throw validationError("Payroll run not found in this branch", 404);
  return run;
};

exports.getRun = handler("Unable to load payroll run", async (req, res) => {
  const run = await runForTenant(req);
  await auditRead(req, "PayrollRun", run._id, "Viewed payroll run details", { month: run.month, status: run.status });
  return respond(res, maskedRun(run.toObject()));
});

exports.addOneTimeItem = handler("Unable to add payroll item", async (req, res) => {
  const run = await runForTenant(req);
  if (!["draft", "calculated"].includes(run.status)) throw validationError("Approved payroll runs cannot be edited", 409);
  const employeeType = req.body?.employeeType;
  const employeeId = objectId(req.body?.employeeId, "employee");
  if (!["teacher", "staff"].includes(employeeType)) throw validationError("Employee type must be teacher or staff");
  const employee = run.employees.find((item) =>
    item.employeeType === employeeType && idOf(item.employeeId) === idOf(employeeId));
  if (!employee) throw validationError("Employee is not included in this payroll run", 404);
  const type = req.body?.type;
  if (!["bonus", "arrears", "deduction", "reimbursement"].includes(type)) {
    throw validationError("Choose a supported one-time item type");
  }
  const amountPaise = integerPaise(req.body?.amountPaise, "One-time item", { allowZero: false });
  const reason = String(req.body?.reason || "").trim();
  if (!reason || reason.length > 500) throw validationError("A reason is required for every one-time payroll item");
  if (employee.oneTimeItems == null) employee.oneTimeItems = [];
  if (!Array.isArray(employee.oneTimeItems)) {
    throw validationError("Stored one-time payroll items are invalid for this employee. Contact an administrator.", 409);
  }
  employee.oneTimeItems.push({ type, amountPaise, reason, createdBy: req.user.id });
  run.status = "draft";
  await run.save();
  await audit(req, {
    action: "update",
    entityType: "PayrollRun",
    entityId: run._id,
    summary: "Added a reasoned one-time payroll item",
    after: { month: run.month, employeeId, itemType: type },
  });
  return respond(res, maskedRun(run.toObject()));
});

const calculateRunRows = async (req, run) => {
  await requireAttendanceLock(req, run.month);
  const employees = await listActiveEmployees(req, run.month);
  const ids = employees.map(({ employeeId }) => employeeId);
  const start = `${run.month}-01`;
  const end = monthEnd(run.month);
  const [attendance, approvedLeaveRecords, salaryRecords, advances, statutory, dayOffs] = await Promise.all([
    StaffAttendance.find({
      ...tenant(req),
      academicYearId: run.academicYearId,
      date: { $gte: start, $lte: end },
      employeeId: { $in: ids },
    }).lean(),
    LeaveRequest.find({
      ...tenant(req),
      academicYearId: run.academicYearId,
      status: "approved",
      fromDate: { $lte: end },
      toDate: { $gte: start },
      employeeId: { $in: ids },
    }).populate("leaveTypeId", "paid").lean(),
    EmployeeSalary.find({
      ...tenant(req),
      employeeId: { $in: ids },
      effectiveFrom: { $lte: end },
    }).sort({ effectiveFrom: -1 }).lean(),
    PayrollAdvance.find({
      ...tenant(req),
      status: "active",
      startMonth: { $lte: run.month },
      employeeId: { $in: ids },
    }).sort({ createdAt: 1 }).lean(),
    effectiveStatutorySettings(req, run.month),
    getDaysOff({
      organizationId: req.user.organizationId,
      branchId: req.user.branchId || null,
      academicYearId: run.academicYearId,
      fromDate: start,
      toDate: end,
    }),
  ]);
  const salaryByKey = new Map();
  salaryRecords.forEach((salary) => {
    const key = employeeKey(salary.employeeType, salary.employeeId);
    if (!salaryByKey.has(key)) salaryByKey.set(key, salary);
  });
  const attendanceByKey = new Map();
  attendance.forEach((record) => {
    const key = employeeKey(record.employeeType, record.employeeId);
    if (!attendanceByKey.has(key)) attendanceByKey.set(key, []);
    attendanceByKey.get(key).push(record);
  });
  const leavesByKey = new Map();
  approvedLeaveRecords.forEach((leave) => {
    const key = employeeKey(leave.employeeType, leave.employeeId);
    if (!leavesByKey.has(key)) leavesByKey.set(key, []);
    leavesByKey.get(key).push({
      ...leave,
      paid: Boolean(leave.leaveTypeId?.paid),
    });
  });
  const advancesByKey = new Map();
  advances.forEach((advance) => {
    const key = employeeKey(advance.employeeType, advance.employeeId);
    if (!advancesByKey.has(key)) advancesByKey.set(key, []);
    advancesByKey.get(key).push(advance);
  });
  const existingRows = new Map(run.employees.map((row) => [
    employeeKey(row.employeeType, row.employeeId),
    row,
  ]));
  return employees.map((employee) => {
    const key = employeeKey(employee.employeeType, employee.employeeId);
    const salary = salaryByKey.get(key);
    const existing = existingRows.get(key);
    if (existing?.oneTimeItems != null && !Array.isArray(existing.oneTimeItems)) {
      throw validationError(`Stored one-time payroll items are invalid for ${employee.name}. Contact an administrator.`, 409);
    }
    const calculation = calculatePayrollEmployee({
      month: run.month,
      salary,
      attendance: attendanceByKey.get(key) || [],
      dayOffs,
      approvedLeaves: leavesByKey.get(key) || [],
      advances: advancesByKey.get(key) || [],
      statutorySettings: statutory || {},
      oneTimeItems: existing?.oneTimeItems || [],
      employee,
    });
    return {
      employeeType: employee.employeeType,
      employeeId: employee.employeeId,
      name: employee.name,
      employeeCode: employee.employeeCode,
      designation: employee.designation,
      department: employee.department,
      paidDayHalfUnits: calculation.paidDayHalfUnits,
      lopDayHalfUnits: calculation.lopDayHalfUnits,
      grossPaise: calculation.grossPaise,
      deductionsPaise: calculation.deductionsPaise,
      netPaise: calculation.netPaise,
      earnings: calculation.earnings,
      deductions: calculation.deductions,
      employerContributions: calculation.employerContributions,
      oneTimeItems: existing?.oneTimeItems || [],
      recoveredAdvances: calculation.recoveredAdvances,
      bankAccount: salary?.bankAccount || {},
      pan: salary?.pan || "",
      paymentMode: salary?.paymentMode || "bank_transfer",
      warnings: [
        ...calculation.warnings,
        ...(salary && (!salary.bankAccount?.holderName || !salary.bankAccount?.number || !salary.bankAccount?.ifsc)
          ? ["Bank details missing"]
          : []),
      ],
      paymentStatus: existing?.paymentStatus || "unpaid",
      paymentDate: existing?.paymentDate || null,
      paidMode: existing?.paidMode || "",
      recoveryAppliedAt: existing?.recoveryAppliedAt || null,
    };
  });
};

exports.calculateRun = handler("Unable to calculate payroll run", async (req, res) => {
  const run = await runForTenant(req);
  if (!["draft", "calculated"].includes(run.status)) throw validationError("Only draft payroll runs can be calculated", 409);
  const rows = await calculateRunRows(req, run);
  run.employees = rows;
  run.totalGrossPaise = rows.reduce((sum, row) => sum + row.grossPaise, 0);
  run.totalDeductionsPaise = rows.reduce((sum, row) => sum + row.deductionsPaise, 0);
  run.totalNetPaise = rows.reduce((sum, row) => sum + row.netPaise, 0);
  run.status = "calculated";
  await run.save();
  await audit(req, {
    action: "update",
    entityType: "PayrollRun",
    entityId: run._id,
    summary: "Calculated payroll from locked attendance and approved leave",
    after: { month: run.month, status: run.status, employeeCount: rows.length },
  });
  return respond(res, maskedRun(run.toObject()));
});

exports.approveRun = handler("Unable to approve payroll run", async (req, res) => {
  if (!["Branch Admin", "Org Admin"].includes(req.user.roleName)) {
    throw validationError("Only a Branch Admin or Org Admin can approve payroll", 403);
  }
  const run = await runForTenant(req);
  if (run.status !== "calculated") throw validationError("Calculate a payroll run before approval", 409);
  if (!run.employees.length) throw validationError("There are no employees in this payroll run", 409);
  const blocking = run.employees.filter((employee) =>
    employee.warnings.some((warning) =>
      warning === "Salary structure missing" || warning === "Net pay is negative"));
  if (blocking.length) {
    throw validationError("Resolve missing salary structures and negative net pay before approval", 409);
  }
  run.status = "approved";
  run.approvedBy = req.user.id;
  run.approvedAt = new Date();
  await run.save();
  await audit(req, {
    action: "update",
    entityType: "PayrollRun",
    entityId: run._id,
    summary: "Approved payroll run",
    after: { month: run.month, status: run.status, employeeCount: run.employees.length },
  });
  await notifyPayslipsReady(req, run);
  return respond(res, maskedRun(run.toObject()));
});

const notifyPayslipsReady = async (req, run, { force = false } = {}) => {
  const settings = await settingsRecord(req);
  if (!settings.releasePayslipsOnApproval && !force) return;
  const staffIds = run.employees
    .filter((employee) => employee.employeeType === "staff")
    .map((employee) => employee.employeeId);
  const teacherIds = run.employees
    .filter((employee) => employee.employeeType === "teacher")
    .map((employee) => employee.employeeId);
  const [staffUsers, teachers] = await Promise.all([
    staffIds.length
      ? Staff.find({ ...tenant(req), _id: { $in: staffIds } }).select("userId").lean()
      : [],
    teacherIds.length
      ? User.find({ ...tenant(req), _id: { $in: teacherIds } }).select("_id name email phone role").lean()
      : [],
  ]);
  const staffUserIds = staffUsers.map((staff) => staff.userId).filter(Boolean);
  const staffUserData = staffUserIds.length
    ? await User.find({ ...tenant(req), _id: { $in: staffUserIds } }).select("_id name email phone role").lean()
    : [];
  const recipients = [...teachers, ...staffUserData];
  if (!recipients.length) return;
  const alertKey = "payroll_payslip_ready";
  const alerts = await getCommunicationSettings(req.user.organizationId, req.user.branchId || null);
  const alert = alerts.find((item) => item.key === alertKey);
  const title = `Payslip for ${run.month} is ready`;
  if (alert?.enabled && alert.channels.includes("inApp")) {
    await createUserNotifications({
      recipientIds: recipients.map(({ _id }) => _id),
      category: "payroll",
      title,
      message: `Your payslip is ready to view in My HR. Payroll status: ${formatPayrollStatus(run.status)}.`,
      link: `/my-hr?payslip=${run._id}`,
      organizationId: req.user.organizationId,
      branchId: req.user.branchId || null,
      io: req.app.get("io"),
    });
  }
  if (alert?.enabled && alert.channels.includes("email")) {
    await queueAutomaticAlert({
      organizationId: req.user.organizationId,
      branchId: req.user.branchId || null,
      academicYearId: run.academicYearId,
      key: alertKey,
      alertKey: `payroll-payslip:${run._id}`,
      recipients: recipients.map((user) => ({
        userId: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
      })),
      title,
      variables: { month: run.month },
      channels: ["email"],
      externalOnly: true,
      io: req.app.get("io"),
    });
  }
};

exports.reopenRun = handler("Unable to reopen payroll run", async (req, res) => {
  if (req.user.roleName !== "Org Admin") throw validationError("Only an Org Admin can reopen payroll", 403);
  const reason = String(req.body?.reason || "").trim();
  if (!reason || reason.length > 500) throw validationError("A reason is required to reopen payroll");
  const run = await runForTenant(req);
  if (run.status !== "approved") throw validationError("Only an unpaid approved run can be reopened", 409);
  run.status = "draft";
  run.approvedBy = null;
  run.approvedAt = null;
  run.reopenedReason = reason;
  run.employees.forEach((employee) => {
    employee.paymentStatus = "unpaid";
    employee.paymentDate = null;
    employee.paidMode = "";
    employee.recoveryAppliedAt = null;
  });
  await run.save();
  await audit(req, {
    action: "update",
    entityType: "PayrollRun",
    entityId: run._id,
    summary: "Reopened approved payroll run",
    after: { month: run.month, status: run.status, reason },
  });
  return respond(res, maskedRun(run.toObject()));
});

exports.cancelRun = handler("Unable to cancel payroll run", async (req, res) => {
  const run = await runForTenant(req);
  if (!["draft", "calculated"].includes(run.status)) throw validationError("Only draft or calculated runs can be cancelled", 409);
  run.status = "cancelled";
  await run.save();
  await audit(req, {
    action: "update",
    entityType: "PayrollRun",
    entityId: run._id,
    summary: "Cancelled payroll run",
    after: { month: run.month, status: run.status },
  });
  return respond(res, run);
});

const applyAdvanceRecovery = async (req, employee, now) => {
  if (employee.recoveryAppliedAt) return;
  for (const recovered of employee.recoveredAdvances || []) {
    const advance = await PayrollAdvance.findOneAndUpdate(
      {
        _id: recovered.advanceId,
        ...tenant(req),
        status: "active",
        balancePaise: { $gte: recovered.amountPaise },
      },
      { $inc: { balancePaise: -recovered.amountPaise } },
      { returnDocument: "after" },
    );
    if (advance && advance.balancePaise === 0) {
      await PayrollAdvance.updateOne(
        { _id: advance._id, ...tenant(req), status: "active" },
        { $set: { status: "closed", closedAt: now } },
      );
    }
  }
  employee.recoveryAppliedAt = now;
};

exports.markPaid = handler("Unable to record payroll payment", async (req, res) => {
  const run = await runForTenant(req);
  if (!["approved", "paid"].includes(run.status)) throw validationError("Only approved payroll can be marked paid", 409);
  const wasPaid = run.status === "paid";
  const paymentDate = req.body?.paymentDate ? new Date(req.body.paymentDate) : new Date();
  if (Number.isNaN(paymentDate.getTime())) throw validationError("Choose a valid payment date");
  const mode = req.body?.mode || "bank_transfer";
  if (!["bank_transfer", "cash", "cheque", "other"].includes(mode)) {
    throw validationError("Choose a supported payment mode");
  }
  const employeeId = req.body?.employeeId
    ? objectId(req.body.employeeId, "employee")
    : null;
  const employeeType = req.body?.employeeType || "";
  const selected = employeeId
    ? run.employees.filter((employee) =>
      idOf(employee.employeeId) === idOf(employeeId) &&
      (!employeeType || employee.employeeType === employeeType))
    : run.employees;
  if (!selected.length) throw validationError("Employee is not included in this payroll run", 404);
  const paidAt = new Date();
  for (const employee of selected) {
    if (employee.paymentStatus === "paid") continue;
    employee.paymentStatus = "paid";
    employee.paymentDate = paymentDate;
    employee.paidMode = mode;
    await applyAdvanceRecovery(req, employee, paidAt);
  }
  run.status = run.employees.every((employee) => employee.paymentStatus === "paid") ? "paid" : "approved";
  await run.save();
  await audit(req, {
    action: "update",
    entityType: "PayrollRun",
    entityId: run._id,
    summary: "Recorded payroll payment",
    after: {
      month: run.month,
      status: run.status,
      employeeCount: selected.length,
      paymentDate: paymentDate.toISOString().slice(0, 10),
      mode,
    },
  });
  if (!wasPaid && run.status === "paid") {
    const settings = await settingsRecord(req);
    if (!settings.releasePayslipsOnApproval) await notifyPayslipsReady(req, run, { force: true });
  }
  return respond(res, maskedRun(run.toObject()));
});

const csvCell = (value) => {
  let text = value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};
const toCsv = (rows) => {
  const fields = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return [fields.map(csvCell).join(","), ...rows.map((row) => fields.map((field) => csvCell(row[field])).join(","))].join("\r\n");
};
const sendCsv = (res, filename, rows) => {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  return res.status(200).send(toCsv(rows));
};

exports.exportBankCsv = handler("Unable to export bank transfer file", async (req, res) => {
  const run = await runForTenant(req);
  if (!["approved", "paid"].includes(run.status)) throw validationError("Approve payroll before creating a bank transfer file", 409);
  const settings = await settingsRecord(req);
  const rows = run.employees.map((employee) => ({
    employeeName: employee.name,
    accountNumber: employee.bankAccount?.number || "",
    ifsc: employee.bankAccount?.ifsc || "",
    netAmountPaise: employee.netPaise,
    narration: settings.bankCsvNarration.replace(/\{month\}/g, run.month),
  }));
  rows.push({
    employeeName: "TOTAL",
    accountNumber: "",
    ifsc: "",
    netAmountPaise: run.employees.reduce((total, employee) => total + employee.netPaise, 0),
    narration: `Payroll total ${run.month}`,
  });
  await audit(req, {
    action: "export",
    entityType: "PayrollRun",
    entityId: run._id,
    summary: "Exported payroll bank transfer CSV",
    after: { month: run.month, employeeCount: run.employees.length },
  });
  return sendCsv(res, `payroll-${run.month}-bank-transfer.csv`, rows);
});

const reportRows = async (req, report, month) => {
  if (report === "advances") {
    const advances = await PayrollAdvance.find(tenant(req)).sort({ createdAt: -1 }).lean();
    return advances.map(({ employeeType, employeeId, reason, amountPaise, monthlyInstallmentPaise, balancePaise, startMonth, status }) => ({
      employeeType, employeeId, reason, amountPaise, monthlyInstallmentPaise, balancePaise, startMonth, status: formatPayrollStatus(status),
    }));
  }
  if (report === "salary_revisions") {
    const salaries = await EmployeeSalary.find(tenant(req)).sort({ effectiveFrom: -1 }).lean();
    return salaries.map((salary) => ({
      employeeType: salary.employeeType,
      employeeId: salary.employeeId,
      effectiveFrom: salary.effectiveFrom,
      grossPaise: salary.grossPaise,
      componentCount: salary.components.length,
      bankLast4: String(salary.bankAccount?.number || "").slice(-4),
    }));
  }
  if (!validMonth(month)) throw validationError("Choose a valid payroll month");
  const run = await PayrollRun.findOne({
    ...tenant(req),
    academicYearId: req.academicYear._id,
    month,
    status: { $in: ["approved", "paid"] },
  }).lean();
  if (!run) throw validationError("No approved payroll run exists for this month", 404);
  const register = run.employees || [];
  if (report === "department_cost") {
    const totals = new Map();
    register.forEach((employee) => {
      const current = totals.get(employee.department || "Unassigned") || 0;
      totals.set(employee.department || "Unassigned", current + employee.grossPaise);
    });
    return [...totals].map(([department, grossPaise]) => ({ department, grossPaise }));
  }
  if (report === "pf_esi") {
    return register.map((employee) => ({
      employeeName: employee.name,
      employeeId: employee.employeeCode,
      employeePFPaise: employee.deductions.filter((item) => item.name === "PF (employee)").reduce((sum, item) => sum + item.amountPaise, 0),
      employerPFPaise: employee.employerContributions.filter((item) => item.name === "PF (employer)").reduce((sum, item) => sum + item.amountPaise, 0),
      employeeESIPaise: employee.deductions.filter((item) => item.name === "ESI (employee)").reduce((sum, item) => sum + item.amountPaise, 0),
      employerESIPaise: employee.employerContributions.filter((item) => item.name === "ESI (employer)").reduce((sum, item) => sum + item.amountPaise, 0),
    }));
  }
  if (report === "professional_tax") {
    return register.map((employee) => ({
      employeeName: employee.name,
      employeeId: employee.employeeCode,
      professionalTaxPaise: employee.deductions.filter((item) => item.name === "Professional tax").reduce((sum, item) => sum + item.amountPaise, 0),
    }));
  }
  if (report === "attendance_vs_pay") {
    return register.map((employee) => ({
      employeeName: employee.name,
      employeeId: employee.employeeCode,
      paidDays: employee.paidDayHalfUnits / 2,
      lopDays: employee.lopDayHalfUnits / 2,
      grossPaise: employee.grossPaise,
      netPaise: employee.netPaise,
    }));
  }
  return register.map((employee) => ({
    employeeName: employee.name,
    employeeId: employee.employeeCode,
    department: employee.department,
    paidDays: employee.paidDayHalfUnits / 2,
    lopDays: employee.lopDayHalfUnits / 2,
    grossPaise: employee.grossPaise,
    deductionsPaise: employee.deductionsPaise,
    netPaise: employee.netPaise,
    paymentStatus: formatPayrollStatus(employee.paymentStatus),
  }));
};

exports.getReports = handler("Unable to load payroll report", async (req, res) => {
  const report = String(req.query.report || "payroll_register");
  const allowed = ["payroll_register", "department_cost", "pf_esi", "professional_tax", "advances", "salary_revisions", "attendance_vs_pay"];
  if (!allowed.includes(report)) throw validationError("Choose a supported payroll report");
  const rows = await reportRows(req, report, String(req.query.month || ""));
  await auditRead(req, "PayrollReport", report, "Viewed payroll report", { report, rowCount: rows.length });
  return respond(res, rows);
});

exports.exportReport = handler("Unable to export payroll report", async (req, res) => {
  const report = String(req.query.report || "payroll_register");
  const allowed = ["payroll_register", "department_cost", "pf_esi", "professional_tax", "advances", "salary_revisions", "attendance_vs_pay"];
  if (!allowed.includes(report)) throw validationError("Choose a supported payroll report");
  const rows = await reportRows(req, report, String(req.query.month || ""));
  await audit(req, {
    action: "export",
    entityType: "PayrollReport",
    entityId: report,
    summary: "Exported payroll report",
    after: { report, month: req.query.month || "", rowCount: rows.length },
  });
  return sendCsv(res, `payroll-${report}-${req.query.month || "all"}.csv`, rows);
});

const findOwnEmployee = async (req) => {
  const scope = tenant(req);
  if (req.user.role === "teacher") {
    return { employeeType: "teacher", employeeId: req.user.id };
  }
  if (req.user.role === "staff") {
    const staff = await Staff.findOne({ ...scope, userId: req.user.id, status: "active" }).select("_id").lean();
    if (staff) return { employeeType: "staff", employeeId: staff._id };
  }
  throw validationError("Employee payslips are only available to teachers and staff", 403);
};

const visibleToEmployee = async (req, run) => {
  const own = await findOwnEmployee(req);
  const row = run.employees.find((employee) =>
    employee.employeeType === own.employeeType && idOf(employee.employeeId) === idOf(own.employeeId));
  if (!row) throw validationError("Payslip not found", 404);
  const settings = await settingsRecord(req);
  const released = settings.releasePayslipsOnApproval
    ? ["approved", "paid"].includes(run.status)
    : run.status === "paid";
  if (!released) throw validationError("This payslip is not available yet", 404);
  return row;
};

exports.listMyPayslips = handler("Unable to load your payslips", async (req, res) => {
  const own = await findOwnEmployee(req);
  const settings = await settingsRecord(req);
  const statuses = settings.releasePayslipsOnApproval ? ["approved", "paid"] : ["paid"];
  const runs = await PayrollRun.find({
    ...tenant(req),
    status: { $in: statuses },
    "employees.employeeType": own.employeeType,
    "employees.employeeId": own.employeeId,
  }).sort({ month: -1 }).lean();
  return respond(res, runs.map((run) => {
    const employee = run.employees.find((item) =>
      item.employeeType === own.employeeType && idOf(item.employeeId) === idOf(own.employeeId));
    return {
      runId: run._id,
      month: run.month,
      status: run.status,
      paidDays: employee.paidDayHalfUnits / 2,
      lopDays: employee.lopDayHalfUnits / 2,
      netPaise: employee.netPaise,
    };
  }));
});

const sendPayslip = async (req, res, run, employee) => {
  const schoolSettings = await SchoolSettings.findOne({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId || null,
    key: "school",
  }).lean();
  const pdf = await createPayslipPdf(run, employee, schoolSettings || {});
  await audit(req, {
    action: "export",
    entityType: "PayrollPayslip",
    entityId: `${idOf(run._id)}:${idOf(employee.employeeId)}`,
    summary: "Downloaded an employee payslip",
    after: { month: run.month, employeeId: employee.employeeId },
  });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="payslip-${run.month}-${employee.employeeCode || idOf(employee.employeeId)}.pdf"`);
  return res.status(200).send(pdf);
};

exports.downloadPayslip = handler("Unable to generate payslip", async (req, res) => {
  const run = await runForTenant(req);
  if (!["approved", "paid"].includes(run.status)) throw validationError("Payslips are available after approval", 409);
  const employeeId = objectId(req.params.employeeId, "employee");
  const employee = run.employees.find((item) => idOf(item.employeeId) === idOf(employeeId));
  if (!employee) throw validationError("Employee is not included in this payroll run", 404);
  return sendPayslip(req, res, run, employee);
});

exports.downloadMyPayslip = handler("Unable to generate payslip", async (req, res) => {
  const run = await PayrollRun.findOne({
    _id: objectId(req.params.id, "payroll run"),
    ...tenant(req),
  });
  if (!run) throw validationError("Payslip not found", 404);
  const employee = await visibleToEmployee(req, run);
  return sendPayslip(req, res, run, employee);
});

exports.downloadPayslipZip = handler("Unable to create payslip archive", async (req, res) => {
  const run = await runForTenant(req);
  if (!["approved", "paid"].includes(run.status)) throw validationError("Payslips are available after approval", 409);
  const schoolSettings = await SchoolSettings.findOne({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId || null,
    key: "school",
  }).lean();
  const zip = await createPayslipZip(run, schoolSettings || {});
  await audit(req, {
    action: "export",
    entityType: "PayrollRunPayslips",
    entityId: run._id,
    summary: "Downloaded bulk payslip archive",
    after: { month: run.month, employeeCount: run.employees.length },
  });
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", `attachment; filename="payslips-${run.month}.zip"`);
  return res.status(200).send(zip);
});

exports.getSummary = handler("Unable to load payroll summary", async (req, res) => {
  const now = new Date();
  const month = validMonth(req.query.month)
    ? String(req.query.month)
    : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const run = await PayrollRun.findOne({
    ...tenant(req),
    academicYearId: req.academicYear._id,
    month,
  }).select("month status").lean();
  return respond(res, { month, status: formatPayrollStatus(run?.status || "not_started"), runId: run?._id || null });
});
