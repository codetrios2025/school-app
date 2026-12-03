class PaymentGatewayAdapter {
  async recordPayment() {
    throw new Error("Payment gateway adapter must implement recordPayment");
  }
}

class ManualPaymentAdapter extends PaymentGatewayAdapter {
  async recordPayment({ paymentMethod, paymentReference }) {
    return {
      gateway: "manual",
      paymentMethod: paymentMethod || "manual",
      paymentReference: paymentReference || "",
      paidAt: new Date(),
    };
  }
}

module.exports = {
  PaymentGatewayAdapter,
  ManualPaymentAdapter,
};
