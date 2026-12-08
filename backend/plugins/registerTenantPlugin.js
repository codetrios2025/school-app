const mongoose = require("mongoose");
const { tenantScopePlugin } = require("./tenantScope");

mongoose.plugin(tenantScopePlugin);
mongoose.plugin(require("./auditTrail"));

module.exports = mongoose;
