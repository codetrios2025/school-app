const express = require("express");
const { protect, authorize, requireModule } = require("../middleware/authMiddleware");
const { resolveAcademicYear } = require("../middleware/academicYear");
const controller = require("../controllers/payrollController");

const router = express.Router();
const payrollRoute = (action) => [
  protect,
  authorize("payroll", action),
  requireModule("payroll"),
  resolveAcademicYear,
];
const payrollView = payrollRoute("view");
const payrollCreate = payrollRoute("create");
const payrollEdit = payrollRoute("edit");
const payrollExport = payrollRoute("export");
const employeePayrollView = [
  protect,
  authorize("payroll", "view", { selfService: true }),
  requireModule("payroll"),
  resolveAcademicYear,
];

router.get("/summary", ...payrollView, controller.getSummary);
router.get("/employees", ...payrollView, controller.listEmployees);
router.get("/components", ...payrollView, controller.listComponents);
router.put("/components/:id", ...payrollEdit, controller.saveComponent);
router.get("/salary-structures", ...payrollView, controller.listSalaryStructures);
router.get("/salary-structures/:employeeType/:employeeId", ...payrollView, controller.getSalaryHistory);
router.post("/salary-structures", ...payrollCreate, controller.createSalaryRevision);
router.get("/statutory-settings", ...payrollView, controller.getStatutorySettings);
router.put("/statutory-settings", ...payrollEdit, controller.saveStatutorySettings);
router.get("/settings", ...payrollView, controller.getPayrollSettings);
router.put("/settings", ...payrollEdit, controller.savePayrollSettings);
router.get("/advances", ...payrollView, controller.listAdvances);
router.post("/advances", ...payrollCreate, controller.createAdvance);
router.patch("/advances/:id/close", ...payrollEdit, controller.closeAdvance);
router.get("/runs", ...payrollView, controller.listRuns);
router.post("/runs", ...payrollCreate, controller.createRun);
router.get("/runs/:id", ...payrollView, controller.getRun);
router.post("/runs/:id/calculate", ...payrollEdit, controller.calculateRun);
router.post("/runs/:id/items", ...payrollEdit, controller.addOneTimeItem);
router.post("/runs/:id/approve", ...payrollEdit, controller.approveRun);
router.post("/runs/:id/reopen", ...payrollEdit, controller.reopenRun);
router.post("/runs/:id/cancel", ...payrollEdit, controller.cancelRun);
router.post("/runs/:id/payment", ...payrollEdit, controller.markPaid);
router.get("/runs/:id/bank-transfer.csv", ...payrollExport, controller.exportBankCsv);
router.get("/runs/:id/payslips.zip", ...payrollExport, controller.downloadPayslipZip);
router.get("/runs/:id/payslips/:employeeId.pdf", ...payrollExport, controller.downloadPayslip);
router.get("/reports", ...payrollView, controller.getReports);
router.get("/reports/export.csv", ...payrollExport, controller.exportReport);
router.get("/my/payslips", ...employeePayrollView, controller.listMyPayslips);
router.get("/my/payslips/:id.pdf", ...employeePayrollView, controller.downloadMyPayslip);

module.exports = router;
