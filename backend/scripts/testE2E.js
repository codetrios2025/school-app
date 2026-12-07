const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const { MongoMemoryServer } = require("mongodb-memory-server");

const backendDirectory = require("node:path").resolve(__dirname, "..");
const bootstrapPassword = "Boot!Passw0rd-OnlyForE2E";
const platformPassword = "Platform!Passw0rd-Changed";
const organizationPassword = "School!Passw0rd-Changed";

const getAvailablePort = () => new Promise((resolve, reject) => {
  const listener = net.createServer();
  listener.once("error", reject);
  listener.listen(0, "127.0.0.1", () => {
    const { port } = listener.address();
    listener.close((error) => error ? reject(error) : resolve(port));
  });
});

const waitForServer = (child, logLines) => new Promise((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error("Server did not start within 90 seconds")), 90000);
  const onData = (chunk) => {
    const text = chunk.toString();
    logLines.push(text);
    if (logLines.join("").includes("Server running on port")) {
      clearTimeout(timeout);
      resolve();
    }
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  child.once("error", (error) => {
    clearTimeout(timeout);
    reject(error);
  });
  child.once("exit", (code) => {
    clearTimeout(timeout);
    reject(new Error(`Server exited before becoming ready (code ${code})`));
  });
});

const stopServer = (child) => new Promise((resolve) => {
  if (!child || child.exitCode !== null) return resolve();
  const timeout = setTimeout(() => {
    child.kill();
    resolve();
  }, 10000);
  child.once("exit", () => {
    clearTimeout(timeout);
    resolve();
  });
  child.kill();
});

