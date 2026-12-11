const express = require("express");
const { body, param, query } = require("express-validator");
const { protect, authorize, requireModule } = require("../middleware/authMiddleware");
const { resolveAcademicYear } = require("../middleware/academicYear");
const validate = require("../middleware/validate");
const controller = require("../controllers/libraryController");

const router = express.Router();
const access = (action) => [
  protect,
  authorize("library", action),
  requireModule("library"),
  resolveAcademicYear,
];
const read = access("view");
const create = access("create");
const edit = access("edit");
const exportAccess = access("export");
const memberRead = [
  protect,
  authorize("library", "view", { selfService: true }),
  requireModule("library"),
  resolveAcademicYear,
];
const memberCreate = [
  protect,
  authorize("library", "create", { selfService: true }),
  requireModule("library"),
  resolveAcademicYear,
];

router.get("/summary", ...read, controller.getSummary);
router.get("/settings", ...read, controller.getSettings);
router.put("/settings", ...edit, controller.updateSettings);
router.get("/members/classes", ...read, controller.listMemberClasses);
router.get("/members/sections", ...read, query("className").isString().trim().isLength({ min: 1, max: 100 }), validate, controller.listMemberSections);
router.get(
  "/members/:memberType/:memberId/eligibility",
  ...read,
  param("memberType").isIn(["student", "teacher", "staff"]),
  param("memberId").isMongoId(),
  validate,
  controller.getMemberEligibility,
);
router.get(
  "/members",
  ...read,
  query("q").optional().isString().trim().isLength({ min: 2, max: 100 }),
  query("memberType").optional().isIn(["student", "teacher", "staff"]),
  query("className").optional().isString().trim().isLength({ min: 1, max: 100 }),
  query("section").optional().isString().trim().isLength({ min: 1, max: 100 }),
  validate,
  controller.listMembers,
);
router.get("/catalog", ...read, controller.listBooks);
router.get("/issue-copies", ...read, query("q").optional().isString().trim().isLength({ min: 2, max: 100 }), validate, controller.searchIssueCopies);
router.post("/catalog", ...create, controller.createBook);
router.put("/catalog/:bookId", ...edit, param("bookId").isMongoId(), validate, controller.updateBook);
router.post("/catalog/import/preview", ...create, body("rows").isArray({ min: 1, max: 500 }), validate, controller.importPreview);
router.post("/catalog/import", ...create, body("rows").isArray({ min: 1, max: 500 }), validate, controller.importBooks);
router.post("/catalog/copies/labels.pdf", ...exportAccess, body("copyIds").isArray({ min: 1, max: 300 }), validate, controller.printLabels);
router.get("/catalog/:bookId", ...read, param("bookId").isMongoId(), validate, controller.getBook);
router.post("/catalog/:bookId/copies", ...create, param("bookId").isMongoId(), body("count").isInt({ min: 1, max: 500 }), validate, controller.addCopies);
router.put("/catalog/:bookId/copies/:copyId", ...edit, param("bookId").isMongoId(), param("copyId").isMongoId(), validate, controller.updateCopy);
router.post("/catalog/:bookId/withdraw", ...edit, param("bookId").isMongoId(), validate, controller.withdrawBook);

router.get("/loans", ...read, controller.listLoans);
router.get("/reservations", ...read, query("status").optional().isIn(["queued", "ready", "fulfilled", "cancelled", "expired"]), validate, controller.listReservations);
router.get("/loans/:loanId/slip.pdf", ...exportAccess, param("loanId").isMongoId(), validate, controller.issueSlip);
router.post("/loans/issue", ...create, body("memberType").isIn(["student", "teacher", "staff"]), body("memberId").isMongoId(), validate, controller.issue);
router.post("/loans/return-all", ...create, body("memberType").isIn(["student", "teacher", "staff"]), body("memberId").isMongoId(), validate, controller.returnAllForMember);
router.post("/loans/:loanId/return", ...create, param("loanId").isMongoId(), body("returnType").optional().isIn(["return", "damaged", "lost"]), validate, controller.returnLoan);
router.post("/loans/:loanId/renew", ...create, param("loanId").isMongoId(), validate, controller.renewLoan);
router.get("/fines", ...read, controller.listFines);
router.post("/fines/:fineId/collect", ...edit, param("fineId").isMongoId(), body("mode").isIn(["cash", "invoice"]), validate, controller.collectFine);
router.post("/fines/:fineId/waive", ...edit, param("fineId").isMongoId(), body("reason").isString().trim().isLength({ min: 5, max: 500 }), validate, controller.waiveFine);
router.get("/transactions", ...read, controller.listTransactions);
router.post("/transactions/:transactionId/reverse", ...edit, param("transactionId").isMongoId(), body("reason").isString().trim().isLength({ min: 5, max: 500 }), validate, controller.reverseTransaction);

router.get("/reports", ...read, controller.getReports);
router.get("/reports/export.csv", ...exportAccess, controller.exportReport);
router.get("/stocktake", ...read, controller.listStocktakes);
router.post("/stocktake", ...create, controller.startStocktake);
router.post("/stocktake/:stocktakeId/scan", ...edit, param("stocktakeId").isMongoId(), body("accessionNumber").isString().trim().notEmpty(), validate, controller.scanStocktake);
router.post("/stocktake/:stocktakeId/close", ...edit, param("stocktakeId").isMongoId(), validate, controller.closeStocktake);

router.get("/my", ...memberRead, controller.myLibrary);
router.post("/my/reservations", ...memberCreate, body("bookId").isMongoId(), body("memberType").isIn(["student", "teacher", "staff"]), body("memberId").isMongoId(), validate, controller.reserveForPortal);
router.delete("/my/reservations/:reservationId", ...memberCreate, param("reservationId").isMongoId(), validate, controller.cancelPortalReservation);

module.exports = router;
