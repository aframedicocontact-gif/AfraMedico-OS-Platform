import { describe, expect, it } from "vitest";
import { canDispute, canSendInvoice, earningStage, earningTotals, type PartnerEarning } from "./partnerEarnings";

const item = (over: Partial<PartnerEarning> = {}) => ({
  status: "approved", commission_amount: 800, currency: "USD", dispute: null, invoice_number: null, invoice_verified_on: null, ...over,
}) as PartnerEarning;
const open = { is_open: true, reason: "x", reply: null, opened_at: "" };

describe("partner earnings view", () => {
  it("names each stage", () => {
    const label = (over: Partial<PartnerEarning>) => earningStage(item(over)).label;
    expect(label({})).toBe("Statement issued");
    expect(label({ invoice_number: "1" })).toBe("Invoice received");
    expect(label({ invoice_number: "1", invoice_verified_on: "2026-12-28" })).toBe("Payment due");
    expect(label({ status: "paid" })).toBe("Paid");
    expect(label({ status: "disputed" })).toBe("Under review");
    expect(label({ dispute: open })).toBe("Under review");
    expect(label({ status: "cancelled", dispute: open })).toBe("Cancelled");
    expect(label({ commission_amount: -40 })).toBe("Deduct from next payment");
  });

  it("allows an invoice and a dispute only at the right time", () => {
    expect([canSendInvoice(item()), canDispute(item())]).toEqual([true, true]);
    expect([canSendInvoice(item({ invoice_number: "1" })), canDispute(item({ invoice_number: "1" }))]).toEqual([true, false]);
    expect([canSendInvoice(item({ dispute: open })), canDispute(item({ dispute: open }))]).toEqual([false, false]);
    expect([canSendInvoice(item({ commission_amount: -40 })), canDispute(item({ commission_amount: -40 }))]).toEqual([false, true]);
    expect([canSendInvoice(item({ status: "paid" })), canDispute(item({ status: "paid" }))]).toEqual([false, false]);
  });

  it("keeps currencies apart, nets corrections and ignores cancelled statements", () => {
    expect(earningTotals([
      item(), item({ commission_amount: -40.1 }), item({ status: "paid", commission_amount: 100 }),
      item({ status: "cancelled", commission_amount: 999 }), item({ currency: "EUR", commission_amount: 5 }),
    ])).toEqual([
      { currency: "USD", awaiting: 759.9, paid: 100, total: 859.9 },
      { currency: "EUR", awaiting: 5, paid: 0, total: 5 },
    ]);
  });
});
