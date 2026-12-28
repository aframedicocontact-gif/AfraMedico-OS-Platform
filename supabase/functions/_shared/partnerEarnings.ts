// "My Earnings" for the partner portal. The partner always comes from the signed-in account,
// never from the request, and every query is limited to that partner and organization.
// No remote imports here, so the same code runs in the edge function and in the unit tests.

export const EARNINGS_ACTIONS = [
  'get_earnings',
  'get_commission_statement',
  'open_commission_dispute',
  'create_invoice_upload',
  'submit_commission_invoice',
];

const BUCKET = 'lead-documents';
const MAX_INVOICE_BYTES = 10 * 1024 * 1024;
const INVOICE_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const ISSUED = ['approved', 'disputed', 'paid', 'cancelled'];
const OPEN_DISPUTE = ['open', 'under_review'];
const PAGE = 1000;
const COMMISSION_COLUMNS = 'id, case_id, commission_rate, commission_amount, currency, commission_status, entry_type, adjusts_commission_id, correction_reason, gross_received, deduction_taxes, deduction_processing_fees, deduction_refunds, deduction_other, deduction_note, net_revenue, received_on, statement_number, statement_issued_at, partner_invoice_number, invoice_received_on, invoice_verified_on, payment_due_on, paid_on, payment_reference';

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
// deno-lint-ignore no-explicit-any
type Admin = any;

export type StatementInput = {
  statementNumber: string;
  issuedOn: string;
  status: string;
  partnerName: string;
  partnerCode: string;
  partnerAddress: string | null;
  patientCode: string;
  treatment: string | null;
  receivedOn: string | null;
  currency: string;
  gross: number;
  deductions: { label: string; amount: number }[];
  net: number;
  rate: number;
  commission: number;
  correctsStatement: string | null;
  correctionReason: string | null;
};

type Context = {
  admin: Admin;
  action: string;
  body: Row | null;
  organizationId: string;
  partner: { id: string; partner_code: string; name: string };
  profile: { legal_full_name?: string | null; legal_address?: string | null };
  renderStatement: (input: StatementInput) => Promise<Uint8Array>;
};

type Reply = { status: number; body: Row };

const ok = (body: Row): Reply => ({ status: 200, body });
const fail = (status: number, error: string): Reply => ({ status, body: { error } });
const clean = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const isUuid = (value: string) => /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

function safeFileName(name: string) {
  const base = name.normalize('NFKD').replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_').replace(/^[._]+/, '');
  return (base || 'invoice').slice(-100);
}

/** Reads every page, so totals are never built from a truncated list. */
async function readAll(build: () => Admin, what: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().order('id', { ascending: true }).range(from, from + PAGE - 1);
    if (error) throw new Error(`${what}: ${error.message}`);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return rows;
  }
}

async function loadPatients({ admin, partner, organizationId }: Context) {
  const [referrals, leads] = await Promise.all([
    readAll(() => admin.from('partner_patient_referrals')
      .select('id, referral_code, patient_full_name, requested_treatment, submitted_at')
      .eq('partner_id', partner.id).eq('organization_id', organizationId), 'referrals'),
    readAll(() => admin.from('leads')
      .select('id, lead_code, patient_reference_code, patient_full_name, requested_treatment, converted_case_id, source_referral_id, created_at')
      .eq('partner_id', partner.id).eq('organization_id', organizationId), 'leads'),
  ]);
  const referralById = new Map(referrals.map((row) => [row.id, row]));
  const usedReferrals = new Set<string>();
  const patients = leads.map((lead) => {
    const referral = lead.source_referral_id ? referralById.get(lead.source_referral_id) : undefined;
    if (referral) usedReferrals.add(referral.id);
    return {
      caseId: (lead.converted_case_id ?? null) as string | null,
      patient_code: String(referral?.referral_code ?? lead.patient_reference_code ?? lead.lead_code ?? '-'),
      patient_name: (referral?.patient_full_name ?? lead.patient_full_name ?? null) as string | null,
      treatment: (lead.requested_treatment ?? referral?.requested_treatment ?? null) as string | null,
      referred_at: (referral?.submitted_at ?? lead.created_at ?? null) as string | null,
    };
  });
  for (const referral of referrals) {
    if (usedReferrals.has(referral.id)) continue;
    patients.push({
      caseId: null,
      patient_code: String(referral.referral_code ?? '-'),
      patient_name: referral.patient_full_name ?? null,
      treatment: referral.requested_treatment ?? null,
      referred_at: referral.submitted_at ?? null,
    });
  }
  return patients;
}

