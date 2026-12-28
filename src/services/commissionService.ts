import { mutateSupabaseTable, querySupabaseTable } from "../lib/supabaseClient";
import { type CommissionRecord, type RevenueForm, toRevenuePayload } from "../lib/commission";
import { getSession } from "./authService";
import { listStorageFolder } from "./leadDocumentService";

export type EligibleCase = {
  caseId: string;
  caseCode: string;
  treatment: string;
  patientName: string;
  leadCode: string;
  partnerId: string;
  partnerName: string;
  partnerCode: string;
  hasSignedAgreement: boolean;
};

export type CommissionDispute = {
  id: string;
  commission_id: string;
  dispute_status: "open" | "under_review" | "resolved" | "rejected" | "cancelled";
  dispute_reason: string;
  resolution_notes: string | null;
  created_at: string;
};

export type CommissionWorkspace = {
  disputes: CommissionDispute[];
  commissions: CommissionRecord[];
  cases: EligibleCase[];
  isApprover: boolean;
};

export type CommissionHistoryEvent = {
  id: string;
  action: string;
  reason: string | null;
  createdAt: string;
  userName: string;
};

type LeadRow = {
  lead_code: string;
  patient_full_name: string;
  requested_treatment: string | null;
  partner_id: string;
  converted_case_id: string;
};

const TABLE = "partner_commissions";
const COLUMNS = [
  "id", "case_id", "partner_id", "commission_rate", "commission_amount", "currency", "commission_status",
  "entry_type", "adjusts_commission_id", "correction_reason", "gross_received", "deduction_taxes",
  "deduction_processing_fees", "deduction_refunds", "deduction_other", "deduction_note", "net_revenue",
  "received_on", "statement_number", "statement_issued_at", "partner_invoice_number", "invoice_received_on",
  "invoice_verified_on", "payment_due_on", "paid_on", "payment_reference", "created_at", "updated_at",
].join(",");

function inList(values: string[]) {
  return `in.(${[...new Set(values)].join(",")})`;
}

export async function loadCommissionWorkspace(): Promise<{ data: CommissionWorkspace | null; error: string | null }> {
  const [commissions, leads, approvers, disputes] = await Promise.all([
    querySupabaseTable<CommissionRecord[]>(TABLE, { select: COLUMNS, order: "created_at.desc", limit: 1000 }),
    querySupabaseTable<LeadRow[]>("leads", {
      select: "lead_code,patient_full_name,requested_treatment,partner_id,converted_case_id",
      converted_case_id: "not.is.null",
      partner_id: "not.is.null",
      order: "updated_at.desc",
      limit: 1000,
    }),
    querySupabaseTable<Array<{ user_id: string }>>("finance_approvers", { select: "user_id" }),
    querySupabaseTable<CommissionDispute[]>("commission_disputes", {
      select: "id,commission_id,dispute_status,dispute_reason,resolution_notes,created_at", order: "created_at.desc", limit: 1000,
    }),
  ]);
  const failed = commissions.error ?? leads.error ?? approvers.error ?? disputes.error;
  if (failed) return { data: null, error: failed };

  const leadRows = leads.data ?? [];
  let cases: EligibleCase[] = [];
  if (leadRows.length) {
    const partnerIds = inList(leadRows.map((lead) => lead.partner_id));
    const [caseRows, partnerRows, agreementRows] = await Promise.all([
      querySupabaseTable<Array<{ id: string; case_code: string; treatment: string | null }>>("cases", {
        select: "id,case_code,treatment", id: inList(leadRows.map((lead) => lead.converted_case_id)),
      }),
      querySupabaseTable<Array<{ id: string; name: string; partner_code: string }>>("partners", {
        select: "id,name,partner_code", id: partnerIds,
      }),
      querySupabaseTable<Array<{ partner_id: string }>>("partner_agreements", {
        select: "partner_id", partner_id: partnerIds, status: "eq.fully_executed",
      }),
    ]);
    const detailError = caseRows.error ?? partnerRows.error ?? agreementRows.error;
    if (detailError) return { data: null, error: detailError };

    const caseById = new Map((caseRows.data ?? []).map((row) => [row.id, row]));
    const partnerById = new Map((partnerRows.data ?? []).map((row) => [row.id, row]));
    const signed = new Set((agreementRows.data ?? []).map((row) => row.partner_id));
    cases = leadRows.map((lead) => ({
      caseId: lead.converted_case_id,
      caseCode: caseById.get(lead.converted_case_id)?.case_code ?? "Unknown case",
      treatment: caseById.get(lead.converted_case_id)?.treatment || lead.requested_treatment || "Not recorded",
      patientName: lead.patient_full_name,
      leadCode: lead.lead_code,
      partnerId: lead.partner_id,
      partnerName: partnerById.get(lead.partner_id)?.name ?? "Unknown partner",
      partnerCode: partnerById.get(lead.partner_id)?.partner_code ?? "",
      hasSignedAgreement: signed.has(lead.partner_id),
    }));
  }

  return {
    data: { commissions: commissions.data ?? [], disputes: disputes.data ?? [], cases, isApprover: (approvers.data ?? []).length > 0 },
    error: null,
  };
}

type ActionResult = { error: string | null };

