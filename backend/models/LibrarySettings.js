const mongoose = require("mongoose");

const memberRuleSchema = new mongoose.Schema(
  {
    maxBooks: { type: Number, min: 0, max: 100, default: 2 },
    loanDays: { type: Number, min: 1, max: 365, default: 14 },
    renewalCount: { type: Number, min: 0, max: 20, default: 1 },
    renewalDays: { type: Number, min: 1, max: 365, default: 7 },
  },
  { _id: false },
);

const librarySettingsSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    accessionPrefix: { type: String, trim: true, uppercase: true, maxlength: 12, default: "LIB" },
    accessionPadding: { type: Number, min: 1, max: 12, default: 6 },
    reservationHoldDays: { type: Number, min: 1, max: 30, default: 3 },
    allowMultipleCopiesSameTitle: { type: Boolean, default: false },
    maxUnpaidFinePaise: { type: Number, min: 0, default: 0 },
    finePerDayPaise: { type: Number, min: 0, default: 0 },
    graceDays: { type: Number, min: 0, max: 365, default: 0 },
    maxFinePerBookPaise: { type: Number, min: 0, default: 0 },
    skipHolidays: { type: Boolean, default: true },
    lostBookProcessingFeePaise: { type: Number, min: 0, default: 0 },
    damagedBookFinePaise: { type: Number, min: 0, default: 0 },
    memberRules: {
      student: { type: memberRuleSchema, default: () => ({ maxBooks: 2, loanDays: 14, renewalCount: 1, renewalDays: 7 }) },
      teacher: { type: memberRuleSchema, default: () => ({ maxBooks: 10, loanDays: 60, renewalCount: 2, renewalDays: 30 }) },
      staff: { type: memberRuleSchema, default: () => ({ maxBooks: 5, loanDays: 30, renewalCount: 2, renewalDays: 14 }) },
    },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

librarySettingsSchema.index(
  { organizationId: 1, branchId: 1 },
  { unique: true, name: "unique_library_settings_per_branch" },
);

module.exports = mongoose.model("LibrarySettings", librarySettingsSchema);
