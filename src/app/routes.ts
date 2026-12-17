import type { AppView } from "./App";

// One URL per staff view, so pages can be linked, bookmarked and survive a refresh.
// Order matters when matching: literal paths must come before ":id" paths that share a prefix.
type RouteEntry = { path: string; name: AppView["name"]; param?: string };

const routes: RouteEntry[] = [
  { path: "/", name: "dashboard" },

  { path: "/organizations", name: "platform-organizations" },
  { path: "/patients", name: "patients" },
  { path: "/cases", name: "cases" },
  { path: "/cases/:id", name: "case-detail", param: "caseId" },
  { path: "/case-profiles/:id", name: "case-profile", param: "caseId" },

  { path: "/authority", name: "organizations" },
  { path: "/authority/tasks", name: "enterprise-task-board" },
  { path: "/authority/opportunities", name: "opportunity-dashboard" },
  { path: "/authority/revenue", name: "revenue-pipeline" },
  { path: "/authority/discovery", name: "authority-discovery" },
  { path: "/authority/new", name: "add-organization" },
  { path: "/authority/import", name: "csv-import" },
  { path: "/authority/:id", name: "organization-details", param: "organizationId" },
  { path: "/authority/:id/outreach", name: "outreach-workspace", param: "organizationId" },
  { path: "/authority/:id/intelligence", name: "opportunity-intelligence", param: "organizationId" },
  { path: "/backlinks", name: "backlink-campaigns" },

  { path: "/referrals", name: "referral-dashboard" },
  { path: "/referrals/partners", name: "partner-directory" },
  { path: "/referrals/partners/new", name: "add-referral-partner" },
  { path: "/referrals/partners/:id", name: "referral-partner-profile", param: "partnerId" },
  { path: "/referrals/pipeline", name: "referral-pipeline" },
  { path: "/referrals/acquisition", name: "partner-acquisition-pipeline" },

  { path: "/leads", name: "lead-dashboard" },
  { path: "/leads/directory", name: "lead-directory" },
  { path: "/leads/new", name: "add-lead" },
  { path: "/leads/pipeline", name: "lead-pipeline" },
  { path: "/leads/:id", name: "lead-profile", param: "leadId" },

  { path: "/clinical", name: "clinical-decision-dashboard" },
  { path: "/clinical/queue", name: "clinical-review-queue" },
  { path: "/clinical/reviews/:id", name: "clinical-review-workspace", param: "reviewId" },
  { path: "/clinical/reviews/:id/documents", name: "clinical-document-review", param: "reviewId" },
  { path: "/clinical/reviews/:id/opinion", name: "preliminary-medical-opinion", param: "reviewId" },
  { path: "/clinical/reviews/:id/package", name: "hospital-case-package", param: "reviewId" },
  { path: "/clinical/reviews/:id/mso", name: "hospital-mso-tracker", param: "reviewId" },

  { path: "/medical-review", name: "medical-review-dashboard" },
  { path: "/medical-review/queue", name: "medical-review-queue" },
  { path: "/medical-review/:id", name: "medical-review-workspace", param: "reviewId" },

  { path: "/protection", name: "protection-dashboard" },
  { path: "/protection/hospital-referrals", name: "hospital-referrals" },
  { path: "/protection/duplicates", name: "duplicate-review" },
  { path: "/protection/commission", name: "commission-ownership" },
  { path: "/protection/audit", name: "protection-audit-trail" },
  { path: "/protection/referrals/:id", name: "referral-details", param: "caseId" },

  { path: "/operations", name: "operations-dashboard" },
  { path: "/operations/workboard", name: "operations-workboard" },
  { path: "/operations/ownership", name: "operations-ownership" },
  { path: "/operations/role-matrix", name: "operations-role-matrix" },
  { path: "/operations/work-items", name: "operations-work-items" },
  { path: "/operations/handoffs", name: "operations-handoffs" },
  { path: "/operations/departments", name: "operations-department-dashboard" },

  { path: "/providers", name: "hpn-dashboard" },
  { path: "/providers/directory", name: "hpn-directory" },
  { path: "/providers/case-intelligence", name: "hpn-case-intelligence" },
  { path: "/providers/regional-contacts", name: "hpn-regional-contacts" },
  { path: "/providers/performance", name: "hpn-performance" },
  { path: "/providers/relationships", name: "hpn-relationship-management" },
  { path: "/providers/new", name: "hpn-add-provider" },
  { path: "/providers/:id", name: "hpn-provider-profile", param: "providerId" },

  { path: "/finance", name: "finance-dashboard" },
  { path: "/finance/cases", name: "finance-case-queue" },
  { path: "/finance/cases/:id", name: "finance-case-workspace", param: "caseId" },
  { path: "/finance/invoices", name: "finance-invoice-tracker" },
  { path: "/finance/commission", name: "finance-commission-engine" },
  { path: "/finance/settlement", name: "finance-partner-settlement" },
  { path: "/finance/revenue-protection", name: "finance-revenue-protection" },
  { path: "/finance/audit", name: "finance-audit-trail" },
];

function splitPath(pathname: string) {
  return pathname.split("/").filter(Boolean);
}

/** Path for a staff view, or null for views that have their own special routes (login, partner portal). */
export function viewToPath(view: AppView): string | null {
  const entry = routes.find((route) => route.name === view.name);
  if (!entry) return null;
  if (!entry.param) return entry.path;
  const value = (view as Record<string, unknown>)[entry.param];
  if (typeof value !== "string" || !value) return null;
  return entry.path.replace(":id", encodeURIComponent(value));
}

/** Staff view for a path, or null when no route matches. */
export function pathToView(pathname: string): AppView | null {
  const segments = splitPath(pathname);
  for (const route of routes) {
    const pattern = splitPath(route.path);
    if (pattern.length !== segments.length) continue;
    let id: string | null = null;
    const matches = pattern.every((part, index) => {
      if (part === ":id") {
        try {
          id = decodeURIComponent(segments[index]);
        } catch {
          return false;
        }
        return id.length > 0;
      }
      return part === segments[index];
    });
    if (!matches) continue;
    return (route.param ? { name: route.name, [route.param]: id } : { name: route.name }) as AppView;
  }
  return null;
}
