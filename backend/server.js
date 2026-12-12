require("dotenv").config();
require("./plugins/registerTenantPlugin");
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const hpp = require("hpp");
const cors = require("cors");
const http = require("http"); // ✅ NEW
const { Server } = require("socket.io"); // ✅ NEW
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const TokenBlacklist = require("./models/TokenBlacklist");

const connectDB = require("./config/db");

const app = express();
const defaultJsonParser = express.json({ limit: "10kb" });
const importJsonParser = express.json({ limit: "1mb" });

// 🔐 Security Middlewares
app.use(helmet());
app.use((req, res, next) => {
  const isImportRequest =
    req.method === "POST" &&
    ["/api/students/import", "/api/teachers/import", "/api/fees/import",
      "/api/admissions/enquiries/import", "/api/admissions/enquiries/import/preview"].includes(req.path);
  (isImportRequest ? importJsonParser : defaultJsonParser)(req, res, next);
});
app.use(hpp());
app.use(cors());

// 🚫 Rate Limiting (prevent brute force)
const limiter = rateLimit({
  max: 500,
  windowMs: 15 * 60 * 1000,
  message: "Too many requests, try again later",
});
//app.use("/api", limiter);
app.use("/api", (req, res, next) => {
  if (req.path.includes("/notifications") || req.path.includes("/classes")) {
    return next();
  }

  return limiter(req, res, next);
});

// DB Connection
// ==============================
// ✅ SOCKET.IO SETUP
// ==============================

// 🔹 Create HTTP server
const server = http.createServer(app);

// 🔹 Attach socket
const io = new Server(server, {
  cors: {
    origin: "http://localhost:5173",
    methods: ["GET", "POST"],
  },
});

io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token || (await TokenBlacklist.exists({ token }))) {
      return next(new Error("Unauthorized"));
    }
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (!decoded.id) return next(new Error("Unauthorized"));
    socket.data.userId = String(decoded.id);
    return next();
  } catch {
    return next(new Error("Unauthorized"));
  }
});

// 🔌 Socket connection
io.on("connection", (socket) => {
  console.log("🔌 User connected:", socket.id);
  socket.join(socket.data.userId);

  socket.on("disconnect", () => {
    console.log("❌ User disconnected:", socket.id);
  });
});

// 👉 Make io available in controllers
app.set("io", io);

// ==============================
// ROUTES
// ==============================
app.use("/api/auth", require("./routes/authRoutes"));
app.use("/api/platform/auth", require("./routes/platformAuthRoutes"));
app.use("/api/platform", require("./routes/platformRoutes"));
app.use("/api/support", require("./routes/supportRoutes"));
app.use("/api/branches", require("./routes/branchRoutes"));
app.use("/api/subscriptions", require("./routes/subscriptionRoutes"));
app.use("/api/roles", require("./routes/roleRoutes"));
app.use("/api/portal", require("./routes/portalRoutes"));
app.use("/api/academic-years", require("./routes/academicYearRoutes"));
app.use("/api/exams", require("./routes/examRoutes"));
app.use("/api/results", require("./routes/resultRoutes"));
app.use("/api/timetable", require("./routes/timetableRoutes"));
app.use("/api/classes", require("./routes/classRoutes"));
app.use("/api/subjects", require("./routes/subjectRoutes"));
app.use("/api/students", require("./routes/studentRoutes"));
app.use("/api/assignments", require("./routes/teacherAssignmentRoutes"));
app.use("/api/teachers", require("./routes/teacherRoutes"));
app.use("/api/staff", require("./routes/staffRoutes"));
app.use("/api/staff-hr", require("./routes/staffHrRoutes"));
app.use("/api/payroll", require("./routes/payrollRoutes"));
app.use("/api/library", require("./routes/libraryRoutes"));
app.use("/api/transport", require("./routes/transportRoutes"));
app.use("/api/attendance", require("./routes/attendanceRoutes"));
app.use("/api/reports", require("./routes/reportRoutes"));
app.use("/api/notifications", require("./routes/notificationRoutes"));
app.use("/api/communication", require("./routes/communicationRoutes"));
app.use("/api/events", require("./routes/calendarEventRoutes"));
app.use("/api/parent", require("./routes/parentRoutes"));
app.use("/api/fees", require("./routes/feeRoutes"));
app.use("/api/dashboard", require("./routes/dashboardRoutes"));
app.use("/api/school-settings", require("./routes/schoolSettingsRoutes"));
app.use("/api/data-management", require("./routes/dataManagementRoutes"));
app.use("/api/admissions", require("./routes/admissionsRoutes"));
app.use("/api/certificates", require("./routes/certificateRoutes"));
app.use("/api/id-cards", require("./routes/idCardRoutes"));

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error.status || (error.name === "ValidationError" ? 400 : 500);
  if (status >= 500) console.error("Request failed:", error);
  return res.status(status).json({
    success: false,
    message: status >= 500 ? "An unexpected server error occurred" : error.message,
  });
});

