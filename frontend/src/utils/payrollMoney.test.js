import { describe, expect, it } from "vitest";
import { formatPaise, formatPercentBps, parsePaise, parseRateBps } from "./payrollMoney";

describe("payroll paise helpers", () => {
  it("parses rupee strings without floating point conversion", () => {
    expect(parsePaise("15000")).toBe(1500000);
    expect(parsePaise("0.05")).toBe(5);
    expect(parsePaise("1.2")).toBe(120);
    expect(parsePaise("1.234")).toBeNull();
  });

  it("formats paise and percent basis points", () => {
    expect(formatPaise(1400000)).toBe("₹14,000.00");
    expect(formatPaise(7)).toBe("₹0.07");
    expect(formatPercentBps(250)).toBe("2.50%");
    expect(parseRateBps("12.5")).toBe(1250);
    expect(parseRateBps("100.01")).toBeNull();
  });
});
