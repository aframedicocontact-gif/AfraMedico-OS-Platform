import { beforeEach, describe, expect, it } from "vitest";
import { handlePartnerEarnings, type StatementInput } from "../../supabase/functions/_shared/partnerEarnings";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ORG = id(1), A = id(10), B = id(20), CASE_A = id(11), CASE_B = id(21), PAY_A = id(100), PAY_B = id(200), DRAFT_A = id(101);

let db: Record<string, Row[]>;
let files: string[];
let rendered: StatementInput[];

/** A small in-memory stand-in for the Supabase client. */
function fakeAdmin() {
  return {
    from(table: string) {
      const filters: Array<(row: Row) => boolean> = [];
      let changes: Row | null = null;
      let range: [number, number] = [0, 999];
      const run = () => {
        const found = db[table].filter((row) => filters.every((filter) => filter(row)));
        if (changes) found.forEach((row) => Object.assign(row, changes));
        return found.slice(range[0], range[1] + 1).map((row) => ({ ...row }));
      };
      const query: Row = {
        select: () => query,
        order: () => query,
        eq: (key: string, value: unknown) => { filters.push((row) => row[key] === value); return query; },
        is: (key: string, value: unknown) => { filters.push((row) => (row[key] ?? null) === value); return query; },
        in: (key: string, values: unknown[]) => { filters.push((row) => values.includes(row[key])); return query; },
        not: (key: string, _op: string, value: unknown) => { filters.push((row) => (row[key] ?? null) !== value); return query; },
        range: (from: number, to: number) => { range = [from, to]; return query; },
        update: (value: Row) => { changes = value; return query; },
        insert: async (row: Row) => { db[table].push({ id: id(900 + db[table].length), created_at: "2026-12-28T10:00:00Z", ...row }); return { error: null }; },
        maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
        then: (resolve: (value: Row) => void) => resolve({ data: run(), error: null }),
      };
      return query;
    },
    storage: {
      from: () => ({
        createSignedUploadUrl: async (path: string) => ({ data: { signedUrl: `https://upload.test/${path}` }, error: null }),
        list: async (folder: string, { search }: { search: string }) => ({
          data: files.filter((path) => path.startsWith(`${folder}/`) && path.includes(search)).map((path) => ({ name: path.slice(folder.length + 1) })),
          error: null,
        }),
      }),
    },
  };
}

function call(action: string, body: Row = {}, partnerId = A) {
  return handlePartnerEarnings({
    admin: fakeAdmin(),
    action,
    body,
    organizationId: ORG,
    partner: { id: partnerId, partner_code: partnerId === A ? "NET-A" : "NET-B", name: "Partner" },
    profile: { legal_full_name: "Partner Name", legal_address: null },
    renderStatement: async (input) => { rendered.push(input); return new Uint8Array([37, 80, 68, 70]); },
  });
}

function payment(over: Row): Row {
  return {
    organization_id: ORG, commission_rate: 40, commission_amount: 800, currency: "USD", commission_status: "approved",
    entry_type: "revenue", adjusts_commission_id: null, correction_reason: null, gross_received: 2200, deduction_taxes: 100,
    deduction_processing_fees: 50, deduction_refunds: 0, deduction_other: 50, deduction_note: "Bank fee", net_revenue: 2000,
    received_on: "2026-12-20", statement_number: "CS-2026-00001", statement_issued_at: "2026-12-21T10:00:00Z",
    partner_invoice_number: null, invoice_received_on: null, invoice_verified_on: null, payment_due_on: null, paid_on: null,
    payment_reference: null, override_reason: "INTERNAL", approved_by: "INTERNAL", ...over,
  };
}

const own = () => db.partner_commissions.find((row) => row.id === PAY_A)!;

beforeEach(() => {
  files = [];
  rendered = [];
  db = {
    partner_patient_referrals: [
      { id: id(12), organization_id: ORG, partner_id: A, referral_code: "REF-A1", patient_full_name: "Demo One", requested_treatment: "Hip", submitted_at: "2026-12-01" },
      { id: id(13), organization_id: ORG, partner_id: A, referral_code: "REF-A2", patient_full_name: "Demo Two", requested_treatment: "Knee", submitted_at: "2026-12-02" },
      { id: id(22), organization_id: ORG, partner_id: B, referral_code: "REF-B1", patient_full_name: "Other Patient", requested_treatment: "Eye", submitted_at: "2026-12-03" },
    ],
    leads: [
      { id: id(14), organization_id: ORG, partner_id: A, lead_code: "L-A", patient_full_name: "Demo One", converted_case_id: CASE_A, source_referral_id: id(12) },
      { id: id(24), organization_id: ORG, partner_id: B, lead_code: "L-B", patient_full_name: "Other Patient", converted_case_id: CASE_B, source_referral_id: id(22) },
    ],
    partner_commissions: [
      payment({ id: PAY_A, partner_id: A, case_id: CASE_A }),
      payment({ id: DRAFT_A, partner_id: A, case_id: CASE_A, commission_status: "calculated", statement_number: null }),
      payment({ id: PAY_B, partner_id: B, case_id: CASE_B, statement_number: "CS-2026-00002" }),
    ],
    commission_disputes: [],
  };
});

