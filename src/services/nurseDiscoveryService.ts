import { getValidAccessToken } from "../lib/supabaseClient";
import type {
  PartnerProspect,
  PartnerProspectImportCandidate,
  PartnerProspectImportSummary,
} from "../types/partnerProspect";
import { importPartnerProspects, listPartnerProspects } from "./partnerProspectService";

export type DiscoveredNurse = {
  fullName: string;
  firstName: string;
  lastName: string;
  honorific: string;
  title: string;
  email: string;
  sourceUrl: string;
  nursingRelevant: boolean;
};

export type NurseCrawlResult = {
  people: DiscoveredNurse[];
  pagesVisited: string[];
  pagesWithPeople: string[];
  institution: string;
  country: string;
  warning?: string;
};

export type NurseWithInstitution = DiscoveredNurse & { institution: string; country: string };

type ServiceResult<T> = { data: T | null; error: string | null };

export const NURSE_PROSPECT_SOURCE = "Nurse Discovery (staff page)";

export type NursingStaffPage = { url: string; title: string; institution: string; country: string };

// Web search aimed straight at nursing staff / faculty pages (Tavily only).
export async function findNursingStaffPages(input: {
  country: string;
  target: "schools" | "hospitals";
  limit: number;
}): Promise<ServiceResult<NursingStaffPage[]>> {
  const token = await getValidAccessToken();
  try {
    const response = await fetch("/api/nurse-discovery/crawl", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ action: "find-pages", ...input }),
    });
    const payload = (await response.json().catch(() => ({}))) as { pages?: NursingStaffPage[]; error?: string };
    if (!response.ok) return { data: null, error: payload.error || "The web search failed." };
    return { data: payload.pages ?? [], error: null };
  } catch {
    return { data: null, error: "Could not reach the web search. Check your connection and try again." };
  }
}

export async function crawlNursingWebsite(input: {
  url: string;
  institution?: string;
  country?: string;
}): Promise<ServiceResult<NurseCrawlResult>> {
  const token = await getValidAccessToken();
  try {
    const response = await fetch("/api/nurse-discovery/crawl", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(input),
    });
    const payload = (await response.json().catch(() => ({}))) as Partial<NurseCrawlResult> & { error?: string };
    if (!response.ok) return { data: null, error: payload.error || "The crawl failed." };
    return {
      data: {
        people: payload.people ?? [],
        pagesVisited: payload.pagesVisited ?? [],
        pagesWithPeople: payload.pagesWithPeople ?? [],
        institution: payload.institution ?? "",
        country: payload.country ?? "",
        warning: payload.warning,
      },
      error: null,
    };
  } catch {
    return { data: null, error: "Could not reach the crawler. Check your connection and try again." };
  }
}

const validEmailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type NurseProspectPlan = {
  candidates: PartnerProspectImportCandidate[];
  duplicateEmails: string[];
};

// Each nurse becomes one prospect in the "Nurse Invitation" group, so the
// nurse invitation (greeting "Dear {{full_name}}") is used when sending.
// They start as "new" and are never emailed automatically.
export function nursesToProspectCandidates(
  nurses: NurseWithInstitution[],
  existingProspects: Pick<PartnerProspect, "email">[],
): NurseProspectPlan {
  const seen = new Set(existingProspects.map((prospect) => prospect.email.trim().toLowerCase()));
  const candidates: PartnerProspectImportCandidate[] = [];
  const duplicateEmails: string[] = [];

  for (const nurse of nurses) {
    const email = nurse.email.trim().toLowerCase();
    if (!validEmailPattern.test(email)) continue;
    if (seen.has(email)) {
      duplicateEmails.push(email);
      continue;
    }
    seen.add(email);

    const reason = [
      nurse.title ? `Listed as "${nurse.title}"` : "Listed",
      nurse.institution ? `at ${nurse.institution}.` : "on the institution's website.",
      `Email published on ${nurse.sourceUrl}.`,
    ].join(" ");

    candidates.push({
      first_name: nurse.firstName || null,
      last_name: nurse.lastName || null,
      full_name: nurse.fullName,
      email,
      phone: null,
      country: nurse.country || null,
      city: null,
      profession: (nurse.title || "Nurse").slice(0, 200),
      recommended_role: "Nurse Partner (referral node)",
      overall_suitability_score: null,
      email_campaign_group: "Nurse Invitation",
      contact_priority: "Review before sending",
      personalized_email_type: "Nurse Invitation",
      reason_for_assignment: reason.slice(0, 1000),
      source: NURSE_PROSPECT_SOURCE,
      outreach_status: "new",
      invitation_sent_at: null,
      last_email_status: null,
    });
  }

  return { candidates, duplicateEmails };
}

export async function addNursesToProspects(
  nurses: NurseWithInstitution[],
): Promise<ServiceResult<PartnerProspectImportSummary & NurseProspectPlan>> {
  const existing = await listPartnerProspects(5000);
  if (existing.error || !existing.data) {
    return { data: null, error: existing.error ?? "Unable to check existing prospects." };
  }
  const plan = nursesToProspectCandidates(nurses, existing.data);
  const imported = await importPartnerProspects(plan.candidates);
  if (imported.error || !imported.data) {
    return { data: null, error: imported.error ?? "Unable to add nurses." };
  }
  return { data: { ...imported.data, ...plan, duplicates: plan.duplicateEmails.length }, error: null };
}
