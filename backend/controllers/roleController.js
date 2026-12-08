const mongoose = require("mongoose");
const Role = require("../models/Role");
const User = require("../models/User");
const {
  ACTIONS,
  LEGACY_ROLE_TO_SYSTEM_ROLE,
  MODULES,
  SYSTEM_ROLE_TO_LEGACY_ROLE,
} = require("../constants/rolePermissions");
const { roleKeyForName } = require("../utils/roleKey");
const { seedSystemRoles } = require("../seeds/roleSeed");

const roleScope = (user) => ({
  organizationId: user.organizationId || null,
  schoolId: null,
});

const visibleRoleScope = (user) =>
  ({
    $or: [
      { organizationId: user.organizationId || null },
      { organizationId: null },
    ],
    schoolId: null,
  });

const rolePayload = (role) => ({
  id: role._id,
  name: role.name,
  description: role.description,
  permissions: role.permissions,
  isSystem: role.isSystem,
  schoolId: role.schoolId,
  organizationId: role.organizationId || null,
});

exports.listRoles = async (req, res) => {
  try {
    await seedSystemRoles(req.user.organizationId || null);
    const roles = await Role.find(roleScope(req.user))
      .sort({ isSystem: -1, name: 1 })
      .lean();
    return res.json({ success: true, data: roles });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to load roles",
    });
  }
};

exports.createRole = async (req, res) => {
  try {
    const role = await Role.create({
      name: req.body.name,
      roleKey: roleKeyForName(req.body.name),
      description: req.body.description || "",
      permissions: req.body.permissions,
      isSystem: false,
      organizationId: req.user.organizationId || null,
      schoolId: null,
    });
    return res.status(201).json({
      success: true,
      data: rolePayload(role),
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A role with this name already exists",
      });
    }
    return res.status(500).json({
      success: false,
      message: "Unable to create role",
    });
  }
};

exports.updateRole = async (req, res) => {
  try {
    const role = await Role.findOne({
      _id: req.params.id,
      ...roleScope(req.user),
    });
    if (!role) {
      return res.status(404).json({
        success: false,
        message: "Role not found",
      });
    }

    if (role.isSystem && role.name === "Super Admin") {
      return res.status(403).json({
        success: false,
        message: "The Super Admin role cannot be modified",
      });
    }

    if (role.isSystem && req.body.name && req.body.name !== role.name) {
      return res.status(400).json({
        success: false,
        message: "System role names cannot be changed",
      });
    }

    if (req.body.name !== undefined) role.name = req.body.name;
    if (req.body.description !== undefined) {
      role.description = req.body.description;
    }
    if (req.body.permissions !== undefined) {
      role.permissions = req.body.permissions;
    }
    await role.save();
    return res.json({ success: true, data: rolePayload(role) });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A role with this name already exists",
      });
    }
    return res.status(500).json({
      success: false,
      message: "Unable to update role",
    });
  }
};

exports.deleteRole = async (req, res) => {
  try {
    const role = await Role.findOne({
      _id: req.params.id,
      ...roleScope(req.user),
    });
    if (!role) {
      return res.status(404).json({
        success: false,
        message: "Role not found",
      });
    }
    if (role.isSystem) {
      return res.status(403).json({
        success: false,
        message: "System roles cannot be deleted",
      });
    }

    const assignedUsers = await User.countDocuments({ roleId: role._id });
    if (assignedUsers) {
      return res.status(409).json({
        success: false,
        message: "Reassign users before deleting this role",
      });
    }

    await role.deleteOne();
    return res.json({ success: true, message: "Role deleted" });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to delete role",
    });
  }
};

exports.assignRole = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    const [targetUser, role] = await Promise.all([
      User.findById(req.params.userId).select("name email role roleId schoolId organizationId branchId"),
      Role.findOne({
        _id: req.body.roleId,
        ...visibleRoleScope(req.user),
      }),
    ]);

    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }
    if (!role) {
      return res.status(404).json({
        success: false,
        message: "Role not found",
      });
    }

    if (
      role.organizationId &&
      String(role.organizationId) !== String(targetUser.organizationId)
    ) {
      return res.status(403).json({
        success: false,
        message: "Users can only be assigned a role from their organization",
      });
    }
    if (!role.organizationId && targetUser.organizationId && !role.isSystem) {
      return res.status(403).json({
        success: false,
        message: "A global custom role cannot be assigned across organizations",
      });
    }
    if (
      role.name === "Super Admin" &&
      req.user.roleName !== "Super Admin"
    ) {
      return res.status(403).json({
        success: false,
        message: "Only a Super Admin can assign the Super Admin role",
      });
    }

    targetUser.roleId = role._id;
    const legacyRole = SYSTEM_ROLE_TO_LEGACY_ROLE[role.name];
    if (legacyRole) targetUser.role = legacyRole;
    await targetUser.save();

    return res.json({
      success: true,
      data: {
        id: targetUser._id,
        name: targetUser.name,
        email: targetUser.email,
        roleId: role._id,
        roleName: role.name,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to assign role",
    });
  }
};

exports.getMyPermissions = (req, res) =>
  res.json({
    success: true,
    data: {
      roleId: req.user.roleId || null,
      roleName: req.user.roleName || null,
      schoolId: req.user.schoolId || null,
      organizationId: req.user.organizationId || null,
      branchId: req.user.branchId || null,
      moduleAvailability: req.user.moduleAvailability || {},
      tenantReadOnly: Boolean(req.user.tenantReadOnly),
      readOnlyReason: req.user.readOnlyReason || "",
      modules: MODULES,
      actions: ACTIONS,
      permissions: req.user.permissions,
    },
  });

exports.listAssignableUsers = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10),
    );
    const filter = { role: { $in: ["admin", "teacher"] } };
    if (req.user.roleName !== "Super Admin") {
      filter.schoolId = req.user.schoolId || null;
    }

    const search = String(req.query.search || "").trim();
    if (search.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Search must be 100 characters or fewer",
      });
    }
    if (search) {
      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [
        { name: { $regex: escapedSearch, $options: "i" } },
        { email: { $regex: escapedSearch, $options: "i" } },
      ];
    }

    const [total, users] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .select("name email role roleId")
        .populate("roleId", "name")
        .sort({ name: 1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);

    return res.json({
      success: true,
      data: users.map((user) => ({
        id: user._id,
        name: user.name,
        email: user.email,
        roleId: user.roleId?._id || null,
        roleName:
          user.roleId?.name || LEGACY_ROLE_TO_SYSTEM_ROLE[user.role] || "",
      })),
      total,
      page,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to load staff users",
    });
  }
};
