const User = require("../models/User");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const sanitize = require("../utils/sanitize");
const crypto = require("crypto");
const { sendEmail } = require("../utils/sendEmail");
const { getSystemRoleId } = require("../utils/systemRole");
const { LEGACY_ROLE_TO_SYSTEM_ROLE } = require("../constants/rolePermissions");
const Organization = require("../models/Organization");
const Branch = require("../models/Branch");
const Role = require("../models/Role");
const PlatformSystemSettings = require("../models/PlatformSystemSettings");
const TokenBlacklist = require("../models/TokenBlacklist");
const { getAccessibleBranches, getDefaultBranch } = require("../services/branchAccess");
const { validateEmail, validateName } = require("../utils/contactValidation");
const { writeAuditEntry } = require("../services/auditService");

exports.register = async (req, res) => {
  try {
    // ✅ sanitize only required fields
    const name = sanitize(req.body.name);
    const email = sanitize(req.body.email);
    const password = req.body.password; // ❗ don't sanitize password
    const role = req.body.role;
    const fieldError = validateName(name, "Name") || validateEmail(email, "Email");
    if (fieldError) {
      return res.status(400).json({ success: false, message: fieldError });
    }
    const organization = await Organization.findOne({ slug: "holychild" }).lean();
    const branch = organization
      ? await Branch.findOne({ organizationId: organization._id, isMain: true }).lean()
      : null;
    if (!organization || !branch) {
      return res.status(503).json({
        success: false,
        message: "School registration is unavailable until tenant setup is complete.",
      });
    }
    const systemRole = await Role.findOne({
      name: LEGACY_ROLE_TO_SYSTEM_ROLE[role],
      organizationId: organization._id,
      schoolId: null,
      isSystem: true,
    }).select("_id");

    const user = await User.create({
      name,
      email,
      password,
      role,
      roleId: systemRole?._id || null,
      organizationId: organization._id,
      branchId: branch._id,
      schoolId: branch._id,
    });

    res.status(201).json({
      success: true,
      message: "User registered",
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

exports.login = async (req, res) => {
  try {
    const email = sanitize(req.body.email);
    const password = req.body.password;
    const platformSettings = await PlatformSystemSettings.findOne({ key: "platform" }).lean();
    if (platformSettings?.maintenanceMode) {
      return res.status(503).json({
        success: false,
        code: "PLATFORM_MAINTENANCE",
        message: "The school platform is undergoing maintenance. Please try again later.",
      });
    }

    const user = await User.findOne({ email })
      .select("+password")
      .populate("roleId", "name");
    if (!user || !(await user.comparePassword(password))) {
      if (user?.organizationId) {
        await writeAuditEntry({
          organizationId: user.organizationId,
          branchId: user.branchId || user.schoolId,
          actorId: user._id,
          actorName: user.name,
          actorRole: user.roleId?.name || user.role,
          ipAddress: req.ip,
          userAgent: req.get?.("user-agent") || "",
        }, {
          action: "failed_login",
          module: "users",
          entityType: "User",
          entityId: user._id,
          summary: "Failed login attempt",
        });
      }
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
      });
    }
    if (user.status === "inactive") {
      return res.status(403).json({
        success: false,
        message: "This account is inactive. Contact your school administrator.",
      });
    }
    if (user.loginEnabled === false) {
      return res.status(403).json({
        success: false,
        message: "Login is disabled for this account. Contact your school administrator.",
      });
    }
    if (user.portalAccessUntil && user.portalAccessUntil <= new Date()) {
      user.loginEnabled = false;
      await user.save();
      return res.status(403).json({
        success: false,
        message: "Portal access has ended. Contact your school administrator.",
      });
    }

    let organizationId = user.organizationId;
    if (!organizationId) {
      const legacyBranch = user.branchId || user.schoolId
        ? await Branch.findById(user.branchId || user.schoolId).select("organizationId").lean()
        : null;
      const defaultOrganization = legacyBranch
        ? null
        : await Organization.findOne({ slug: "holychild" }).select("_id").lean();
      organizationId = legacyBranch?.organizationId || defaultOrganization?._id || null;
      if (organizationId) {
        user.organizationId = organizationId;
        await user.save();
      }
    }
    const roleName = user.roleId?.name || LEGACY_ROLE_TO_SYSTEM_ROLE[user.role];
    let branches = organizationId
      ? await getAccessibleBranches({ ...user.toObject(), organizationId }, roleName)
      : [];
    const isPortalUser = ["Student", "Parent"].includes(roleName);
    if (isPortalUser && !branches.length) {
      const fallbackBranchId = user.defaultBranchId || user.branchId || user.schoolId;
      const fallbackBranch = fallbackBranchId
        ? await Branch.findOne({
          _id: fallbackBranchId,
          organizationId,
          status: "active",
        }).select("_id organizationId name slug isMain").lean()
        : null;
      if (fallbackBranch) branches = [fallbackBranch];
    }
    if (!branches.length) {
      return res.status(403).json({
        success: false,
        message: "No active branch is assigned to this account. Contact your organization administrator.",
      });
    }
    const activeBranch = getDefaultBranch(user, branches) ||
      (isPortalUser ? branches[0] : null);
    if (isPortalUser) {
      const activeBranchIds = branches.map((branch) => String(branch._id));
      const currentBranchIds = (user.branchIds || []).map(String);
      if (
        !activeBranch ||
        String(user.defaultBranchId || "") !== String(activeBranch._id) ||
        currentBranchIds.length !== activeBranchIds.length ||
        currentBranchIds.some((branchId) => !activeBranchIds.includes(branchId))
      ) {
        user.branchIds = branches.map((branch) => branch._id);
        user.defaultBranchId = activeBranch._id;
        if (!user.branchId) user.branchId = activeBranch._id;
        if (!user.schoolId) user.schoolId = activeBranch._id;
        await user.save();
      }
    } else if (activeBranch && !user.defaultBranchId) {
      user.defaultBranchId = activeBranch._id;
      if (!user.branchIds?.length && roleName !== "Org Admin") user.branchIds = [activeBranch._id];
      await user.save();
    }

    const token = jwt.sign(
      {
        id: user._id,
        role: user.role,
        userType: "tenant",
        organizationId,
        branchId: activeBranch?._id || null,
      },
      process.env.JWT_SECRET,
      { expiresIn: "1d" },
    );

    await writeAuditEntry({
      organizationId,
      branchId: activeBranch?._id || user.branchId,
      actorId: user._id,
      actorName: user.name,
      actorRole: roleName,
      ipAddress: req.ip,
      userAgent: req.get?.("user-agent") || "",
    }, {
      action: "login",
      module: "users",
      entityType: "User",
      entityId: user._id,
      summary: "Successful login",
    });

    res.json({
      success: true,
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        roleId: user.roleId?._id || null,
        roleName,
        userType: "tenant",
        organizationId,
        branchId: activeBranch?._id || null,
        defaultBranchId: user.defaultBranchId || activeBranch?._id || null,
        branchIds: branches.map((branch) => String(branch._id)),
        branches,
        mustChangePassword: Boolean(user.mustChangePassword),
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.switchBranch = async (req, res) => {
  const branchId = req.body?.branchId;
  if (!branchId || !mongoose.Types.ObjectId.isValid(branchId)) {
    return res.status(400).json({ success: false, message: "Select a valid branch." });
  }
  const allowedIds = new Set((req.user.branchIds || []).map(String));
  if (!allowedIds.has(String(branchId))) {
    return res.status(403).json({ success: false, message: "You do not have access to this branch." });
  }
  const branch = await Branch.findOne({
    _id: branchId,
    organizationId: req.user.organizationId,
    status: "active",
  }).select("_id organizationId name slug isMain").lean();
  if (!branch) {
    return res.status(403).json({ success: false, message: "This branch is inactive or outside your organization." });
  }

  const user = await User.findById(req.user.id).select("role branchIds defaultBranchId");
  if (!user) return res.status(401).json({ success: false, message: "Account not found." });
  user.defaultBranchId = branch._id;
  user.branchId = branch._id;
  user.schoolId = branch._id;
  await user.save();

  const token = jwt.sign(
    {
      id: user._id,
      role: user.role,
      userType: "tenant",
      organizationId: req.user.organizationId,
      branchId: branch._id,
      ...(req.user.impersonatedBy ? { impersonatedBy: req.user.impersonatedBy } : {}),
    },
    process.env.JWT_SECRET,
    { expiresIn: "1d" },
  );
  return res.json({
    success: true,
    token,
    user: {
      id: String(user._id),
      name: req.user.name,
      email: req.user.email,
      role: user.role,
      roleId: req.user.roleId,
      roleName: req.user.roleName,
      userType: "tenant",
      organizationId: String(req.user.organizationId),
      branchId: String(branch._id),
      defaultBranchId: String(branch._id),
      branchIds: req.user.branchIds,
      branches: req.user.branches,
      mustChangePassword: req.user.mustChangePassword,
      impersonatedBy: req.user.impersonatedBy,
    },
  });
};

exports.forgotPassword = async (req, res) => {
  const user = await User.findOne({ email: req.body.email });

  if (!user) return res.json({ success: true });

  const token = crypto.randomBytes(32).toString("hex");

  user.resetToken = token;
  user.resetExpire = Date.now() + 10 * 60 * 1000;

  await user.save();

  const url = `${process.env.FRONTEND_URL}/reset-password/${token}`;

  await sendEmail({
    to: user.email,
    subject: "Reset Password",
    html: `<a href="${url}">Reset Password</a>`,
  });

  res.json({ success: true });
};

exports.resetPassword = async (req, res) => {
  const user = await User.findOne({
    resetToken: req.params.token,
    resetExpire: { $gt: Date.now() },
  });

  if (!user) {
    return res.status(400).json({ message: "Invalid or expired token" });
  }

  user.password = req.body.password;
  user.resetToken = undefined;
  user.resetExpire = undefined;

  await user.save();

  res.json({ success: true });
};

exports.updatePassword = async (req, res) => {
  try {
    const { password } = req.body;

    res.json({ success: true, message: "Password updated successfully" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.changePassword = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("+password");
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Account not found",
      });
    }

    const { oldPassword, newPassword } = req.body;

    const isMatch = await user.comparePassword(oldPassword);

    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: "Old password incorrect",
      });
    }

    user.password = newPassword;
    user.mustChangePassword = false;
    await user.save();

    res.json({ success: true, message: "Password updated successfully" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// controllers/userController.js

exports.createTeacher = async (req, res) => {
  try {
    const { name, email, password } = req.body;
    const roleId = await getSystemRoleId("teacher");

    const user = await User.create({
      name,
      email,
      password,
      role: "teacher",
      roleId,
    });

    res.status(201).json({
      success: true,
      data: user,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

exports.getTeachers = async (req, res) => {
  try {
    const teachers = await User.find({ role: "teacher" })
      .select("-password")
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      data: teachers,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

exports.deleteTeacher = async (req, res) => {
  try {
    await User.findByIdAndDelete(req.params.id);

    res.json({
      success: true,
      message: "Teacher deleted",
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

exports.getMe = (req, res) => res.json({
  success: true,
  data: {
    id: req.user.id,
    name: req.user.name,
    email: req.user.email,
    role: req.user.role,
    roleName: req.user.roleName,
    roleId: req.user.roleId || null,
    organizationId: req.user.organizationId,
    branchId: req.user.branchId,
    defaultBranchId: req.user.defaultBranchId || req.user.branchId,
    branchIds: req.user.branchIds || [],
    branches: req.user.branches || [],
    permissions: req.user.permissions || [],
    mustChangePassword: Boolean(req.user.mustChangePassword),
  },
});

exports.logout = async (req, res) => {
  const token = req.headers.authorization?.split(" ")[1];
  if (token) await TokenBlacklist.create({ token });
  if (req.user?.organizationId) {
    await writeAuditEntry({
      organizationId: req.user.organizationId,
      branchId: req.user.branchId,
      actorId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.roleName,
      ipAddress: req.ip,
      userAgent: req.get?.("user-agent") || "",
    }, {
      action: "logout",
      module: "users",
      entityType: "User",
      entityId: req.user.id,
      summary: "Logged out",
    });
  }
  return res.json({ success: true, message: "Logged out successfully." });
};