function loadDisputes({ admin, partner, organizationId }: Context, commissionId?: string) {
  return readAll(() => {
    const query = admin.from('commission_disputes')
      .select('id, commission_id, dispute_status, dispute_reason, resolution_notes, created_at')
      .eq('partner_id', partner.id).eq('organization_id', organizationId);
    return commissionId ? query.eq('commission_id', commissionId) : query;
  }, 'disputes');
}

const newestFirst = (field: string) => (a: Row, b: Row) => String(b[field] ?? '').localeCompare(String(a[field] ?? ''));

async function getEarnings(context: Context): Promise<Reply> {
  const { admin, partner, organizationId } = context;
  const [commissions, patients, disputes] = await Promise.all([
    readAll(() => admin.from('partner_commissions').select(COMMISSION_COLUMNS)
      .eq('partner_id', partner.id).eq('organization_id', organizationId)
      .in('commission_status', ISSUED).not('statement_number', 'is', null), 'commissions'),
    loadPatients(context),
    loadDisputes(context),
  ]);
  const patientByCase = new Map(patients.filter((row) => row.caseId).map((row) => [row.caseId, row]));
  const numberById = new Map(commissions.map((row) => [row.id, row.statement_number]));
  disputes.sort(newestFirst('created_at'));

  const entries = commissions.sort(newestFirst('statement_issued_at')).map((row) => {
    const patient = patientByCase.get(row.case_id);
    const own = disputes.filter((item) => item.commission_id === row.id);
    const dispute = own.find((item) => OPEN_DISPUTE.includes(item.dispute_status)) ?? own[0];
    return {
      id: row.id,
      patient_code: patient?.patient_code ?? 'Referred patient',
      patient_name: patient?.patient_name ?? null,
      treatment: patient?.treatment ?? null,
      entry_type: row.entry_type,
      corrects_statement: row.adjusts_commission_id ? numberById.get(row.adjusts_commission_id) ?? null : null,
      // For a cancelled statement this column holds the internal cancellation reason.
      correction_reason: row.entry_type === 'adjustment' && row.commission_status !== 'cancelled' ? row.correction_reason : null,
      currency: row.currency,
      gross_received: Number(row.gross_received),
      net_revenue: Number(row.net_revenue),
      commission_rate: Number(row.commission_rate),
      commission_amount: Number(row.commission_amount),
      status: row.commission_status,
      received_on: row.received_on,
      statement_number: row.statement_number,
      statement_issued_at: row.statement_issued_at,
      invoice_number: row.partner_invoice_number,
      invoice_received_on: row.invoice_received_on,
      invoice_verified_on: row.invoice_verified_on,
      payment_due_on: row.payment_due_on,
      paid_on: row.paid_on,
      payment_reference: row.commission_status === 'paid' ? row.payment_reference : null,
      dispute: dispute
        ? {
          is_open: OPEN_DISPUTE.includes(dispute.dispute_status),
          reason: dispute.dispute_reason,
          reply: OPEN_DISPUTE.includes(dispute.dispute_status) ? null : dispute.resolution_notes,
          opened_at: dispute.created_at,
        }
        : null,
    };
  });

  const casesWithEntries = new Set(commissions.map((row) => row.case_id));
  const waiting = patients
    .filter((row) => !row.caseId || !casesWithEntries.has(row.caseId))
    .sort(newestFirst('referred_at'))
    .map(({ caseId: _caseId, ...patient }) => patient);
  return ok({ entries, patients_without_revenue: waiting });
}

