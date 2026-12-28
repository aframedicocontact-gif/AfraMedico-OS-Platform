import {
  fetchWithSession,
  getValidAccessToken,
  mutateSupabaseTable,
  querySupabaseTable,
  supabaseConfig,
} from "../lib/supabaseClient";
import { resolveDocumentMimeType } from "./partnerPortalService";

export const LEAD_DOCUMENTS_BUCKET = "lead-documents";

export type LeadDocument = {
  id: string;
  lead_id: string;
  storage_path: string;
  original_filename: string;
  mime_type: string | null;
  file_size_bytes: number | null;
  document_category: string | null;
  document_status: string;
  uploaded_by_partner_id: string | null;
  uploaded_by_user_id: string | null;
  created_at: string;
};

type Result<T> = { data: T | null; error: string | null };

function storageBase() {
  return `${supabaseConfig.url.replace(/\/$/, "")}/storage/v1`;
}

function encodePath(path: string) {
  return path.split("/").map(encodeURIComponent).join("/");
}

function decodeJwtClaims(token: string | null): Record<string, unknown> {
  if (!token) return {};
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(payload.padEnd(payload.length + ((4 - (payload.length % 4)) % 4), "=")));
  } catch {
    return {};
  }
}

export async function listLeadDocuments(leadId: string): Promise<Result<LeadDocument[]>> {
  const result = await querySupabaseTable<LeadDocument[]>("lead_documents", {
    select: "*",
    lead_id: `eq.${leadId}`,
    document_status: "neq.archived",
    order: "created_at.desc",
  });
  return { data: result.data, error: result.error };
}

// Short-lived (5 minute) link to open a private file. Storage RLS limits this
// to staff of the same organization.
export async function getLeadDocumentUrl(storagePath: string): Promise<Result<string>> {
  const response = await fetchWithSession(
    `${storageBase()}/object/sign/${LEAD_DOCUMENTS_BUCKET}/${encodePath(storagePath)}`,
    (accessToken) => ({
      method: "POST",
      headers: {
        apikey: supabaseConfig.anonKey,
        Authorization: `Bearer ${accessToken ?? supabaseConfig.anonKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expiresIn: 300 }),
    }),
  );
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.signedURL) {
    return { data: null, error: body?.message ?? body?.error ?? "Unable to open the file." };
  }
  return { data: `${storageBase()}${body.signedURL}`, error: null };
}

/** Lists the files directly inside one private folder, newest first. */
export async function listStorageFolder(folder: string): Promise<Result<Array<{ name: string; created_at: string | null }>>> {
  const response = await fetchWithSession(`${storageBase()}/object/list/${LEAD_DOCUMENTS_BUCKET}`, (accessToken) => ({
    method: "POST",
    headers: {
      apikey: supabaseConfig.anonKey,
      Authorization: `Bearer ${accessToken ?? supabaseConfig.anonKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ prefix: folder, limit: 100, sortBy: { column: "created_at", order: "desc" } }),
  }));
  const body = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(body)) return { data: null, error: body?.message ?? body?.error ?? "Unable to list the files." };
  return { data: body, error: null };
}

export async function uploadLeadDocumentAsStaff(input: {
  leadId: string;
  file: File;
  category: string;
}): Promise<Result<LeadDocument>> {
  const token = await getValidAccessToken();
  const claims = decodeJwtClaims(token);
  const appMetadata = (claims.app_metadata ?? {}) as Record<string, unknown>;
  const organizationId = typeof appMetadata.organization_id === "string" ? appMetadata.organization_id : "";
  const userId = typeof claims.sub === "string" ? claims.sub : null;
  if (!organizationId) return { data: null, error: "Your account is not linked to an organization." };
  if (input.file.size > 25 * 1024 * 1024) return { data: null, error: "Each file must be smaller than 25 MB." };

  const mimeType = resolveDocumentMimeType(input.file);
  const safeName = input.file.name.normalize("NFKD").replace(/[^\w.-]+/g, "_").replace(/_+/g, "_").slice(-120) || "document";
  const storagePath = `${organizationId}/${input.leadId}/${crypto.randomUUID()}-${safeName}`;

  const upload = await fetchWithSession(
    `${storageBase()}/object/${LEAD_DOCUMENTS_BUCKET}/${encodePath(storagePath)}`,
    (accessToken) => ({
      method: "POST",
      headers: {
        apikey: supabaseConfig.anonKey,
        Authorization: `Bearer ${accessToken ?? supabaseConfig.anonKey}`,
        "Content-Type": mimeType || "application/octet-stream",
        "x-upsert": "false",
      },
      body: input.file,
    }),
  );
  if (!upload.ok) {
    const body = await upload.json().catch(() => null);
    return { data: null, error: body?.message ?? body?.error ?? `Upload failed (${upload.status}).` };
  }

  const inserted = await mutateSupabaseTable<LeadDocument[]>("lead_documents", "POST", {
    organization_id: organizationId,
    lead_id: input.leadId,
    storage_bucket: LEAD_DOCUMENTS_BUCKET,
    storage_path: storagePath,
    original_filename: input.file.name,
    mime_type: mimeType || null,
    file_size_bytes: input.file.size,
    document_category: input.category,
    document_status: "received",
    uploaded_by_user_id: userId,
  });
  if (inserted.error || !inserted.data?.[0]) {
    return { data: null, error: inserted.error ?? "File uploaded but the record could not be saved." };
  }
  return { data: inserted.data[0], error: null };
}

export async function setLeadDocumentStatus(id: string, status: "verified" | "rejected" | "archived" | "received") {
  const result = await mutateSupabaseTable<LeadDocument[]>("lead_documents", "PATCH", { document_status: status }, { id: `eq.${id}` });
  return { data: result.data?.[0] ?? null, error: result.error };
}
