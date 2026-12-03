const test = require("node:test");
const assert = require("node:assert/strict");
const Organization = require("../models/Organization");
const Plan = require("../models/Plan");
const Subscription = require("../models/Subscription");
const PlatformInvoice = require("../models/PlatformInvoice");
const PlatformAuditLog = require("../models/PlatformAuditLog");
const controller = require("../controllers/platformController");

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

test("organization deletion requires the exact name and retains the record", async () => {
  const originalFindOne = Organization.findOne;
  const originalAuditCreate = PlatformAuditLog.create;
  let saved = false;
  let audit;
  const organization = {
    _id: "0123456789abcdef01234567",
    name: "Demo School",
    status: "active",
    deletedAt: null,
    async save() { saved = true; },
  };
  Organization.findOne = async () => organization;
  PlatformAuditLog.create = async (entry) => { audit = entry; return entry; };

  try {
    const invalidResponse = responseStub();
    await controller.deleteOrganization(
      { params: { id: organization._id }, body: { confirmName: "demo school" } },
      invalidResponse,
    );
    assert.equal(invalidResponse.statusCode, 400);
    assert.equal(saved, false);

    const response = responseStub();
    await controller.deleteOrganization(
      {
        params: { id: organization._id },
        body: { confirmName: organization.name },
        user: { id: "0123456789abcdef01234568", email: "admin@example.test", role: "super_admin" },
        ip: "127.0.0.1",
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(organization.status, "suspended");
    assert.ok(organization.deletedAt instanceof Date);
    assert.equal(audit.action, "organization.deleted");
    assert.equal(audit.details.softDelete, true);
  } finally {
    Organization.findOne = originalFindOne;
    PlatformAuditLog.create = originalAuditCreate;
  }
});

test("a plan with subscriptions cannot be deleted", async () => {
  const originalFindById = Plan.findById;
  const originalExists = Subscription.exists;
  const originalAuditCreate = PlatformAuditLog.create;
  let deleted = false;
  Plan.findById = async () => ({ _id: "0123456789abcdef01234567", async deleteOne() { deleted = true; } });
  Subscription.exists = async () => true;
  PlatformAuditLog.create = async () => { throw new Error("A blocked delete must not be audited as success"); };

  try {
    const response = responseStub();
    await controller.deletePlan({ params: { id: "0123456789abcdef01234567" } }, response);
    assert.equal(response.statusCode, 409);
    assert.match(response.body.message, /deactivate it instead/i);
    assert.equal(deleted, false);
  } finally {
    Plan.findById = originalFindById;
    Subscription.exists = originalExists;
    PlatformAuditLog.create = originalAuditCreate;
  }
});

test("a paid invoice cannot be voided", async () => {
  const originalFindById = PlatformInvoice.findById;
  const originalAuditCreate = PlatformAuditLog.create;
  let saved = false;
  PlatformInvoice.findById = async () => ({
    _id: "0123456789abcdef01234567",
    status: "paid",
    async save() { saved = true; },
  });
  PlatformAuditLog.create = async () => { throw new Error("A blocked void must not be audited as success"); };

  try {
    const response = responseStub();
    await controller.voidInvoice({ params: { id: "0123456789abcdef01234567" } }, response);
    assert.equal(response.statusCode, 409);
    assert.equal(saved, false);
  } finally {
    PlatformInvoice.findById = originalFindById;
    PlatformAuditLog.create = originalAuditCreate;
  }
});
