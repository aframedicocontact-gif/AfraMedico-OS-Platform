import { callSupabaseFunction } from "../lib/supabaseClient";
import type { PartnerEarnings } from "../lib/partnerEarnings";
import type { PartnerPortalDashboard } from "../types/partnerRecord";

type Result<T> = { data: T | null; error: string | null };

export async function getPartnerDashboard(): Promise<Result<PartnerPortalDashboard>> {
  const result = await callSupabaseFunction<PartnerPortalDashboard>("partner-portal", {
    action: "get_dashboard",
  });
  return { data: result.data, error: result.error };
}

export async function signPartnerAgreement(input: {
  signer_name: string;
  signer_title: string;
  accepted_agreement: boolean;
  accepted_electronic_signature: boolean;
  accepted_privacy: boolean;
}): Promise<Result<{ success: boolean; already_signed: boolean; lifecycle_stage: string }>> {
  const result = await callSupabaseFunction<{
    success: boolean;
    already_signed: boolean;
    lifecycle_stage: string;
  }>("partner-portal", { action: "sign_agreement", ...input });
  return { data: result.data, error: result.error };
}

type StrokePoint = { x: number; y: number; t: number };

export async function signPartnerAgreementV2(input: {
  signature_strokes: StrokePoint[][];
  signer_title?: string;
  accepted_agreement: boolean;
  accepted_electronic_signature: boolean;
  accepted_privacy: boolean;
}): Promise<Result<{ success: boolean; already_signed: boolean; status: string }>> {
  const result = await callSupabaseFunction<{
    success: boolean;
    already_signed: boolean;
    status: string;
  }>("partner-portal", { action: "sign_agreement_v2", ...input });
  return { data: result.data, error: result.error };
}

export async function getPartnerAgreementDownloadUrl(
  agreement_id: string,
): Promise<Result<{ success: boolean; url: string; expires_in: number }>> {
  const result = await callSupabaseFunction<{ success: boolean; url: string; expires_in: number }>(
    "partner-portal",
    { action: "get_download_url", agreement_id },
  );
  return { data: result.data, error: result.error };
}

export async function submitPartnerPatientReferral(input: {
  patient_full_name: string;
  date_of_birth?: string;
  city?: string;
  nationality?: string;
  gender?: string;
  preferred_language?: string;
  phone_country_code?: string;
  phone_local_number?: string;
  patient_email: string;
  confirm_email?: string;
  patient_phone: string;
  whatsapp_country_code?: string;
  whatsapp_local_number?: string;
  whatsapp?: string;
  patient_country: string;
  requested_treatment: string;
  medical_condition?: string;
  urgency?: string;
  preferred_destination?: string;
  medical_history?: string;
  initial_records_ready: boolean;
  patient_consent_confirmed: boolean;
}): Promise<Result<{ success: boolean; referral: { id: string; referral_code: string; referral_status: string; submitted_at: string; lead_id?: string; lead_code?: string } }>> {
  const result = await callSupabaseFunction<{
    success: boolean;
    referral: { id: string; referral_code: string; referral_status: string; submitted_at: string; lead_id?: string; lead_code?: string };
  }>("partner-portal", { action: "submit_referral", ...input });
  return { data: result.data, error: result.error };
}

export const PARTNER_DOCUMENT_CATEGORIES = [
  "Medical report",
  "Lab results",
  "Imaging report",
  "Imaging (images)",
  "Prescription / medication list",
  "Passport / ID",
  "Other",
] as const;

export const PARTNER_DOCUMENT_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,.doc,.docx";

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export function resolveDocumentMimeType(file: File) {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXTENSION[extension] ?? file.type ?? "";
}

/** Sends a file to a one-time signed URL. Returns an error message, or null when it worked. */
async function putFile(uploadUrl: string, file: File): Promise<string | null> {
  try {
    const response = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": resolveDocumentMimeType(file), "x-upsert": "false" },
      body: file,
    });
    if (response.ok) return null;
    const text = await response.text().catch(() => "");
    return `Upload failed (${response.status}). ${text.slice(0, 160)}`.trim();
  } catch (error) {
    return error instanceof Error ? error.message : "Upload failed.";
  }
}

// Upload one medical record for a referral. The file goes straight to private
// storage through a one-time signed URL; the edge function checks ownership.
export async function uploadPartnerReferralDocument(input: {
  referral_id: string;
  file: File;
  category: string;
}): Promise<Result<{ success: boolean }>> {
  const mimeType = resolveDocumentMimeType(input.file);
  const prepared = await callSupabaseFunction<{ success: boolean; upload_url: string; storage_path: string }>(
    "partner-portal",
    {
      action: "create_document_upload",
      referral_id: input.referral_id,
      file_name: input.file.name,
      mime_type: mimeType,
      file_size: input.file.size,
    },
  );
  if (prepared.error || !prepared.data) return { data: null, error: prepared.error ?? "Unable to prepare upload." };

  const uploadError = await putFile(prepared.data.upload_url, input.file);
  if (uploadError) return { data: null, error: uploadError };

  const confirmed = await callSupabaseFunction<{ success: boolean }>("partner-portal", {
    action: "confirm_document_upload",
    referral_id: input.referral_id,
    storage_path: prepared.data.storage_path,
    file_name: input.file.name,
    mime_type: mimeType,
    file_size: input.file.size,
    category: input.category,
  });
  return { data: confirmed.data, error: confirmed.error };
}

export async function getPartnerEarnings(): Promise<Result<PartnerEarnings>> {
  const result = await callSupabaseFunction<PartnerEarnings>("partner-portal", { action: "get_earnings" });
  return { data: result.data, error: result.error };
}

export async function downloadCommissionStatement(commissionId: string): Promise<{ error: string | null }> {
  const result = await callSupabaseFunction<{ file_name: string; pdf_base64: string }>("partner-portal", {
    action: "get_commission_statement",
    commission_id: commissionId,
  });
  if (result.error || !result.data) return { error: result.error ?? "Unable to prepare the statement." };
  const bytes = Uint8Array.from(atob(result.data.pdf_base64), (char) => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = result.data.file_name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return { error: null };
}

export async function openCommissionDispute(commissionId: string, reason: string): Promise<{ error: string | null }> {
  const result = await callSupabaseFunction<{ success: boolean }>("partner-portal", {
    action: "open_commission_dispute",
    commission_id: commissionId,
    reason,
  });
  return { error: result.error };
}

export async function sendCommissionInvoice(commissionId: string, invoiceNumber: string, file: File): Promise<{ error: string | null }> {
  const prepared = await callSupabaseFunction<{ upload_url: string; storage_path: string }>("partner-portal", {
    action: "create_invoice_upload",
    commission_id: commissionId,
    file_name: file.name,
    mime_type: resolveDocumentMimeType(file),
    file_size: file.size,
  });
  if (prepared.error || !prepared.data) return { error: prepared.error ?? "Unable to prepare upload." };
  const uploadError = await putFile(prepared.data.upload_url, file);
  if (uploadError) return { error: uploadError };
  const result = await callSupabaseFunction<{ success: boolean }>("partner-portal", {
    action: "submit_commission_invoice",
    commission_id: commissionId,
    invoice_number: invoiceNumber,
    storage_path: prepared.data.storage_path,
  });
  return { error: result.error };
}
