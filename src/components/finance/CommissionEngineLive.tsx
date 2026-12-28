import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  type CommissionRecord,
  type RevenueForm,
  PAYMENT_BUSINESS_DAYS,
  STANDARD_COMMISSION_RATE,
  describeStage,
  emptyRevenueForm,
  formatAmount,
  isDraft,
  localToday,
  parseAmount,
  previewRevenue,
  toRevenueForm,
  totalsByCurrency,
  validateRevenue,
} from "../../lib/commission";
import {
  type CommissionDispute,
  type CommissionHistoryEvent,
  type CommissionWorkspace,
  type EligibleCase,
  type InvoiceFile,
  answerCommissionDispute,
  approveCommission,
  cancelCommission,
  createRevenueDraft,
  getCommissionHistory,
  isOpenDispute,
  listInvoiceFiles,
  loadCommissionWorkspace,
  markCommissionDisputed,
  markCommissionPaid,
  recordPartnerInvoice,
  resolveCommissionDispute,
  updateRevenueDraft,
  verifyPartnerInvoice,
} from "../../services/commissionService";
import { getLeadDocumentUrl } from "../../services/leadDocumentService";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

type Editor =
  | { mode: "new" }
  | { mode: "edit"; record: CommissionRecord }
  | { mode: "correct"; record: CommissionRecord };

type RunAction = (action: () => Promise<{ error: string | null }>, success: string) => Promise<boolean>;

