const mongoose = require("mongoose");

const invoiceItemSchema = new mongoose.Schema(
  {
    description: { type: String, required: true, trim: true, maxlength: 200 },
    quantity: { type: Number, min: 1, default: 1 },
    unitPrice: { type: Number, min: 0, required: true },
    amount: { type: Number, min: 0, required: true },
  },
  { _id: false },
);

const platformInvoiceSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    subscriptionId: { type: mongoose.Schema.Types.ObjectId, ref: "Subscription" },
    invoiceNumber: { type: String, required: true, trim: true, unique: true },
    currency: { type: String, uppercase: true, default: "INR", maxlength: 3 },
    items: { type: [invoiceItemSchema], default: [] },
    subtotal: { type: Number, min: 0, required: true },
    gstPercent: { type: Number, min: 0, max: 100, default: 0 },
    gstAmount: { type: Number, min: 0, default: 0 },
    total: { type: Number, min: 0, required: true },
    status: { type: String, enum: ["pending", "paid", "overdue", "void"], default: "pending", index: true },
    issuedAt: { type: Date, default: Date.now },
    dueDate: { type: Date, required: true },
    paidAt: Date,
    paymentMethod: { type: String, trim: true, maxlength: 80 },
    paymentReference: { type: String, trim: true, maxlength: 160 },
    gateway: { type: String, enum: ["manual", "razorpay"], default: "manual" },
  },
  { timestamps: true, tenantScope: false },
);

platformInvoiceSchema.index({ organizationId: 1, createdAt: -1 });

module.exports = mongoose.model("PlatformInvoice", platformInvoiceSchema);