async function loadOwnCommission({ admin, body, partner, organizationId }: Context): Promise<Row | null> {
  const id = clean(body?.commission_id, 64);
  if (!isUuid(id)) return null;
  const { data, error } = await admin.from('partner_commissions').select(COMMISSION_COLUMNS)
    .eq('id', id).eq('partner_id', partner.id).eq('organization_id', organizationId)
    .in('commission_status', ISSUED).not('statement_number', 'is', null)
    .maybeSingle();
  if (error) throw new Error(`commission: ${error.message}`);
  return data ?? null;
}

async function getStatement(context: Context, row: Row): Promise<Reply> {
  if (row.commission_status === 'cancelled') return fail(409, 'This statement was cancelled.');
  const patient = (await loadPatients(context)).find((item) => item.caseId === row.case_id);
  let correctsStatement: string | null = null;
  if (row.adjusts_commission_id) {
    const { data } = await context.admin.from('partner_commissions').select('statement_number')
      .eq('id', row.adjusts_commission_id).eq('partner_id', context.partner.id).maybeSingle();
    correctsStatement = data?.statement_number ?? null;
  }
  const note = clean(row.deduction_note, 300);
  const pdf = await context.renderStatement({
    statementNumber: row.statement_number,
    issuedOn: String(row.statement_issued_at ?? '').slice(0, 10),
    status: row.commission_status === 'paid' ? `Paid${row.paid_on ? ` on ${row.paid_on}` : ''}`
      : row.commission_status === 'disputed' ? 'Under review' : 'Issued',
    partnerName: context.profile.legal_full_name || context.partner.name,
    partnerCode: context.partner.partner_code,
    partnerAddress: context.profile.legal_address ?? null,
    patientCode: patient?.patient_code ?? 'Referred patient',
    treatment: patient?.treatment ?? null,
    receivedOn: row.received_on,
    currency: row.currency,
    gross: Number(row.gross_received),
    deductions: [
      { label: 'Sales taxes', amount: Number(row.deduction_taxes) },
      { label: 'Payment processing fees', amount: Number(row.deduction_processing_fees) },
      { label: 'Refunds and chargebacks', amount: Number(row.deduction_refunds) },
      { label: note ? `Other: ${note}` : 'Other', amount: Number(row.deduction_other) },
    ].filter((item) => item.amount !== 0),
    net: Number(row.net_revenue),
    rate: Number(row.commission_rate),
    commission: Number(row.commission_amount),
    correctsStatement,
    correctionReason: row.entry_type === 'adjustment' ? row.correction_reason : null,
  });
  let binary = '';
  for (let i = 0; i < pdf.length; i += 8192) binary += String.fromCharCode(...pdf.subarray(i, i + 8192));
  return ok({ file_name: `AfraMedico-Commission-Statement-${row.statement_number}.pdf`, pdf_base64: btoa(binary) });
}

/** Why this statement cannot take an invoice or a dispute right now, or null when it can. */
async function blockedReason(context: Context, row: Row): Promise<string | null> {
  if (row.commission_status === 'paid') return 'This statement is already paid.';
  if (row.commission_status === 'cancelled') return 'This statement was cancelled.';
  if (row.commission_status === 'disputed') return 'This statement is under review.';
  const disputes = await loadDisputes(context, row.id);
  return disputes.some((item) => OPEN_DISPUTE.includes(item.dispute_status)) ? 'This statement is under review.' : null;
}

