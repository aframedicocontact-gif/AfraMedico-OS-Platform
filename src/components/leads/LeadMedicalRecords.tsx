import { useEffect, useRef, useState } from "react";
import { PARTNER_DOCUMENT_ACCEPT, PARTNER_DOCUMENT_CATEGORIES } from "../../services/partnerPortalService";
import {
  getLeadDocumentUrl,
  listLeadDocuments,
  setLeadDocumentStatus,
  uploadLeadDocumentAsStaff,
  type LeadDocument,
} from "../../services/leadDocumentService";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";

function formatSize(bytes: number | null) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const STATUS_TONE: Record<string, "success" | "warning" | "danger" | "muted"> = {
  verified: "success",
  received: "warning",
  rejected: "danger",
};

export function LeadMedicalRecords({ leadId }: { leadId: string }) {
  const [documents, setDocuments] = useState<LeadDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<string>(PARTNER_DOCUMENT_CATEGORIES[0]);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function load() {
    setLoading(true);
    const result = await listLeadDocuments(leadId);
    setLoading(false);
    if (result.error) setError(result.error);
    else setDocuments(result.data ?? []);
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId]);

  async function open(doc: LeadDocument) {
    setError(null);
    const popup = window.open("", "_blank");
    const result = await getLeadDocumentUrl(doc.storage_path);
    if (result.error || !result.data) {
      popup?.close();
      setError(result.error ?? "Unable to open the file.");
      return;
    }
    if (popup) popup.location.href = result.data;
    else window.location.href = result.data;
  }

  async function upload() {
    setBusy(true);
    setError(null);
    for (const file of files) {
      const result = await uploadLeadDocumentAsStaff({ leadId, file, category });
      if (result.error) {
        setError(`${file.name}: ${result.error}`);
        break;
      }
    }
    setBusy(false);
    setFiles([]);
    if (inputRef.current) inputRef.current.value = "";
    await load();
  }

  async function changeStatus(doc: LeadDocument, status: "verified" | "rejected" | "archived") {
    const result = await setLeadDocumentStatus(doc.id, status);
    if (result.error) setError(result.error);
    await load();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Medical Records</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-xs text-muted-foreground">
          Files uploaded by the referring partner or by staff. Stored privately; links open for 5 minutes.
        </p>
        {loading ? <p className="text-muted-foreground">Loading...</p> : null}
        {!loading && documents.length === 0 ? (
          <p className="rounded-md border border-dashed p-3 text-muted-foreground">No medical records yet.</p>
        ) : null}
        <ul className="space-y-2">
          {documents.map((doc) => (
            <li key={doc.id} className="rounded-md border p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" className="text-left font-medium text-emerald-800 underline-offset-2 hover:underline" onClick={() => open(doc)}>
                  {doc.original_filename}
                </button>
                <Badge tone={STATUS_TONE[doc.document_status] ?? "muted"}>{doc.document_status}</Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {[doc.document_category, formatSize(doc.file_size_bytes), doc.uploaded_by_partner_id ? "From partner" : "From staff", new Date(doc.created_at).toLocaleString()]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <div className="mt-2 flex gap-2">
                {doc.document_status !== "verified" ? <Button className="h-8 px-3 text-xs" variant="secondary" onClick={() => changeStatus(doc, "verified")}>Mark reviewed</Button> : null}
                {doc.document_status !== "rejected" ? <Button className="h-8 px-3 text-xs" variant="ghost" onClick={() => changeStatus(doc, "rejected")}>Not usable</Button> : null}
                <Button className="h-8 px-3 text-xs" variant="ghost" onClick={() => changeStatus(doc, "archived")}>Hide</Button>
              </div>
            </li>
          ))}
        </ul>
        <div className="space-y-2 border-t pt-3">
          <select className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={category} onChange={(event) => setCategory(event.target.value)}>
            {PARTNER_DOCUMENT_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={PARTNER_DOCUMENT_ACCEPT}
            className="block w-full text-sm"
            onChange={(event) => setFiles(Array.from(event.target.files ?? []))}
            disabled={busy}
          />
          <Button disabled={busy || files.length === 0} onClick={upload}>{busy ? "Uploading..." : "Upload record"}</Button>
        </div>
        {error ? <p className="text-xs text-red-600">{error}</p> : null}
      </CardContent>
    </Card>
  );
}
