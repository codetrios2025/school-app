const assert = require("node:assert/strict");
const test = require("node:test");
const Branch = require("../models/Branch");
const Organization = require("../models/Organization");
const PlatformSystemSettings = require("../models/PlatformSystemSettings");
const SchoolSettings = require("../models/SchoolSettings");
const { resolveSchoolBranding } = require("../services/schoolBranding");

test("school branding uses saved School Settings as title and exposes branch identity separately", async (t) => {
  const originals = {
    settingsFindOne: SchoolSettings.findOne,
    settingsFindOneAndUpdate: SchoolSettings.findOneAndUpdate,
    branchFindOne: Branch.findOne,
    branchCountDocuments: Branch.countDocuments,
    organizationFindById: Organization.findById,
    platformFindOne: PlatformSystemSettings.findOne,
  };
  const savedSettings = {
    schoolName: "Configured School",
    email: "office@example.org",
    phone: "+919876543210",
    city: "Pune",
    address: "12 Main Road",
    logo: null,
  };
  SchoolSettings.findOne = () => ({
    select(fields) {
      this.fields = fields;
      return this;
    },
    lean: async function lean() {
      return this.fields
        ? Object.fromEntries(this.fields.split(" ").map((field) => [field, savedSettings[field]]))
        : savedSettings;
    },
  });
  SchoolSettings.findOneAndUpdate = async (_filter, update) => {
    Object.assign(savedSettings, update.$set);
    return savedSettings;
  };
  Branch.findOne = () => ({
    select: () => ({ lean: async () => ({ name: "North Branch", logo: null }) }),
  });
  Branch.countDocuments = async () => 2;
  Organization.findById = () => ({
    select: () => ({ lean: async () => ({ name: "Example Organization", logoUrl: null }) }),
  });
  PlatformSystemSettings.findOne = () => ({
    select: () => ({ lean: async () => ({ platformName: "Platform", platformLogoUrl: null }) }),
  });
  t.after(() => {
    SchoolSettings.findOne = originals.settingsFindOne;
    SchoolSettings.findOneAndUpdate = originals.settingsFindOneAndUpdate;
    Branch.findOne = originals.branchFindOne;
    Branch.countDocuments = originals.branchCountDocuments;
    Organization.findById = originals.organizationFindById;
    PlatformSystemSettings.findOne = originals.platformFindOne;
  });

  const branding = await resolveSchoolBranding({
    branchId: "65a000000000000000000001",
    organizationId: "65a000000000000000000002",
  });

  assert.equal(branding.settings.phone, "+919876543210");
  assert.equal(branding.settings.city, "Pune");
  assert.equal(branding.schoolName, "Configured School");
  assert.equal(branding.branchName, "North Branch");
  assert.equal(branding.branchCount, 2);

  const { getSchoolSettings } = require("../controllers/schoolSettingsController");
  const response = {
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
  await getSchoolSettings({
    user: {
      branchId: "65a000000000000000000001",
      organizationId: "65a000000000000000000002",
    },
  }, response);
  assert.equal(response.body.data.schoolName, "Configured School");
  assert.equal(response.body.data.identityName, "Configured School");
  assert.equal(response.body.data.branchName, "North Branch");
  assert.equal(response.body.data.branchCount, 2);
  assert.equal(response.body.data.email, "office@example.org");
  assert.equal(response.body.data.phone, "+919876543210");
  assert.equal(response.body.data.address, "12 Main Road");
  assert.equal(response.body.data.city, "Pune");

  const { updateSchoolSettings } = require("../controllers/schoolSettingsController");
  const saveResponse = {
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
  await updateSchoolSettings({
    user: {
      branchId: "65a000000000000000000001",
      organizationId: "65a000000000000000000002",
    },
    body: {
      schoolName: "Single School 6-Dec-2026",
      email: "office@example.org",
      phone: "+919876543210",
      website: "https://school.example.org",
      address: "12 Main Road",
      city: "Pune",
      state: "Maharashtra",
      country: "India",
      postalCode: "411001",
      mapUrl: "https://maps.example.org/school",
    },
  }, saveResponse);
  assert.equal(saveResponse.statusCode, undefined);
  assert.equal(saveResponse.body.data.schoolName, "Single School 6-Dec-2026");
  assert.equal(saveResponse.body.data.identityName, "Single School 6-Dec-2026");
  const refreshedResponse = {
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
  await getSchoolSettings({
    user: {
      branchId: "65a000000000000000000001",
      organizationId: "65a000000000000000000002",
    },
  }, refreshedResponse);
  assert.deepEqual(
    Object.fromEntries(["schoolName", "email", "phone", "website", "address", "city", "state", "country", "postalCode", "mapUrl"]
      .map((field) => [field, refreshedResponse.body.data[field]])),
    {
      schoolName: "Single School 6-Dec-2026",
      email: "office@example.org",
      phone: "+919876543210",
      website: "https://school.example.org",
      address: "12 Main Road",
      city: "Pune",
      state: "Maharashtra",
      country: "India",
      postalCode: "411001",
      mapUrl: "https://maps.example.org/school",
    },
  );
});
