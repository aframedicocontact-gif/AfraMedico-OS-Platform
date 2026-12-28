import { describe, expect, it } from "vitest";
import { emptyRevenueForm, parseAmount, previewRevenue, validateRevenue } from "./commission";

const form = { ...emptyRevenueForm, caseId: "c1", receivedOn: "2026-12-01", gross: "2,200", fees: "66.50", taxes: "100" };

describe("commission calculations", () => {
  it("reads plain amounts and rejects unclear ones", () => {
    expect(parseAmount("2,200.5")).toBe(220050);
    expect(parseAmount("")).toBe(0);
    for (const text of ["2.200,50", "-5", "1,20", "abc", "1.234"]) expect(parseAmount(text)).toBeNull();
  });

  it("gives the partner 40% of net revenue", () => {
    expect(previewRevenue(form)).toEqual({ net: 2033.5, commission: 813.4, aframedicoShare: 1220.1 });
  });

  it("supports corrections that take revenue back", () => {
    expect(previewRevenue({ ...form, gross: "", taxes: "", fees: "", refunds: "200" })?.commission).toBe(-80);
  });

  it("blocks invalid entries", () => {
    expect(validateRevenue(form, false, "2026-12-28")).toBeNull();
    expect(validateRevenue({ ...form, receivedOn: "2026-12-29" }, false, "2026-12-28")).toMatch(/future/);
    expect(validateRevenue({ ...form, taxes: "3000" }, false, "2026-12-28")).toMatch(/larger/);
    expect(validateRevenue({ ...form, other: "5" }, false, "2026-12-28")).toMatch(/Explain/);
    expect(validateRevenue(form, true, "2026-12-28")).toMatch(/reason/);
  });
});
