import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { formatAmount, PAYMENT_BUSINESS_DAYS } from "../../lib/commission";
import { canDispute, canSendInvoice, earningStage, earningTotals, type PartnerEarning, type PartnerEarnings } from "../../lib/partnerEarnings";
import {
  downloadCommissionStatement,
  getPartnerEarnings,
  openCommissionDispute,
  sendCommissionInvoice,
} from "../../services/partnerPortalService";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";

type Notice = { text: string; failed: boolean };

/** The partner's own statements. `refreshKey` changes when a new patient is referred. */
export function MyEarnings({ refreshKey }: { refreshKey: number }) {
  const [data, setData] = useState<PartnerEarnings | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await getPartnerEarnings();
    setError(result.error ?? (result.data ? null : "Your earnings could not be loaded."));
    if (result.data) setData(result.data);
  }, []);
  useEffect(() => { void load(); }, [load, refreshKey]);

  const totals = data ? earningTotals(data.entries) : [];
  const amounts = (key: "awaiting" | "paid" | "total") =>
    totals.length ? totals.map((row) => formatAmount(row[key], row.currency)).join(" · ") : formatAmount(0, "USD");

  return (
    <Card>
      <CardHeader><CardTitle>My Earnings</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        <p className="text-sm text-muted-foreground">
          Each time AfraMedico receives a payment for your patient, a Commission Statement appears here. If you agree with it,
          send your invoice. Payment is due within {PAYMENT_BUSINESS_DAYS} business days after AfraMedico receives and verifies the invoice.
        </p>
        {error ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <span>{error}</span>
            <Button type="button" variant="secondary" onClick={() => void load()}>Try again</Button>
          </div>
        ) : null}
        {!data && !error ? <p className="text-sm text-muted-foreground">Loading your earnings...</p> : null}
        {data ? (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Total label="Awaiting payment" value={amounts("awaiting")} />
              <Total label="Paid" value={amounts("paid")} />
              <Total label="Total" value={amounts("total")} />
            </div>
            {data.entries.length ? (
              <ul className="divide-y rounded-lg border">
                {data.entries.map((item) => <EarningRow key={item.id} item={item} reload={load} />)}
              </ul>
            ) : <p className="text-sm text-muted-foreground">No revenue has been received for your patients yet.</p>}
            {data.patients_without_revenue.length ? (
              <div>
                <h3 className="text-sm font-semibold">Patients without revenue</h3>
                <ul className="mt-2 divide-y rounded-lg border text-sm">
                  {data.patients_without_revenue.map((patient) => (
                    <li key={patient.patient_code} className="flex flex-wrap justify-between gap-x-4 gap-y-1 p-3">
                      <span className="min-w-0 break-words">
                        <strong className="font-medium">{patient.patient_code}</strong>
                        {[patient.patient_name, patient.treatment].filter(Boolean).map((text) => ` · ${text}`).join("")}
                      </span>
                      <span className="text-muted-foreground">No revenue received yet</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 break-words text-xl font-semibold">{value}</p>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt className="text-muted-foreground">{label}</dt><dd className="break-words font-medium">{children}</dd></div>;
}

function EarningRow({ item, reload }: { item: PartnerEarning; reload: () => Promise<void> }) {
  const [form, setForm] = useState<"invoice" | "dispute" | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [invoiceNumber, setInvoiceNumber] = useState(item.invoice_number ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [reason, setReason] = useState("");
  const stage = earningStage(item);
  const money = (value: number) => formatAmount(value, item.currency);

  async function run(action: () => Promise<{ error: string | null }>, success: string | null) {
    setBusy(true);
    setNotice(null);
    const { error } = await action();
    setBusy(false);
    if (error) { setNotice({ text: error, failed: true }); return; }
    if (!success) return;
    setForm(null);
    setNotice({ text: success, failed: false });
    await reload();
  }

  function submitInvoice(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    void run(() => sendCommissionInvoice(item.id, invoiceNumber, file), "Your invoice was sent to AfraMedico.");
  }

  function submitDispute(event: FormEvent) {
    event.preventDefault();
    void run(() => openCommissionDispute(item.id, reason), "Your message was sent. AfraMedico will review the calculation and reply here.");
  }

  return (
    <li className="space-y-3 p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-semibold">{item.patient_code}{item.patient_name ? ` · ${item.patient_name}` : ""}</p>
          <p className="text-muted-foreground">
            {item.treatment ? `${item.treatment} · ` : ""}Statement {item.statement_number}
            {item.entry_type === "adjustment" ? ` · Correction${item.corrects_statement ? ` to ${item.corrects_statement}` : ""}` : ""}
          </p>
        </div>
        <Badge tone={stage.tone}>{stage.label}</Badge>
      </div>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Fact label="Net revenue">{money(item.net_revenue)}</Fact>
        <Fact label={`Your share (${item.commission_rate}%)`}>{money(item.commission_amount)}</Fact>
        <Fact label="Payment due by">{item.status === "paid" || item.status === "cancelled" ? "—" : item.payment_due_on ?? "Set after your invoice is verified"}</Fact>
        <Fact label="Paid on">{item.paid_on ?? "Not paid yet"}</Fact>
        {item.invoice_number ? <Fact label="Your invoice">{item.invoice_number}</Fact> : null}
        {item.payment_reference ? <Fact label="Payment reference">{item.payment_reference}</Fact> : null}
      </dl>
      {item.correction_reason ? <p><span className="text-muted-foreground">Reason for the correction:</span> {item.correction_reason}</p> : null}
      {item.dispute ? (
        <div className="space-y-1 rounded-md border bg-muted/40 p-3">
          <p className="break-words"><span className="text-muted-foreground">Your question:</span> {item.dispute.reason}</p>
          <p className="break-words"><span className="text-muted-foreground">AfraMedico:</span> {item.dispute.is_open ? "Waiting for a reply" : item.dispute.reply ?? "Closed"}</p>
        </div>
      ) : null}
      {notice ? <p role={notice.failed ? "alert" : "status"} className={notice.failed ? "text-red-700" : "text-emerald-700"}>{notice.text}</p> : null}
      <div className="flex flex-wrap gap-2">
        {item.status !== "cancelled" ? (
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void run(() => downloadCommissionStatement(item.id), null)}>Download Statement</Button>
        ) : null}
        {canSendInvoice(item) ? (
          <Button type="button" variant={item.invoice_number ? "secondary" : "primary"} disabled={busy} aria-expanded={form === "invoice"} onClick={() => setForm(form === "invoice" ? null : "invoice")}>
            {item.invoice_number ? "Replace Invoice" : "Send Invoice"}
          </Button>
        ) : null}
        {canDispute(item) ? (
          <Button type="button" variant="ghost" disabled={busy} aria-expanded={form === "dispute"} onClick={() => setForm(form === "dispute" ? null : "dispute")}>Dispute Calculation</Button>
        ) : null}
      </div>
      {form === "invoice" && canSendInvoice(item) ? (
        <form className="space-y-3 rounded-lg border p-4" onSubmit={submitInvoice}>
          <p>Your invoice amount must be <strong>{money(item.commission_amount)}</strong>. Upload a PDF, JPG or PNG file, up to 10 MB.</p>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="block space-y-1 font-medium"><span>Invoice number</span>
              <Input value={invoiceNumber} maxLength={80} required onChange={(event) => setInvoiceNumber(event.target.value)} />
            </label>
            <label className="block space-y-1 font-medium"><span>Invoice file</span>
              <Input type="file" accept=".pdf,.jpg,.jpeg,.png" required onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
            </label>
          </div>
          <Button type="submit" disabled={busy || !file || !invoiceNumber.trim()}>{busy ? "Sending..." : "Send to AfraMedico"}</Button>
        </form>
      ) : null}
      {form === "dispute" && canDispute(item) ? (
        <form className="space-y-3 rounded-lg border p-4" onSubmit={submitDispute}>
          <label className="block space-y-1 font-medium"><span>What looks wrong in this calculation?</span>
            <textarea className="min-h-24 w-full rounded-md border bg-background p-3 font-normal" value={reason} minLength={5} maxLength={2000} required onChange={(event) => setReason(event.target.value)} />
          </label>
          <Button type="submit" disabled={busy || reason.trim().length < 5}>{busy ? "Sending..." : "Send Dispute"}</Button>
        </form>
      ) : null}
    </li>
  );
}
