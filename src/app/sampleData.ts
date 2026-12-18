import type { AppView } from "./App";
import { isLivePartnerId } from "../lib/livePartnerFormat";

// Which views still show the bundled sample JSON (src/data) instead of Supabase records.
// "full": everything on the page is sample data. "partial": live and sample data are mixed.
// Remove a view from here when its section is wired to real tables.
export type SampleDataLevel = "full" | "partial" | null;

const fullSampleViews = new Set<AppView["name"]>([
  // Authority CRM (organizations.json + browser-only imports)
  "organizations",
  "enterprise-task-board",
  "opportunity-dashboard",
  "revenue-pipeline",
  "backlink-campaigns",
  "organization-details",
  "outreach-workspace",
  "opportunity-intelligence",
  "add-organization",
  "csv-import",
  // Clinical Decision Center
  "clinical-decision-dashboard",
  "clinical-review-queue",
  "clinical-review-workspace",
  "clinical-document-review",
  "preliminary-medical-opinion",
  "hospital-case-package",
  "hospital-mso-tracker",
  // Medical Review
  "medical-review-dashboard",
  "medical-review-queue",
  "medical-review-workspace",
  // Referral Protection
  "protection-dashboard",
  "hospital-referrals",
  "referral-details",
  "duplicate-review",
  "commission-ownership",
  "protection-audit-trail",
  "case-profile",
  // Operations Center
  "operations-dashboard",
  "operations-workboard",
  "operations-ownership",
  "operations-role-matrix",
  "operations-work-items",
  "operations-handoffs",
  "operations-department-dashboard",
  // Healthcare Provider Network
  "hpn-dashboard",
  "hpn-directory",
  "hpn-provider-profile",
  "hpn-case-intelligence",
  "hpn-regional-contacts",
  "hpn-performance",
  "hpn-relationship-management",
  "hpn-add-provider",
  // Finance & Commission
  "finance-dashboard",
  "finance-case-queue",
  "finance-case-workspace",
  "finance-invoice-tracker",
  "finance-commission-engine",
  "finance-partner-settlement",
  "finance-revenue-protection",
  "finance-audit-trail",
]);

const partialSampleViews = new Set<AppView["name"]>([
  "dashboard",
  "authority-discovery",
  "referral-dashboard",
  "partner-directory",
  "referral-pipeline",
  "add-referral-partner",
]);

export function getSampleDataLevel(view: AppView): SampleDataLevel {
  if (view.name === "referral-partner-profile") {
    return isLivePartnerId(view.partnerId) ? null : "full";
  }
  if (fullSampleViews.has(view.name)) return "full";
  if (partialSampleViews.has(view.name)) return "partial";
  return null;
}
