const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server");

const storage = fs.mkdtempSync(path.join(os.tmpdir(), "school-certificates-"));
process.env.CERTIFICATES_STORAGE_DIR = storage;
require("../plugins/registerTenantPlugin");

const AcademicYear = require("../models/AcademicYear");
const CertificateNumberSeries = require("../models/CertificateNumberSeries");
const CertificateRequest = require("../models/CertificateRequest");
const Fee = require("../models/Fee");
const SchoolSettings = require("../models/SchoolSettings");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const User = require("../models/User");
const ParentStudentLink = require("../models/ParentStudentLink");
const { withTenantContext } = require("../plugins/tenantScope");
const certificateService = require("../services/certificates");
const controller = require("../controllers/certificatesController");
const { authorize } = require("../middleware/authMiddleware");

let replicaSet;
let sequence = 0;
const objectId = () => new mongoose.Types.ObjectId();
const response = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});
const restore = (t, originals) => t.after(() => originals.forEach(
  ([model, method, implementation]) => { model[method] = implementation; },
));

before(async () => {
  replicaSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replicaSet.getUri());
  await Promise.all([
    AcademicYear.init(),
    CertificateNumberSeries.init(),
    CertificateRequest.init(),
    Fee.init(),
    SchoolSettings.init(),
    Student.init(),
    StudentEnrollment.init(),
    User.init(),
  ]);
});

after(async () => {
  await mongoose.disconnect();
  await replicaSet?.stop();
  fs.rmSync(storage, { recursive: true, force: true });
});

const createTenant = async () => {
  sequence += 1;
  const tenant = {
    organizationId: objectId(),
    branchId: objectId(),
    academicYearId: objectId(),
  };
  await withTenantContext(tenant, () => AcademicYear.create({
    _id: tenant.academicYearId,
    organizationId: tenant.organizationId,
    name: `202${sequence}-2${sequence}`,
    startDate: new Date("2026-04-01T00:00:00.000Z"),
    endDate: new Date("2027-03-31T00:00:00.000Z"),
    isCurrent: true,
    status: "active",
  }));
  return tenant;
};

test("template bodies reject unknown variables and render known variables", () => {
  assert.throws(() => certificateService.validateCertificateBody("Hello {unknownField}"), /Unknown template variable/);
  assert.throws(() => certificateService.validateCertificateBody("Hello {studentName"), /format/);
  certificateService.validateCertificateBody("Hello {studentName}, issued {issueDate}");
  assert.equal(
    certificateService.renderTemplateBody("Hello {studentName} · {issueDate}", {
      studentName: "Riya",
      issueDate: "12/05/2026",
    }),
    "Hello Riya · 12/05/2026",
  );
});

test("certificate PDF renders template variables and branch school branding", async () => {
  const pdf = await certificateService.buildCertificatePdf({
    template: {
      title: "Bonafide Certificate",
      bodyText: "This certifies {studentName}, child of {parentName}.",
      header: { showSchoolName: true, showAddress: false, showLogo: false },
      footer: { showSignature: false, showSeal: false, principalLabel: "Principal" },
    },
    variables: { studentName: "Riya Student", parentName: "Parent One", issueDate: "01/05/2026" },
    schoolSettings: { schoolName: "Branch School", principalName: "A. Principal" },
    certificateNo: "BON/2026-27/0001",
    verificationUrl: "https://school.example/verify/random-token",
    compress: false,
  });
  const source = pdf.toString("latin1");
  const text = [...source.matchAll(/\[([^\]]*)\]\s*TJ/g)]
    .map((match) => [...match[1].matchAll(/<([0-9a-f]+)>/gi)]
      .map((part) => Buffer.from(part[1], "hex").toString("latin1"))
      .join(""))
    .join("\n");
  assert.equal(pdf.subarray(0, 4).toString("ascii"), "%PDF");
  assert.match(text, /Riya Student/);
  assert.match(text, /Parent One/);
  assert.match(text, /Branch School/);
});

test("concurrent number allocations are unique and gap-free", async () => {
  const tenant = await createTenant();
  await withTenantContext(tenant, () => CertificateNumberSeries.create({
    ...tenant,
    type: "transfer",
    prefix: "TC",
    startNumber: 1,
    nextNumber: 1,
    padding: 4,
  }));
  const count = 18;
  const allocated = await Promise.all(Array.from({ length: count }, async () => {
    const session = await mongoose.startSession();
    let number;
    try {
      await session.withTransaction(async () => {
        number = await withTenantContext(tenant, () =>
          certificateService.allocateCertificateNumber({ tenant, type: "transfer", session }));
      });
      return number;
    } finally {
      await session.endSession();
    }
  }));
  assert.equal(new Set(allocated).size, count);
  assert.deepEqual(
    allocated.map((value) => Number(value.split("/").at(-1))).sort((a, b) => a - b),
    Array.from({ length: count }, (_, index) => index + 1),
  );
});

