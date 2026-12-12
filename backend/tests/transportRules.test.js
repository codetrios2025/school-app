const test = require("node:test");
const assert = require("node:assert/strict");
const {
  assertCapacity,
  assignmentDateRangesOverlap,
  isTransportDocumentExpired,
  shiftConflicts,
  transportFeePeriods,
} = require("../services/transportRules");

test("transport shift and date checks reject overlapping active assignments", () => {
  assert.equal(shiftConflicts("both", "pickup"), true);
  assert.equal(shiftConflicts("dropoff", "pickup"), false);
  assert.equal(assignmentDateRangesOverlap(
    { startDate: "2026-01-01", endDate: "2026-03-01" },
    { startDate: "2026-03-01", endDate: null },
  ), true);
  assert.equal(assignmentDateRangesOverlap(
    { startDate: "2026-01-01", endDate: "2026-02-28" },
    { startDate: "2026-03-01", endDate: null },
  ), false);
});

test("capacity requires a reason for overrides", () => {
  assert.throws(() => assertCapacity({ currentCount: 40, capacity: 40 }), /capacity reached/i);
  assert.throws(
    () => assertCapacity({ currentCount: 40, capacity: 40, override: true, reason: "no" }),
    /requires a reason/i,
  );
  assert.doesNotThrow(
    () => assertCapacity({ currentCount: 40, capacity: 40, override: true, reason: "Approved by admin" }),
  );
});

test("fee periods prorate both first and final partial monthly and quarterly periods", () => {
  const monthly = transportFeePeriods({
    startDate: "2026-12-16",
    endDate: "2026-12-31",
    amount: 310,
  });
  assert.deepEqual(monthly.map(({ key, amount }) => ({ key, amount })), [{ key: "2026-12", amount: 160 }]);

  const quarterly = transportFeePeriods({
    startDate: "2026-10-01",
    endDate: "2026-11-30",
    frequency: "quarterly",
    amount: 900,
  });
  assert.equal(quarterly.length, 1);
  assert.equal(quarterly[0].amount, 596.74);
});

test("a document expires after its expiry date, not during the expiry day", () => {
  assert.equal(isTransportDocumentExpired("2026-12-01", new Date("2026-12-01T10:00:00Z")), false);
  assert.equal(isTransportDocumentExpired("2026-12-01", new Date("2026-12-02T00:00:00Z")), true);
});
