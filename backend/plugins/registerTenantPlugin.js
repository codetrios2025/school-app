const mongoose = require("mongoose");
const { tenantScopePlugin } = require("./tenantScope");

mongoose.plugin(tenantScopePlugin);

module.exports = mongoose;
