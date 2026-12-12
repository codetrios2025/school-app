const express = require("express");
const { body, param, query } = require("express-validator");
const { protect, authorize, requireModule } = require("../middleware/authMiddleware");
const { resolveAcademicYear } = require("../middleware/academicYear");
const validate = require("../middleware/validate");
const { upload: uploadTransportDocument } = require("../middleware/transportDocumentUpload");
const controller = require("../controllers/transportController");

const router = express.Router();
const access = (action) => [
  protect,
  authorize("transport", action),
  requireModule("transport"),
  resolveAcademicYear,
];
const read = access("view");
const create = access("create");
const edit = access("edit");
const exportAccess = access("export");
const memberRead = [
  protect,
  authorize("transport", "view", { selfService: true }),
  requireModule("transport"),
  resolveAcademicYear,
];
const memberCreate = [
  protect,
  authorize("transport", "create", { selfService: true }),
  requireModule("transport"),
  resolveAcademicYear,
];
const driverCreate = [
  protect,
  authorize("transport", "create", { selfService: true }),
  requireModule("transport"),
  resolveAcademicYear,
];
const driverEdit = [
  protect,
  authorize("transport", "edit", { selfService: true }),
  requireModule("transport"),
  resolveAcademicYear,
];

router.get("/my", ...memberRead, controller.myTransport);
router.post(
  "/my/change-requests",
  ...memberCreate,
  body("assignmentId").isMongoId(),
  body("requestedStopId").isMongoId(),
  body("reason").isString().trim().isLength({ min: 5, max: 500 }),
  validate,
  controller.requestChange,
);

router.get("/summary", ...read, controller.getSummary);
router.get("/settings", ...read, controller.listSettings);
router.put("/settings", ...edit, controller.updateSettings);
router.get("/members", ...read, query("memberType").optional().isIn(["student", "teacher", "staff"]), validate, controller.listMembers);
router.get("/vehicles", ...read, controller.listVehicles);
router.post("/vehicles", ...create, body("registrationNumber").isString().trim().notEmpty(), body("type").isIn(["bus", "van", "auto"]), body("seatingCapacity").isInt({ min: 1, max: 200 }), validate, controller.createVehicle);
router.put("/vehicles/:vehicleId", ...edit, param("vehicleId").isMongoId(), validate, controller.updateVehicle);
router.post(
  "/vehicles/:vehicleId/documents/:type",
  ...edit,
  param("vehicleId").isMongoId(),
  param("type").isIn(["insurance", "fitness", "pollution", "permit", "road_tax"]),
  uploadTransportDocument.single("document"),
  controller.uploadVehicleDocument,
);
router.get(
  "/vehicles/:vehicleId/documents/:documentId",
  ...read,
  param("vehicleId").isMongoId(),
  param("documentId").isMongoId(),
  validate,
  controller.downloadVehicleDocument,
);
router.get("/staff-profiles", ...read, controller.listStaffProfiles);
router.post("/staff-profiles", ...create, body("staffId").isMongoId(), body("duty").isIn(["driver", "conductor"]), validate, controller.saveStaffProfile);
router.put("/staff-profiles", ...edit, body("staffId").isMongoId(), body("duty").isIn(["driver", "conductor"]), validate, controller.saveStaffProfile);
router.get("/stops", ...read, controller.listStops);
router.post("/stops", ...create, body("name").isString().trim().isLength({ min: 2, max: 100 }), validate, controller.saveStop);
router.put("/stops/:stopId", ...edit, param("stopId").isMongoId(), validate, controller.saveStop);
router.get("/fee-plans", ...read, controller.listFeePlans);
router.post("/fee-plans", ...create, body("name").isString().trim().notEmpty(), body("basis").isIn(["stop", "zone", "distance"]), body("amount").isFloat({ min: 0 }), body("frequency").isIn(["monthly", "quarterly", "yearly"]), validate, controller.saveFeePlan);
router.put("/fee-plans/:planId", ...edit, param("planId").isMongoId(), validate, controller.saveFeePlan);
router.get("/routes/:routeId/sheet.pdf", ...exportAccess, param("routeId").isMongoId(), validate, controller.routeSheet);
router.get("/routes", ...read, controller.listRoutes);
router.post("/routes", ...create, body("name").isString().trim().notEmpty(), body("code").isString().trim().notEmpty(), body("vehicleId").isMongoId(), body("stops").isArray({ min: 1 }), validate, controller.saveRoute);
router.put("/routes/:routeId", ...edit, param("routeId").isMongoId(), validate, controller.saveRoute);
router.get("/assignments", ...read, controller.listAssignments);
router.post(
  "/assignments",
  ...create,
  body("memberType").isIn(["student", "teacher", "staff"]),
  body("memberId").isMongoId(),
  body("routeId").isMongoId(),
  body("stopId").isMongoId(),
  body("shift").isIn(["pickup", "dropoff", "both"]),
  body("startDate").isISO8601(),
  validate,
  controller.createAssignment,
);
router.post("/assignments/:assignmentId/stop", ...edit, param("assignmentId").isMongoId(), body("endDate").isISO8601(), validate, controller.stopAssignment);
router.get("/trips", ...read, controller.listTrips);
router.post("/trips", ...driverCreate, body("routeId").isMongoId(), body("tripDate").isISO8601(), body("shift").isIn(["morning_pickup", "afternoon_drop"]), validate, controller.startTrip);
router.put("/trips/:tripId", ...driverEdit, param("tripId").isMongoId(), validate, controller.updateTrip);
router.get("/change-requests", ...read, controller.listChangeRequests);
router.put("/change-requests/:requestId", ...edit, param("requestId").isMongoId(), body("decision").isIn(["approve", "reject"]), body("reason").isString().trim().isLength({ min: 5, max: 500 }), validate, controller.reviewChangeRequest);
router.get("/operations", ...read, controller.listOperations);
router.post("/operations/:kind", ...create, param("kind").isIn(["maintenance", "fuel", "incidents"]), validate, controller.createOperation);
router.get("/reports/assignments.csv", ...exportAccess, controller.exportAssignments);

module.exports = router;
