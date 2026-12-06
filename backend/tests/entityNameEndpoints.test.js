const assert = require("node:assert/strict");
const test = require("node:test");
const Class = require("../models/Class");
const Subject = require("../models/Subject");
const ModuleCatalog = require("../models/ModuleCatalog");
const { createClass } = require("../controllers/classController");
const { createSubject } = require("../controllers/subjectController");
const { createPlan } = require("../controllers/platformController");

const response = () => ({
  statusCode: null,
  body: null,
  status(statusCode) { this.statusCode = statusCode; return this; },
  json(body) { this.body = body; return this; },
});

test("class creation rejects names without a letter before database access", async (t) => {
  const originalFindOne = Class.findOne;
  Class.findOne = () => { throw new Error("Class lookup should not run"); };
  t.after(() => { Class.findOne = originalFindOne; });

  const res = response();
  await createClass({ body: { className: "123", section: "A" } }, res);

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /at least one letter/);
});

test("subject creation rejects entity names outside the shared rule", async (t) => {
  const originalFindOne = Subject.findOne;
  Subject.findOne = () => { throw new Error("Subject lookup should not run"); };
  t.after(() => { Subject.findOne = originalFindOne; });

  const res = response();
  await createSubject({ body: { name: "A@B" } }, res);

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /only letters, numbers/);
});

test("plan creation rejects names without a letter before catalog lookup", async (t) => {
  const originalDistinct = ModuleCatalog.distinct;
  ModuleCatalog.distinct = () => { throw new Error("Catalog lookup should not run"); };
  t.after(() => { ModuleCatalog.distinct = originalDistinct; });

  const res = response();
  await createPlan({ body: { name: "2026" } }, res);

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /at least one letter/);
});