test("TC issue blocks on fee dues and Branch Admin override leaves a complete audit snapshot", async () => {
  const tenant = await createTenant();
  const studentUser = await withTenantContext(tenant, () => User.create({
    name: "Riya Student",
    email: `student-${sequence}@example.test`,
    password: "example-password",
    role: "student",
    status: "active",
  }));
  const classId = objectId();
  const student = await withTenantContext(tenant, () => Student.create({
    userId: studentUser._id,
    rollNumber: `R-${sequence}`,
    classId,
    admissionNo: `A-${sequence}`,
    parentName: "Parent One",
    dateOfBirth: new Date("2012-01-01T00:00:00.000Z"),
    status: "active",
  }));
  await withTenantContext(tenant, () => SchoolSettings.create({
    ...tenant,
    schoolName: "Branch School",
    principalName: "A. Principal",
  }));
  await withTenantContext(tenant, () => StudentEnrollment.create({
    studentId: student._id,
    classId,
    academicYearId: tenant.academicYearId,
    rollNumber: student.rollNumber,
    status: "enrolled",
  }));
  await withTenantContext(tenant, () => Fee.create({
    studentId: student._id,
    title: "Outstanding fees",
    academicYear: `202${sequence}-2${sequence}`,
    academicYearId: tenant.academicYearId,
    amount: 500,
    dueDate: new Date("2027-03-31T00:00:00.000Z"),
  }));
  const request = await withTenantContext(tenant, () => CertificateRequest.create({
    ...tenant,
    studentId: student._id,
    type: "transfer",
    requestedBy: studentUser._id,
    requesterRole: "parent",
    status: "approved",
    tcDetails: {
      dateOfLeaving: new Date(Date.now() - 24 * 60 * 60 * 1000),
      reason: "Family relocation",
      conduct: "Good",
      lastClassStudied: "Class 8",
      promotionStatus: "Promoted",
      feePaidUpTo: "March 2026",
      remarks: "Transfer requested",
    },
  }));
  await withTenantContext(tenant, () => certificateService.ensureCertificateTemplates(tenant));

  await assert.rejects(
    () => withTenantContext(tenant, () => certificateService.issueCertificate({
      requestId: request._id,
      tenant,
      user: { id: objectId(), roleName: "Clerk", name: "Clerk" },
    })),
    (error) => error.code === "FEE_DUES_BLOCK" && error.status === 409,
  );
  const seriesBeforeOverride = await withTenantContext(tenant, () =>
    CertificateNumberSeries.findOne({ ...tenant, type: "transfer" }).lean());
  assert.equal(seriesBeforeOverride.nextNumber, 1);

  const result = await withTenantContext(tenant, () => certificateService.issueCertificate({
    requestId: request._id,
    tenant,
    user: { id: objectId(), roleName: "Branch Admin", name: "Branch Admin" },
    overrideReason: "Approved fee waiver due to relocation",
  }));
  assert.equal(result.request.status, "issued");
  assert.equal(result.request.certificateNo, `TC/202${sequence}-2${sequence}/0001`);
  assert.equal(result.request.templateSnapshot.variables.studentName, "Riya Student");
  assert.equal(result.request.checkSnapshot.overrideReason, "Approved fee waiver due to relocation");
  assert.ok(fs.existsSync(path.join(storage, result.request.documentFilename)));
  const savedStudent = await withTenantContext(tenant, () => Student.findById(student._id).lean());
  const enrollment = await withTenantContext(tenant, () => StudentEnrollment.findOne({ studentId: student._id }).lean());
  const savedUser = await withTenantContext(tenant, () => User.findById(studentUser._id).lean());
  assert.equal(savedStudent.status, "inactive");
  assert.equal(enrollment.status, "left");
  assert.equal(enrollment.endedAt.toISOString(), request.tcDetails.dateOfLeaving.toISOString());
  assert.equal(savedUser.loginEnabled, false);

  const reversalResponse = response();
  await controller.reverseTransferCertificate({
    user: {
      id: objectId(),
      name: "Organization Admin",
      roleName: "Org Admin",
      organizationId: tenant.organizationId,
      branchId: tenant.branchId,
    },
    academicYear: { _id: tenant.academicYearId },
    params: { id: String(request._id) },
    body: { reason: "Leaving was entered in error" },
    ip: "127.0.0.1",
    get: () => "",
  }, reversalResponse);
  assert.equal(reversalResponse.statusCode, 200);
  const restoredStudent = await withTenantContext(tenant, () => Student.findById(student._id).lean());
  const restoredEnrollment = await withTenantContext(tenant, () => StudentEnrollment.findOne({ studentId: student._id }).lean());
  const restoredUser = await withTenantContext(tenant, () => User.findById(studentUser._id).lean());
  const cancelledCertificate = await withTenantContext(tenant, () => CertificateRequest.findById(request._id).lean());
  assert.equal(restoredStudent.status, "active");
  assert.equal(restoredEnrollment.status, "enrolled");
  assert.equal(restoredUser.loginEnabled, true);
  assert.equal(cancelledCertificate.status, "cancelled");
});