describe("partner earnings", () => {
  it("shows only the partner's own issued statements and patients", async () => {
    const { body } = await call("get_earnings");
    expect(body.entries.map((row: Row) => row.id)).toEqual([PAY_A]);
    expect(body.entries[0]).toMatchObject({ patient_code: "REF-A1", net_revenue: 2000, commission_amount: 800 });
    expect(body.patients_without_revenue.map((row: Row) => row.patient_code)).toEqual(["REF-A2"]);
    const text = JSON.stringify(body);
    for (const secret of ["REF-B1", "Other Patient", "CS-2026-00002", "INTERNAL", DRAFT_A, CASE_A]) expect(text).not.toContain(secret);
  });

  it("hides cancelled drafts and never shows the internal cancellation reason", async () => {
    Object.assign(own(), { commission_status: "cancelled", entry_type: "adjustment", correction_reason: "internal note" });
    db.partner_commissions[1].commission_status = "cancelled";
    const { body } = await call("get_earnings");
    expect(body.entries).toHaveLength(1);
    expect(JSON.stringify(body)).not.toContain("internal note");
    expect((await call("get_commission_statement", { commission_id: PAY_A })).status).toBe(409);
  });

  it("returns every row when there are more than one page", async () => {
    db.partner_commissions = Array.from({ length: 1005 }, (_, n) => payment({ id: id(5000 + n), partner_id: A, case_id: CASE_A }));
    expect((await call("get_earnings")).body.entries).toHaveLength(1005);
  });

  it.each(["get_commission_statement", "open_commission_dispute", "create_invoice_upload", "submit_commission_invoice"])(
    "%s refuses another partner's statement and drafts", async (action) => {
      for (const commission_id of [PAY_B, DRAFT_A, "bad", undefined]) {
        expect((await call(action, { commission_id, reason: "looks wrong", invoice_number: "1" })).status).toBe(404);
      }
      expect(db.commission_disputes).toHaveLength(0);
      expect(rendered).toHaveLength(0);
    });

  it("creates a statement without the patient's name", async () => {
    const { status, body } = await call("get_commission_statement", { commission_id: PAY_A });
    expect(status).toBe(200);
    expect(atob(body.pdf_base64)).toBe("%PDF");
    expect(rendered[0]).toMatchObject({ patientCode: "REF-A1", net: 2000, commission: 800 });
    expect(rendered[0].deductions.map((item) => item.amount)).toEqual([100, 50, 50]);
    expect(JSON.stringify(rendered[0])).not.toContain("Demo One");
  });

  it("accepts an invoice only for a file in the statement's own folder", async () => {
    const upload = await call("create_invoice_upload", { commission_id: PAY_A, file_name: "../../my invoice.pdf", mime_type: "application/pdf", file_size: 1000 });
    const path = upload.body.storage_path as string;
    expect(path).toMatch(new RegExp(`^${ORG}/partner-invoices/${PAY_A}/[0-9a-f-]{36}-my_invoice\\.pdf$`));
    const send = (storage_path: string) => call("submit_commission_invoice", { commission_id: PAY_A, invoice_number: "INV-7", storage_path });
    expect((await send(path)).status).toBe(400);
    files.push(path, `${ORG}/partner-invoices/${PAY_B}/x.pdf`);
    expect((await send(`${ORG}/partner-invoices/${PAY_B}/x.pdf`)).status).toBe(400);
    expect((await send(`${ORG}/partner-invoices/${PAY_A}/../${PAY_B}/x.pdf`)).status).toBe(400);
    expect((await send(path)).status).toBe(200);
    expect(own().partner_invoice_number).toBe("INV-7");
    own().invoice_verified_on = "2026-12-28";
    expect((await send(path)).status).toBe(409);
  });

  it("refuses unsafe or oversized invoice files", async () => {
    const make = (over: Row) => call("create_invoice_upload", { commission_id: PAY_A, file_name: "a.pdf", mime_type: "application/pdf", file_size: 10, ...over });
    expect((await make({ mime_type: "text/html" })).status).toBe(400);
    expect((await make({ file_size: 11 * 1024 * 1024 })).status).toBe(400);
    expect((await make({ file_size: "abc" })).status).toBe(400);
  });

  it("opens one dispute and blocks invoicing until it is answered", async () => {
    const dispute = () => call("open_commission_dispute", { commission_id: PAY_A, reason: "The tax is too high." });
    const invoice = () => call("create_invoice_upload", { commission_id: PAY_A, file_name: "a.pdf", mime_type: "application/pdf", file_size: 10 });
    expect((await call("open_commission_dispute", { commission_id: PAY_A, reason: " " })).status).toBe(400);
    expect((await dispute()).status).toBe(200);
    expect(db.commission_disputes[0]).toMatchObject({ partner_id: A, case_id: CASE_A, dispute_status: "open" });
    expect((await dispute()).status).toBe(409);
    expect((await invoice()).status).toBe(409);
    Object.assign(db.commission_disputes[0], { dispute_status: "resolved", resolution_notes: "Tax confirmed." });
    expect((await call("get_earnings")).body.entries[0].dispute).toMatchObject({ is_open: false, reply: "Tax confirmed." });
    expect((await invoice()).status).toBe(200);
  });

  it("blocks changes on paid statements and disputes after invoicing, and invoices for deductions", async () => {
    own().partner_invoice_number = "INV-1";
    expect((await call("open_commission_dispute", { commission_id: PAY_A, reason: "Looks wrong" })).status).toBe(409);
    own().commission_status = "paid";
    expect((await call("create_invoice_upload", { commission_id: PAY_A })).status).toBe(409);
    Object.assign(own(), { commission_status: "approved", commission_amount: -40 });
    expect((await call("create_invoice_upload", { commission_id: PAY_A })).status).toBe(409);
  });
});
