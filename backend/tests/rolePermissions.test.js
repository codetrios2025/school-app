const assert = require("node:assert/strict");
const test = require("node:test");
const {
  authorize,
  permissionsForRole,
} = require("../middleware/authMiddleware");
const {
  ACTIONS,
  FULL_ACCESS_PERMISSIONS,
  MODULES,
  SYSTEM_ROLE_DEFINITIONS,
  SYSTEM_ROLE_TO_LEGACY_ROLE,
} = require("../constants/rolePermissions");

const runAuthorization = (middleware, user) => {
  const result = { statusCode: 200, nextCalled: false, body: null };
  const response = {
    status(statusCode) {
      result.statusCode = statusCode;
      return this;
    },
    json(body) {
      result.body = body;
      return this;
    },
  };

  middleware({ user }, response, () => {
    result.nextCalled = true;
  });
  return result;
};

test("system roles use valid permissions and Accountant only manages fees", () => {
  assert.equal(SYSTEM_ROLE_DEFINITIONS.length, 9);
  assert.ok(SYSTEM_ROLE_DEFINITIONS.some((role) => role.name === "Branch Admin"));
  for (const role of SYSTEM_ROLE_DEFINITIONS) {
    for (const permission of role.permissions) {
      assert.ok(MODULES.includes(permission.module));
      assert.ok(ACTIONS.includes(permission.action));
    }
  }

  const accountant = SYSTEM_ROLE_DEFINITIONS.find(
    (role) => role.name === "Accountant",
  );
  assert.ok(accountant.permissions.length > 0);
  assert.ok(accountant.permissions.every(({ module, action }) =>
    module === "fees" || (module === "academic_year" && action === "view"),
  ));
});

test("Super Admin receives every current permission, including portal and roles", () => {
  const permissions = permissionsForRole(
    "Super Admin",
    { permissions: [{ module: "dashboard", action: "view" }] },
    null,
  );
  const granted = new Set(
    permissions.map(({ module, action }) => `${module}:${action}`),
  );
  for (const module of MODULES) {
    for (const action of ACTIONS) {
      assert.ok(granted.has(`${module}:${action}`));
    }
  }
  assert.ok(granted.has("portal:view"));
  assert.ok(granted.has("roles:view"));
  assert.equal(permissions.length, FULL_ACCESS_PERMISSIONS.length);
});

test("API authorization matches every default role permission", () => {
  for (const role of SYSTEM_ROLE_DEFINITIONS) {
    const granted = new Set(
      role.permissions.map(({ module, action }) => `${module}:${action}`),
    );
    const user = {
      userType: "tenant",
      role: SYSTEM_ROLE_TO_LEGACY_ROLE[role.name],
      permissions: role.permissions,
    };

    for (const module of MODULES) {
      for (const action of ACTIONS) {
        const key = `${module}:${action}`;
        const result = runAuthorization(authorize(module, action), user);
        assert.equal(
          result.nextCalled,
          granted.has(key),
          `${role.name} ${granted.has(key) ? "should allow" : "should deny"} ${key}`,
        );
        if (!granted.has(key)) {
          assert.equal(result.statusCode, 403);
          assert.match(result.body.message, /permission/);
        }
      }
    }
  }
});

test("authorize requires every permission for mixed create/edit endpoints", () => {
  const guard = authorize("attendance", "create", {
    requireAll: [{ module: "attendance", action: "edit" }],
  });

  const denied = runAuthorization(guard, {
    userType: "tenant",
    role: "teacher",
    permissions: [{ module: "attendance", action: "create" }],
  });
  assert.equal(denied.statusCode, 403);
  assert.equal(denied.nextCalled, false);

  const allowed = runAuthorization(guard, {
    userType: "tenant",
    role: "teacher",
    permissions: [
      { module: "attendance", action: "create" },
      { module: "attendance", action: "edit" },
    ],
  });
  assert.equal(allowed.nextCalled, true);
});

test("legacy role restrictions continue to guard role-specific endpoints", () => {
  const guard = authorize("attendance_reports", "view", {
    legacyRoles: ["admin", "teacher"],
  });
  const result = runAuthorization(guard, {
    userType: "tenant",
    role: "student",
    permissions: [{ module: "attendance_reports", action: "view" }],
  });

  assert.equal(result.statusCode, 403);
  assert.equal(result.nextCalled, false);
});

test("direct API guards enforce legacy-role restrictions for sensitive actions", () => {
  const accountant = SYSTEM_ROLE_DEFINITIONS.find(
    (role) => role.name === "Accountant",
  );
  const parent = SYSTEM_ROLE_DEFINITIONS.find((role) => role.name === "Parent");
  const createFee = authorize("fees", "create", {
    legacyRoles: ["admin"],
  });
  const submitPayment = authorize("fees", "create", { legacyRoles: [] });

  const accountantCanCreateFees = runAuthorization(createFee, {
    userType: "tenant",
    role: SYSTEM_ROLE_TO_LEGACY_ROLE.Accountant,
    permissions: accountant.permissions,
  });
  assert.equal(accountantCanCreateFees.nextCalled, true);

  const parentCannotCreateFeeRecords = runAuthorization(createFee, {
    userType: "tenant",
    role: SYSTEM_ROLE_TO_LEGACY_ROLE.Parent,
    permissions: parent.permissions,
  });
  assert.equal(parentCannotCreateFeeRecords.statusCode, 403);
  assert.equal(parentCannotCreateFeeRecords.nextCalled, false);

  const parentCannotSubmitPayment = runAuthorization(submitPayment, {
    userType: "tenant",
    role: SYSTEM_ROLE_TO_LEGACY_ROLE.Parent,
    permissions: parent.permissions,
  });
  assert.equal(parentCannotSubmitPayment.statusCode, 403);
  assert.equal(parentCannotSubmitPayment.nextCalled, false);

  const accountantCannotSubmitAsParent = runAuthorization(submitPayment, {
    userType: "tenant",
    role: SYSTEM_ROLE_TO_LEGACY_ROLE.Accountant,
    permissions: accountant.permissions,
  });

  test("parents and students use the scoped portal instead of management permissions", () => {
    for (const roleName of ["Student", "Parent"]) {
      const role = SYSTEM_ROLE_DEFINITIONS.find((item) => item.name === roleName);
      const grants = new Set(role.permissions.map(({ module, action }) => `${module}:${action}`));
      assert.ok(grants.has("portal:view"));
      assert.ok(grants.has("dashboard:view"));
      assert.ok(!grants.has("fees:view"));
      assert.ok(!grants.has("students:view"));
      assert.ok(!grants.has("results:view"));
    }
  });
  assert.equal(accountantCannotSubmitAsParent.statusCode, 403);
  assert.equal(accountantCannotSubmitAsParent.nextCalled, false);
});
