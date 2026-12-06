const Branch = require("../models/Branch");
const Organization = require("../models/Organization");
const PlatformSystemSettings = require("../models/PlatformSystemSettings");
const SchoolSettings = require("../models/SchoolSettings");

const resolveSchoolBranding = async (user) => {
  const [settings, branch, branchCount, organization, platformSettings] = await Promise.all([
    SchoolSettings.findOne({ key: "school" }).lean(),
    Branch.findOne({
      _id: user.branchId,
      organizationId: user.organizationId,
    }).select("name logo").lean(),
    Branch.countDocuments({ organizationId: user.organizationId }),
    Organization.findById(user.organizationId).select("name logoUrl").lean(),
    PlatformSystemSettings.findOne({ key: "platform" }).select("platformName platformLogoUrl").lean(),
  ]);
  const platformDefaults = platformSettings || new PlatformSystemSettings();
  const configuredSchoolName = String(settings?.schoolName || "").trim();
  const isPlatformUser = Boolean(
    user?.platformRole ||
    user?.isPlatformUser ||
    ["Super Admin", "super_admin"].includes(user?.roleName || user?.role),
  );
  const schoolName = (configuredSchoolName && configuredSchoolName !== "School" ? configuredSchoolName : null)
    || organization?.name
    || (isPlatformUser ? platformDefaults.platformName : "School");
  const logoUrl = settings?.logo?.filename || branch?.logo?.filename
    ? "/school-settings/logo"
    : organization?.logoUrl || (isPlatformUser ? platformDefaults.platformLogoUrl : null);

  return {
    settings,
    schoolName,
    branchName: branch?.name || "",
    branchCount,
    logoUrl,
  };
};

module.exports = { resolveSchoolBranding };
