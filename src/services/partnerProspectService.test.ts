import { describe, expect, it } from "vitest";
import type { PartnerProspect } from "../types/partnerProspect";
import {
  canSendProspectInvitation,
  discoveryResultsToProspectCandidates,
  isDoNotContactProspect,
  normalizePartnerProspectCampaignGroup,
} from "./partnerProspectService";

function prospect(overrides: Partial<PartnerProspect>): PartnerProspect {
  return {
    email_campaign_group: "Standard Invitation",
    outreach_status: "new",
    ...overrides,
  } as PartnerProspect;
}

describe("normalizePartnerProspectCampaignGroup", () => {
  it("maps every Talent Pool / Do Not Contact spelling to the locked group", () => {
    for (const value of ["Talent Pool (Do Not Contact)", "talent pool", "Do  Not   Contact", "Talent Pool – Do Not Contact"]) {
      expect(normalizePartnerProspectCampaignGroup(value)).toBe("Talent Pool (Do Not Contact)");
    }
  });

  it("maps the invitation tiers", () => {
    expect(normalizePartnerProspectCampaignGroup("VIP")).toBe("Executive Invitation");
    expect(normalizePartnerProspectCampaignGroup("Priority")).toBe("Professional Invitation");
    expect(normalizePartnerProspectCampaignGroup("")).toBe("Standard Invitation");
    expect(normalizePartnerProspectCampaignGroup("something else")).toBe("Standard Invitation");
  });
});

describe("invitation safety rules", () => {
  it("never allows sending to Do Not Contact prospects", () => {
    const locked = prospect({ email_campaign_group: "Talent Pool (Do Not Contact)" });
    expect(isDoNotContactProspect(locked)).toBe(true);
    expect(canSendProspectInvitation(locked)).toBe(false);
  });

  it("allows a follow-up to nurses and organisations, but not to Indeed applicants", () => {
    const sent = { outreach_status: "email_sent" } as const;
    expect(canSendProspectInvitation(prospect({ ...sent, email_campaign_group: "Nurse Invitation" }))).toBe(true);
    expect(canSendProspectInvitation(prospect({ ...sent, source: "Authority Discovery (web search)" }))).toBe(true);
    expect(canSendProspectInvitation(prospect({ ...sent, source: "Indeed" }))).toBe(false);
  });

  it("allows a new, contactable prospect", () => {
    expect(canSendProspectInvitation(prospect({}))).toBe(true);
    for (const status of ["applied", "approved", "active", "declined"] as const) {
      expect(canSendProspectInvitation(prospect({ outreach_status: status }))).toBe(false);
    }
  });
});

describe("discoveryResultsToProspectCandidates", () => {
  const base = {
    country: "Nigeria",
    category: "Teaching Hospitals",
    website: "https://luth.gov.ng",
    linkedin: "",
    sourceType: "Live AI Web Search (Tavily + OpenAI)",
    sourceNote: "",
    confidence: "Needs verification",
    authorityType: "Not estimated",
    authorityScore: 0,
    referralValue: "Low",
    backlinkValue: "Low",
    partnershipPotential: "Low",
    opportunityType: "Partnership",
    suggestedNextAction: "",
    status: "New",
  } as const;

  it("maps organizations with an email, skips duplicates and missing emails", () => {
    const plan = discoveryResultsToProspectCandidates(
      [
        { ...base, id: "1", organization: "Lagos University Teaching Hospital", contactEmail: "Info@LUTH.gov.ng", emailSource: "https://luth.gov.ng/contact", partnershipType: "Referral Partner", organizationType: "Hospital" },
        { ...base, id: "2", organization: "Already There", contactEmail: "known@clinic.ng" },
        { ...base, id: "3", organization: "No Email Clinic", contactEmail: "Not found" },
        { ...base, id: "4", organization: "Same Email Twice", contactEmail: "info@luth.gov.ng" },
      ],
      [{ email: "KNOWN@clinic.ng" }],
    );

    expect(plan.candidates).toHaveLength(1);
    expect(plan.candidates[0]).toMatchObject({
      first_name: "Lagos University Teaching Hospital team",
      full_name: "Lagos University Teaching Hospital",
      email: "info@luth.gov.ng",
      country: "Nigeria",
      profession: "Hospital",
      recommended_role: "Referral Partner",
      outreach_status: "new",
      invitation_sent_at: null,
    });
    expect(plan.candidates[0].reason_for_assignment).toContain("https://luth.gov.ng/contact");
    expect(plan.duplicateNames).toEqual(["Already There", "Same Email Twice"]);
    expect(plan.missingEmailNames).toEqual(["No Email Clinic"]);
  });
});
