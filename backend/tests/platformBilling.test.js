const test = require("node:test");
const assert = require("node:assert/strict");
const nodemailer = require("nodemailer");
const Organization = require("../models/Organization");
const Branch = require("../models/Branch");
const Plan = require("../models/Plan");
const Subscription = require("../models/Subscription");
const PlatformInvoice = require("../models/PlatformInvoice");
const PlatformSystemSettings = require("../models/PlatformSystemSettings");
const PlatformAuditLog = require("../models/PlatformAuditLog");
const Role = require("../models/Role");
const User = require("../models/User");
const Student = require("../models/Student");
const SchoolSettings = require("../models/SchoolSettings");
const Notification = require("../models/Notification");
const UserNotification = require("../models/UserNotification");
const PlanChangeRequest = require("../models/PlanChangeRequest");
const SupportTicket = require("../models/SupportTicket");
const AcademicYear = require("../models/AcademicYear");
const DeliveryLog = require("../models/DeliveryLog");
const CommunicationAlertSetting = require("../models/CommunicationAlertSetting");
const CommunicationSettings = require("../models/CommunicationSettings");
const CommunicationTemplate = require("../models/CommunicationTemplate");
const ModuleCatalog = require("../models/ModuleCatalog");
const controller = require("../controllers/platformController");
const subscriptionController = require("../controllers/subscriptionController");
const { buildInvoicePdf } = require("../utils/platformInvoicePdf");
const { ALERT_DEFAULTS } = require("../services/communication");

