const Branch = require("../models/Branch");
const mongoose = require("mongoose");
const Student = require("../models/Student");
const User = require("../models/User");
const Subscription = require("../models/Subscription");
const Plan = require("../models/Plan");
const PlatformInvoice = require("../models/PlatformInvoice");
const PlatformSystemSettings = require("../models/PlatformSystemSettings");
const SupportTicket = require("../models/SupportTicket");
const PlanChangeRequest = require("../models/PlanChangeRequest");
const SchoolSettings = require("../models/SchoolSettings");
const { withTenantContext } = require("../plugins/tenantScope");
const { getQuotaSnapshot } = require("../services/communication");

exports.getMine = async (req, res) => {
  const organizationId = req.user?.organizationId;
  if (!organizationId || !mongoose.Types.ObjectId.isValid(organizationId)) {
    return res.json({
      success: true,
      data: null,
      message: "No organization subscription is configured for this account.",
    });
  }
  const subscription = await Subscription.findOne({
    organizationId,
  })
    .sort({ createdAt: -1 })
    .populate("planId")
    .lean();
  if (!subscription) {
    return res.json({
      success: true,
      data: null,
      message: "No subscription is configured for this organization. Contact the platform team for help.",
    });
  }
  const [branches, students, teachers, storageRows, invoices, planChangeRequest, communicationUsage] = await Promise.all([
    Branch.countDocuments({ organizationId, status: "active" }),
    withTenantContext(
      { organizationId, branchId: null, organizationWide: true },
      () => Student.countDocuments({}),
    ),
    withTenantContext(
      { organizationId, branchId: null, organizationWide: true },
      () => User.countDocuments({ role: "teacher" }),
    ),
    withTenantContext(
      { organizationId, branchId: null, organizationWide: true },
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
          { $match: { organizationId } },
          { $group: { _id: null, bytes: { $sum: { $ifNull: ["$logo.size", 0] } } } },
        ]),
      ]),
    ),
    PlatformInvoice.find({ organizationId })
      .sort({ issuedAt: -1 })
      .lean(),
    PlanChangeRequest.findOne({ organizationId })
      .sort({ createdAt: -1 })
      .populate("requestedPlanId", "name price billingCycle")
      .lean(),
    getQuotaSnapshot({ organizationId }),
  ]);
  const settings = await PlatformSystemSettings.findOne({ key: "platform" })
    .select("paymentBankDetails paymentUpiId paymentContact")
    .lean();
  const storageBytes = storageRows.flat().reduce((sum, row) => sum + (row?.bytes || 0), 0);
  const storageGb = storageBytes / (1024 ** 3);
  const displayStatus = subscription?.endDate &&
    ["active", "trial", "past_due"].includes(subscription.status) &&
    new Date(subscription.endDate) < new Date()
    ? "expired"
    : subscription?.status || "incomplete";
  return res.json({
    success: true,
    data: {
      ...subscription,
      planId: subscription.planId || null,
      status: displayStatus,
      usage: { branches, students, teachers, storageBytes, storageGb },
      communicationUsage,
      limits: {
        ...(subscription.planId?.limits || {}),
        branches: subscription.planId?.isUnlimited
          ? null
          : Math.max(
            Number(subscription.planId?.limits?.branches) || 0,
            0,
          ) + (Number(subscription.extraBranches) || 0),
      },
      invoices: invoices.map((invoice) => ({
        ...invoice,
        status: invoice.status === "pending" && new Date(invoice.dueDate) < new Date()
          ? "overdue"
          : invoice.status,
      })),
      planChangeRequest: planChangeRequest || null,
      paymentInstructions: {
        bankDetails: settings?.paymentBankDetails || "",
        upiId: settings?.paymentUpiId || "",
        contact: settings?.paymentContact || "",
      },
    },
  });
};

exports.listAvailablePlans = async (_req, res) => {
  const plans = await Plan.find({
    isActive: true,
    isSystem: { $ne: true },
    name: { $not: /^Legacy Unlimited/i },
  }).sort({ price: 1, name: 1 }).lean();
  return res.json({ success: true, data: plans });
};

exports.requestPlanChange = async (req, res) => {
  const planId = req.body.planId;
  const note = String(req.body.note || "").trim();
  const preferredStartDate = req.body.preferredStartDate;
  const parsedStartDate = typeof preferredStartDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(preferredStartDate)
    ? new Date(`${preferredStartDate}T00:00:00.000Z`)
    : null;
  if (!planId || !mongoose.Types.ObjectId.isValid(planId)) {
    return res.status(400).json({ success: false, message: "Choose a valid plan." });
  }
  if (note.length > 2000) {
    return res.status(400).json({ success: false, message: "The request note cannot exceed 2,000 characters." });
  }
  if (
    !parsedStartDate ||
    Number.isNaN(parsedStartDate.getTime()) ||
    parsedStartDate.toISOString().slice(0, 10) !== preferredStartDate
  ) {
    return res.status(400).json({ success: false, message: "Choose a valid preferred start date." });
  }
  const subscription = await Subscription.findOne({ organizationId: req.user.organizationId })
    .sort({ createdAt: -1 })
    .populate("planId", "name");
  if (!subscription) {
    return res.status(404).json({ success: false, message: "No subscription is configured for this organization." });
  }
  const plan = await Plan.findOne({
    _id: planId,
    isActive: true,
    isSystem: { $ne: true },
    name: { $not: /^Legacy Unlimited/i },
  });
  if (!plan) return res.status(400).json({ success: false, message: "Choose an active, non-system plan." });
  if (String(plan._id) === String(subscription.planId?._id || subscription.planId)) {
    return res.status(409).json({ success: false, message: "This organization already has that plan." });
  }
  const pendingRequest = await PlanChangeRequest.exists({
    subscriptionId: subscription._id,
    status: "pending",
  });
  if (pendingRequest) {
    return res.status(409).json({ success: false, message: "A plan-change request is already awaiting review." });
  }
  let request;
  try {
    request = await PlanChangeRequest.create({
      organizationId: req.user.organizationId,
      subscriptionId: subscription._id,
      requestedBy: req.user.id,
      currentPlanId: subscription.planId?._id || subscription.planId,
      requestedPlanId: plan._id,
      preferredStartDate: parsedStartDate,
      note,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "A plan-change request is already awaiting review." });
    }
    throw error;
  }
  try {
    const ticket = await withTenantContext(
      { organizationId: req.user.organizationId, branchId: req.user.branchId || null },
      () => SupportTicket.create({
        organizationId: req.user.organizationId,
        branchId: req.user.branchId || null,
        createdBy: req.user.id,
        planChangeRequestId: request._id,
        subject: `Plan change request: ${plan.name}`,
        category: "Plan change",
        priority: "normal",
        messages: [{
          authorId: req.user.id,
          authorName: req.user.name,
          authorType: "tenant",
          body: `Requesting a change from ${subscription.planId?.name || "current plan"} to ${plan.name}. Preferred start date: ${preferredStartDate}.${note ? `\n\n${note}` : ""}`,
        }],
      }),
    );
    request.ticketId = ticket._id;
    await request.save();
    return res.status(201).json({ success: true, data: { request, ticket } });
  } catch (error) {
    await PlanChangeRequest.deleteOne({ _id: request._id });
    throw error;
  }
};