export function CommissionEngineLive() {
  const [workspace, setWorkspace] = useState<CommissionWorkspace | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const busy = useRef(false);

  const reload = useCallback(async () => {
    const result = await loadCommissionWorkspace();
    setLoadError(result.error);
    if (result.data) setWorkspace(result.data);
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const run: RunAction = async (action, success) => {
    if (busy.current) return false;
    busy.current = true;
    setSaving(true);
    setMessage(null);
    try {
      const { error } = await action();
      await reload();
      setMessage({ text: error ?? success, isError: Boolean(error) });
      return !error;
    } catch {
      setMessage({ text: "The change could not be confirmed. Refresh and check the record before trying again.", isError: true });
      return false;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  if (!workspace) {
    return (
      <Card>
        <CardContent className="space-y-3 p-6">
          <p role={loadError ? "alert" : "status"} className="text-sm text-muted-foreground">
            {loadError ? `Commissions could not be loaded: ${loadError}` : "Loading commissions…"}
          </p>
          {loadError ? <Button type="button" onClick={() => void reload()}>Try again</Button> : null}
        </CardContent>
      </Card>
    );
  }

  const { commissions, cases, isApprover } = workspace;
  const openDisputes = workspace.disputes.filter(isOpenDispute);
  const caseById = new Map(cases.map((item) => [item.caseId, item]));
  const selected = commissions.find((item) => item.id === selectedId) ?? null;
  const totals = totalsByCurrency(commissions);

  return (
    <div className="space-y-6">
      {message ? (
        <p role={message.isError ? "alert" : "status"} className={`rounded-lg border p-3 text-sm ${message.isError ? "border-red-200 bg-red-50 text-red-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>
          {message.text}
        </p>
      ) : null}
      {loadError ? <p role="alert" className="text-sm text-red-700">The latest data could not be loaded: {loadError}</p> : null}

      {totals.map((row) => (
        <div key={row.currency} className="grid gap-3 sm:grid-cols-3">
          <TotalCard label={`Draft commission (${row.currency})`} value={formatAmount(row.draft, row.currency)} />
          <TotalCard label={`Awaiting payment (${row.currency})`} value={formatAmount(row.awaiting, row.currency)} />
          <TotalCard label={`Paid to partners (${row.currency})`} value={formatAmount(row.paid, row.currency)} />
        </div>
      ))}

      {editor ? (
        <RevenueEditor
          key={editor.mode === "new" ? "new" : `${editor.mode}-${editor.record.id}-${editor.record.updated_at}`}
          editor={editor}
          cases={cases}
          commissions={commissions}
          saving={saving}
          run={run}
          onClose={() => setEditor(null)}
        />
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>Partner commissions</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                One row per payment received. The standard partner share is {STANDARD_COMMISSION_RATE}% of net revenue. This page keeps records only; it does not move money. Partners see an entry in their portal only after it is approved.
              </p>
            </div>
            <Button type="button" disabled={!cases.length || saving || Boolean(editor)} onClick={() => { setMessage(null); setEditor({ mode: "new" }); }}>
              Record revenue
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {!cases.length ? (
            <p className="mb-4 rounded-lg border bg-muted/40 p-4 text-sm">
              No partner patient has been converted to a case yet. Convert the partner's lead to a case first; it will then appear here.
            </p>
          ) : null}
          {commissions.length ? (
            <div className="overflow-x-auto">
              <Table className="min-w-[1050px]">
                <TableHeader>
                  <TableRow>
                    {["Case", "Patient", "Partner", "Received", "Net revenue", "Partner share", "Status", "Pay by", ""].map((label) => <TableHead key={label}>{label}</TableHead>)}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {commissions.map((item) => {
                    const info = caseById.get(item.case_id);
                    const stage = describeStage(item);
                    return (
                      <TableRow key={item.id} className={item.id === selectedId ? "bg-emerald-50" : ""}>
                        <TableCell>
                          {info?.caseCode ?? "Unknown case"}
                          {item.entry_type === "adjustment" ? <span className="block text-xs text-muted-foreground">Correction</span> : null}
                        </TableCell>
                        <TableCell>{info?.patientName ?? "—"}</TableCell>
                        <TableCell>{info?.partnerName ?? "—"}</TableCell>
                        <TableCell>{item.received_on ?? "Not set"}</TableCell>
                        <TableCell>{formatAmount(item.net_revenue, item.currency)}</TableCell>
                        <TableCell className="font-semibold">{formatAmount(item.commission_amount, item.currency)}</TableCell>
                        <TableCell>
                          <Badge tone={stage.tone}>{stage.label}</Badge>
                          {openDisputes.some((dispute) => dispute.commission_id === item.id) ? <span className="mt-1 block text-xs font-medium text-amber-800">Partner question</span> : null}
                        </TableCell>
                        <TableCell>{item.payment_due_on ?? "—"}</TableCell>
                        <TableCell>
                          <Button type="button" variant="secondary" aria-expanded={item.id === selectedId} onClick={() => { setMessage(null); setSelectedId(item.id === selectedId ? null : item.id); }}>
                            {item.id === selectedId ? "Close" : "Open"}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          ) : <p className="text-sm text-muted-foreground">No revenue has been recorded yet.</p>}
        </CardContent>
      </Card>

      {selected ? (
        <CommissionDetails
          key={`${selected.id}-${selected.updated_at}`}
          record={selected}
          original={commissions.find((item) => item.id === selected.adjusts_commission_id) ?? null}
          info={caseById.get(selected.case_id)}
          dispute={openDisputes.find((item) => item.commission_id === selected.id) ?? null}
          isApprover={isApprover}
          saving={saving}
          editing={Boolean(editor)}
          run={run}
          onEdit={(mode) => { setMessage(null); setEditor({ mode, record: selected }); }}
        />
      ) : null}
    </div>
  );
}

function TotalCard({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="mt-1 text-xl font-semibold">{value}</p>
      </CardContent>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-1 text-sm font-medium"><span>{label}</span>{children}</label>;
}

function RevenueEditor({ editor, cases, commissions, saving, run, onClose }: {
  editor: Editor;
  cases: EligibleCase[];
  commissions: CommissionRecord[];
  saving: boolean;
  run: RunAction;
  onClose: () => void;
}) {
  const [form, setForm] = useState<RevenueForm>(() => {
    if (editor.mode === "new") return emptyRevenueForm;
    if (editor.mode === "edit") return toRevenueForm(editor.record);
    return { ...emptyRevenueForm, caseId: editor.record.case_id, currency: editor.record.currency };
  });
  const [error, setError] = useState<string | null>(null);
  const isAdjustment = editor.mode === "correct" || (editor.mode === "edit" && editor.record.entry_type === "adjustment");
  const rate = editor.mode === "new" ? STANDARD_COMMISSION_RATE : Number(editor.record.commission_rate);
  const preview = previewRevenue(form, rate);
  const info = cases.find((item) => item.caseId === form.caseId);
  const duplicate = !isAdjustment && Boolean(parseAmount(form.gross)) && commissions.some((item) =>
    item.case_id === form.caseId && item.currency === form.currency && item.entry_type === "revenue"
    && item.commission_status !== "cancelled" && (item.received_on ?? "") === form.receivedOn
    && Math.round(Number(item.gross_received) * 100) === parseAmount(form.gross)
    && !(editor.mode === "edit" && item.id === editor.record.id));

  const set = (key: keyof RevenueForm) => (event: { target: { value: string } }) => {
    const value = event.target.value;
    setForm((current) => ({ ...current, [key]: value }));
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    const problem = validateRevenue(form, isAdjustment);
    setError(problem);
    if (problem) return;
    const partnerId = editor.mode === "new" ? info?.partnerId : editor.record.partner_id;
    if (!partnerId) { setError("Choose the patient case."); return; }
    const saved = await run(
      () => editor.mode === "edit"
        ? updateRevenueDraft(editor.record, form)
        : createRevenueDraft(form, partnerId, editor.mode === "correct" ? editor.record : undefined),
      "Draft saved. It is not final until it is approved.",
    );
    if (saved) onClose();
  }

  const title = editor.mode === "new" ? "Record revenue" : editor.mode === "edit" ? "Edit draft" : `Correction to ${editor.record.statement_number ?? "statement"}`;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {isAdjustment ? (
          <p className="mt-1 text-sm text-muted-foreground">
            Enter only the difference. To add revenue, use "Amount received". To take revenue back, leave it empty and use the deductions.
          </p>
        ) : null}
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={(event) => void save(event)}>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Patient case">
              <Select value={form.caseId} disabled={editor.mode !== "new"} onChange={set("caseId")}>
                <option value="">Choose a case</option>
                {form.caseId && !info ? <option value={form.caseId}>Unknown case</option> : null}
                {cases.map((item) => <option key={item.caseId} value={item.caseId}>{`${item.caseCode} – ${item.patientName} – ${item.partnerName}`}</option>)}
              </Select>
            </Field>
            <Field label="Currency">
              <Input value={form.currency} maxLength={3} disabled={isAdjustment} onChange={(event) => set("currency")({ target: { value: event.target.value.toUpperCase() } })} />
            </Field>
            <Field label="Date received">
              <Input type="date" value={form.receivedOn} max={localToday()} onChange={set("receivedOn")} />
            </Field>
            <Field label="Amount received"><Input inputMode="decimal" value={form.gross} onChange={set("gross")} /></Field>
            <Field label="Sales tax"><Input inputMode="decimal" value={form.taxes} onChange={set("taxes")} /></Field>
            <Field label="Payment processing fees"><Input inputMode="decimal" value={form.fees} onChange={set("fees")} /></Field>
            <Field label="Refunds and chargebacks"><Input inputMode="decimal" value={form.refunds} onChange={set("refunds")} /></Field>
            <Field label="Other deduction"><Input inputMode="decimal" value={form.other} onChange={set("other")} /></Field>
            <Field label="What is the other deduction? (the partner sees this)"><Input value={form.note} maxLength={500} onChange={set("note")} /></Field>
          </div>
          {isAdjustment ? <Field label="Reason for the correction (the partner sees this)"><Input value={form.reason} maxLength={500} onChange={set("reason")} /></Field> : null}

          <div className="rounded-lg border bg-muted/40 p-4 text-sm" aria-live="polite">
            {preview ? (
              <p>
                Net revenue <strong>{formatAmount(preview.net, form.currency)}</strong> · Partner share ({rate}%) <strong>{formatAmount(preview.commission, form.currency)}</strong> · AfraMedico <strong>{formatAmount(preview.aframedicoShare, form.currency)}</strong>
              </p>
            ) : <p>Enter amounts as plain numbers, for example 2200 or 2200.50.</p>}
          </div>
          {info && !info.hasSignedAgreement ? <Warning>{info.partnerName} has no fully signed agreement on file. Check this before approving.</Warning> : null}
          {duplicate ? <Warning>A payment with the same case, date and amount is already recorded. Make sure this is not a duplicate.</Warning> : null}
          {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save draft"}</Button>
            <Button type="button" variant="secondary" disabled={saving} onClick={onClose}>Close without saving</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function Warning({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{children}</p>;
}

function CommissionDetails({ record, original, info, dispute, isApprover, saving, editing, run, onEdit }: {
  record: CommissionRecord;
  original: CommissionRecord | null;
  info: EligibleCase | undefined;
  dispute: CommissionDispute | null;
  isApprover: boolean;
  saving: boolean;
  editing: boolean;
  run: RunAction;
  onEdit: (mode: "edit" | "correct") => void;
}) {
  const [confirming, setConfirming] = useState<"approve" | "cancel" | null>(null);
  const [reason, setReason] = useState("");
  const [reply, setReply] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState(record.partner_invoice_number ?? "");
  const [invoiceDate, setInvoiceDate] = useState(record.invoice_received_on ?? localToday());
  const [verifiedOn, setVerifiedOn] = useState(localToday());
  const [paidOn, setPaidOn] = useState(localToday());
  const [reference, setReference] = useState("");

  const draft = isDraft(record);
  const status = record.commission_status;
  const approved = status === "approved";
  const isDeduction = Number(record.commission_amount) < 0;
  const canInvoice = approved && !dispute && !isDeduction && !record.invoice_verified_on;
  const canVerify = canInvoice && isApprover && Boolean(record.partner_invoice_number && record.invoice_received_on);
  const canPay = approved && !dispute && !isDeduction && isApprover && Boolean(record.invoice_verified_on);
  const canCancel = isApprover && (draft || approved || status === "disputed");
  const today = localToday();
  const money = (value: number) => formatAmount(value, record.currency);
  const share = Number(record.net_revenue) - Number(record.commission_amount);

  const facts: Array<[string, ReactNode]> = [
    ["Patient", info?.patientName ?? "—"],
    ["Treatment", info?.treatment ?? "—"],
    ["Partner", info ? `${info.partnerName} (${info.partnerCode})` : "—"],
    ["Date received", record.received_on ?? "Not set"],
    ["Amount received", money(record.gross_received)],
    ["Sales tax", money(record.deduction_taxes)],
    ["Processing fees", money(record.deduction_processing_fees)],
    ["Refunds and chargebacks", money(record.deduction_refunds)],
    ["Other deduction", `${money(record.deduction_other)}${record.deduction_note ? ` (${record.deduction_note})` : ""}`],
    ["Net revenue", money(record.net_revenue)],
    [`Partner share (${Number(record.commission_rate)}%)`, money(record.commission_amount)],
    ["AfraMedico share", money(share)],
    ["Partner invoice", record.partner_invoice_number ? `${record.partner_invoice_number}, received ${record.invoice_received_on ?? "—"}` : "Not received"],
    ["Invoice verified", record.invoice_verified_on ?? "No"],
    ["Pay by", record.payment_due_on ?? "Set when the invoice is verified"],
    ["Paid", record.paid_on ? `${record.paid_on}, reference ${record.payment_reference}` : "No"],
  ];
  if (original) facts.unshift(["Corrects", original.statement_number ?? "Earlier entry"]);
  if (record.correction_reason) facts.push(["Reason", record.correction_reason]);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-3">
          <CardTitle>{record.statement_number ? `Statement ${record.statement_number}` : `Draft for ${info?.caseCode ?? "case"}`}</CardTitle>
          <Badge tone={describeStage(record).tone}>{describeStage(record).label}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
          {facts.map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="break-words font-medium">{value}</dd></div>)}
        </dl>

        {info && !info.hasSignedAgreement && !record.paid_on ? <Warning>This partner has no fully signed agreement on file.</Warning> : null}
        {approved && isDeduction ? <Warning>This correction reduces what the partner is owed. Deduct it from the partner's next payment; it cannot be marked as paid.</Warning> : null}
        {!isApprover && !["paid", "cancelled", "no_commission"].includes(status) ? <p className="text-sm text-muted-foreground">Only the finance approver can approve, verify an invoice, mark as paid or cancel.</p> : null}

        {dispute ? (
          <div className="space-y-3">
            <Warning><strong>The partner disputes this calculation:</strong> {dispute.dispute_reason}</Warning>
            {isApprover ? (
              <ActionForm title="Reply to the partner" button="Send reply and close" saving={saving} disabled={!reply.trim()}
                note="The partner sees this reply in the portal. If the amount must change, add a correction or cancel this record as well. Invoice and payment steps stay closed until you reply."
                onSubmit={() => run(() => answerCommissionDispute(record, dispute, reply), "Reply saved. The dispute is closed.")}>
                <Field label="Your reply"><Input value={reply} maxLength={1000} onChange={(event) => setReply(event.target.value)} /></Field>
              </ActionForm>
            ) : null}
          </div>
        ) : null}

        {draft ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={saving || editing} onClick={() => onEdit("edit")}>Edit draft</Button>
            {isApprover ? <Button type="button" disabled={saving || editing || !record.received_on || Number(record.commission_amount) === 0} onClick={() => setConfirming("approve")}>Approve and issue statement</Button> : null}
          </div>
        ) : null}
        {draft && !record.received_on ? <p className="text-sm text-muted-foreground">Add the date received before approving.</p> : null}

        {confirming === "approve" && draft ? (
          <div className="space-y-3 rounded-lg border p-4 text-sm">
            <p>Approve <strong>{money(record.commission_amount)}</strong> for {info?.partnerName ?? "this partner"}? The amounts are then locked and a statement number is assigned. Later changes need a separate correction.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={saving || editing} onClick={() => void run(() => approveCommission(record), "Approved. The statement number is assigned.")}>Yes, approve</Button>
              <Button type="button" variant="secondary" disabled={saving} onClick={() => setConfirming(null)}>Go back</Button>
            </div>
          </div>
        ) : null}

        {record.statement_number ? <InvoiceFiles commissionId={record.id} /> : null}
        {canInvoice ? (
          <ActionForm title="Partner invoice" button="Save invoice" saving={saving} disabled={!invoiceNumber.trim() || !invoiceDate}
            onSubmit={() => run(() => recordPartnerInvoice(record, invoiceNumber, invoiceDate), "Invoice saved.")}>
            <Field label="Invoice number"><Input value={invoiceNumber} maxLength={100} onChange={(event) => setInvoiceNumber(event.target.value)} /></Field>
            <Field label="Invoice received on"><Input type="date" value={invoiceDate} max={today} onChange={(event) => setInvoiceDate(event.target.value)} /></Field>
          </ActionForm>
        ) : null}
        {canVerify ? (
          <ActionForm title="Verify the invoice" button="Mark invoice as verified" saving={saving} disabled={!verifiedOn}
            note={`Check that invoice ${record.partner_invoice_number} matches ${money(record.commission_amount)}. Payment is then due within ${PAYMENT_BUSINESS_DAYS} business days (Monday to Friday; public holidays are not excluded).`}
            onSubmit={() => run(() => verifyPartnerInvoice(record, verifiedOn), "Invoice verified. The payment deadline is set.")}>
            <Field label="Verified on"><Input type="date" value={verifiedOn} min={record.invoice_received_on ?? undefined} max={today} onChange={(event) => setVerifiedOn(event.target.value)} /></Field>
          </ActionForm>
        ) : null}
        {canPay ? (
          <ActionForm title="Record the payment" button="Mark as paid" saving={saving} disabled={!paidOn || !reference.trim()}
            note={`Use this after you have sent ${money(record.commission_amount)} yourself. No money is sent from here, and a paid record cannot be changed.`}
            onSubmit={() => run(() => markCommissionPaid(record, paidOn, reference), "Marked as paid.")}>
            <Field label="Paid on"><Input type="date" value={paidOn} max={today} onChange={(event) => setPaidOn(event.target.value)} /></Field>
            <Field label="Payment reference"><Input value={reference} maxLength={200} onChange={(event) => setReference(event.target.value)} /></Field>
          </ActionForm>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {approved && !dispute && isApprover ? <Button type="button" variant="secondary" disabled={saving} onClick={() => void run(() => markCommissionDisputed(record), "Marked as disputed.")}>Mark as disputed</Button> : null}
          {status === "disputed" && !dispute && isApprover ? <Button type="button" disabled={saving} onClick={() => void run(() => resolveCommissionDispute(record), "Dispute resolved. The approved amount stands.")}>Resolve dispute, keep amount</Button> : null}
          {record.entry_type === "revenue" && ["approved", "disputed", "paid"].includes(status) ? <Button type="button" variant="secondary" disabled={saving || editing} onClick={() => onEdit("correct")}>Add correction</Button> : null}
          {canCancel ? <Button type="button" variant="secondary" disabled={saving} onClick={() => setConfirming("cancel")}>Cancel this record</Button> : null}
        </div>
        {confirming === "cancel" && canCancel ? (
          <ActionForm title="Cancel this record" button="Yes, cancel it" saving={saving} disabled={!reason.trim()} note="A cancelled record stays in the history and cannot be reopened."
            onSubmit={() => run(() => cancelCommission(record, reason), "Record cancelled.")}>
            <Field label="Reason"><Input value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} /></Field>
          </ActionForm>
        ) : null}

        <History commissionId={record.id} />
      </CardContent>
    </Card>
  );
}

function InvoiceFiles({ commissionId }: { commissionId: string }) {
  const [files, setFiles] = useState<InvoiceFile[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void listInvoiceFiles(commissionId).then((result) => {
      if (!active) return;
      setFiles(result.data);
      setError(result.error);
    });
    return () => { active = false; };
  }, [commissionId]);

  async function open(path: string) {
    const result = await getLeadDocumentUrl(path);
    setError(result.error);
    if (result.data) window.open(result.data, "_blank", "noopener,noreferrer");
  }

  if (!files.length && !error) return null;
  return (
    <div className="space-y-2 text-sm">
      <h4 className="font-semibold">Invoice files from the partner</h4>
      {error ? <p role="alert" className="text-red-700">{error}</p> : null}
      <ul className="space-y-2">
        {files.map((file, index) => (
          <li key={file.path} className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="secondary" onClick={() => void open(file.path)}>Open file</Button>
            <span className="min-w-0 break-words">{file.name}{file.uploadedAt ? ` · ${new Date(file.uploadedAt).toLocaleDateString("en-CA")}` : ""}{index === 0 && files.length > 1 ? " · newest" : ""}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ActionForm({ title, note, button, disabled, saving, onSubmit, children }: {
  title: string;
  note?: string;
  button: string;
  disabled: boolean;
  saving: boolean;
  onSubmit: () => Promise<boolean>;
  children: ReactNode;
}) {
  return (
    <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => { event.preventDefault(); void onSubmit(); }}>
      <h4 className="font-semibold">{title}</h4>
      {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
      <div className="grid items-end gap-3 md:grid-cols-3">
        {children}
        <div><Button type="submit" disabled={disabled || saving}>{button}</Button></div>
      </div>
    </form>
  );
}

const historyLabels: Record<string, string> = {
  commission_created: "Draft created",
  commission_approved: "Approved",
  commission_paid: "Marked as paid",
  commission_disputed: "Marked as disputed",
  commission_cancelled: "Cancelled",
  commission_no_commission: "Marked as no commission",
  commission_updated: "Details updated",
};

function History({ commissionId }: { commissionId: string }) {
  const [result, setResult] = useState<{ data: CommissionHistoryEvent[]; error: string | null } | null>(null);
  useEffect(() => {
    let active = true;
    void getCommissionHistory(commissionId).then((value) => { if (active) setResult(value); });
    return () => { active = false; };
  }, [commissionId]);

  return (
    <div>
      <h4 className="font-semibold">History</h4>
      {!result ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {result?.error ? <p role="alert" className="text-sm text-red-700">History could not be loaded: {result.error}</p> : null}
      <ul className="mt-2 space-y-1 text-sm">
        {result?.data.map((event) => (
          <li key={event.id}>
            {new Date(event.createdAt).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })} · {historyLabels[event.action] ?? event.action.replace(/^commission_/, "").replace(/_/g, " ")} · {event.userName}{event.reason ? ` · ${event.reason}` : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}