const responseStub = () => ({
  statusCode: null,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

const withStubs = async (stubs, callback) => {
  const originals = Object.fromEntries(
    Object.keys(stubs).map((key) => {
      const [modelName, method] = key.split(".");
      const Model = {
        Organization,
        Branch,
        Plan,
        Subscription,
        PlatformInvoice,
        PlatformSystemSettings,
        PlatformAuditLog,
        Role,
        User,
        Notification,
        UserNotification,
        PlanChangeRequest,
        SupportTicket,
        AcademicYear,
        Student,
        SchoolSettings,
        DeliveryLog,
        CommunicationAlertSetting,
        CommunicationSettings,
        CommunicationTemplate,
        ModuleCatalog,
      }[modelName];
      return [key, Model[method]];
    }),
  );
  for (const [key, implementation] of Object.entries(stubs)) {
    const [modelName, method] = key.split(".");
    const Model = {
      Organization,
      Branch,
      Plan,
      Subscription,
      PlatformInvoice,
      PlatformSystemSettings,
      PlatformAuditLog,
      Role,
      User,
      Notification,
      UserNotification,
      PlanChangeRequest,
      SupportTicket,
      AcademicYear,
      Student,
      SchoolSettings,
      DeliveryLog,
      CommunicationAlertSetting,
      CommunicationSettings,
      CommunicationTemplate,
      ModuleCatalog,
    }[modelName];
    Model[method] = implementation;
  }
  try {
    await callback();
  } finally {
    for (const [key, implementation] of Object.entries(originals)) {
      const [modelName, method] = key.split(".");
      const Model = {
        Organization,
        Branch,
        Plan,
        Subscription,
        PlatformInvoice,
        PlatformSystemSettings,
        PlatformAuditLog,
        Role,
        User,
        Notification,
        UserNotification,
        PlanChangeRequest,
        SupportTicket,
        AcademicYear,
        Student,
        SchoolSettings,
        DeliveryLog,
        CommunicationAlertSetting,
        CommunicationSettings,
        CommunicationTemplate,
        ModuleCatalog,
      }[modelName];
      Model[method] = implementation;
    }
  }
};

const withFakeSmtp = async (callback) => {
  const originalCreateTransport = nodemailer.createTransport;
  const envKeys = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"];
  const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const messages = [];
  for (const [key, value] of Object.entries({
    SMTP_HOST: "smtp.example.test",
    SMTP_PORT: "587",
    SMTP_USER: "test-user",
    SMTP_PASS: "test-password",
    SMTP_FROM: "billing@example.test",
  })) process.env[key] = value;
  nodemailer.createTransport = () => ({
    sendMail: async (message) => {
      messages.push(message);
      return { messageId: "test-message" };
    },
  });
  try {
    await callback(messages);
  } finally {
    nodemailer.createTransport = originalCreateTransport;
    for (const key of envKeys) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
  }
};

test("organization onboarding requires an explicit type and plan", async () => {
  const req = {
    body: {
      name: "Test School",
      contactEmail: "contact@example.test",
      adminName: "Admin",
      adminEmail: "admin@example.test",
      type: "independent",
    },
  };
  const noPlanResponse = responseStub();
  await controller.createOrganization(req, noPlanResponse);
  assert.equal(noPlanResponse.statusCode, 400);
  assert.match(noPlanResponse.body.message, /choose an active plan/i);

  const noTypeResponse = responseStub();
  await controller.createOrganization(
    { ...req, body: { ...req.body, type: undefined, planId: "0123456789abcdef01234567" } },
    noTypeResponse,
  );
  assert.equal(noTypeResponse.statusCode, 400);
  assert.match(noTypeResponse.body.message, /type/i);
});

test("organization onboarding creates trial and active subscriptions with finite dates", async () => {
  const organizationId = "0123456789abcdef01234567";
  const branchId = "0123456789abcdef01234568";
  const roleId = "0123456789abcdef01234569";
  const trialPlanId = "0123456789abcdef01234570";
  const activePlanId = "0123456789abcdef01234571";
  const createdSubscriptions = [];
  const createdAcademicYears = [];
  const createdSchoolSettings = [];
  const createdCommunicationTemplates = [];
  const createdCommunicationAlerts = [];
  const seededRoleNames = [];
  const plans = new Map([
    [trialPlanId, { _id: trialPlanId, trialDays: 14, billingCycle: "monthly" }],
    [activePlanId, { _id: activePlanId, trialDays: 0, billingCycle: "yearly" }],
  ]);
  const now = new Date();
  await withStubs({
    "Organization.exists": async () => false,
    "Organization.create": async (values) => ({ _id: organizationId, ...values }),
    "Branch.create": async (values) => ({ _id: branchId, ...values }),
    "CommunicationTemplate.updateOne": async (filter) => {
      createdCommunicationTemplates.push(filter);
      return { upsertedCount: 1 };
    },
    "CommunicationSettings.findOne": () => ({ lean: async () => null }),
    "CommunicationSettings.deleteOne": async () => ({ deletedCount: 0 }),
    "CommunicationAlertSetting.find": () => ({ lean: async () => [] }),
    "CommunicationAlertSetting.updateOne": async (filter) => {
      createdCommunicationAlerts.push(filter);
      return { upsertedCount: 1 };
    },
    "SchoolSettings.create": async (values) => {
      createdSchoolSettings.push(values);
      return values;
    },
    "AcademicYear.create": async (values) => {
      createdAcademicYears.push(values);
      return values;
    },
    "Plan.findOne": async ({ _id }) => plans.get(String(_id)) || null,
    "Subscription.create": async (values) => {
      createdSubscriptions.push(values);
      return { _id: `subscription-${createdSubscriptions.length}`, ...values };
    },
    "Role.findOneAndUpdate": async (filter) => {
      seededRoleNames.push(filter.name);
      return { _id: roleId };
    },
    "Role.updateOne": async () => ({}),
    "Role.findOne": () => ({ select: async () => ({ _id: roleId }) }),
    "User.exists": async () => false,
    "User.create": async (values) => ({ _id: "0123456789abcdef01234572", ...values }),
    "PlatformAuditLog.create": async (entry) => entry,
  }, async () => {
    for (const [planId, expectedStatus, days] of [
      [trialPlanId, "trial", 14],
      [activePlanId, "active", 365],
    ]) {
      const response = responseStub();
      await controller.createOrganization({
        body: {
          name: createdSubscriptions.length === 0 ? "Single School 6-Dec-2026" : "West School 2026",
          contactEmail: "contact@example.test",
          adminName: "Admin",
          adminEmail: `admin${createdSubscriptions.length}@example.test`,
          type: "independent",
          planId,
        },
        user: { id: "0123456789abcdef01234573" },
        ip: "127.0.0.1",
      }, response);
      assert.equal(response.statusCode, 201);
      const subscription = createdSubscriptions[createdSubscriptions.length - 1];
      assert.equal(subscription.status, expectedStatus);
      assert.equal(subscription.organizationId, organizationId);
      assert.ok(subscription.endDate.getTime() < new Date("2200-01-01").getTime());
      const expectedEnd = expectedStatus === "trial"
        ? new Date(subscription.startDate.getTime() + days * 24 * 60 * 60 * 1000)
        : new Date(subscription.startDate);
      if (expectedStatus === "active") expectedEnd.setFullYear(expectedEnd.getFullYear() + 1);
      assert.equal(subscription.endDate.getTime(), expectedEnd.getTime());
      assert.equal(response.body.data.organization.status, "active");
    }
  });
  assert.equal(createdSubscriptions.length, 2);
  assert.equal(createdCommunicationTemplates.length, 6);
  assert.equal(createdCommunicationAlerts.length, Object.keys(ALERT_DEFAULTS).length * 2);
  assert.ok(createdSubscriptions[0].startDate.getTime() >= now.getTime());
  assert.equal(createdAcademicYears.length, 2);
  assert.deepEqual(
    createdSchoolSettings.map(({ schoolName, key }) => ({ schoolName, key })),
    [
      { schoolName: "Single School 6-Dec-2026", key: "school" },
      { schoolName: "West School 2026", key: "school" },
    ],
  );
  assert.ok(createdAcademicYears.every((year) =>
    year.isCurrent && year.status === "active" && year.organizationId === organizationId));
  for (const roleName of ["Org Admin", "Branch Admin", "HR Manager", "Staff", "Principal", "Teacher", "Accountant", "Student", "Parent"]) {
    assert.ok(seededRoleNames.includes(roleName), `Missing seeded organization role: ${roleName}`);
  }
});

test("invoice creation calculates item totals and uses configured GST", async () => {
  const organizationId = "0123456789abcdef01234567";
  const subscriptionId = "0123456789abcdef01234568";
  let createdInvoice;
  let notificationCreated = false;
  let userNotifications = [];
  await withFakeSmtp(async (messages) => withStubs({
    "Organization.findOne": async () => ({
      _id: organizationId,
      name: "Billing School",
      contactEmail: "billing@example.test",
    }),
    "Subscription.findOne": async () => ({ _id: subscriptionId, organizationId }),
    "PlatformSystemSettings.findOne": () => ({
      lean: async () => ({ gstPercent: 18, invoicePrefix: "EDU" }),
    }),
    "PlatformInvoice.create": async (values) => {
      createdInvoice = values;
      return { ...values, _id: "0123456789abcdef01234569", toObject() { return this; } };
    },
    "PlatformAuditLog.create": async (entry) => entry,
    "Role.find": () => ({ distinct: async () => ["0123456789abcdef01234572"] }),
    "User.find": () => ({
      select: () => ({
        lean: async () => [{ _id: "0123456789abcdef01234570", email: "admin@example.test" }],
        then: (resolve, reject) => Promise.resolve([
          { _id: "0123456789abcdef01234570", email: "admin@example.test" },
        ]).then(resolve, reject),
      }),
    }),
    "UserNotification.insertMany": async (documents) => {
      userNotifications = documents.map((document) => ({ _id: "0123456789abcdef01234573", ...document }));
      return userNotifications;
    },
    "Notification.create": async (values) => {
      notificationCreated = true;
      return values;
    },
  }, async () => {
    const response = responseStub();
    await controller.createInvoice({
      body: {
        organizationId,
        subscriptionId,
        issuedAt: "2026-01-01",
        dueDate: "2026-01-10",
        items: [
          { description: "Monthly plan", quantity: 2, unitPrice: 100 },
          { description: "Extra users", quantity: 1, unitPrice: 50 },
        ],
      },
      user: { id: "0123456789abcdef01234571", email: "platform@example.test", role: "super_admin" },
      ip: "127.0.0.1",
      app: { get: () => null },
    }, response);
    assert.equal(response.statusCode, 201);
    assert.equal(createdInvoice.subtotal, 250);
    assert.equal(createdInvoice.gstPercent, 18);
    assert.equal(createdInvoice.gstAmount, 45);
    assert.equal(createdInvoice.total, 295);
    assert.equal(response.body.data.items[0].amount, 200);
    assert.equal(response.body.data.invoiceNumber.startsWith("EDU-"), true);
    assert.equal(notificationCreated, true);
    assert.equal(userNotifications.length, 1);
    assert.equal(String(userNotifications[0].userId), "0123456789abcdef01234570");
    assert.equal(userNotifications[0].category, "fees");
    assert.equal(response.body.data.delivery.email.sent, true);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].attachments[0].content.toString("ascii").startsWith("%PDF-1.4"), true);
  }));
});

