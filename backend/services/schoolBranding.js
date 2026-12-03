const Branch = require("../models/Branch");
const Organization = require("../models/Organization");
const PlatformSystemSettings = require("../models/PlatformSystemSettings");
const SchoolSettings = require("../models/SchoolSettings");

const resolveSchoolBranding = async (user) => {
  const [settings, branch, organization, platformSettings] = await Promise.all([
    SchoolSettings.findOne({ key: "school" }).select("schoolName logo").lean(),
    Branch.findOne({
      _id: user.branchId,
      organizationId: user.organizationId,
    }).select("name logo").lean(),
    Organization.findById(user.organizationId).select("name logoUrl").lean(),
    PlatformSystemSettings.findOne({ key: "platform" }).select("platformName platformLogoUrl").lean(),
  ]);
  const platformDefaults = platformSettings || new PlatformSystemSettings();
  const configuredSchoolName = String(settings?.schoolName || "").trim();
  const schoolName = configuredSchoolName && configuredSchoolName !== "School"
    ? configuredSchoolName
    : branch?.name || organization?.name || platformDefaults.platformName;
  const logoUrl = settings?.logo?.filename || branch?.logo?.filename
    ? "/school-settings/logo"
    : organization?.logoUrl || platformDefaults.platformLogoUrl || null;

  return { settings, schoolName, logoUrl };
};

module.exports = { resolveSchoolBranding };
