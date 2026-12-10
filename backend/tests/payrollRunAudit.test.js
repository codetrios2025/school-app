const assert = require("node:assert/strict");
const test = require("node:test");

require("../plugins/registerTenantPlugin");
const PayrollRun = require("../models/PayrollRun");

test("one-time payroll items keep timestamps without tenant or model audit hooks", () => {
  const itemSchema = PayrollRun.schema.path("employees").schema.path("oneTimeItems").schema;
  const saveHooks = itemSchema.s.hooks._pres.get("save") || [];

  assert.equal(itemSchema.options.timestamps, true);
  assert.equal(itemSchema.path("organizationId"), undefined);
  assert.equal(itemSchema.path("branchId"), undefined);
  assert.equal(saveHooks.some((hook) => hook.fn.name === "captureSaveState"), false);
  assert.equal(
    PayrollRun.schema.s.hooks._pres.get("save").some((hook) => hook.fn.name === "captureSaveState"),
    true,
  );
});