test("invoice PDF output contains a valid PDF structure and billing information", () => {
  const pdf = buildInvoicePdf({
    invoiceNumber: "EDU-100",
    billingEmail: "billing@example.test",
    billingAddress: "1 School Road",
    currency: "INR",
    issuedAt: new Date("2026-01-01"),
    dueDate: new Date("2026-01-10"),
    items: [{ description: "Plan", quantity: 1, unitPrice: 100, amount: 100 }],
    subtotal: 100,
    gstPercent: 18,
    gstAmount: 18,
    total: 118,
    status: "pending",
  }, "Test School").toString("ascii");
  assert.match(pdf, /^%PDF-1\.4/);
  assert.match(pdf, /billing@example\.test/);
  assert.match(pdf, /startxref/);
  assert.match(pdf, /%%EOF$/);
});

test("manual invoice payment records the amount, mode, reference, and date", async () => {
  const paidAt = new Date("2026-02-01T10:00:00.000Z");
  const invoice = {
    _id: "0123456789abcdef01234567",
    organizationId: "0123456789abcdef01234568",
    status: "pending",
    total: 295,
    invoiceNumber: "EDU-001",
    currency: "INR",
    issuedAt: new Date("2026-01-01"),
    dueDate: new Date("2026-01-10"),
    items: [{ description: "Plan", quantity: 1, unitPrice: 295, amount: 295 }],
    subtotal: 295,
    gstPercent: 0,
    gstAmount: 0,
    async save() {},
    toObject() { return { ...this }; },
  };
  await withFakeSmtp(async (messages) => withStubs({
    "PlatformInvoice.findById": async () => invoice,
    "PlatformAuditLog.create": async (entry) => entry,
    "Organization.findById": async () => ({
      _id: invoice.organizationId,
      name: "Billing School",
      contactEmail: "billing@example.test",
    }),
    "User.find": () => ({
      select: () => ({ lean: async () => [] }),
    }),
  }, async () => {
    const response = responseStub();
    await controller.markInvoicePaid({
      params: { id: invoice._id },
      body: {
        amount: 295,
        paymentMethod: "bank_transfer",
        paymentReference: "BANK-001",
        paidAt: paidAt.toISOString(),
      },
      user: { id: "0123456789abcdef01234569", email: "platform@example.test", role: "super_admin" },
      ip: "127.0.0.1",
    }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(invoice.status, "paid");
    assert.equal(invoice.paymentAmount, 295);
    assert.equal(invoice.paymentMethod, "bank_transfer");
    assert.equal(invoice.paymentReference, "BANK-001");
    assert.equal(invoice.paidAt.toISOString(), paidAt.toISOString());
    assert.equal(response.body.data.delivery.email.sent, true);
    assert.match(messages[0].subject, /payment received/i);
  }));
});

test("approving a plan-change request updates the subscription and audit trail", async () => {
  const request = {
    _id: "0123456789abcdef01234567",
    subscriptionId: "0123456789abcdef01234568",
    organizationId: "0123456789abcdef01234569",
    requestedBy: "0123456789abcdef01234575",
    requestedPlanId: "0123456789abcdef01234570",
    ticketId: "0123456789abcdef01234571",
    status: "pending",
    async save() {},
  };
  const subscription = {
    _id: request.subscriptionId,
    organizationId: request.organizationId,
    planId: "0123456789abcdef01234572",
    async save() {},
  };
  const ticket = {
    status: "open",
    messages: [],
    async save() {},
  };
  let audit;
  await withFakeSmtp(async (messages) => withStubs({
    "PlanChangeRequest.findOne": async () => request,
    "Subscription.findById": async () => subscription,
    "Plan.findOne": async () => ({
      _id: request.requestedPlanId,
      name: "Premium",
      isActive: true,
    }),
    "SupportTicket.findById": async () => ticket,
    "User.findById": () => ({ select: async () => ({
      branchId: "0123456789abcdef01234576",
      email: "org-admin@example.test",
      name: "Org Admin",
    }) }),
    "PlatformAuditLog.create": async (entry) => { audit = entry; return entry; },
    "UserNotification.insertMany": async (documents) =>
      documents.map((document) => ({ _id: "0123456789abcdef01234574", ...document })),
  }, async () => {
    const response = responseStub();
    await controller.reviewPlanChangeRequest({
      params: { id: request.subscriptionId },
      body: { requestId: request._id, action: "approve", decisionNote: "Approved for renewal." },
      user: { id: "0123456789abcdef01234573", name: "Platform Admin", email: "platform@example.test", role: "super_admin" },
      ip: "127.0.0.1",
      app: { get: () => null },
    }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(subscription.planId, request.requestedPlanId);
    assert.equal(request.status, "approved");
    assert.equal(request.decidedBy, "0123456789abcdef01234573");
    assert.ok(request.decidedAt instanceof Date);
    assert.equal(request.reason, "Approved for renewal.");
    assert.equal(ticket.status, "resolved");
    assert.match(ticket.messages[0].body, /Approved for renewal/);
    assert.equal(audit.action, "subscription.plan_change_approved");
    assert.equal(response.body.data.delivery.email.sent, true);
    assert.equal(response.body.data.delivery.notification.created, true);
    assert.equal(messages[0].to, "org-admin@example.test");
  }));
});

test("platform pending plan-request count is scoped to pending requests", async () => {
  await withStubs({
    "PlanChangeRequest.countDocuments": async (filter) => {
      assert.deepEqual(filter, { status: "pending" });
      return 4;
    },
  }, async () => {
    const response = responseStub();
    await controller.countPendingPlanChangeRequests({}, response);
    assert.deepEqual(response.body.data, { count: 4 });
  });
});

test("platform extra branch overrides are saved and audited", async () => {
  const subscription = {
    _id: "subscription-1",
    organizationId: "organization-1",
    extraBranches: 1,
    save: async () => {},
  };
  let auditEntry;
  await withStubs({
    "Subscription.findById": async () => subscription,
    "PlatformAuditLog.create": async (entry) => { auditEntry = entry; },
  }, async () => {
    const response = responseStub();
    await controller.updateSubscription({
      params: { id: subscription._id },
      body: { action: "set_extra_branches", extraBranches: 3 },
      user: { id: "platform-user-1", email: "admin@example.test", role: "super_admin" },
      ip: "127.0.0.1",
    }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(subscription.extraBranches, 3);
    assert.equal(auditEntry.action, "subscription.extra_branches_updated");
    assert.equal(auditEntry.organizationId, subscription.organizationId);
    assert.deepEqual(auditEntry.details, { previousExtraBranches: 1, extraBranches: 3 });
  });
});

test("enabling Communication for a plan or organization seeds every existing branch", async () => {
  const planOrganizationId = "0123456789abcdef01234567";
  const overrideOrganizationId = "0123456789abcdef01234568";
  const branchId = "0123456789abcdef01234569";
  const planId = "0123456789abcdef01234570";
  const seededTemplates = [];
  const seededAlerts = [];
  const organization = {
    _id: overrideOrganizationId,
    moduleOverrides: [],
    save: async () => {},
  };
  await withStubs({
    "ModuleCatalog.distinct": async () => ["communication"],
    "Plan.findByIdAndUpdate": async () => ({
      _id: planId,
      includedModules: ["communication"],
    }),
    "Subscription.distinct": async () => [planOrganizationId],
    "Branch.find": () => ({
      select() { return this; },
      lean: async () => [{ _id: branchId }],
    }),
    "CommunicationTemplate.updateOne": async (filter) => {
      seededTemplates.push(filter);
      return { upsertedCount: 1 };
    },
    "CommunicationSettings.findOne": () => ({ lean: async () => null }),
    "CommunicationSettings.deleteOne": async () => ({ deletedCount: 0 }),
    "CommunicationAlertSetting.find": () => ({ lean: async () => [] }),
    "CommunicationAlertSetting.updateOne": async (filter) => {
      seededAlerts.push(filter);
      return { upsertedCount: 1 };
    },
    "Organization.findOne": async () => organization,
    "PlatformAuditLog.create": async (entry) => entry,
  }, async () => {
    const planResponse = responseStub();
    await controller.updatePlan({
      params: { id: planId },
      body: { includedModules: ["communication"] },
      user: { id: "0123456789abcdef01234571" },
    }, planResponse);
    assert.equal(planResponse.statusCode, 200);

    const organizationResponse = responseStub();
    await controller.updateOrganization({
      params: { id: overrideOrganizationId },
      body: { moduleOverrides: [{ module: "communication", enabled: true }] },
      user: { id: "0123456789abcdef01234571" },
    }, organizationResponse);
    assert.equal(organizationResponse.statusCode, 200);
  });

  assert.equal(seededTemplates.length, 6);
  assert.ok(seededTemplates.slice(0, 3).every((filter) =>
    String(filter.organizationId) === planOrganizationId && String(filter.branchId) === branchId));
  assert.ok(seededTemplates.slice(3).every((filter) =>
    String(filter.organizationId) === overrideOrganizationId && String(filter.branchId) === branchId));
  assert.equal(seededAlerts.length, Object.keys(ALERT_DEFAULTS).length * 2);
});

test("organization admins can see their invoices and payment instructions", async () => {
  const organizationId = "0123456789abcdef01234567";
  const invoice = { invoiceNumber: "EDU-001", status: "pending", dueDate: new Date("2099-01-01") };
  const subscription = {
    organizationId,
    planId: {
      _id: "0123456789abcdef01234568",
      name: "Premium",
      limits: { branches: 5, students: 1000, teachers: 100, storageGb: 50 },
      includedModules: ["students", "fees"],
    },
    limits: { branches: 5, students: 1000, teachers: 100, storageGb: 50 },
  };
  await withStubs({
    "Subscription.findOne": () => ({
      sort() { return this; },
      populate() { return this; },
      lean: async () => subscription,
    }),
    "PlanChangeRequest.findOne": () => ({
      sort() { return this; },
      populate() { return this; },
      lean: async () => null,
    }),
    "Branch.countDocuments": async () => 1,
    "Student.countDocuments": async () => 2,
    "Student.aggregate": async () => [],
    "User.countDocuments": async () => 1,
    "User.aggregate": async () => [],
    "SchoolSettings.aggregate": async () => [],
    "DeliveryLog.countDocuments": async () => 0,
    "Branch.aggregate": async () => [],
    "PlatformInvoice.find": () => ({
      sort() { return this; },
      lean: async () => [invoice],
    }),
    "PlatformSystemSettings.findOne": () => ({
      select() { return this; },
      lean: async () => ({
        paymentBankDetails: "Bank A",
        paymentUpiId: "school@upi",
        paymentContact: "billing@example.test",
      }),
    }),
  }, async () => {
    const response = responseStub();
    await subscriptionController.getMine({ user: { organizationId } }, response);
    assert.equal(response.body.data.invoices[0].invoiceNumber, "EDU-001");
    assert.equal(response.body.data.paymentInstructions.bankDetails, "Bank A");
    assert.equal(response.body.data.paymentInstructions.upiId, "school@upi");
    assert.deepEqual(response.body.data.limits, { branches: 5, students: 1000, teachers: 100, storageGb: 50 });
    assert.deepEqual(response.body.data.planId.includedModules, ["students", "fees"]);
  });
});

test("tenant plan-change requests create a linked support ticket", async () => {
  const organizationId = "0123456789abcdef01234567";
  const subscriptionId = "0123456789abcdef01234568";
  const planId = "0123456789abcdef01234569";
  let createdRequest;
  let createdTicket;
  await withStubs({
    "Subscription.findOne": () => ({
      sort() { return this; },
      populate: async () => ({
        _id: subscriptionId,
        planId: { _id: "0123456789abcdef01234570", name: "Standard" },
      }),
    }),
    "Plan.findOne": async () => ({ _id: planId, name: "Premium", isActive: true }),
    "PlanChangeRequest.exists": async () => false,
    "PlanChangeRequest.create": async (values) => {
      createdRequest = { _id: "0123456789abcdef01234571", ...values, async save() {} };
      return createdRequest;
    },
    "SupportTicket.create": async (values) => {
      createdTicket = { _id: "0123456789abcdef01234572", ...values };
      return createdTicket;
    },
  }, async () => {
    const response = responseStub();
    await subscriptionController.requestPlanChange({
      body: { planId, preferredStartDate: "2027-04-01", note: "Need more branches." },
      user: {
        id: "0123456789abcdef01234573",
        name: "Org Admin",
        organizationId,
        branchId: "0123456789abcdef01234574",
      },
    }, response);
    assert.equal(response.statusCode, 201);
    assert.equal(createdRequest.ticketId, createdTicket._id);
    assert.equal(createdTicket.planChangeRequestId, createdRequest._id);
    assert.equal(createdRequest.preferredStartDate.toISOString(), "2027-04-01T00:00:00.000Z");
    assert.equal(createdTicket.category, "Plan change");
    assert.match(createdTicket.messages[0].body, /Need more branches/);
    assert.match(createdTicket.messages[0].body, /2027-04-01/);
  });
});

test("tenant plan-change request rejects a duplicate pending request", async () => {
  let created = false;
  await withStubs({
    "Subscription.findOne": () => ({
      sort() { return this; },
      populate: async () => ({
        _id: "0123456789abcdef01234568",
        planId: { _id: "0123456789abcdef01234570", name: "Standard" },
      }),
    }),
    "Plan.findOne": async () => ({ _id: "0123456789abcdef01234569", name: "Premium", isActive: true }),
    "PlanChangeRequest.exists": async () => true,
    "PlanChangeRequest.create": async () => { created = true; },
  }, async () => {
    const response = responseStub();
    await subscriptionController.requestPlanChange({
      body: { planId: "0123456789abcdef01234569", preferredStartDate: "2027-04-01" },
      user: { id: "0123456789abcdef01234573", organizationId: "0123456789abcdef01234567" },
    }, response);
    assert.equal(response.statusCode, 409);
    assert.match(response.body.message, /already awaiting review/i);
    assert.equal(created, false);
  });
});

test("rejecting a plan-change request requires a reason and keeps the existing plan", async () => {
  const request = {
    _id: "0123456789abcdef01234567",
    subscriptionId: "0123456789abcdef01234568",
    organizationId: "0123456789abcdef01234569",
    requestedBy: "0123456789abcdef01234575",
    requestedPlanId: "0123456789abcdef01234570",
    status: "pending",
    async save() {},
  };
  const subscription = {
    _id: request.subscriptionId,
    organizationId: request.organizationId,
    planId: "0123456789abcdef01234572",
    async save() {},
  };
  await withFakeSmtp(async () => withStubs({
    "PlanChangeRequest.findOne": async () => request,
    "Subscription.findById": async () => subscription,
    "User.findById": () => ({ select: async () => ({
      branchId: "0123456789abcdef01234576",
      email: "org-admin@example.test",
      name: "Org Admin",
    }) }),
    "PlatformAuditLog.create": async (entry) => entry,
    "UserNotification.insertMany": async (documents) =>
      documents.map((document) => ({ _id: "0123456789abcdef01234574", ...document })),
  }, async () => {
    const missingReason = responseStub();
    await controller.reviewPlanChangeRequest({
      params: { id: request.subscriptionId },
      body: { requestId: request._id, action: "reject" },
      user: { id: "0123456789abcdef01234573", name: "Platform Admin" },
      app: { get: () => null },
    }, missingReason);
    assert.equal(missingReason.statusCode, 400);

    const response = responseStub();
    await controller.reviewPlanChangeRequest({
      params: { id: request.subscriptionId },
      body: { requestId: request._id, action: "reject", reason: "Please revisit next quarter." },
      user: { id: "0123456789abcdef01234573", name: "Platform Admin" },
      app: { get: () => null },
    }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(request.status, "rejected");
    assert.equal(request.reason, "Please revisit next quarter.");
    assert.equal(subscription.planId, "0123456789abcdef01234572");
    assert.equal(response.body.data.delivery.email.sent, true);
  }));
});