async function openDispute(context: Context, row: Row): Promise<Reply> {
  const reason = clean(context.body?.reason, 2000);
  if (reason.length < 5) return fail(400, 'Tell us what looks wrong in the calculation.');
  const blocked = await blockedReason(context, row);
  if (blocked) return fail(409, blocked);
  if (row.partner_invoice_number) return fail(409, 'An invoice was already sent for this statement. Please contact AfraMedico.');
  const { error } = await context.admin.from('commission_disputes').insert({
    organization_id: context.organizationId,
    commission_id: row.id,
    case_id: row.case_id,
    partner_id: context.partner.id,
    dispute_status: 'open',
    dispute_reason: reason,
  });
  if (error) throw new Error(`dispute insert: ${error.message}`);
  return ok({ success: true });
}

async function handleInvoice(context: Context, row: Row): Promise<Reply> {
  const { admin, body, action, partner, organizationId } = context;
  const blocked = await blockedReason(context, row);
  if (blocked) return fail(409, blocked);
  if (Number(row.commission_amount) <= 0) return fail(409, 'No invoice is needed for this statement.');
  if (row.invoice_verified_on) return fail(409, 'Your invoice was already checked and accepted.');
  const folder = `${organizationId}/partner-invoices/${row.id}`;

  if (action === 'create_invoice_upload') {
    const fileName = clean(body?.file_name, 200);
    const size = Number(body?.file_size);
    if (!fileName) return fail(400, 'Choose your invoice file.');
    if (!INVOICE_TYPES.has(clean(body?.mime_type, 120).toLowerCase())) return fail(400, 'Upload the invoice as a PDF, JPG or PNG file.');
    if (!Number.isFinite(size) || size <= 0 || size > MAX_INVOICE_BYTES) return fail(400, 'The invoice file must be smaller than 10 MB.');
    const path = `${folder}/${crypto.randomUUID()}-${safeFileName(fileName)}`;
    const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error || !data) throw new Error(`invoice upload url: ${error?.message}`);
    return ok({ success: true, upload_url: data.signedUrl, storage_path: path });
  }

  const invoiceNumber = clean(body?.invoice_number, 80);
  if (!invoiceNumber) return fail(400, 'Enter your invoice number.');
  const path = clean(body?.storage_path, 500);
  const objectName = path.slice(folder.length + 1);
  if (!path.startsWith(`${folder}/`) || !objectName || objectName.includes('/') || path.includes('..')) return fail(400, 'Invalid upload.');
  const { data: objects, error: listError } = await admin.storage.from(BUCKET).list(folder, { search: objectName, limit: 5 });
  if (listError || !(objects ?? []).some((item: Row) => item.name === objectName)) {
    return fail(400, 'The file did not finish uploading. Please try again.');
  }
  const { data: updated, error } = await admin.from('partner_commissions')
    .update({ partner_invoice_number: invoiceNumber, invoice_received_on: new Date().toISOString().slice(0, 10) })
    .eq('id', row.id).eq('partner_id', partner.id).eq('organization_id', organizationId)
    .eq('commission_status', 'approved').is('invoice_verified_on', null)
    .select('id');
  if (error) throw new Error(`invoice update: ${error.message}`);
  if (!updated?.length) return fail(409, 'This statement has just changed. Refresh the page and try again.');
  return ok({ success: true });
}

export async function handlePartnerEarnings(context: Context): Promise<Reply> {
  try {
    if (context.action === 'get_earnings') return await getEarnings(context);
    const row = await loadOwnCommission(context);
    if (!row) return fail(404, 'Statement not found.');
    if (context.action === 'get_commission_statement') return await getStatement(context, row);
    if (context.action === 'open_commission_dispute') return await openDispute(context, row);
    if (context.action === 'create_invoice_upload' || context.action === 'submit_commission_invoice') return await handleInvoice(context, row);
    return fail(400, 'Invalid action');
  } catch (error) {
    console.error('partner earnings failure', context.action, error);
    return fail(500, 'Something went wrong. Please try again.');
  }
}
