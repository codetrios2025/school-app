const assert = require("node:assert/strict");
const test = require("node:test");
const {
  authorize,
  permissionsForRole,
  requireModule,
} = require("../middleware/authMiddleware");
const {
  ACTIONS,
  CORE_MODULES,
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

test("system roles use valid permissions and Accountant has scoped payroll access", () => {
  assert.equal(SYSTEM_ROLE_DEFINITIONS.length, 15);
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
    module === "dashboard" && action === "view" || module === "fees" || (module === "events" && action === "view") ||
      (module === "academic_year" && action === "view") ||
      module === "payroll" ||
      (module === "staff_attendance" && ["view", "export"].includes(action)),
  ));
  assert.ok(accountant.permissions.some(({ module, action }) => module === "payroll" && action === "view"));
  const hrManager = SYSTEM_ROLE_DEFINITIONS.find((role) => role.name === "HR Manager");
  assert.ok(hrManager.permissions.some(({ module, action }) => module === "payroll" && action === "view"));
  const staff = SYSTEM_ROLE_DEFINITIONS.find((role) => role.name === "Staff");
  assert.ok(hrManager.permissions.some(({ module, action }) => module === "leave" && action === "edit"));
  assert.ok(staff.permissions.some(({ module, action }) => module === "staff_attendance" && action === "create"));
  const orgAdmin = SYSTEM_ROLE_DEFINITIONS.find((role) => role.name === "Org Admin");
  const branchAdmin = SYSTEM_ROLE_DEFINITIONS.find((role) => role.name === "Branch Admin");
  const principal = SYSTEM_ROLE_DEFINITIONS.find((role) => role.name === "Principal");
  const admissionOfficer = SYSTEM_ROLE_DEFINITIONS.find((role) => role.name === "Admission Officer");
  const clerk = SYSTEM_ROLE_DEFINITIONS.find((role) => role.name === "Clerk");
  const teacher = SYSTEM_ROLE_DEFINITIONS.find((role) => role.name === "Teacher");
  const librarian = SYSTEM_ROLE_DEFINITIONS.find((role) => role.name === "Librarian");
  const transportManager = SYSTEM_ROLE_DEFINITIONS.find((role) => role.name === "Transport Manager");
  const admin = SYSTEM_ROLE_DEFINITIONS.find((role) => role.name === "Admin");
  assert.ok(admissionOfficer.permissions.some(({ module, action }) => module === "admissions" && action === "create"));
  assert.ok(clerk.permissions.some(({ module, action }) => module === "certificates" && action === "create"));
  assert.ok(clerk.permissions.some(({ module, action }) => module === "id_cards" && action === "create"));
  assert.equal(teacher.permissions.some(({ module }) => module === "admissions"), false);
  assert.equal(teacher.permissions.some(({ module }) => module === "library"), false);
  assert.ok(librarian.permissions.some(({ module, action }) => module === "library" && action === "view"));
  assert.ok(transportManager.permissions.some(({ module, action }) => module === "transport" && action === "view"));
  assert.ok(transportManager.permissions.some(({ module, action }) => module === "transport" && action === "export"));
  assert.equal(admin.permissions.some(({ module }) => module === "payroll"), false);
  assert.equal(principal.permissions.some(({ module }) => module === "payroll"), false);
  assert.ok(accountant.permissions.some(({ module, action }) => module === "payroll" && action === "export"));
  assert.ok(hrManager.permissions.some(({ module, action }) => module === "payroll" && action === "view"));
  for (const role of [orgAdmin, branchAdmin]) {
    assert.ok(role.permissions.some(({ module, action }) => module === "audit_log" && action === "view"));
    assert.ok(role.permissions.some(({ module, action }) => module === "backup_export" && action === "create"));
  }
  assert.equal(principal.permissions.some(({ module }) => ["audit_log", "backup_export"].includes(module)), false);
});

