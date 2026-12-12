const Organization = require("../models/Organization");
const Branch = require("../models/Branch");
const Role = require("../models/Role");
const User = require("../models/User");
const Vehicle = require("../models/TransportVehicle");
const StaffProfile = require("../models/TransportStaffProfile");
const { queueAutomaticAlert } = require("./communication");

const startOfDay = (date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

const runDailyTransportAlerts = async ({ io, at = new Date() } = {}) => {
  const organizations = await Organization.find({ status: "active" }).select("_id").lean();
  const today = startOfDay(at);
  const dueBy = new Date(today);
  dueBy.setUTCDate(dueBy.getUTCDate() + 30);
  let queued = 0;
  for (const organization of organizations) {
    const branches = await Branch.find({ organizationId: organization._id, status: "active" }).select("_id").lean();
    const roleIds = await Role.find({
      $or: [{ organizationId: organization._id }, { organizationId: null }],
      name: { $in: ["Transport Manager", "Branch Admin", "Org Admin"] },
    }).distinct("_id");
    for (const branch of branches) {
      const users = await User.find({
        organizationId: organization._id,
        status: { $ne: "inactive" },
        $or: [
          { branchId: branch._id },
          { schoolId: branch._id },
          { branchIds: branch._id },
          { roleId: { $in: roleIds } },
        ],
      }).select("_id roleId branchId schoolId branchIds").lean();
      const allowedRoles = new Set(roleIds.map(String));
      const recipients = users.filter((user) =>
        String(user.branchId || user.schoolId || "") === String(branch._id)
        || user.branchIds?.some((id) => String(id) === String(branch._id))
        || allowedRoles.has(String(user.roleId)),
      ).map(({ _id }) => ({ userId: _id }));
      if (!recipients.length) continue;

      const [vehicles, profiles] = await Promise.all([
        Vehicle.find({
          organizationId: organization._id,
          branchId: branch._id,
          "documents.expiresAt": { $gte: today, $lte: dueBy },
        }).select("registrationNumber documents").lean(),
        StaffProfile.find({
          organizationId: organization._id,
          branchId: branch._id,
          licenceExpiry: { $gte: today, $lte: dueBy },
        }).populate("staffId", "name").select("duty licenceExpiry staffId").lean(),
      ]);
      const documents = vehicles.flatMap((vehicle) => (vehicle.documents || []).map((document) => ({
        key: document._id,
        type: document.type,
        vehicleNumber: vehicle.registrationNumber,
        expiresAt: document.expiresAt,
      }))).concat(profiles.map((profile) => ({
        key: profile._id,
        type: "driving licence",
        vehicleNumber: profile.staffId?.name || "Driver/Conductor",
        expiresAt: profile.licenceExpiry,
      })));

      for (const document of documents) {
        const expiryDay = startOfDay(new Date(document.expiresAt));
        const daysLeft = Math.round((expiryDay.getTime() - today.getTime()) / 86400000);
        if (![30, 15, 7, 0].includes(daysLeft)) continue;
        const result = await queueAutomaticAlert({
          organizationId: organization._id,
          branchId: branch._id,
          key: "transport_document_expiry",
          alertKey: `transport_document_expiry:${document.key}:${daysLeft}:${today.toISOString().slice(0, 10)}`,
          recipients,
          title: daysLeft ? "Transport document expiring soon" : "Transport document expires today",
          variables: {
            documentType: document.type.replace(/_/g, " "),
            vehicleNumber: document.vehicleNumber,
            daysLeft,
          },
          link: "/transport?tab=documents",
          io,
        });
        queued += result.queued || 0;
      }
    }
  }
  return { queued };
};

module.exports = { runDailyTransportAlerts };
