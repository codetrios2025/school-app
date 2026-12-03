const Branch = require("../models/Branch");
const Student = require("../models/Student");
const User = require("../models/User");
const Subscription = require("../models/Subscription");
const Plan = require("../models/Plan");
const PlatformInvoice = require("../models/PlatformInvoice");
const SchoolSettings = require("../models/SchoolSettings");
const { withTenantContext } = require("../plugins/tenantScope");

exports.getMine = async (req, res) => {
  const subscription = await Subscription.findOne({
    organizationId: req.user.organizationId,
  })
    .sort({ createdAt: -1 })
    .populate("planId")
    .lean();
  if (!subscription) {
    return res.status(404).json({ success: false, message: "No subscription is configured for this organization" });
  }
  const [branches, students, teachers, storageRows, invoices] = await Promise.all([
    Branch.countDocuments({ organizationId: req.user.organizationId, status: "active" }),
    withTenantContext(
      { organizationId: req.user.organizationId, branchId: null, organizationWide: true },
      () => Student.countDocuments({}),
    ),
    withTenantContext(
      { organizationId: req.user.organizationId, branchId: null, organizationWide: true },
      () => User.countDocuments({ role: "teacher" }),
    ),
    withTenantContext(
      { organizationId: req.user.organizationId, branchId: null, organizationWide: true },
      () => Promise.all([
        Student.aggregate([
          {
            $project: {
              bytes: {
                $add: [
                  { $ifNull: ["$photo.size", 0] },
                  {
                    $sum: {
                      $map: {
                        input: { $ifNull: ["$documents", []] },
                        as: "file",
                        in: { $ifNull: ["$$file.size", 0] },
                      },
                    },
                  },
                ],
              },
            },
          },
          { $group: { _id: null, bytes: { $sum: "$bytes" } } },
        ]),
        SchoolSettings.aggregate([
          { $group: { _id: null, bytes: { $sum: { $ifNull: ["$logo.size", 0] } } } },
        ]),
        User.aggregate([
          { $group: { _id: null, bytes: { $sum: { $ifNull: ["$teacherProfile.photo.size", 0] } } } },
        ]),
        Branch.aggregate([
          { $match: { organizationId: req.user.organizationId } },
          { $group: { _id: null, bytes: { $sum: { $ifNull: ["$logo.size", 0] } } } },
        ]),
      ]),
    ),
    PlatformInvoice.find({ organizationId: req.user.organizationId })
      .sort({ issuedAt: -1 })
      .lean(),
  ]);
  const storageBytes = storageRows.flat().reduce((sum, [row]) => sum + (row?.bytes || 0), 0);
  const storageGb = storageBytes / (1024 ** 3);
  return res.json({
    success: true,
    data: {
      ...subscription,
      usage: { branches, students, teachers, storageBytes, storageGb },
      limits: subscription.planId?.limits || {},
      invoices,
    },
  });
};
