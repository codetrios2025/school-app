class PaymentGatewayAdapter {
  async recordPayment() {
    throw new Error("Payment gateway adapter must implement recordPayment");
  }
}

class ManualPaymentAdapter extends PaymentGatewayAdapter {
  async recordPayment({ amount, paymentMethod, paymentReference, paidAt }) {
    return {
      gateway: "manual",
      paymentAmount: amount,
      paymentMethod: paymentMethod || "manual",
      paymentReference: paymentReference || "",
      paidAt: paidAt ? new Date(paidAt) : new Date(),
    };
  }
}

module.exports = {
  PaymentGatewayAdapter,
  ManualPaymentAdapter,
};