test("parent requests are filtered to their linked child and tenant branch", async (t) => {
  const ownChildId = objectId();
  const linkedOtherId = objectId();
  const organizationId = objectId();
  const branchId = objectId();
  const academicYearId = objectId();
  let requestFilter;
  const originals = [
    [ParentStudentLink, "find", ParentStudentLink.find],
    [Student, "find", Student.find],
    [CertificateRequest, "find", CertificateRequest.find],
  ];
  restore(t, originals);
  ParentStudentLink.find = () => ({ select() { return this; }, lean: async () => [{ studentId: ownChildId }] });
  Student.find = () => ({ select() { return this; }, lean: async () => [] });
  CertificateRequest.find = (filter) => {
    requestFilter = filter;
    return {
      sort() { return this; },
      populate() { return this; },
      lean: async () => [],
    };
  };
  const res = response();
  await controller.myRequests({
    user: { id: objectId(), role: "parent", organizationId, branchId, email: "parent@example.test" },
    academicYear: { _id: academicYearId },
  }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(requestFilter.studentId.$in, [String(ownChildId)]);
  assert.equal(String(requestFilter.organizationId), String(organizationId));
  assert.equal(String(requestFilter.branchId), String(branchId));
  assert.equal(String(requestFilter.academicYearId), String(academicYearId));
  assert.notEqual(String(requestFilter.studentId.$in[0]), String(linkedOtherId));
});

test("public certificate verification exposes only the redacted allow-listed fields", async (t) => {
  const originalFindOne = CertificateRequest.findOne;
  let verificationStatus = "issued";
  CertificateRequest.findOne = () => ({
    populate() { return this; },
    lean: async () => ({
      status: verificationStatus,
      type: "bonafide",
      certificateNo: "BON/2026-27/0001",
      issuedAt: new Date("2026-05-01T00:00:00.000Z"),
      verificationTokenHash: "private-hash",
      feeId: objectId(),
      studentId: {
        admissionNo: "A1",
        userId: { name: "Riya Student", phone: "9999999999" },
        classId: { className: "Class 5", section: "A", address: "private" },
      },
      templateSnapshot: { schoolName: "Branch School", principalName: "Private" },
    }),
  });
  restore(t, [[CertificateRequest, "findOne", originalFindOne]]);
  const token = "A".repeat(43);
  const res = response();
  await controller.verifyCertificate({ params: { token } }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(Object.keys(res.body.data).sort(), [
    "cancelled", "certificateNo", "className", "issueDate", "schoolName",
    "studentName", "type", "typeLabel", "valid",
  ]);
  assert.equal(res.body.data.valid, true);
  assert.equal(res.body.data.studentName, "Riya Student");
  assert.equal("phone" in res.body.data, false);
  assert.equal("admissionNo" in res.body.data, false);
  verificationStatus = "cancelled";
  const cancelled = response();
  await controller.verifyCertificate({ params: { token } }, cancelled);
  assert.equal(cancelled.body.data.valid, false);
  assert.equal(cancelled.body.data.cancelled, true);
});

test("teachers without certificate permission receive 403", async () => {
  const middleware = authorize("certificates", "view");
  const res = response();
  let nextCalled = false;
  await middleware({
    user: {
      userType: "tenant",
      role: "teacher",
      roleName: "Teacher",
      permissions: [{ module: "students", action: "view" }],
      moduleAvailability: { certificates: true },
    },
    method: "GET",
  }, res, () => { nextCalled = true; });
  assert.equal(res.statusCode, 403);
  assert.equal(nextCalled, false);
});
