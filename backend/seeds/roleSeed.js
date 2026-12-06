const Role = require("../models/Role");
const { SYSTEM_ROLE_DEFINITIONS } = require("../constants/rolePermissions");
const { roleKeyForName } = require("../utils/roleKey");

const seedSystemRoles = async (organizationId = null) => {
  const roles = [];
  for (const definition of SYSTEM_ROLE_DEFINITIONS) {
    const role = await Role.findOneAndUpdate(
      {
        name: definition.name,
        schoolId: null,
        organizationId,
        isSystem: true,
      },
      {
        $setOnInsert: {
          ...definition,
          isSystem: true,
          schoolId: null,
          organizationId,
        },
        $set: { roleKey: roleKeyForName(definition.name) },
      },
      { upsert: true, returnDocument: "after", runValidators: true },
    );
    if (definition.permissions.length) {
      await Role.updateOne(
        { _id: role._id },
        { $addToSet: { permissions: { $each: definition.permissions } } },
      );
    }
    roles.push(role);
  }
  return roles;
};

module.exports = { seedSystemRoles };