export async function createRevenueDraft(form: RevenueForm, partnerId: string, adjusts?: CommissionRecord): Promise<ActionResult> {
  const session = await getSession();
  const organizationId = session?.user?.app_metadata?.organization_id;
  if (typeof organizationId !== "string" || !organizationId) {
    return { error: "Sign in with an internal AfraMedico staff account before changing records." };
  }
  const result = await mutateSupabaseTable<CommissionRecord[]>(TABLE, "POST", {
    organization_id: organizationId,
    case_id: form.caseId,
    partner_id: partnerId,
    commission_status: "calculated",
    ...toRevenuePayload(form),
    ...(adjusts
      ? {
          entry_type: "adjustment",
          adjusts_commission_id: adjusts.id,
          correction_reason: form.reason.trim(),
          commission_rate: adjusts.commission_rate,
        }
      : {}),
  }, { select: "id" });
  return { error: result.error };
}

/** Every change is tied to the version on screen, so nobody approves or pays figures they have not seen. */
async function updateCommission(record: CommissionRecord, changes: Record<string, unknown>): Promise<ActionResult> {
  const result = await mutateSupabaseTable<Array<{ id: string }>>(TABLE, "PATCH", changes, {
    id: `eq.${record.id}`,
    updated_at: `eq.${record.updated_at}`,
    select: "id",
  });
  if (result.error) return { error: result.error };
  if (!result.data?.length) return { error: "This record was changed by someone else. The latest version is now shown; check it and try again." };
  return { error: null };
}

export function updateRevenueDraft(record: CommissionRecord, form: RevenueForm) {
  return updateCommission(record, {
    ...toRevenuePayload(form),
    ...(record.entry_type === "adjustment" ? { correction_reason: form.reason.trim() } : {}),
  });
}

export function approveCommission(record: CommissionRecord) {
  return updateCommission(record, { commission_status: "approved" });
}

export function recordPartnerInvoice(record: CommissionRecord, invoiceNumber: string, receivedOn: string) {
  return updateCommission(record, { partner_invoice_number: invoiceNumber.trim(), invoice_received_on: receivedOn });
}

export function verifyPartnerInvoice(record: CommissionRecord, verifiedOn: string) {
  return updateCommission(record, { invoice_verified_on: verifiedOn });
}

export function markCommissionPaid(record: CommissionRecord, paidOn: string, reference: string) {
  return updateCommission(record, { commission_status: "paid", paid_on: paidOn, payment_reference: reference.trim() });
}

export function markCommissionDisputed(record: CommissionRecord) {
  return updateCommission(record, { commission_status: "disputed" });
}

export function resolveCommissionDispute(record: CommissionRecord) {
  return updateCommission(record, { commission_status: "approved" });
}

export function isOpenDispute(dispute: CommissionDispute) {
  return dispute.dispute_status === "open" || dispute.dispute_status === "under_review";
}

/** Saves the reply the partner sees, then reopens the statement when staff had also marked it as disputed. */
export async function answerCommissionDispute(record: CommissionRecord, dispute: CommissionDispute, reply: string): Promise<ActionResult> {
  const session = await getSession();
  const result = await mutateSupabaseTable<Array<{ id: string }>>("commission_disputes", "PATCH", {
    dispute_status: "resolved",
    resolution_notes: reply.trim(),
    resolved_by: session?.user?.id ?? null,
    resolved_at: new Date().toISOString(),
  }, { id: `eq.${dispute.id}`, dispute_status: "in.(open,under_review)", select: "id" });
  if (result.error) return { error: result.error };
  if (!result.data?.length) return { error: "This dispute was already answered. The latest version is now shown." };
  return record.commission_status === "disputed" ? resolveCommissionDispute(record) : { error: null };
}

export type InvoiceFile = { path: string; name: string; uploadedAt: string | null };

/** Invoice files the partner uploaded in the portal, newest first. */
export async function listInvoiceFiles(commissionId: string): Promise<{ data: InvoiceFile[]; error: string | null }> {
  const session = await getSession();
  const organizationId = session?.user?.app_metadata?.organization_id;
  if (typeof organizationId !== "string" || !organizationId) return { data: [], error: "Sign in with an internal AfraMedico staff account." };
  const folder = `${organizationId}/partner-invoices/${commissionId}`;
  const result = await listStorageFolder(folder);
  return {
    data: (result.data ?? []).map((file) => ({ path: `${folder}/${file.name}`, name: file.name.slice(37) || file.name, uploadedAt: file.created_at })),
    error: result.error,
  };
}

export function cancelCommission(record: CommissionRecord, reason: string) {
  return updateCommission(record, { commission_status: "cancelled", correction_reason: reason.trim() });
}

export async function getCommissionHistory(commissionId: string): Promise<{ data: CommissionHistoryEvent[]; error: string | null }> {
  const events = await querySupabaseTable<Array<{ id: string; action: string; reason: string | null; created_at: string; user_id: string | null }>>(
    "financial_audit_events",
    { select: "id,action,reason,created_at,user_id", commission_id: `eq.${commissionId}`, order: "created_at.desc" },
  );
  if (events.error) return { data: [], error: events.error };
  const userIds = (events.data ?? []).flatMap((event) => (event.user_id ? [event.user_id] : []));
  const users = userIds.length
    ? await querySupabaseTable<Array<{ id: string; full_name: string }>>("user_profiles", { select: "id,full_name", id: inList(userIds) })
    : null;
  const names = new Map((users?.data ?? []).map((user) => [user.id, user.full_name]));
  return {
    data: (events.data ?? []).map((event) => ({
      id: event.id,
      action: event.action,
      reason: event.reason,
      createdAt: event.created_at,
      userName: event.user_id ? names.get(event.user_id) ?? "Staff member" : "System",
    })),
    error: null,
  };
}
