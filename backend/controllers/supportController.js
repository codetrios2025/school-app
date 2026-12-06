const SupportTicket = require("../models/SupportTicket");
const PlatformAuditLog = require("../models/PlatformAuditLog");
const { withTenantContext } = require("../plugins/tenantScope");
const {
  createUserNotifications,
  getPlatformSupportRecipientIds,
} = require("../services/userNotifications");

const withOrganizationTickets = (req, callback) =>
  withTenantContext(
    { organizationId: req.user.organizationId, branchId: null, organizationWide: true },
    callback,
  );

const auditTenantTicket = (req, ticket, action, details = {}) =>
  PlatformAuditLog.create({
    actorId: req.user.id,
    actorEmail: req.user.email,
    actorRole: req.user.roleName || req.user.role,
    action,
    targetType: "SupportTicket",
    targetId: String(ticket._id),
    organizationId: req.user.organizationId,
    ip: req.ip,
    details,
  });

exports.listMine = async (req, res) => {
  const tickets = await withOrganizationTickets(req, () =>
    SupportTicket.find({ organizationId: req.user.organizationId })
      .sort({ updatedAt: -1 })
      .lean());
  return res.json({ success: true, data: tickets });
};

exports.create = async (req, res) => {
  const { subject, category } = req.body;
  if (typeof subject !== "string" || !subject.trim() ||
      typeof category !== "string" || !category.trim()) {
    return res.status(400).json({
      success: false,
      message: "Subject and category are required",
    });
  }
  if (req.body.priority && !["low", "normal", "high", "urgent"].includes(req.body.priority)) {
    return res.status(400).json({ success: false, message: "Choose a valid ticket priority." });
  }
  const firstMessage = typeof req.body.body === "string" ? req.body.body.trim() : subject.trim();
  if (!firstMessage || firstMessage.length > 10000) {
    return res.status(400).json({ success: false, message: "Ticket message must contain 1–10,000 characters." });
  }
  const ticket = await SupportTicket.create({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId,
    createdBy: req.user.id,
    subject: subject.trim(),
    category: category.trim(),
    priority: req.body.priority || "normal",
    messages: [{
      authorId: req.user.id,
      authorName: req.user.name,
      authorType: "tenant",
      body: firstMessage,
    }],
  });
  await auditTenantTicket(req, ticket, "support_ticket.created");
  return res.status(201).json({ success: true, data: ticket });
};

exports.getMine = async (req, res) => {
  const ticket = await withOrganizationTickets(req, () =>
    SupportTicket.findOne({
      _id: req.params.id,
      organizationId: req.user.organizationId,
    }));
  if (!ticket) return res.status(404).json({ success: false, message: "Support ticket not found" });
  return res.json({ success: true, data: ticket });
};

exports.replyMine = async (req, res) => {
  const ticket = await withOrganizationTickets(req, () =>
    SupportTicket.findOne({
      _id: req.params.id,
      organizationId: req.user.organizationId,
    }));
  if (!ticket) return res.status(404).json({ success: false, message: "Support ticket not found" });
  if (typeof req.body.body !== "string" || !req.body.body.trim() || req.body.body.length > 10000) {
    return res.status(400).json({ success: false, message: "Reply must contain 1–10,000 characters." });
  }
  if (["resolved", "closed"].includes(ticket.status)) {
    return res.status(409).json({ success: false, message: "This ticket is closed for replies" });
  }
  ticket.messages.push({
    authorId: req.user.id,
    authorName: req.user.name,
    authorType: "tenant",
    body: req.body.body.trim(),
  });
  await ticket.save();
  await auditTenantTicket(req, ticket, "support_ticket.replied");
  await createUserNotifications({
    recipientIds: await getPlatformSupportRecipientIds(ticket),
    recipientType: "platform",
    category: "support",
    title: "Support ticket reply",
    message: `${ticket.subject} received a new reply from ${req.user.name}.`,
    link: "/platform/tickets",
    io: req.app.get("io"),
  });
  return res.json({ success: true, data: ticket });
};

exports.updateMine = async (req, res) => {
  if (req.body.status !== "closed") {
    return res.status(400).json({ success: false, message: "Organizations may close their own tickets only." });
  }
  const ticket = await withOrganizationTickets(req, () =>
    SupportTicket.findOne({
      _id: req.params.id,
      organizationId: req.user.organizationId,
    }));
  if (!ticket) return res.status(404).json({ success: false, message: "Support ticket not found" });
  if (ticket.status === "closed") {
    return res.status(409).json({ success: false, message: "This ticket is already closed." });
  }
  const previousStatus = ticket.status;
  ticket.status = "closed";
  await ticket.save();
  await auditTenantTicket(req, ticket, "support_ticket.closed", { previousStatus });
  await createUserNotifications({
    recipientIds: await getPlatformSupportRecipientIds(ticket),
    recipientType: "platform",
    category: "support",
    title: "Support ticket status changed",
    message: `${ticket.subject} was closed by ${req.user.name}.`,
    link: "/platform/tickets",
    io: req.app.get("io"),
  });
  return res.json({ success: true, data: ticket });
};
