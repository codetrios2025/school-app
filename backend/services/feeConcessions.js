const selectFeeConcession = (concessions, title) => {
  const feeTitle = String(title || "").trim().toLowerCase();
  return concessions.find((item) => item.feeHead && item.feeHead.trim().toLowerCase() === feeTitle)
    || concessions.find((item) => !item.feeHead);
};

const calculateFeeAmounts = (grossAmount, concession) => {
  const grossMinor = Math.round(Number(grossAmount) * 100);
  if (!concession) {
    return { grossAmount: grossMinor / 100, concessionAmount: 0, amount: grossMinor / 100 };
  }
  const proposedDiscountMinor = concession.discountType === "percent"
    ? Math.round(grossMinor * Number(concession.value) / 100)
    : Math.round(Number(concession.value) * 100);
  const discountMinor = Math.min(grossMinor, Math.max(0, proposedDiscountMinor));
  return {
    grossAmount: grossMinor / 100,
    concessionAmount: discountMinor / 100,
    amount: (grossMinor - discountMinor) / 100,
  };
};

module.exports = { calculateFeeAmounts, selectFeeConcession };
