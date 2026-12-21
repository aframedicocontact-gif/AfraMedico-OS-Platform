import { callSupabaseFunction } from "../lib/supabaseClient";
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

  try {
    const response = await fetch(prepared.data.upload_url, {
      method: "PUT",
      headers: { "Content-Type": mimeType, "x-upsert": "false" },
      body: input.file,
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      return { data: null, error: `Upload failed (${response.status}). ${text.slice(0, 160)}`.trim() };
    }
  } catch (error) {
    return { data: null, error: error instanceof Error ? error.message : "Upload failed." };
  }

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
