require("dotenv").config();
require("../plugins/registerTenantPlugin");
const mongoose = require("mongoose");
const Organization = require("../models/Organization");
const { ensureCommunicationDefaultsForOrganization } = require("../services/communication");

const migrateCommunicationDefaults = async () => {
  const organizations = await Organization.find({ deletedAt: null }).select("_id").lean();
  const summary = { organizations: organizations.length, branches: 0, templates: 0, alertSettings: 0 };
  for (const organization of organizations) {
    const branchResults = await ensureCommunicationDefaultsForOrganization(organization._id);
    summary.branches += branchResults.length;
    summary.templates += branchResults.reduce((count, result) => count + result.templates.length, 0);
    summary.alertSettings += branchResults.reduce((count, result) => count + result.alerts.length, 0);
  }
  return summary;
};

module.exports = { migrateCommunicationDefaults };

if (require.main === module) {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required to migrate Communication defaults.");
  mongoose.connect(process.env.MONGO_URI)
    .then(async () => {
      const summary = await migrateCommunicationDefaults();
      console.log("Communication defaults migration:", JSON.stringify(summary));
    })
    .catch((error) => {
      console.error("Communication defaults migration failed:", error.stack || error);
      process.exitCode = 1;
    })
    .finally(async () => {
      if (mongoose.connection.readyState) await mongoose.disconnect();
    });
}
