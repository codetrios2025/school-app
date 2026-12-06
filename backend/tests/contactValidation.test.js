const assert = require("node:assert/strict");
const test = require("node:test");
const { validationResult } = require("express-validator");
const { studentValidator } = require("../validators/studentValidator");
const { createStaffUser } = require("../controllers/staffController");
const { register } = require("../controllers/authController");
const {
  validateEmail,
  validateEntityName,
  validateName,
  validatePhone,
} = require("../utils/contactValidation");

test("person names accept supported punctuation and reject digits or invalid lengths", () => {
  assert.equal(validateName("Meera O'Neil"), null);
  assert.match(validateName("Meera7"), /only letters/);
  assert.match(validateName("A"), /2–60 characters/);
  assert.match(validateName("M".repeat(61)), /2–60 characters/);
});

test("entity names allow digits and supported punctuation but require a letter and 2–100 characters", () => {
  assert.equal(validateEntityName("Single School 6-Dec-2026", "Organization name"), null);
  assert.equal(validateEntityName("Class 10 (A&B)", "Class name"), null);
  assert.match(validateEntityName("12345", "Organization name"), /at least one letter/);
  assert.match(validateEntityName("A", "Plan name"), /2–100 characters/);
  assert.match(validateEntityName("X".repeat(101), "School name"), /2–100 characters/);
});

test("phone numbers require ten digits and allow only an optional +91 prefix", () => {
  assert.equal(validatePhone("9876543210"), null);
  assert.equal(validatePhone("+919876543210"), null);
  assert.match(validatePhone("98765abc32"), /10 digits/);
  assert.match(validatePhone("+449876543210"), /10 digits/);
  assert.equal(validatePhone("", "Phone", true), null);
});

test("email validation rejects domains without a dot and supports optional values", () => {
  assert.match(validateEmail("meera.code@gmaicom"), /valid email address/);
  assert.equal(validateEmail("meera.code@gmail.com"), null);
  assert.equal(validateEmail("", "Email", true), null);
});

test("student API validation rejects an invalid person name and parent phone format", async () => {
  const request = {
    body: {
      name: "Meera7",
      email: "student@example.com",
      admissionNo: "A-1",
      rollNumber: "1",
      classId: "65a000000000000000000001",
      gender: "female",
      dateOfBirth: "2012-01-01",
      fatherName: "Ravi",
      motherName: "Meera",
      contactNumber: "98765abc32",
      emergencyContactName: "Meera",
      emergencyContactNumber: "9876543210",
      emergencyContactRelation: "Mother",
      address: {
        line1: "1 Main Street",
        country: "India",
        state: "Karnataka",
        district: "Bengaluru",
        city: "Bengaluru",
        pincode: "560001",
      },
    },
    params: {},
    query: {},
  };
  await Promise.all(studentValidator.map((validator) => validator.run(request)));
  const errors = validationResult(request).array();

  assert.ok(errors.some((error) => error.path === "name" && /2–60 characters/.test(error.msg)));
  assert.ok(errors.some((error) => error.path === "contactNumber" && /10 digits/.test(error.msg)));
});

test("staff API rejects invalid names before database role lookups", async () => {
  const response = {
    statusCode: null,
    body: null,
    status(statusCode) { this.statusCode = statusCode; return this; },
    json(body) { this.body = body; return this; },
  };

  await createStaffUser(
    {
      body: { name: "A1", email: "staff@example.com", roleId: "65a000000000000000000001" },
      user: { organizationId: "65a000000000000000000002" },
    },
    response,
  );

  assert.equal(response.statusCode, 400);
  assert.match(response.body.message, /Name must.*2–60 characters/);
});

test("public registration rejects an invalid name before querying tenant setup", async () => {
  const response = {
    statusCode: null,
    body: null,
    status(statusCode) { this.statusCode = statusCode; return this; },
    json(body) { this.body = body; return this; },
  };
  await register({ body: { name: "Meera7", email: "meera@example.com" } }, response);
  assert.equal(response.statusCode, 400);
  assert.match(response.body.message, /Name must.*2–60 characters/);
});
