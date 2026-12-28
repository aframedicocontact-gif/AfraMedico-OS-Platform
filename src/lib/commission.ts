// Pure helpers for the Commission Engine. The database trigger computes and stores the real
// figures; these only preview them and describe a record's state.
export const STANDARD_COMMISSION_RATE = 40;
export const PAYMENT_BUSINESS_DAYS = 15;

export type CommissionStatus = "pending" | "calculated" | "approved" | "paid" | "disputed" | "split" | "no_commission" | "cancelled";

export type CommissionRecord = {
  id: string;
  case_id: string;
  partner_id: string;
  commission_rate: number;
  commission_amount: number;
  currency: string;
  commission_status: CommissionStatus;
  entry_type: "revenue" | "adjustment";
  adjusts_commission_id: string | null;
  correction_reason: string | null;
  gross_received: number;
  deduction_taxes: number;
  deduction_processing_fees: number;
  deduction_refunds: number;
  deduction_other: number;
  deduction_note: string | null;
  net_revenue: number;
  received_on: string | null;
  statement_number: string | null;
  statement_issued_at: string | null;
  partner_invoice_number: string | null;
  invoice_received_on: string | null;
  invoice_verified_on: string | null;
  payment_due_on: string | null;
  paid_on: string | null;
  payment_reference: string | null;
  created_at: string;
  updated_at: string;
};

export type RevenueForm = {
  caseId: string;
  currency: string;
  receivedOn: string;
  gross: string;
  taxes: string;
  fees: string;
  refunds: string;
  other: string;
  note: string;
  reason: string;
};

export const emptyRevenueForm: RevenueForm = {
  caseId: "", currency: "USD", receivedOn: "", gross: "", taxes: "", fees: "", refunds: "", other: "", note: "", reason: "",
};

/** Amount in cents, or null when the text is not a plain amount such as 2200, 2,200 or 2200.50. */
export function parseAmount(text: string): number | null {
  const value = text.trim();
  if (!value) return 0;
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.replace(/,/g, "").split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return cents < 100_000_000_000_000 ? cents : null;
}

export type RevenuePreview = { net: number; commission: number; aframedicoShare: number };

export function previewRevenue(form: RevenueForm, rate = STANDARD_COMMISSION_RATE): RevenuePreview | null {
  const amounts = [form.gross, form.taxes, form.fees, form.refunds, form.other].map(parseAmount);
  if (amounts.some((amount) => amount === null)) return null;
  const [gross, taxes, fees, refunds, other] = amounts as number[];
  const net = gross - taxes - fees - refunds - other;
  // Half away from zero, the same as numeric round() in PostgreSQL.
  const commission = Math.sign(net) * Math.round((Math.abs(net) * rate) / 100);
  return { net: net / 100, commission: commission / 100, aframedicoShare: (net - commission) / 100 };
}

export function validateRevenue(form: RevenueForm, isAdjustment: boolean, today = localToday()): string | null {
  if (!form.caseId) return "Choose the patient case.";
  if (!/^[A-Z]{3}$/.test(form.currency)) return "Currency must be a three-letter code such as USD.";
  if (form.receivedOn && form.receivedOn > today) return "The date cannot be in the future.";
  const preview = previewRevenue(form);
  if (!preview) return "Enter amounts as plain numbers, for example 2200 or 2200.50.";
  if (parseAmount(form.other) && !form.note.trim()) return "Explain what the other deduction is.";
  if (isAdjustment) {
    if (!form.reason.trim()) return "Give the reason for this correction.";
    if (preview.net === 0) return "Enter the amount to add or subtract.";
    return null;
  }
  if (!parseAmount(form.gross)) return "Enter the amount received.";
  if (preview.net < 0) return "Deductions are larger than the amount received.";
  return null;
}

export function toRevenuePayload(form: RevenueForm) {
  const amount = (text: string) => (parseAmount(text) ?? 0) / 100;
  return {
    gross_received: amount(form.gross),
    deduction_taxes: amount(form.taxes),
    deduction_processing_fees: amount(form.fees),
    deduction_refunds: amount(form.refunds),
    deduction_other: amount(form.other),
    deduction_note: form.note.trim() || null,
    received_on: form.receivedOn || null,
    currency: form.currency,
  };
}

export function toRevenueForm(record: CommissionRecord): RevenueForm {
  const text = (value: number) => (Number(value) ? String(value) : "");
  return {
    caseId: record.case_id,
    currency: record.currency,
    receivedOn: record.received_on ?? "",
    gross: text(record.gross_received),
    taxes: text(record.deduction_taxes),
    fees: text(record.deduction_processing_fees),
    refunds: text(record.deduction_refunds),
    other: text(record.deduction_other),
    note: record.deduction_note ?? "",
    reason: record.correction_reason ?? "",
  };
}

export type CommissionStage = { label: string; tone: "muted" | "success" | "warning" | "danger" | "info" };

export function isDraft(record: CommissionRecord) {
  return record.commission_status === "pending" || record.commission_status === "calculated";
}

export function describeStage(record: CommissionRecord, today = localToday()): CommissionStage {
  switch (record.commission_status) {
    case "pending":
    case "calculated":
      return { label: "Draft", tone: "muted" };
    case "paid":
      return { label: "Paid", tone: "success" };
    case "disputed":
      return { label: "Disputed", tone: "danger" };
    case "cancelled":
      return { label: "Cancelled", tone: "muted" };
    case "no_commission":
      return { label: "No commission", tone: "muted" };
    case "approved":
      if (Number(record.commission_amount) < 0) return { label: "Deduct from next payment", tone: "warning" };
      if (record.invoice_verified_on) {
        return record.payment_due_on && record.payment_due_on < today
          ? { label: "Payment overdue", tone: "danger" }
          : { label: "Payment due", tone: "warning" };
      }
      if (record.partner_invoice_number) return { label: "Invoice received", tone: "info" };
      return { label: "Statement issued", tone: "info" };
    default:
      return { label: record.commission_status, tone: "muted" };
  }
}

export type CurrencyTotals = { currency: string; draft: number; awaiting: number; paid: number };

/** Totals are kept per currency; amounts in different currencies are never added together. */
export function totalsByCurrency(records: CommissionRecord[]): CurrencyTotals[] {
  const totals = new Map<string, CurrencyTotals>();
  for (const record of records) {
    const bucket = isDraft(record) ? "draft"
      : record.commission_status === "paid" ? "paid"
      : record.commission_status === "approved" || record.commission_status === "disputed" ? "awaiting" : null;
    if (!bucket) continue;
    const row = totals.get(record.currency) ?? { currency: record.currency, draft: 0, awaiting: 0, paid: 0 };
    row[bucket] = Math.round((row[bucket] + Number(record.commission_amount)) * 100) / 100;
    totals.set(record.currency, row);
  }
  return [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

export function formatAmount(value: number, currency: string) {
  return `${currency} ${Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function localToday(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
