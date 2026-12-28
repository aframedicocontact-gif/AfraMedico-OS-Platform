import type { CommissionStage } from "./commission";

export type PartnerEarning = {
  id: string;
  patient_code: string;
  patient_name: string | null;
  treatment: string | null;
  entry_type: "revenue" | "adjustment";
  corrects_statement: string | null;
  correction_reason: string | null;
  currency: string;
  gross_received: number;
  net_revenue: number;
  commission_rate: number;
  commission_amount: number;
  status: "approved" | "disputed" | "paid" | "cancelled";
  received_on: string | null;
  statement_number: string;
  statement_issued_at: string | null;
  invoice_number: string | null;
  invoice_received_on: string | null;
  invoice_verified_on: string | null;
  payment_due_on: string | null;
  paid_on: string | null;
  payment_reference: string | null;
  dispute: { is_open: boolean; reason: string; reply: string | null; opened_at: string } | null;
};

export type PartnerEarnings = {
  entries: PartnerEarning[];
  patients_without_revenue: Array<{ patient_code: string; patient_name: string | null; treatment: string | null; referred_at: string | null }>;
};

export function earningStage(item: PartnerEarning): CommissionStage {
  if (item.status === "cancelled") return { label: "Cancelled", tone: "muted" };
  if (item.status === "paid") return { label: "Paid", tone: "success" };
  if (item.status === "disputed" || item.dispute?.is_open) return { label: "Under review", tone: "warning" };
  if (item.commission_amount < 0) return { label: "Deduct from next payment", tone: "warning" };
  if (item.invoice_verified_on) return { label: "Payment due", tone: "info" };
  if (item.invoice_number) return { label: "Invoice received", tone: "info" };
  return { label: "Statement issued", tone: "info" };
}

/** Until AfraMedico has checked the invoice, the partner can still send or replace it. */
export function canSendInvoice(item: PartnerEarning) {
  return item.status === "approved" && !item.dispute?.is_open && item.commission_amount > 0 && !item.invoice_verified_on;
}

export function canDispute(item: PartnerEarning) {
  return item.status === "approved" && !item.dispute?.is_open && !item.invoice_number;
}

export function earningTotals(entries: PartnerEarning[]) {
  const totals = new Map<string, { currency: string; awaiting: number; paid: number }>();
  for (const item of entries) {
    if (item.status === "cancelled") continue;
    const total = totals.get(item.currency) ?? { currency: item.currency, awaiting: 0, paid: 0 };
    total[item.status === "paid" ? "paid" : "awaiting"] += Math.round(item.commission_amount * 100);
    totals.set(item.currency, total);
  }
  return [...totals.values()].map(({ currency, awaiting, paid }) => ({
    currency, awaiting: awaiting / 100, paid: paid / 100, total: (awaiting + paid) / 100,
  }));
}
