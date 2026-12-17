import { describe, expect, it } from "vitest";
import type { PartnerProspect } from "../types/partnerProspect";
import {
  canSendProspectInvitation,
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

  it("does not resend to prospects already emailed", () => {
    expect(canSendProspectInvitation(prospect({ outreach_status: "email_sent" }))).toBe(false);
  });

  it("allows a new, contactable prospect", () => {
    expect(canSendProspectInvitation(prospect({}))).toBe(true);
  });
});