// ==============================
// START SERVER
// ==============================
const PORT = process.env.PORT || 5000;

const startServer = async () => {
  await connectDB();
  const { seedPlatform } = require("./seeds/platformSeed");
  const { ensurePlatformAdmin } = require("./seeds/platformAdminBootstrap");
  const seedSummary = await seedPlatform();
  console.log("Platform seed summary:", JSON.stringify(seedSummary));
  const admin = await ensurePlatformAdmin();
  console.log(`Super Admin bootstrap: ${admin.created ? "created" : "skipped"}.`);
  const { processDeliveryQueue, runDailyCommunicationAlerts } = require("./services/communication");
  const communicationWorker = setInterval(async () => {
    try {
      await processDeliveryQueue({ io, limit: 50 });
    } catch (error) {
      console.error("Communication worker failed:", error.message);
    }
  }, 60 * 1000);
  communicationWorker.unref();
  const dailyCommunicationWorker = setInterval(async () => {
    try {
      await runDailyCommunicationAlerts();
    } catch (error) {
      console.error("Daily communication alerts failed:", error.message);
    }
  }, 60 * 60 * 1000);
  dailyCommunicationWorker.unref();
  const { processDataJobs, cleanupDataFiles, runScheduledBackups } = require("./services/dataManagement");
  const dataJobWorker = setInterval(async () => {
    try {
      await processDataJobs(3);
    } catch (error) {
      console.error("Data management worker failed:", error.message);
    }
  }, 15 * 1000);
  dataJobWorker.unref();
  const dataCleanupWorker = setInterval(async () => {
    try {
      await cleanupDataFiles();
    } catch (error) {
      console.error("Data retention cleanup failed:", error.message);
    }
  }, 24 * 60 * 60 * 1000);
  dataCleanupWorker.unref();
  const scheduledBackupWorker = setInterval(async () => {
    try {
      await runScheduledBackups();
    } catch (error) {
      console.error("Scheduled backup worker failed:", error.message);
    }
  }, 60 * 60 * 1000);
  scheduledBackupWorker.unref();
  const { runFollowUpReminders } = require("./services/admissions");
  const { applyDueTransferCertificateLeaves } = require("./services/certificates");
  const { runDailyAlerts: runLibraryDailyAlerts } = require("./controllers/libraryController");
  const { runDailyTransportAlerts } = require("./services/transportAlerts");
  const admissionsFollowUpWorker = setInterval(async () => {
    try {
      await runFollowUpReminders({ io });
    } catch (error) {
      console.error("Admissions follow-up worker failed:", error.message);
    }
  }, 5 * 60 * 1000);
  admissionsFollowUpWorker.unref();
  const certificateLeaveWorker = setInterval(async () => {
    try {
      await applyDueTransferCertificateLeaves();
    } catch (error) {
      console.error("Certificate leaving-date worker failed:", error.message);
    }
  }, 5 * 60 * 1000);
  certificateLeaveWorker.unref();
  const libraryAlertWorker = setInterval(async () => {
    try {
      await runLibraryDailyAlerts({ io });
    } catch (error) {
      console.error("Library alerts worker failed:", error.message);
    }
  }, 60 * 60 * 1000);
  libraryAlertWorker.unref();
  const transportAlertWorker = setInterval(async () => {
    try {
      await runDailyTransportAlerts({ io });
    } catch (error) {
      console.error("Transport alerts worker failed:", error.message);
    }
  }, 60 * 60 * 1000);
  transportAlertWorker.unref();
  runDailyCommunicationAlerts().catch((error) => {
    console.error("Initial daily communication alerts failed:", error.message);
  });
  runFollowUpReminders({ io }).catch((error) => {
    console.error("Initial admissions follow-up worker failed:", error.message);
  });
  applyDueTransferCertificateLeaves().catch((error) => {
    console.error("Initial certificate leaving-date worker failed:", error.message);
  });
  runLibraryDailyAlerts({ io }).catch((error) => {
    console.error("Initial Library alerts worker failed:", error.message);
  });
  runDailyTransportAlerts({ io }).catch((error) => {
    console.error("Initial Transport alerts worker failed:", error.message);
  });
  server.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
  });
};

startServer().catch(async (error) => {
  console.error("Server startup failed:", error.message);
  if (mongoose.connection.readyState) await mongoose.disconnect();
  process.exitCode = 1;
});

let shuttingDown = false;
const shutdown = () => {
  if (shuttingDown) return;
  shuttingDown = true;
  io.close(() => {
    mongoose.disconnect()
      .then(() => process.exit(0))
      .catch((error) => {
        console.error("Server shutdown failed:", error.message);
        process.exit(1);
      });
  });
};

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