const main = async () => {
  let mongo;
  let serverProcess;
  const serverLogs = [];
  try {
    mongo = await MongoMemoryServer.create({
      binary: { version: "7.0.14" },
      instance: {
        launchTimeout: 60000,
        args: ["--quiet", "--wiredTigerCacheSizeGB", "1"],
      },
    });
    const port = await getAvailablePort();
    const databaseName = `school_e2e_${Date.now()}`;
    const mongoUri = mongo.getUri(databaseName);
    const origin = `http://127.0.0.1:${port}`;
    serverProcess = spawn(process.execPath, ["server.js"], {
      cwd: backendDirectory,
      env: {
        ...process.env,
        NODE_ENV: "test",
        MONGO_URI: mongoUri,
        PORT: String(port),
        JWT_SECRET: "isolated-e2e-jwt-secret",
        SUPER_ADMIN_NAME: "Test Super Admin",
        SUPER_ADMIN_EMAIL: "superadmin@e2e.example.test",
        SUPER_ADMIN_PASSWORD: bootstrapPassword,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    await waitForServer(serverProcess, serverLogs);

    const request = async (label, path, {
      method = "GET",
      token,
      body,
      yearId,
      query,
      formData = false,
      formDataField = "teacherData",
      attachment,
      rawBinary = false,
      extraHeaders = {},
      rawResponse = false,
    } = {}) => {
      const headers = {};
      if (token) headers.authorization = `Bearer ${token}`;
      if (yearId) headers["x-academic-year-id"] = yearId;
      Object.entries(extraHeaders).forEach(([name, value]) => {
        headers[name.toLowerCase()] = value;
      });
      let requestBody;
      if (body !== undefined) {
        if (attachment) {
          requestBody = new FormData();
          Object.entries(body).forEach(([name, value]) => requestBody.append(name, String(value)));
          requestBody.append(
            "attachment",
            new Blob([Buffer.from(attachment.contents)], { type: attachment.mimetype }),
            attachment.filename,
          );
        } else if (formData) {
          requestBody = new FormData();
          requestBody.append(formDataField, JSON.stringify(body));
        } else {
          headers["content-type"] = "application/json";
          requestBody = JSON.stringify(body);
        }
      }
      const requestUrl = new URL(`${origin}${path}`);
      Object.entries(query || {}).forEach(([key, value]) => {
        if (value !== undefined && value !== null) requestUrl.searchParams.set(key, String(value));
      });
      const response = await fetch(requestUrl, {
        method,
        headers,
        ...(requestBody !== undefined ? { body: requestBody } : {}),
      });
      const payload = rawBinary ? null : await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          `${label} failed (${response.status}): ${payload?.message || JSON.stringify(payload)}`,
        );
      }
      if (rawBinary) return Buffer.from(await response.arrayBuffer());
      return rawResponse ? payload : payload.data ?? payload;
    };
    const createOrganization = async (name, adminEmail) => {
      const data = await request("Create Independent School", "/api/platform/organizations", {
        method: "POST",
        token: platformToken,
        body: {
          name,
          type: "independent",
          contactName: "School Contact",
          contactEmail: `${name.toLowerCase().replace(/[^a-z0-9]+/g, ".")}@example.test`,
          planId,
          adminName: "School Admin",
          adminEmail,
        },
      });
      return data;
    };
    const login = async (email, password) =>
      request("Login", "/api/auth/login", {
        method: "POST",
        body: { email, password },
      });
    const changeTenantPassword = async (token, oldPassword, extraHeaders = {}) =>
      request("Change tenant password", "/api/auth/change-password", {
        method: "POST",
        token,
        body: { oldPassword, newPassword: organizationPassword },
        extraHeaders,
      });
    const createE2EStudent = ({ name, email, admissionNo, rollNumber, classId }) =>
      request("Create teacher-scope test student", "/api/students", {
        method: "POST",
        token: adminToken,
        yearId,
        formData: true,
        formDataField: "studentData",
        body: {
          name,
          email,
          admissionNo,
          rollNumber,
          classId,
          gender: "other",
          dateOfBirth: "2012-01-01",
          fatherName: "Test Parent",
          motherName: "Test Parent Two",
          parentName: "Test Parent",
          parentEmail: "parent@e2e.example.test",
          contactNumber: "5555550103",
          emergencyContactName: "Emergency Contact",
          emergencyContactNumber: "5555550104",
          emergencyContactRelation: "Parent",
          address: {
            line1: "1 E2E Street",
            country: "Testland",
            state: "Test State",
            district: "Test District",
            city: "Test City",
            pincode: "00001",
          },
        },
      });
    const expectForbidden = async (label, path, options) => {
      let error;
      try {
        await request(label, path, options);
      } catch (requestError) {
        error = requestError;
      }
      assert.match(error?.message || "", /403/, `${label} should be rejected with 403`);
    };

    console.log("E2E: authenticating platform administrator");
    const platformLogin = await request("Platform login", "/api/platform/auth/login", {
      method: "POST",
      body: { email: "superadmin@e2e.example.test", password: bootstrapPassword },
    });
    await request("Change platform bootstrap password", "/api/platform/auth/change-password", {
      method: "POST",
      token: platformLogin.token,
      body: { currentPassword: bootstrapPassword, newPassword: platformPassword },
    });
    const platformToken = platformLogin.token;
    const platformInbox = await request("Load platform notification inbox", "/api/notifications/my", {
      token: platformToken,
      rawResponse: true,
    });
    assert.ok(Array.isArray(platformInbox.data));

    console.log("E2E: seeding platform modules and creating Trial plan");
    const modules = await request("Load module catalog", "/api/platform/modules", {
      token: platformToken,
    });
    assert.ok(Array.isArray(modules) && modules.length >= 24, "Module catalog should be seeded at startup");
    const moduleKeys = modules.map((module) => module.key);
    const plan = await request("Create Trial plan", "/api/platform/plans", {
      method: "POST",
      token: platformToken,
      body: {
        name: "Test Trial 2026",
        description: "Isolated end-to-end test plan",
        price: 0,
        currency: "INR",
        billingCycle: "monthly",
        trialDays: 14,
        limits: { branches: 3, students: 100, teachers: 20, storageGb: 5 },
        includedModules: moduleKeys,
      },
    });
    const planId = plan._id;
    const growthPlan = await request("Create growth plan", "/api/platform/plans", {
      method: "POST",
      token: platformToken,
      body: {
        name: "Test Growth 2026",
        description: "Plan-change destination",
        price: 2500,
        currency: "INR",
        billingCycle: "monthly",
        trialDays: 14,
        limits: { branches: 3, students: 100, teachers: 20, storageGb: 5 },
        includedModules: moduleKeys,
      },
    });

    console.log("E2E: creating independent school and opening tenant workflows");
    const organization = await createOrganization(
      "Single School 6-Dec-2026",
      "org-admin@e2e.example.test",
    );
    const adminCredentials = organization.firstAdmin;
    const tenantLogin = await login(adminCredentials.email, adminCredentials.temporaryPassword);
    await changeTenantPassword(tenantLogin.token, adminCredentials.temporaryPassword);
    const adminToken = tenantLogin.token;
    const tenantInbox = await request("Load Org Admin notification inbox without module permission", "/api/notifications/my", {
      token: adminToken,
      rawResponse: true,
    });
    assert.ok(Array.isArray(tenantInbox.data));
    const initialSchoolSettings = await request("Load organization school settings", "/api/school-settings", {
      token: adminToken,
    });
    assert.equal(initialSchoolSettings.schoolName, "Single School 6-Dec-2026");
    assert.equal(initialSchoolSettings.branchName, "Main Campus");
    assert.equal(initialSchoolSettings.branchCount, 1);
    await request("Update school identity", "/api/school-settings", {
      method: "PUT",
      token: adminToken,
      body: { schoolName: "Updated School 6-Dec-2026" },
    });
    const refreshedSchoolSettings = await request("Reload saved school identity", "/api/school-settings", {
      token: adminToken,
    });
    assert.equal(refreshedSchoolSettings.schoolName, "Updated School 6-Dec-2026");
    assert.equal(refreshedSchoolSettings.identityName, "Updated School 6-Dec-2026");
    const academicYears = await request("Load academic years", "/api/academic-years", {
      token: adminToken,
    });
    const currentYear = academicYears.find((year) => year.isCurrent);
    assert.ok(currentYear, "New organization should have a current academic year");
    const yearId = currentYear._id;
    const dashboard = await request("Load dashboard", "/api/dashboard/admin", {
      token: adminToken,
      yearId,
    });
    assert.equal(dashboard.academicYear._id, yearId);
    const tenantSubscription = await request("Load subscription", "/api/subscriptions/mine", { token: adminToken });
    assert.ok(tenantSubscription.planId, "Subscription should include its plan");

    console.log("E2E: exercising organization support and plan-change workflows");
    const ticket = await request("Create support ticket", "/api/support", {
      method: "POST",
      token: adminToken,
      body: { subject: "E2E support request", category: "General", body: "Testing tenant support." },
    });
    assert.ok(ticket._id, "Support ticket should be created");
    const tenantTickets = await request("List organization tickets", "/api/support", { token: adminToken });
    assert.ok(tenantTickets.some((item) => String(item._id) === String(ticket._id)));
    await request("Load organization ticket detail", `/api/support/${ticket._id}`, { token: adminToken });
    await request("Reply to organization ticket", `/api/support/${ticket._id}/replies`, {
      method: "POST",
      token: adminToken,
      body: { body: "Following up from the organization." },
    });
    const platformSupportInbox = await request("Verify support reply notification on platform", "/api/notifications/my", {
      token: platformToken,
      rawResponse: true,
    });
    assert.ok(platformSupportInbox.data.some((item) =>
      item.category === "support" && item.message.includes(ticket.subject)));
    await request("Reply to organization ticket as platform support", `/api/platform/tickets/${ticket._id}/replies`, {
      method: "POST",
      token: platformToken,
      body: { body: "Platform support reply." },
    });
    const tenantSupportInbox = await request("Verify platform support reply reaches Org Admin", "/api/notifications/my", {
      token: adminToken,
      rawResponse: true,
    });
    assert.ok(tenantSupportInbox.data.some((item) =>
      item.category === "support" && item.message.includes(ticket.subject)));
    await request("Update support ticket status as platform", `/api/platform/tickets/${ticket._id}`, {
      method: "PATCH",
      token: platformToken,
      body: { status: "in_progress" },
    });
    const tenantStatusInbox = await request("Verify platform status change reaches Org Admin", "/api/notifications/my", {
      token: adminToken,
      rawResponse: true,
    });
    assert.ok(tenantStatusInbox.data.some((item) =>
      item.category === "support" && item.title === "Support ticket status changed"));
    await request("Close organization ticket", `/api/support/${ticket._id}`, {
      method: "PATCH",
      token: adminToken,
      body: { status: "closed" },
    });
    const platformStatusInbox = await request("Verify support status notification on platform", "/api/notifications/my", {
      token: platformToken,
      rawResponse: true,
    });
    assert.ok(platformStatusInbox.data.some((item) =>
      item.category === "support" && item.title.includes("status")));
    const planChange = await request("Request plan change", "/api/subscriptions/request-plan-change", {
      method: "POST",
      token: adminToken,
      body: {
        planId: growthPlan._id,
        preferredStartDate: "2027-04-01",
        note: "Please enable the growth plan.",
      },
    });
    assert.equal(planChange.request.status, "pending");
    assert.ok(planChange.ticket?._id, "Plan change should create a linked organization support ticket");
    assert.equal(planChange.ticket.category, "Plan change");
    const planChangeTicket = await request(
      "Load plan-change support ticket",
      `/api/support/${planChange.ticket._id}`,
      { token: adminToken },
    );
    assert.equal(String(planChangeTicket.planChangeRequestId), String(planChange.request._id));
    const pendingSubscription = await request("Read pending plan-change status", "/api/subscriptions/mine", {
      token: adminToken,
    });
    assert.equal(pendingSubscription.planChangeRequest.status, "pending");
    assert.equal(String(pendingSubscription.planChangeRequest.preferredStartDate).slice(0, 10), "2027-04-01");
    const pendingPlanRequestCount = await request(
      "Count pending platform plan-change requests",
      "/api/platform/subscriptions/plan-requests/count",
      { token: platformToken },
    );
    assert.equal(pendingPlanRequestCount.count, 1);
    const platformSubscriptions = await request("List platform subscriptions", "/api/platform/subscriptions", {
      token: platformToken,
    });
    const matchingSubscription = platformSubscriptions.find((item) =>
      String(item.organizationId?._id || item.organizationId) === String(tenantLogin.user.organizationId));
    assert.ok(matchingSubscription, "Platform should find the tenant subscription");
    await request("Approve plan-change request", `/api/platform/subscriptions/${matchingSubscription._id}/plan-change-request`, {
      method: "PATCH",
      token: platformToken,
      body: { requestId: planChange.request._id, action: "approve", decisionNote: "Approved in E2E." },
    });
    const planDecisionInbox = await request("Verify plan decision notification on Org Admin", "/api/notifications/my", {
      token: adminToken,
      rawResponse: true,
    });
    assert.ok(planDecisionInbox.data.some((item) => item.category === "plan_request"));
    const approvedSubscription = await request("Read approved plan-change status", "/api/subscriptions/mine", {
      token: adminToken,
    });
    assert.equal(approvedSubscription.planChangeRequest.status, "approved");
    assert.equal(approvedSubscription.planChangeRequest.reason, "Approved in E2E.");
    assert.equal(approvedSubscription.planId._id, growthPlan._id);
    assert.equal(approvedSubscription.limits.branches, 3);
    assert.deepEqual(approvedSubscription.planId.includedModules, moduleKeys);
    const clearedPlanRequestCount = await request(
      "Clear approved platform plan-change request count",
      "/api/platform/subscriptions/plan-requests/count",
      { token: platformToken },
    );
    assert.equal(clearedPlanRequestCount.count, 0);

    console.log("E2E: creating scoped staff users and validating branch access");
    const branches = await request("List organization branches", "/api/branches/mine", { token: adminToken });
    const secondBranch = await request("Create second branch with administrator", "/api/branches", {
      method: "POST",
      token: adminToken,
      body: {
        name: "North Branch 2",
        slug: "e2e-branch-two",
        adminName: "North Branch Admin",
        adminEmail: "branch-admin@e2e.example.test",
        adminPassword: "Branch!Passw0rd-Temporary",
      },
    });
    const thirdBranch = await request("Create third branch under the plan limit", "/api/branches", {
      method: "POST",
      token: adminToken,
      body: {
        name: "East Branch 3",
        slug: "e2e-branch-three",
        adminName: "East Branch Admin",
        adminEmail: "branch-admin-three@e2e.example.test",
        adminPassword: "Branch!Passw0rd-Temporary",
      },
    });
    assert.ok(thirdBranch.firstAdmin?.id, "Org Admin should create a branch while below the limit");
    let branchLimitError;
    try {
      await request("Reject branch creation at plan limit", "/api/branches", {
        method: "POST",
        token: adminToken,
        body: {
          name: "West Branch 4",
          slug: "e2e-branch-four",
          adminName: "West Branch Admin",
          adminEmail: "branch-admin-four@e2e.example.test",
        },
      });
    } catch (error) {
      branchLimitError = error;
    }
    assert.match(branchLimitError?.message || "", /failed \(400\).*Branch limit reached \(3 of 3\)/);
    await request("Set one extra branch for the organization", `/api/platform/subscriptions/${matchingSubscription._id}`, {
      method: "PATCH",
      token: platformToken,
      body: { action: "set_extra_branches", extraBranches: 1 },
    });
    const overriddenSubscription = await request("Verify branch limit override", "/api/subscriptions/mine", {
      token: adminToken,
    });
    assert.equal(overriddenSubscription.extraBranches, 1);
    assert.equal(overriddenSubscription.limits.branches, 4);
    const fourthBranch = await request("Create branch allowed by platform override", "/api/branches", {
      method: "POST",
      token: adminToken,
      body: {
        name: "West Branch 4",
        slug: "e2e-branch-four",
        adminName: "West Branch Admin",
        adminEmail: "branch-admin-four@e2e.example.test",
        adminPassword: "Branch!Passw0rd-Temporary",
      },
    });
    assert.ok(fourthBranch.firstAdmin?.id, "Platform override should allow one more branch");
    const branchAdminLogin = await login(secondBranch.firstAdmin.email, secondBranch.firstAdmin.temporaryPassword);
    await changeTenantPassword(branchAdminLogin.token, secondBranch.firstAdmin.temporaryPassword);
    const branchAdminToken = branchAdminLogin.token;
    await expectForbidden("Reject branch creation by Branch Admin", "/api/branches", {
      method: "POST",
      token: branchAdminToken,
      body: {
        name: "Unauthorized Branch",
        slug: "e2e-unauthorized-branch",
        adminName: "Unauthorized Admin",
        adminEmail: "unauthorized-admin@e2e.example.test",
      },
    });
    await expectForbidden("Reject branch edit by Branch Admin", `/api/branches/${thirdBranch._id}`, {
      method: "PATCH",
      token: branchAdminToken,
      body: { name: "Unauthorized Rename" },
    });
    const branchAdminMe = await request("Load branch administrator identity", "/api/auth/me", {
      token: branchAdminToken,
    });
    assert.equal(String(branchAdminMe.branchId), String(secondBranch._id));
    let crossBranchError;
    try {
      await request("Reject branch administrator access to main branch", "/api/dashboard/admin", {
        token: branchAdminToken,
        yearId,
        extraHeaders: { "X-Branch-Id": branches[0]._id },
      });
    } catch (error) {
      crossBranchError = error;
    }
    assert.match(crossBranchError?.message || "", /403.*access to the selected branch/);
    const branchDetails = await request("Load branch detail", `/api/branches/${secondBranch._id}/users`, {
      token: adminToken,
    });
    assert.equal(String(branchDetails.branch._id), String(secondBranch._id));
    assert.ok(
      branchDetails.branch.admin,
      `Branch detail should expose its administrator: ${JSON.stringify({ branchAdminMe, branchDetails })}`,
    );
    assert.equal(branchDetails.branch.admin.email, secondBranch.firstAdmin.email);
    assert.ok(Number.isInteger(branchDetails.branch.studentCount));

    const limitedRole = await request("Create custom limited role", "/api/roles", {
      method: "POST",
      token: adminToken,
      body: {
        name: "Dashboard Only",
        description: "Dashboard-only test role",
        permissions: [{ module: "dashboard", action: "view" }],
      },
    });
    const staffUser = await request("Create custom-role user", "/api/roles/staff", {
      method: "POST",
      token: adminToken,
      body: {
        name: "Limited Staff",
        email: "limited-staff@e2e.example.test",
        roleId: limitedRole.id,
        branchIds: [branches[0]._id, secondBranch._id],
        defaultBranchId: branches[0]._id,
        password: "Limited!Passw0rd-Temporary",
      },
    });
    assert.equal(staffUser.roleName, limitedRole.name);
    assert.equal(staffUser.branchIds.length, 2);
    const listedStaff = await request("List organization staff", "/api/roles/staff", { token: adminToken });
    assert.ok(listedStaff.some((item) => item.email === "limited-staff@e2e.example.test"));
    const limitedLogin = await login("limited-staff@e2e.example.test", "Limited!Passw0rd-Temporary");
    await changeTenantPassword(limitedLogin.token, "Limited!Passw0rd-Temporary");
    const limitedInbox = await request("Load custom-role notification inbox without module permission", "/api/notifications/my", {
      token: limitedLogin.token,
      rawResponse: true,
    });
    assert.ok(Array.isArray(limitedInbox.data));
    await request("Load dashboard for custom-role user", "/api/dashboard/admin", {
      token: limitedLogin.token,
      yearId,
    });
    let restrictedApiError;
    try {
      await request("Reject restricted student list", "/api/students", { token: limitedLogin.token, yearId });
    } catch (error) {
      restrictedApiError = error;
    }
    assert.match(restrictedApiError?.message || "", /403/);
    const switchedStaff = await request("Switch custom-role user branch", "/api/auth/switch-branch", {
      method: "POST",
      token: limitedLogin.token,
      body: { branchId: secondBranch._id },
    });
    assert.equal(String(switchedStaff.user.branchId), String(secondBranch._id));
    const switchedBack = await request("Switch custom-role user to first branch", "/api/auth/switch-branch", {
      method: "POST",
      token: switchedStaff.token,
      body: { branchId: branches[0]._id },
    });
    assert.equal(String(switchedBack.user.branchId), String(branches[0]._id));
    const closedTicket = await request("Verify organization ticket is closed", `/api/support/${ticket._id}`, {
      token: adminToken,
    });
    assert.equal(closedTicket.status, "closed");
    await request("Log out branch administrator", "/api/auth/logout", {
      method: "POST",
      token: branchAdminToken,
    });

    console.log("E2E: creating year-scoped class, subject, teacher and mapping");
    const schoolClass = await request("Create class and section", "/api/classes", {
      method: "POST",
      token: adminToken,
      body: { className: "Grade 6", section: "A" },
    });
    const tenantRoles = await request("Load organization roles for teacher user", "/api/roles", {
      token: adminToken,
    });
    const teacherRole = tenantRoles.find((role) => role.name === "Teacher");
    assert.ok(teacherRole, "The organization should have a Teacher role");
    const teacherStaff = await request("Create Amit Choudhary teacher login", "/api/roles/staff", {
      method: "POST",
      token: adminToken,
      body: {
        name: "Amit Choudhary",
        email: "amit.choudhary@e2e.example.test",
        roleId: teacherRole._id,
        branchIds: [branches[0]._id],
        defaultBranchId: branches[0]._id,
        password: "Amit!Passw0rd-Temporary",
      },
    });
    const teacherLogin = await login(teacherStaff.email, "Amit!Passw0rd-Temporary");
    await changeTenantPassword(teacherLogin.token, "Amit!Passw0rd-Temporary");
    const teacherToken = teacherLogin.token;
    const teacherInbox = await request("Load teacher notification inbox without module permission", "/api/notifications/my", {
      token: teacherToken,
      yearId,
      rawResponse: true,
    });
    assert.ok(Array.isArray(teacherInbox.data));
    const subject = await request("Create subject", "/api/subjects", {
      method: "POST",
      token: adminToken,
      body: { name: "Test Mathematics 101" },
    });
    const teacher = await request("Create teacher", "/api/teachers", {
      method: "POST",
      token: adminToken,
      formData: true,
      body: {
        name: "Test Teacher",
        email: "teacher@e2e.example.test",
        teacherProfile: {
          employeeId: "E2E-TEACHER-1",
          phone: "5555550101",
          gender: "other",
          dateOfBirth: "1985-01-01",
          designation: "Teacher",
          department: "Mathematics",
          qualification: "B.Ed",
          specialization: "Mathematics",
          joiningDate: "2020-01-01",
          employmentType: "full_time",
          address: "E2E Test Address",
          emergencyContactName: "Emergency Contact",
          emergencyContactPhone: "5555550102",
          subjectIds: [subject._id],
        },
      },
    });
    const profileOnlyTeacherResponse = await request("Create teacher without login", "/api/teachers", {
      method: "POST",
      token: adminToken,
      formData: true,
      body: {
        name: "Profile-only Teacher",
        email: "profile-only-teacher@e2e.example.test",
        createLogin: false,
        teacherProfile: {
          employeeId: "E2E-TEACHER-2",
          phone: "5555550111",
          gender: "other",
          dateOfBirth: "1985-01-01",
          designation: "Teacher",
          department: "Mathematics",
          qualification: "B.Ed",
          specialization: "Mathematics",
          joiningDate: "2020-01-01",
          employmentType: "full_time",
          address: "E2E Test Address",
          emergencyContactName: "Emergency Contact",
          emergencyContactPhone: "5555550112",
          subjectIds: [subject._id],
        },
      },
      rawResponse: true,
    });
    assert.equal(profileOnlyTeacherResponse.loginEnabled, false);
    const profileOnlyTeacher = profileOnlyTeacherResponse.data;
    await request("Assign Amit as class teacher", `/api/classes/${schoolClass._id}/class-teacher`, {
      method: "PATCH",
      token: adminToken,
      body: { teacherId: teacherStaff._id },
    });
    await request("Map subject and teacher to class", `/api/classes/${schoolClass._id}/subjects`, {
      method: "POST",
      token: adminToken,
      yearId,
      body: { subjectId: subject._id, teacherId: teacherStaff._id, periodsPerWeek: 4 },
    });

    console.log("E2E: creating student and parent portal accounts");
    const student = await request("Create student", "/api/students", {
      method: "POST",
      token: adminToken,
      yearId,
      formData: true,
      formDataField: "studentData",
      body: {
        name: "Test Student",
        email: "student@e2e.example.test",
        admissionNo: "E2E-ADM-1",
        rollNumber: "1",
        classId: schoolClass._id,
        gender: "other",
        dateOfBirth: "2012-01-01",
        fatherName: "Test Parent",
        motherName: "Test Parent Two",
        parentName: "Test Parent",
        parentEmail: "parent@e2e.example.test",
        contactNumber: "5555550103",
        emergencyContactName: "Emergency Contact",
        emergencyContactNumber: "5555550104",
        emergencyContactRelation: "Parent",
        address: {
          line1: "1 E2E Street",
          country: "Testland",
          state: "Test State",
          district: "Test District",
          city: "Test City",
          pincode: "00001",
        },
      },
    });
    const parentAccounts = await request("Create parent portal account", "/api/students/portal-accounts", {
      method: "POST",
      token: adminToken,
      yearId,
      body: { classId: schoolClass._id, studentIds: [student._id] },
    });
    const parentCredential = parentAccounts.credentials.find((item) => item.accountType === "Parent");
    assert.ok(parentCredential, "Parent portal credential should be returned");
    const additionalStudents = [];
    for (const [index, name] of [
      [2, "Maya Singh"],
      [3, "Nina Shah"],
      [4, "Kabir Patel"],
      [5, "Riya Mehta"],
    ]) {
      additionalStudents.push(await createE2EStudent({
        name,
        email: `student${index}@e2e.example.test`,
        admissionNo: `E2E-ADM-${index}`,
        rollNumber: String(index),
        classId: schoolClass._id,
      }));
    }
    const outsideClass = await request("Create a class outside Amit's scope", "/api/classes", {
      method: "POST",
      token: adminToken,
      body: { className: "8-B", section: "B" },
    });
    const outsideStudent = await createE2EStudent({
      name: "Outside Student",
      email: "outside-student@e2e.example.test",
      admissionNo: "E2E-OUTSIDE-1",
      rollNumber: "1",
      classId: outsideClass._id,
    });
    const outsideStudentReset = await request("Create out-of-scope student portal account", `/api/students/${outsideStudent._id}/portal/reset-password`, {
      method: "POST",
      token: adminToken,
      yearId,
      body: { accountType: "student" },
    });
    const teacherDashboard = await request("Load Amit's teacher dashboard", "/api/dashboard/teacher", {
      token: teacherToken,
      yearId,
    });
    assert.equal(teacherDashboard.teacher.name, "Amit Choudhary");
    assert.equal(teacherDashboard.summary.classes, 1);
    assert.equal(teacherDashboard.summary.students, 5);
    assert.equal(teacherDashboard.summary.assignments, 1);
    assert.equal(teacherDashboard.summary.attendancePending, 1);
    const teacherStudents = await request("Load Amit's scoped students", "/api/students", {
      token: teacherToken,
      yearId,
      rawResponse: true,
    });
    assert.equal(teacherStudents.data.length, 5);
    assert.equal(String(teacherStudents.teacherScope.defaultClassId), String(schoolClass._id));
    assert.ok(teacherStudents.data.some((item) => String(item._id) === String(student._id)));
    assert.ok(additionalStudents.every((item) =>
      teacherStudents.data.some((scoped) => String(scoped._id) === String(item._id))));
    assert.ok(!teacherStudents.data.some((item) => String(item._id) === String(outsideStudent._id)));
    const allowedStudentDetail = await request("Open an allowed student detail", `/api/students/${student._id}`, {
      token: teacherToken,
      yearId,
    });
    assert.equal(String(allowedStudentDetail._id), String(student._id));
    await expectForbidden("Reject outside student detail", `/api/students/${outsideStudent._id}`, {
      token: teacherToken,
      yearId,
    });
    await expectForbidden("Reject outside student list filter", `/api/students?classId=${outsideClass._id}`, {
      token: teacherToken,
      yearId,
    });
    const teacherBranding = await request("Load teacher branding without settings permission", "/api/school-settings/branding", {
      token: teacherToken,
    });
    assert.equal(teacherBranding.identityName, "Updated School 6-Dec-2026");
    const attendanceClasses = await request("Load Amit's attendance classes", "/api/attendance/classes", {
      token: teacherToken,
      yearId,
    });
    assert.equal(attendanceClasses.length, 1);
    assert.equal(String(attendanceClasses[0]._id), String(schoolClass._id));
    assert.equal(attendanceClasses[0].isClassTeacher, true);
    const attendanceRoster = await request("Load Amit's attendance roster", `/api/attendance/students/${schoolClass._id}`, {
      token: teacherToken,
      yearId,
    });
    assert.equal(attendanceRoster.length, 5);
    await expectForbidden("Reject attendance access to another class", `/api/attendance/students/${outsideClass._id}`, {
      token: teacherToken,
      yearId,
    });
    const attendanceDate = new Date(currentYear.startDate).toISOString().slice(0, 10);
    await request("Save attendance for Amit's class", "/api/attendance", {
      method: "POST",
      token: teacherToken,
      yearId,
      body: {
        classId: schoolClass._id,
        subjectId: subject._id,
        date: attendanceDate,
        records: attendanceRoster.map((item) => ({ studentId: item._id, status: "present" })),
      },
    });
    await expectForbidden("Reject Amit marking attendance outside class-teacher scope", "/api/attendance", {
      method: "POST",
      token: teacherToken,
      yearId,
      body: {
        classId: outsideClass._id,
        subjectId: subject._id,
        date: attendanceDate,
        records: [{ studentId: outsideStudent._id, status: "present" }],
      },
    });
    const notificationClasses = await request("Load Amit's notification audience classes", "/api/notifications/classes", {
      token: teacherToken,
      yearId,
    });
    assert.equal(notificationClasses.length, 1);
    assert.equal(String(notificationClasses[0]._id), String(schoolClass._id));
    const notificationRecipients = await request("Search Amit's selected-student audience", `/api/notifications/recipients?classId=${schoolClass._id}`, {
      token: teacherToken,
      yearId,
    });
    assert.equal(notificationRecipients.length, 5);
    await expectForbidden("Reject notification audience outside teacher scope", `/api/notifications/recipients?classId=${outsideClass._id}`, {
      token: teacherToken,
      yearId,
    });
    const classNotification = await request("Send class notification as Amit", "/api/notifications", {
      method: "POST",
      token: teacherToken,
      yearId,
      body: {
        title: "Class 6-A notice",
        message: "Teacher scope notification test",
        target: "class",
        classId: schoolClass._id,
        channels: ["inApp"],
      },
    });
    assert.equal(classNotification.recipients.length, 6);
    const outsideStudentUserId = outsideStudent.userId?._id || outsideStudent.userId;
    await expectForbidden("Reject notification to an out-of-scope student", "/api/notifications", {
      method: "POST",
      token: teacherToken,
      yearId,
      body: {
        title: "Out of scope",
        message: "This student must not receive the notice",
        target: "individual",
        classId: schoolClass._id,
        recipientId: outsideStudentUserId,
        channels: ["inApp"],
      },
    });
    const studentReset = await request("Get student portal credentials", `/api/students/${student._id}/portal/reset-password`, {
      method: "POST",
      token: adminToken,
      yearId,
      body: { accountType: "student" },
    });
    const studentCredential = studentReset.credentials[0];
    assert.ok(studentCredential, "Student portal credential should be returned");
    const studentLogin = await login(studentCredential.loginId, studentCredential.temporaryPassword);
    const staleBranchHeader = { "X-Branch-Id": "65a000000000000000000099" };
    assert.ok(studentLogin.user.branchIds.includes(studentLogin.user.defaultBranchId));
    assert.equal(
      JSON.parse(Buffer.from(studentLogin.token.split(".")[1], "base64url").toString()).branchId,
      studentLogin.user.defaultBranchId,
    );
    let branchHeaderError;
    try {
      await request("Reproduce branch-header rejection", "/api/portal/dashboard", {
        token: studentLogin.token,
        yearId,
        extraHeaders: staleBranchHeader,
      });
    } catch (error) {
      branchHeaderError = error;
    }
    assert.match(branchHeaderError?.message || "", /You do not have access to the selected branch/);
    await changeTenantPassword(studentLogin.token, studentCredential.temporaryPassword, staleBranchHeader);
    const studentToken = studentLogin.token;
    const studentInbox = await request("Load student notification inbox without module permission", "/api/notifications/my", {
      token: studentToken,
      rawResponse: true,
    });
    assert.ok(studentInbox.data.some((item) =>
      item.category === "announcement" && item.title === "Class 6-A notice"));
    const classAnnouncement = studentInbox.data.find((item) => item.title === "Class 6-A notice");
    const markedAnnouncement = await request(
      "Mark own class announcement as read",
      `/api/notifications/my/${classAnnouncement._id}/read`,
      { method: "PUT", token: studentLogin.token },
    );
    assert.equal(markedAnnouncement.isRead, true);
    const outsideStudentCredential = outsideStudentReset.credentials[0];
    assert.ok(outsideStudentCredential, "Out-of-scope student account should be created");
    const outsideStudentLogin = await login(
      outsideStudentCredential.loginId,
      outsideStudentCredential.temporaryPassword,
    );
    await changeTenantPassword(outsideStudentLogin.token, outsideStudentCredential.temporaryPassword);
    const outsideStudentInbox = await request("Verify class announcement excludes other-class student", "/api/notifications/my", {
      token: outsideStudentLogin.token,
      rawResponse: true,
    });
    assert.ok(!outsideStudentInbox.data.some((item) => item.title === "Class 6-A notice"));
    await assert.rejects(
      () => request("Reject marking another user's notification read", `/api/notifications/my/${classAnnouncement._id}/read`, {
        method: "PUT",
        token: outsideStudentLogin.token,
      }),
      /failed \(404\).*Notification not found/,
    );
    const emptyMonthAttendance = await request(
      "Load portal attendance for an empty month",
      "/api/portal/attendance?month=2099-01",
      { token: studentToken, yearId },
    );
    assert.deepEqual(emptyMonthAttendance.records, []);
    assert.equal(emptyMonthAttendance.summary.total, 0);
    const studentMe = await request("Load student self identity", "/api/auth/me", {
      token: studentToken,
      extraHeaders: staleBranchHeader,
    });
    assert.equal(studentMe.defaultBranchId, studentLogin.user.defaultBranchId);
    await request("Load student profile with stale branch header", "/api/portal/profile", {
      token: studentToken,
      extraHeaders: staleBranchHeader,
    });
    await request("Load student permissions with stale branch header", "/api/roles/me/permissions", {
      token: studentToken,
      extraHeaders: staleBranchHeader,
    });
    const parentLogin = await login(parentCredential.loginId, parentCredential.temporaryPassword);
    assert.ok(parentLogin.user.branchIds.includes(parentLogin.user.defaultBranchId));
    assert.equal(
      JSON.parse(Buffer.from(parentLogin.token.split(".")[1], "base64url").toString()).branchId,
      parentLogin.user.defaultBranchId,
    );
    await changeTenantPassword(parentLogin.token, parentCredential.temporaryPassword, staleBranchHeader);
    const parentToken = parentLogin.token;
    const parentInbox = await request("Load parent notification inbox without module permission", "/api/notifications/my", {
      token: parentToken,
      rawResponse: true,
    });
    assert.ok(Array.isArray(parentInbox.data));

    console.log("E2E: testing fees and portal fee summary");
    const feeStudents = await request(
      "Load fee students for selected class section",
      `/api/fees/students?classId=${schoolClass._id}`,
      { token: adminToken, yearId },
    );
    assert.ok(feeStudents.some((item) => String(item._id) === String(student._id)));
    const concession = await request("Approve student fee concession", "/api/fees/concessions", {
      method: "POST",
      token: adminToken,
      yearId,
      body: {
        studentId: student._id,
        feeHead: "E2E Tuition",
        discountType: "percent",
        value: 10,
        reason: "Sibling discount",
      },
    });
    assert.equal(concession.reason, "Sibling discount");
    const fee = await request("Create student fee", "/api/fees", {
      method: "POST",
      token: adminToken,
      yearId,
      body: {
        studentId: student._id,
        classId: schoolClass._id,
        title: "E2E Tuition",
        academicYear: currentYear.name,
        amount: 1500,
        dueDate: "2027-01-15",
        description: "E2E fee record",
      },
    });
    assert.equal(fee.grossAmount, 1500);
    assert.equal(fee.concessionAmount, 150);
    assert.equal(fee.amount, 1350);
    const studentFeeInbox = await request("Verify fee invoice notification reaches its student", "/api/notifications/my", {
      token: studentToken,
      rawResponse: true,
    });
    const parentFeeInbox = await request("Verify fee invoice notification reaches linked parent", "/api/notifications/my", {
      token: parentToken,
      rawResponse: true,
    });
    assert.ok(studentFeeInbox.data.some((item) => item.category === "fees" && item.title.includes(fee.title)));
    assert.ok(parentFeeInbox.data.some((item) => item.category === "fees" && item.title.includes(fee.title)));
    const parentDashboard = await request("Load parent dashboard with due fees", "/api/portal/dashboard", {
      token: parentToken,
      yearId,
    });
    assert.equal(parentDashboard.feeDue, 1350);
    const feeDashboard = await request("Verify fee discounts in dashboard report", "/api/dashboard/admin", {
      token: adminToken,
      yearId,
    });
    const feeReport = feeDashboard.feeTotals.find((item) => item.currency === "INR");
    assert.equal(feeReport.grossBilled, 1500);
    assert.equal(feeReport.concessions, 150);
    assert.equal(feeReport.billed, 1350);
    await request("Collect student fee", `/api/fees/${fee._id}/payments`, {
      method: "POST",
      token: adminToken,
      yearId,
      body: { amount: 1350, method: "cash", reference: "E2E-CASH-1" },
    });
    const portalFees = await request("Verify paid portal fee", "/api/portal/fees", {
      token: parentToken,
      yearId,
    });
    assert.equal(portalFees.due, 0);
    assert.equal(portalFees.invoices[0].grossAmount, 1500);
    assert.equal(portalFees.invoices[0].concessionAmount, 150);
    console.log("E2E: saving timetable and assignment workflows");
    const timetableClasses = await request("Load timetable class options", "/api/classes/timetable-options", {
      token: adminToken,
      yearId,
    });
    assert.ok(timetableClasses.some((item) => String(item._id) === String(schoolClass._id)));
    const template = await request("Create period template", "/api/timetable/templates", {
      method: "POST",
      token: adminToken,
      yearId,
      body: {
        name: "Test Periods",
        workingDays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
        isDefault: true,
        periods: [{ name: "Period 1", order: 1, startTime: "09:00", endTime: "09:45", type: "class" }],
      },
    });
    await request("Save timetable entry", "/api/timetable/entries", {
      method: "POST",
      token: adminToken,
      yearId,
      body: {
        templateId: template._id,
        classId: schoolClass._id,
        day: "monday",
        periodOrder: 1,
        subjectId: subject._id,
        teacherId: teacherStaff._id,
      },
    });
    const teachingAssignment = await request("Create teaching assignment", "/api/assignments", {
      method: "POST",
      token: adminToken,
      yearId,
      body: { teacherId: teacherStaff._id, classId: schoolClass._id, subjectId: subject._id },
    });
    assert.ok(teachingAssignment.length, "Teaching assignment should be created");
    const classwork = await request("Create classwork", "/api/portal/assignments", {
      method: "POST",
      token: adminToken,
      yearId,
      attachment: {
        filename: "fractions.pdf",
        mimetype: "application/pdf",
        contents: "classwork attachment e2e",
      },
      body: {
        classId: schoolClass._id,
        subjectId: subject._id,
        title: "E2E classwork 2026",
        description: "API-only assignment test",
        dueDate: "2027-02-01",
      },
    });
    assert.equal(classwork.attachment.originalName, "fractions.pdf");
    const classworkOptions = await request("Load classwork options", "/api/portal/assignments/options", {
      token: adminToken,
      yearId,
    });
    assert.ok(classworkOptions.some((mapping) =>
      String(mapping.classId?._id) === String(schoolClass._id) &&
      String(mapping.subjectId?._id) === String(subject._id)));
    const teacherOptions = await request("Load Amit's mapped classwork options", "/api/portal/assignments/options", {
      token: teacherToken,
      yearId,
    });
    assert.equal(teacherOptions.length, 1);
    assert.equal(String(teacherOptions[0].classId._id), String(schoolClass._id));
    const teacherClasswork = await request("Create classwork as Amit", "/api/portal/assignments", {
      method: "POST",
      token: teacherToken,
      yearId,
      body: {
        classId: schoolClass._id,
        subjectId: subject._id,
        title: "Amit Classwork",
        description: "Teacher scope regression",
        dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        allowLateSubmission: true,
        allowMarkAsDone: true,
        maxMarks: 10,
      },
    });
    const assignmentNotice = await request("Verify classwork notification reaches student", "/api/notifications/my", {
      token: studentToken,
      rawResponse: true,
    });
    assert.ok(assignmentNotice.data.some((item) =>
      item.category === "assignment" && item.title === "New classwork" && item.message.includes("Amit Classwork")));
    const parentAssignmentNotice = await request("Verify classwork notification reaches linked parent", "/api/notifications/my", {
      token: parentToken,
      rawResponse: true,
    });
    assert.ok(parentAssignmentNotice.data.some((item) =>
      item.category === "assignment" && item.title === "New classwork" && item.message.includes("Amit Classwork")));
    const teacherManagedClasswork = await request("List Amit's classwork", "/api/portal/assignments/manage", {
      token: teacherToken,
      yearId,
    });
    assert.ok(teacherManagedClasswork.some((item) => String(item._id) === String(teacherClasswork._id)));
    const startingAssignmentCounts = teacherManagedClasswork.find((item) =>
      String(item._id) === String(teacherClasswork._id));
    assert.equal(startingAssignmentCounts.submittedCount, 0);
    assert.equal(startingAssignmentCounts.totalStudents, 5);
    await request("Submit classwork as student", `/api/portal/assignments/${teacherClasswork._id}/submissions?studentId=${student._id}`, {
      method: "POST",
      token: studentToken,
      yearId,
      attachment: {
        filename: "student-work.pdf",
        mimetype: "application/pdf",
        contents: "student submission attachment",
      },
      body: { text: "I completed the worksheet.", done: false },
    });
    const studentClasswork = await request("Verify own submission appears in student portal", "/api/portal/assignments", {
      token: studentToken,
      yearId,
    });
    const submittedClasswork = studentClasswork.find((item) =>
      String(item._id) === String(teacherClasswork._id));
    assert.equal(submittedClasswork.studentStatus, "submitted");
    const submittedCounts = await request("Verify classwork submitted count is 1 of 5", "/api/portal/assignments/manage", {
      token: teacherToken,
      yearId,
    });
    const submittedCountItem = submittedCounts.find((item) =>
      String(item._id) === String(teacherClasswork._id));
    assert.equal(submittedCountItem.submittedCount, 1);
    assert.equal(submittedCountItem.totalStudents, 5);
    await request("Edit classwork submission before review", `/api/portal/assignments/${teacherClasswork._id}/submissions?studentId=${student._id}`, {
      method: "POST",
      token: studentToken,
      yearId,
      body: { text: "Updated response before review.", done: false },
    });
    const classSubmissions = await request("List all class submissions as teacher", `/api/portal/assignments/manage/${teacherClasswork._id}/submissions`, {
      token: teacherToken,
      yearId,
    });
    assert.equal(classSubmissions.submissions.length, 5);
    const studentSubmission = classSubmissions.submissions.find((item) =>
      String(item.studentId) === String(student._id));
    assert.equal(studentSubmission.status, "submitted");
    assert.equal(studentSubmission.text, "Updated response before review.");
    assert.equal(studentSubmission.attachments.length, 1);
    const downloadedSubmission = await request(
      "Download student attachment as teacher",
      `/api/portal/assignments/manage/${teacherClasswork._id}/submissions/${student._id}/attachment/${encodeURIComponent(studentSubmission.attachments[0].filename)}`,
      { token: teacherToken, yearId, rawBinary: true },
    );
    assert.equal(downloadedSubmission.toString(), "student submission attachment");
    await expectForbidden("Reject other-class student assignment detail", `/api/portal/assignments/${teacherClasswork._id}?studentId=${outsideStudent._id}`, {
      token: outsideStudentLogin.token,
      yearId,
    });
    await expectForbidden("Reject parent assignment submission", `/api/portal/assignments/${teacherClasswork._id}/submissions?studentId=${student._id}`, {
      method: "POST",
      token: parentToken,
      yearId,
      body: { text: "Parent cannot submit." },
    });
    await expectForbidden("Reject other student reading submission attachment", `/api/portal/assignments/${teacherClasswork._id}/submissions/${studentSubmission.submissionId}/attachment/${encodeURIComponent(studentSubmission.attachments[0].filename)}?studentId=${outsideStudent._id}`, {
      token: outsideStudentLogin.token,
      yearId,
    });
    await request("Review student classwork as teacher", `/api/portal/assignments/manage/${teacherClasswork._id}/submissions/${student._id}/review`, {
      method: "PUT",
      token: teacherToken,
      yearId,
      body: { marks: 8, teacherComment: "Good work." },
    });
    const reviewedStudentAssignment = await request("Verify student sees reviewed classwork", `/api/portal/assignments/${teacherClasswork._id}?studentId=${student._id}`, {
      token: studentToken,
      yearId,
    });
    assert.equal(reviewedStudentAssignment.submission.status, "reviewed");
    assert.equal(reviewedStudentAssignment.submission.marks, 8);
    const parentReviewedAssignment = await request("Verify parent sees reviewed status read-only", `/api/portal/assignments/${teacherClasswork._id}?studentId=${student._id}`, {
      token: parentToken,
      yearId,
    });
    assert.equal(parentReviewedAssignment.submission.status, "reviewed");
    await assert.rejects(
      () => request("Reject student editing reviewed classwork", `/api/portal/assignments/${teacherClasswork._id}/submissions?studentId=${student._id}`, {
        method: "POST",
        token: studentToken,
        yearId,
        body: { text: "Changed after review." },
      }),
      /failed \(409\).*already been reviewed/,
    );
    const reviewedInbox = await request("Verify review notification reaches student", "/api/notifications/my", {
      token: studentToken,
      rawResponse: true,
    });
    assert.ok(reviewedInbox.data.some((item) =>
      item.category === "assignment" && item.title === "Classwork reviewed"));
    const teacherSubmissionInbox = await request("Verify submission notification reaches teacher", "/api/notifications/my", {
      token: teacherToken,
      rawResponse: true,
    });
    assert.ok(teacherSubmissionInbox.data.some((item) =>
      item.category === "assignment" && item.title === "Classwork submitted"));

    const lateClasswork = await request("Create classwork allowing late submissions", "/api/portal/assignments", {
      method: "POST",
      token: teacherToken,
      yearId,
      body: {
        classId: schoolClass._id,
        subjectId: subject._id,
        title: "Late submission test",
        dueDate: "2000-01-01",
        allowLateSubmission: true,
        allowMarkAsDone: true,
      },
    });
    await request("Submit late classwork when allowed", `/api/portal/assignments/${lateClasswork._id}/submissions?studentId=${student._id}`, {
      method: "POST",
      token: studentToken,
      yearId,
      body: { done: true },
    });
    const lateStudentAssignments = await request("Verify allowed late submission status", "/api/portal/assignments", {
      token: studentToken,
      yearId,
    });
    assert.equal(lateStudentAssignments.find((item) =>
      String(item._id) === String(lateClasswork._id)).studentStatus, "late");
    const lateSubmissionDetail = await request("Verify Mark as done submission content", `/api/portal/assignments/${lateClasswork._id}?studentId=${student._id}`, {
      token: studentToken,
      yearId,
    });
    assert.equal(lateSubmissionDetail.submission.text, "Marked as done");
    const noLateClasswork = await request("Create classwork rejecting late submissions", "/api/portal/assignments", {
      method: "POST",
      token: teacherToken,
      yearId,
      body: {
        classId: schoolClass._id,
        subjectId: subject._id,
        title: "No late submission test",
        dueDate: "2000-01-01",
        allowLateSubmission: false,
      },
    });
    await assert.rejects(
      () => request("Reject late submission when disabled", `/api/portal/assignments/${noLateClasswork._id}/submissions?studentId=${student._id}`, {
        method: "POST",
        token: studentToken,
        yearId,
        body: { text: "This must be rejected." },
      }),
      /failed \(409\).*Late submissions are not allowed/,
    );
    await request("Close classwork as teacher", `/api/portal/assignments/manage/${teacherClasswork._id}/close`, {
      method: "PATCH",
      token: teacherToken,
      yearId,
    });
    await assert.rejects(
      () => request("Reject submission to closed classwork", `/api/portal/assignments/${teacherClasswork._id}/submissions?studentId=${student._id}`, {
        method: "POST",
        token: studentToken,
        yearId,
        body: { text: "Closed work." },
      }),
      /failed \(409\).*closed/,
    );
    const teacherDashboardWithDueWork = await request("Load Amit's dashboard classwork due list", "/api/dashboard/teacher", {
      token: teacherToken,
      yearId,
    });
    assert.ok(teacherDashboardWithDueWork.classworkDue.some((item) =>
      String(item._id) === String(teacherClasswork._id)));
    const managedClasswork = await request("List managed classwork", "/api/portal/assignments/manage", {
      token: adminToken,
      yearId,
    });
    assert.ok(managedClasswork.some((item) => String(item._id) === String(classwork._id)));
    await request("Edit classwork", `/api/portal/assignments/${classwork._id}`, {
      method: "PUT",
      token: adminToken,
      yearId,
      body: {
        classId: schoolClass._id,
        subjectId: subject._id,
        title: "E2E classwork updated 2026",
        description: "Updated API-only assignment test",
        dueDate: "2027-02-02",
      },
    });
    const studentAssignments = await request("List classwork as student", "/api/portal/assignments", {
      token: studentToken,
      yearId,
    });
    assert.ok(studentAssignments.some((item) => String(item._id) === String(classwork._id)));
    const downloadedClasswork = await request(
      "Download classwork attachment as student",
      `/api/portal/assignments/${classwork._id}/attachment`,
      { token: studentToken, yearId, rawBinary: true },
    );
    assert.equal(downloadedClasswork.toString(), "classwork attachment e2e");
    await request("Delete classwork", `/api/portal/assignments/${classwork._id}`, {
      method: "DELETE",
      token: adminToken,
      yearId,
    });
    const remainingClasswork = await request("Verify deleted classwork is hidden", "/api/portal/assignments/manage", {
      token: adminToken,
      yearId,
    });
    assert.ok(!remainingClasswork.some((item) => String(item._id) === String(classwork._id)));
    await request("Log out student portal session", "/api/auth/logout", {
      method: "POST",
      token: studentToken,
      extraHeaders: staleBranchHeader,
    });

    console.log("E2E: completing exams, marks, results and promotion");
    const examSettings = await request("Initialize exam settings", "/api/exams/settings", {
      token: adminToken,
      yearId,
    });
    const gradingScheme = await request("Create grading scheme", "/api/exams/grading-schemes", {
      method: "POST",
      token: adminToken,
      yearId,
      body: {
        name: "Test Grading",
        passPercentage: 33,
        isDefault: true,
        ranges: [{ grade: "A", minPercentage: 0, maxPercentage: 100, gradePoint: 10 }],
      },
    });
    assert.ok(gradingScheme._id && examSettings.examTypes.length);
    const examType = examSettings.examTypes.find((item) => item.isActive);
    const examDate = new Date(currentYear.startDate);
    examDate.setUTCDate(examDate.getUTCDate() + 10);
    const examDateText = examDate.toISOString().slice(0, 10);
    const exam = await request("Create exam", "/api/exams", {
      method: "POST",
      token: adminToken,
      yearId,
      body: {
        name: "Test Annual Exam 2026",
        examTypeId: examType._id,
        classId: schoolClass._id,
        startDate: examDateText,
        endDate: examDateText,
      },
    });
    await assert.rejects(
      () => request("Reject direct marks-entry status change", `/api/exams/${exam._id}`, {
        method: "PUT",
        token: adminToken,
        yearId,
        body: {
          name: exam.name,
          examTypeId: examType._id,
          classId: schoolClass._id,
          startDate: examDateText,
          endDate: examDateText,
          status: "marks_entry",
        },
      }),
      /failed \(409\).*status changes to marks entry/,
    );
    await assert.rejects(
      () => request("Reject direct published status change", `/api/exams/${exam._id}`, {
        method: "PUT",
        token: adminToken,
        yearId,
        body: {
          name: exam.name,
          examTypeId: examType._id,
          classId: schoolClass._id,
          startDate: examDateText,
          endDate: examDateText,
          status: "published",
        },
      }),
      /failed \(400\)/,
    );
    await request("Add exam subject schedule", `/api/exams/${exam._id}/schedule`, {
      method: "POST",
      token: adminToken,
      yearId,
      body: {
        subjectId: subject._id,
        date: examDateText,
        startTime: "09:00",
        endTime: "10:00",
        maxMarks: 100,
        passMarks: 33,
      },
    });
    const examStudents = [student, ...additionalStudents];
    await request("Enter exam marks", `/api/exams/${exam._id}/marks`, {
      method: "POST",
      token: adminToken,
      yearId,
      body: {
        subjectId: subject._id,
        entries: examStudents.map((examStudent, index) => ({
          studentId: examStudent._id,
          marksObtained: 85 - index,
        })),
      },
    });
    const uncalculatedResults = await request(
      "Check results before calculation",
      "/api/results/class",
      { token: adminToken, yearId, query: { classId: schoolClass._id, examId: exam._id }, rawResponse: true },
    );
    assert.equal(uncalculatedResults.calculated, false);
    assert.match(uncalculatedResults.message, /not been calculated/);
    await request("Calculate results", `/api/results/exams/${exam._id}/calculate`, {
      method: "POST",
      token: adminToken,
      yearId,
    });
    const reviewedResults = await request("Review calculated results", "/api/results/class", {
      token: adminToken,
      yearId,
      query: { classId: schoolClass._id, examId: exam._id },
      rawResponse: true,
    });
    assert.equal(reviewedResults.calculated, true);
    assert.equal(reviewedResults.data[0].rank, 1);
    await assert.rejects(
      () => request("Reject report card before publishing", `/api/results/student/${student._id}/report-card`, {
        token: adminToken,
        yearId,
        query: { examId: exam._id },
      }),
      /failed \(409\).*not published/,
    );
    await request("Publish exam results", `/api/exams/${exam._id}/publish`, {
      method: "PATCH",
      token: adminToken,
      yearId,
    });
    const freshStudentExamLogin = await login(studentCredential.loginId, organizationPassword);
    const freshParentExamLogin = await login(parentCredential.loginId, organizationPassword);
    const studentExamInbox = await request("Verify published exam notification reaches student", "/api/notifications/my", {
      token: freshStudentExamLogin.token,
      rawResponse: true,
    });
    assert.ok(studentExamInbox.data.some((item) =>
      item.category === "exam" && item.title === "Exam results published"));
    const parentExamInbox = await request("Verify published exam notification reaches parent", "/api/notifications/my", {
      token: freshParentExamLogin.token,
      rawResponse: true,
    });
    assert.ok(parentExamInbox.data.some((item) =>
      item.category === "exam" && item.title === "Exam results published"));
    await assert.rejects(
      () => request("Reject marks edit on published exam", `/api/exams/${exam._id}/marks`, {
        method: "POST",
        token: adminToken,
        yearId,
        body: {
          subjectId: subject._id,
          entries: [{ studentId: student._id, marksObtained: 86 }],
        },
      }),
      /failed \(403\).*locked/,
    );
    const reportCard = await request("Load student report-card data", `/api/results/student/${student._id}/report-card`, {
      token: adminToken,
      yearId,
      query: { examId: exam._id },
    });
    assert.ok(reportCard.results?.some((result) => String(result.examId?._id) === String(exam._id)));
    assert.equal(reportCard.school?.schoolName, "Updated School 6-Dec-2026");
    const classReportCards = await request(
      "Load class report-card data",
      `/api/results/class/${schoolClass._id}/report-cards`,
      { token: adminToken, yearId, query: { examId: exam._id } },
    );
    assert.equal(classReportCards.length, examStudents.length);
    assert.ok(classReportCards[0].result);
    const studentExamLogin = await login(studentCredential.loginId, organizationPassword);
    const studentPortalCard = await request("Student portal published report card", `/api/portal/results/${exam._id}/report-card`, {
      token: studentExamLogin.token,
      yearId,
    });
    assert.equal(String(studentPortalCard.result.examId._id), String(exam._id));
    const parentExamLogin = await login(parentCredential.loginId, organizationPassword);
    const parentPortalCard = await request("Parent portal published report card", `/api/portal/results/${exam._id}/report-card`, {
      token: parentExamLogin.token,
      yearId,
    });
    assert.equal(String(parentPortalCard.result.examId._id), String(exam._id));
    await request("Unlock published exam", `/api/exams/${exam._id}/unlock`, {
      method: "PATCH",
      token: adminToken,
      yearId,
    });
    await request("Save marks after unlock", `/api/exams/${exam._id}/marks`, {
      method: "POST",
      token: adminToken,
      yearId,
      body: {
        subjectId: subject._id,
        entries: [{ studentId: student._id, marksObtained: 86, remarks: "Reviewed" }],
      },
    });
    await request("Recalculate unlocked results", `/api/results/exams/${exam._id}/calculate`, {
      method: "POST",
      token: adminToken,
      yearId,
    });
    await request("Republish unlocked exam", `/api/exams/${exam._id}/publish`, {
      method: "PATCH",
      token: adminToken,
      yearId,
    });
    await request("Unpublish exam and clear results", `/api/exams/${exam._id}/unpublish`, {
      method: "PATCH",
      token: adminToken,
      yearId,
    });
    const unpublishedResults = await request("Verify unpublish clears result data", "/api/results/class", {
      token: adminToken,
      yearId,
      query: { classId: schoolClass._id, examId: exam._id },
      rawResponse: true,
      rawResponse: true,
    });
    assert.equal(unpublishedResults.calculated, false);

    const makePromotionStudent = async ({ name, email, admissionNo, rollNumber }) =>
      request(`Create ${name}`, "/api/students", {
        method: "POST",
        token: adminToken,
        yearId,
        formData: true,
        formDataField: "studentData",
        body: {
          name,
          email,
          createLogin: false,
          admissionNo,
          rollNumber,
          classId: schoolClass._id,
          gender: "other",
          dateOfBirth: "2012-01-01",
          fatherName: "Test Parent",
          motherName: "Test Parent Two",
          parentName: "Test Parent",
          parentEmail: "parent@e2e.example.test",
          contactNumber: "5555550103",
          emergencyContactName: "Emergency Contact",
          emergencyContactNumber: "5555550104",
          emergencyContactRelation: "Parent",
          address: {
            line1: "1 E2E Street",
            country: "Testland",
            state: "Test State",
            district: "Test District",
            city: "Test City",
            pincode: "00001",
          },
        },
      });
    const promoteStudent = await makePromotionStudent({
      name: "Promote Student",
      email: "promote-student@e2e.example.test",
      admissionNo: "E2E-ADM-PROMOTE",
      rollNumber: "6",
    });
    const repeatStudent = await makePromotionStudent({
      name: "Repeat Student",
      email: "repeat-student@e2e.example.test",
      admissionNo: "E2E-ADM-REPEAT",
      rollNumber: "7",
    });
    const leftStudent = await makePromotionStudent({
      name: "Left Student",
      email: "left-student@e2e.example.test",
      admissionNo: "E2E-ADM-LEFT",
      rollNumber: "8",
    });
    const nextGradeClass = await request("Create destination class and section", "/api/classes", {
      method: "POST",
      token: adminToken,
      body: { className: "E2E Class 2", section: "A" },
    });
    const repeatSection = await request("Create repeat section", "/api/classes", {
      method: "POST",
      token: adminToken,
      body: { className: "Grade 6", section: "B" },
    });

    const nextStartDate = new Date(currentYear.endDate);
    nextStartDate.setUTCDate(nextStartDate.getUTCDate() + 1);
    const nextEndDate = new Date(Date.UTC(nextStartDate.getUTCFullYear() + 1, 2, 31, 23, 59, 59, 999));
    const nextYear = await request("Create next academic year", "/api/academic-years", {
      method: "POST",
      token: adminToken,
      body: {
        name: `${nextStartDate.getUTCFullYear()}-${String(nextStartDate.getUTCFullYear() + 1).slice(-2)}`,
        startDate: nextStartDate.toISOString().slice(0, 10),
        endDate: nextEndDate.toISOString().slice(0, 10),
        status: "upcoming",
      },
    });
    let emptyYearDashboard = await request("Verify a newly created year starts empty", "/api/dashboard/admin", {
      token: adminToken,
      yearId: nextYear._id,
    });
    assert.equal(emptyYearDashboard.summary.students, 0);

    const editInEmptyYear = await request("Edit student without auto-enrolling in selected year", `/api/students/${leftStudent._id}`, {
      method: "PUT",
      token: adminToken,
      yearId: nextYear._id,
      formData: true,
      formDataField: "studentData",
      body: {
        name: "Left Student",
        email: "left-student@e2e.example.test",
        admissionNo: "E2E-ADM-LEFT",
        rollNumber: "8",
        classId: schoolClass._id,
        gender: "other",
        dateOfBirth: "2012-01-01",
        fatherName: "Test Parent",
        motherName: "Test Parent Two",
        parentName: "Test Parent",
        parentEmail: "parent@e2e.example.test",
        contactNumber: "5555550103",
        emergencyContactName: "Emergency Contact",
        emergencyContactNumber: "5555550104",
        emergencyContactRelation: "Parent",
        address: {
          line1: "1 E2E Street",
          country: "Testland",
          state: "Test State",
          district: "Test District",
          city: "Test City",
          pincode: "00001",
        },
      },
    });
    assert.equal(String(editInEmptyYear._id), String(leftStudent._id));
    emptyYearDashboard = await request("Verify profile edit did not enroll student", "/api/dashboard/admin", {
      token: adminToken,
      yearId: nextYear._id,
    });
    assert.equal(emptyYearDashboard.summary.students, 0);

    const decisions = [
      { studentId: student._id, action: "promote" },
      { studentId: promoteStudent._id, action: "promote" },
      { studentId: repeatStudent._id, action: "repeat", toClassId: repeatSection._id },
      { studentId: leftStudent._id, action: "left" },
    ];
    const promotion = await request("Promote, repeat, and leave students", "/api/academic-years/promotions", {
      method: "POST",
      token: adminToken,
      body: {
        fromYearId: yearId,
        fromClassId: schoolClass._id,
        toYearId: nextYear._id,
        toClassId: nextGradeClass._id,
        decisions,
      },
    });
    if (promotion.promoted !== 2 || promotion.repeated !== 1 || promotion.left !== 1) {
      throw new Error(`Promotion outcome mismatch: ${JSON.stringify(promotion)}`);
    }
    assert.deepEqual(promotion.selectedCounts, { promote: 2, repeat: 1, left: 1 });
    assert.ok(promotion.results.some((item) => item.studentName === "Repeat Student" &&
      item.status === "repeated" && String(item.toClassId) === String(repeatSection._id)));
    assert.ok(promotion.results.some((item) => item.studentName === "Left Student" && item.status === "left"));

    const retriedPromotion = await request("Retry promotion without duplicate enrollments", "/api/academic-years/promotions", {
      method: "POST",
      token: adminToken,
      body: {
        fromYearId: yearId,
        fromClassId: schoolClass._id,
        toYearId: nextYear._id,
        toClassId: nextGradeClass._id,
        decisions,
      },
    });
    assert.equal(retriedPromotion.promoted, 2);
    assert.equal(retriedPromotion.repeated, 1);
    assert.equal(retriedPromotion.left, 1);
    assert.deepEqual(retriedPromotion.selectedCounts, { promote: 2, repeat: 1, left: 1 });

    const promotionHistory = await request("Filter promotion history by year and class", "/api/academic-years/promotions/history", {
      token: adminToken,
      query: { academicYearId: nextYear._id, classId: nextGradeClass._id },
      rawResponse: true,
    });
    assert.equal(promotionHistory.total, 2, "History should list both promotion runs for the selected year and class");
    assert.ok(promotionHistory.data.every((run) => run.results.length === 4));

    const nextYearDashboard = await request("Count students in next year", "/api/dashboard/admin", {
      token: adminToken,
      yearId: nextYear._id,
    });
    const originalYearDashboard = await request("Count students in original year", "/api/dashboard/admin", {
      token: adminToken,
      yearId,
    });
    assert.equal(originalYearDashboard.summary.students, 6, "Four teacher-scope students, the out-of-scope student, and the repeated student remain active in the source year");
    assert.equal(nextYearDashboard.summary.students, 3, "Only the two promoted and one repeated students are active in next year");
    await request("Set destination year current", `/api/academic-years/${nextYear._id}/current`, {
      method: "PATCH",
      token: adminToken,
    });
    const switchedYearDashboard = await request("Year switcher defaults to the current year", "/api/dashboard/admin", {
      token: adminToken,
    });
    assert.equal(String(switchedYearDashboard.academicYear._id), String(nextYear._id));
    await request("Close prior academic year", `/api/academic-years/${yearId}/close`, {
      method: "PATCH",
      token: adminToken,
    });
    let closedYearWriteError;
    try {
      await request("Reject write to closed academic year", "/api/fees", {
        method: "POST",
        token: adminToken,
        yearId,
        body: {
          studentId: student._id,
          classId: schoolClass._id,
          title: "Closed year fee",
          academicYear: currentYear.name,
          amount: 10,
          dueDate: "2027-01-15",
        },
      });
    } catch (error) {
      closedYearWriteError = error;
    }
    assert.match(closedYearWriteError?.message || "", /403.*closed.*read-only/i);

    const profileOnlyStudentResponse = await request("Create student without login", "/api/students", {
      method: "POST",
      token: adminToken,
      yearId: nextYear._id,
      formData: true,
      formDataField: "studentData",
      body: {
        name: "Profile-only Student",
        email: "profile-only-student@e2e.example.test",
        createLogin: false,
        admissionNo: "E2E-ADM-PROFILE-2",
        rollNumber: "20",
        classId: schoolClass._id,
        gender: "other",
        dateOfBirth: "2012-01-01",
        fatherName: "Test Parent",
        motherName: "Test Parent Two",
        parentName: "Test Parent",
        parentEmail: "parent@e2e.example.test",
        contactNumber: "5555550103",
        emergencyContactName: "Emergency Contact",
        emergencyContactNumber: "5555550104",
        emergencyContactRelation: "Parent",
        address: {
          line1: "2 E2E Street",
          country: "Testland",
          state: "Test State",
          district: "Test District",
          city: "Test City",
          pincode: "00002",
        },
      },
      rawResponse: true,
    });
    assert.equal(profileOnlyStudentResponse.loginEnabled, false);

    console.log("E2E: verifying organization isolation");
    const secondOrganization = await createOrganization(
      "West School",
      "second-admin@e2e.example.test",
    );
    const secondLogin = await login(
      secondOrganization.firstAdmin.email,
      secondOrganization.firstAdmin.temporaryPassword,
    );
    await changeTenantPassword(secondLogin.token, secondOrganization.firstAdmin.temporaryPassword);
    const secondYears = await request("Load second organization years", "/api/academic-years", {
      token: secondLogin.token,
    });
    const secondCurrentYear = secondYears.find((year) => year.isCurrent);
    assert.ok(secondCurrentYear, "Second organization should have its own current academic year");
    const secondClasses = await request("Verify second organization class list", "/api/classes", {
      token: secondLogin.token,
    });
    assert.equal(secondClasses.length, 0);
    const crossTenantStudent = await fetch(`${origin}/api/students/${student._id}`, {
      headers: {
        authorization: `Bearer ${secondLogin.token}`,
        "x-academic-year-id": secondCurrentYear._id,
      },
    });
    assert.equal(crossTenantStudent.status, 404, "Cross-organization student reads must be denied");

    console.log("E2E: all tenant workflow and isolation assertions passed");
  } catch (error) {
    console.error(`E2E failure: ${error.message}`);
    const recentLogs = serverLogs.join("").trim().split(/\r?\n/).slice(-40);
    if (recentLogs.length) {
      console.error("Server log tail:");
      recentLogs.forEach((line) => console.error(line));
    }
    process.exitCode = 1;
  } finally {
    await stopServer(serverProcess);
    if (mongo) await mongo.stop();
  }
};

main();