test("teachers and parents cannot access staff Library APIs", () => {
  for (const roleName of ["Teacher", "Parent"]) {
    const role = SYSTEM_ROLE_DEFINITIONS.find((item) => item.name === roleName);
    const result = runAuthorization(authorize("library", "view"), {
      userType: "tenant",
      role: SYSTEM_ROLE_TO_LEGACY_ROLE[roleName],
      permissions: role.permissions,
    });

    test("Library staff permissions are plan-gated and Librarian has full module access", () => {
      const librarian = SYSTEM_ROLE_DEFINITIONS.find((item) => item.name === "Librarian");
      assert.ok(librarian.permissions.some(({ module, action }) => module === "library" && action === "export"));
      const allowed = runAuthorization(authorize("library", "create"), {
        userType: "tenant",
        role: SYSTEM_ROLE_TO_LEGACY_ROLE.Librarian,
        roleName: "Librarian",
        permissions: librarian.permissions,
        moduleAvailability: { library: true },
      });
      assert.equal(allowed.nextCalled, true);
      const unavailable = runAuthorization(requireModule("library"), {
        userType: "tenant",
        moduleAvailability: { library: false },
      });
      assert.equal(unavailable.statusCode, 403);
      assert.equal(unavailable.body.code, "MODULE_NOT_INCLUDED");
    });
    assert.equal(result.statusCode, 403);
    assert.equal(result.nextCalled, false);
  }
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

test("existing student and parent roles retain portal certificates and ID card access", () => {
  for (const roleName of ["Student", "Parent"]) {
    const permissions = permissionsForRole(
      roleName,
      { permissions: [{ module: "portal", action: "view" }] },
      null,
    );
    const granted = new Set(permissions.map(({ module, action }) => `${module}:${action}`));
    assert.ok(granted.has("certificates:view"));
    assert.ok(granted.has("certificates:create"));
    assert.ok(granted.has("id_cards:view"));
  }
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

test("core tenant modules bypass plan availability while non-core modules remain gated", () => {
  for (const module of CORE_MODULES) {
    const result = runAuthorization(requireModule(module), {
      userType: "tenant",
      moduleAvailability: { [module]: false },
    });
    assert.equal(result.nextCalled, true, `${module} should be available on every plan`);
  }
  const restricted = runAuthorization(requireModule("classes"), {
    userType: "tenant",
    moduleAvailability: { classes: false },
  });
  assert.equal(restricted.statusCode, 403);
  assert.equal(restricted.body.code, "MODULE_NOT_INCLUDED");
});

test("Org Admin receives core permissions even when an older role record omitted them", () => {
  const result = runAuthorization(authorize("support_tickets", "view"), {
    userType: "tenant",
    role: "admin",
    roleName: "Org Admin",
    permissions: [],
    moduleAvailability: { support_tickets: false },
  });
  assert.equal(result.nextCalled, true);
});

test("read-only subscription state still permits core support and billing actions", () => {
  const admin = {
    userType: "tenant",
    role: "admin",
    roleName: "Org Admin",
    permissions: [],
    tenantReadOnly: true,
  };
  assert.equal(runAuthorization(authorize("support_tickets", "create"), admin).nextCalled, true);
  assert.equal(runAuthorization(authorize("my_subscription", "create"), admin).nextCalled, true);
  const blocked = runAuthorization(authorize("classes", "create"), admin);
  assert.equal(blocked.statusCode, 403);
  assert.equal(blocked.body.code, "SUBSCRIPTION_READ_ONLY");
});

test("core permission aliases preserve access for existing role records", () => {
  for (const [module, legacyModule] of [
    ["school_settings", "settings"],
    ["branches", "branch"],
    ["my_subscription", "subscription"],
    ["support_tickets", "support"],
    ["notifications_inbox", "notifications"],
    ["profile", "portal"],
  ]) {
    const result = runAuthorization(authorize(module, "view"), {
      userType: "tenant",
      role: "admin",
      permissions: [{ module: legacyModule, action: "view" }],
    });
    assert.equal(result.nextCalled, true, `${legacyModule} should map to ${module}`);
  }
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

test("teachers and portal roles can view events but cannot manage them", () => {
  for (const roleName of ["Teacher", "Student", "Parent"]) {
    const role = SYSTEM_ROLE_DEFINITIONS.find((item) => item.name === roleName);
    const user = {
      userType: "tenant",
      role: SYSTEM_ROLE_TO_LEGACY_ROLE[roleName],
      permissions: role.permissions,
    };
    assert.equal(runAuthorization(authorize("events", "view"), user).nextCalled, true);
    assert.equal(runAuthorization(authorize("events", "create"), user).statusCode, 403);
  }
});

test("event module availability is enforced independently of event permissions", () => {
  const result = runAuthorization(requireModule("events"), {
    userType: "tenant",
    moduleAvailability: { events: false },
  });
  assert.equal(result.statusCode, 403);
  assert.equal(result.body.code, "MODULE_NOT_INCLUDED");
});
