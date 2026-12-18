import { describe, expect, it } from "vitest";
import type { PartnerProspect } from "../types/partnerProspect";
import { getTemplateType, renderPartnerProspectEmail } from "./partnerProspectEmailTemplates";

function prospect(overrides: Partial<PartnerProspect>): PartnerProspect {
  return {
    first_name: "Ada",
    full_name: "Ada Okafor",
    country: "Nigeria",
    email_campaign_group: "Standard Invitation",
    personalized_email_type: "Standard Invitation",
    source: "Indeed",
    ...overrides,
  } as PartnerProspect;
}

describe("partner prospect email templates", () => {
  it("gives organisations from Authority Discovery the hospital invitation", () => {
    const hospital = prospect({
      first_name: "Cardiocare Multispecialty Hospital team",
      full_name: "Cardiocare Multispecialty Hospital",
      source: "Authority Discovery (web search)",
    });
    expect(getTemplateType(hospital)).toBe("organization");
    const email = renderPartnerProspectEmail(hospital);
    expect(email.subject).toBe(
      "Partnership invitation for Cardiocare Multispecialty Hospital – AfraMedico International Patient Network",
    );
    expect(email.text).toContain("Dear Cardiocare Multispecialty Hospital team,");
    expect(email.text).toContain("hospitals and clinics in Nigeria");
    expect(email.text).toContain("+1 647 643 3599");
    expect(email.text).toContain("Soheil Najafi Mehri\nFounder and CEO, AfraMedico");
    expect(email.html).toContain("utm_source=partner_invitation_email&amp;utm_medium=email&amp;utm_campaign=hospital_partner_invitation&amp;utm_content=nigeria");
    for (const body of [email.text, email.html]) {
      expect(body).not.toContain("Indeed");
      expect(body).not.toContain("Richmond Hill");
    }
  });

  it("keeps the applicant invitation for everyone else", () => {
    const applicant = prospect({});
    expect(getTemplateType(applicant)).toBe("standard");
    expect(renderPartnerProspectEmail(applicant).text).toContain("Dear Ada,");
  });
});
