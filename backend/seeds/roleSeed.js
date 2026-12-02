const Role = require("../models/Role");
const { SYSTEM_ROLE_DEFINITIONS } = require("../constants/rolePermissions");

const seedSystemRoles = async () => {
  const roles = [];
  for (const definition of SYSTEM_ROLE_DEFINITIONS) {
    const role = await Role.findOneAndUpdate(
      { name: definition.name, schoolId: null, isSystem: true },
      {
        $setOnInsert: {
          ...definition,
          isSystem: true,
          schoolId: null,
        },
      },
      { upsert: true, new: true, runValidators: true },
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
