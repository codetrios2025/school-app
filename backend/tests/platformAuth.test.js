const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const TokenBlacklist = require("../models/TokenBlacklist");
const PlatformUser = require("../models/PlatformUser");
const PlatformAuditLog = require("../models/PlatformAuditLog");
const platformAuthController = require("../controllers/platformAuthController");
const { isStrongPlatformPassword } = require("../utils/platformPasswordPolicy");
const {
  protect,
  protectPlatform,
  requirePlatformPermission,
} = require("../middleware/authMiddleware");

test("platform password policy requires length and all character classes", () => {
  assert.equal(isStrongPlatformPassword("GoodPass123!"), true);
  assert.equal(isStrongPlatformPassword("goodpass123!"), false);
  assert.equal(isStrongPlatformPassword("Good123!"), false);
  assert.equal(isStrongPlatformPassword(`GoodPass123!${"a".repeat(80)}`), false);
});

test("platform protection rejects a signed tenant token before tenant lookup", async () => {
  const originalExists = TokenBlacklist.exists;
  const originalSecret = process.env.JWT_SECRET;
  TokenBlacklist.exists = async () => false;
  process.env.JWT_SECRET = "platform-auth-test-secret";
  const token = jwt.sign(
    { id: "0123456789abcdef01234567", userType: "tenant" },
    process.env.JWT_SECRET,
  );
  const response = {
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
  };
  let continued = false;

  try {
    await protectPlatform(
      { headers: { authorization: `Bearer ${token}` } },
      response,
      () => {
        continued = true;
      },
    );
    assert.equal(response.statusCode, 403);
    assert.equal(response.body.message, "Platform user access is required");
    assert.equal(continued, false);
  } finally {
    TokenBlacklist.exists = originalExists;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test("school protection rejects a signed platform token before tenant lookup", async () => {
  const originalExists = TokenBlacklist.exists;
  const originalSecret = process.env.JWT_SECRET;
  TokenBlacklist.exists = async () => false;
  process.env.JWT_SECRET = "platform-auth-test-secret";
  const token = jwt.sign(
    { id: "0123456789abcdef01234567", userType: "platform" },
    process.env.JWT_SECRET,
  );
  const response = {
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
  };
  let continued = false;

  try {
    await protect(
      { headers: { authorization: `Bearer ${token}` } },
      response,
      () => {
        continued = true;
      },
    );
    assert.equal(response.statusCode, 403);
    assert.equal(response.body.message, "Tenant user access is required");
    assert.equal(continued, false);
  } finally {
    TokenBlacklist.exists = originalExists;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test("first-login platform sessions can only reach the password-change endpoint", async () => {
  const originalExists = TokenBlacklist.exists;
  const originalFindById = PlatformUser.findById;
  const originalSecret = process.env.JWT_SECRET;
  TokenBlacklist.exists = async () => false;
  PlatformUser.findById = () => ({
    lean: async () => ({
      _id: "0123456789abcdef01234567",
      status: "active",
      name: "Platform Admin",
      email: "admin@example.test",
      role: "super_admin",
      permissions: ["*"],
      mustChangePassword: true,
    }),
  });
  process.env.JWT_SECRET = "platform-auth-test-secret";
  const token = jwt.sign(
    { id: "0123456789abcdef01234567", userType: "platform" },
    process.env.JWT_SECRET,
  );
  const createResponse = () => ({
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

  try {
    let dashboardContinued = false;
    const dashboardResponse = createResponse();
    await protectPlatform(
      {
        headers: { authorization: `Bearer ${token}` },
        method: "GET",
        originalUrl: "/api/platform/dashboard",
      },
      dashboardResponse,
      () => {
        dashboardContinued = true;
      },
    );
    assert.equal(dashboardResponse.statusCode, 403);
    assert.equal(dashboardResponse.body.code, "PASSWORD_CHANGE_REQUIRED");
    assert.equal(dashboardContinued, false);

    let passwordRouteContinued = false;
    await protectPlatform(
      {
        headers: { authorization: `Bearer ${token}` },
        method: "POST",
        originalUrl: "/api/platform/auth/change-password",
      },
      createResponse(),
      () => {
        passwordRouteContinued = true;
      },
    );
    assert.equal(passwordRouteContinued, true);
  } finally {
    TokenBlacklist.exists = originalExists;
    PlatformUser.findById = originalFindById;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test("platform permission middleware allows Super Admin and denies tenant users", () => {
  const middleware = requirePlatformPermission("dashboard:view");
  const next = { called: false };
  const response = {
    statusCode: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  middleware({ user: { userType: "platform", role: "super_admin", permissions: ["*"] } }, response, () => {
    next.called = true;
  });
  assert.equal(next.called, true);

  response.statusCode = null;
  next.called = false;
  middleware({ user: { userType: "tenant", role: "admin" } }, response, () => {
    next.called = true;
  });
  assert.equal(response.statusCode, 403);
  assert.equal(next.called, false);
});

test("platform login only queries platform accounts and audits invalid credentials", async () => {
  const originalFindOne = PlatformUser.findOne;
  const originalAuditCreate = PlatformAuditLog.create;
  let query;
  let audit;
  PlatformUser.findOne = (filter) => {
    query = filter;
    return { select: async () => null };
  };
  PlatformAuditLog.create = async (entry) => {
    audit = entry;
    return entry;
  };
  const response = {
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
  };

  try {
    await platformAuthController.login(
      { body: { email: "tenant@example.test", password: "TenantPass123!" }, ip: "127.0.0.1" },
      response,
    );
    assert.deepEqual(query, { email: "tenant@example.test" });
    assert.equal(response.statusCode, 401);
    assert.equal(audit.action, "platform.login.failed");
    assert.equal(audit.actorEmail, "tenant@example.test");
    assert.equal(Object.prototype.hasOwnProperty.call(audit, "password"), false);
  } finally {
    PlatformUser.findOne = originalFindOne;
    PlatformAuditLog.create = originalAuditCreate;
  }
});

test("platform login returns a forced password-change session and audits success", async () => {
  const originalFindOne = PlatformUser.findOne;
  const originalAuditCreate = PlatformAuditLog.create;
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "platform-auth-test-secret";
  const platformUser = {
    _id: "0123456789abcdef01234567",
    email: "admin@example.test",
    name: "Platform Admin",
    role: "super_admin",
    permissions: ["*"],
    status: "active",
    mustChangePassword: true,
    comparePassword: async () => true,
    save: async () => {},
  };
  let audit;
  PlatformUser.findOne = () => ({ select: async () => platformUser });
  PlatformAuditLog.create = async (entry) => {
    audit = entry;
    return entry;
  };
  const response = {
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
  };

  try {
    await platformAuthController.login(
      { body: { email: platformUser.email, password: "InitialPass123!" }, ip: "127.0.0.1" },
      response,
    );
    assert.equal(response.statusCode, null);
    assert.equal(response.body.user.userType, "platform");
    assert.equal(response.body.user.mustChangePassword, true);
    assert.equal(audit.action, "platform.login.success");
    assert.equal(jwt.verify(response.body.token, process.env.JWT_SECRET).userType, "platform");
  } finally {
    PlatformUser.findOne = originalFindOne;
    PlatformAuditLog.create = originalAuditCreate;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});
