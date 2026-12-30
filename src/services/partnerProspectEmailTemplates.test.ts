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
  it("gives nurses the nurse invitation, even when found by Authority Discovery", () => {
    const nurse = prospect({
      full_name: "Grace Bello",
      email_campaign_group: "Nurse Invitation",
      personalized_email_type: "Nurse Invitation",
      source: "Authority Discovery (web search)",
    });
    expect(getTemplateType(nurse)).toBe("nurse");
    const email = renderPartnerProspectEmail(nurse);
    expect(email.subject).toBe("From one nurse to another: an invitation to join AfraMedico's partner network");
    expect(email.text).toContain("Dear Grace Bello,");
    expect(email.text).toContain("Earn additional income");
    expect(email.text).toContain("reply \"unsubscribe\"");
    expect(email.text).toContain("Nurse, 30+ years in critical care and international patient case management");
    expect(email.html).toContain("utm_campaign=nurse_partner_invitation&amp;utm_content=nigeria");
    for (const body of [email.text, email.html]) {
      expect(body).not.toContain("Indeed");
      expect(body).not.toContain("Richmond Hill");
      expect(body).not.toContain("416");
    }
  });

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

  it("gives organisations in England their own first invitation", () => {
    const agency = prospect({ full_name: "Example Care", country: "England", source: "Authority Discovery (web search)" });
    expect(getTemplateType(agency)).toBe("organization_england");
    const email = renderPartnerProspectEmail(agency);
    expect(email.text).toContain("Dear Example Care team,");
    expect(email.text).toContain("professional partner in England");
    expect(email.text).not.toContain("hospitals and clinics in");
    expect(email.html + email.text).not.toContain("{{");
    const nurse = prospect({ country: "England", email_campaign_group: "Nurse Invitation", personalized_email_type: "Nurse Invitation" });
    expect(getTemplateType(nurse)).toBe("nurse");
  });

  it("sends the short follow-up text to nurses and organisations already emailed", () => {
    const nurse = renderPartnerProspectEmail(prospect({ email_campaign_group: "Nurse Invitation", outreach_status: "email_sent" }));
    expect(nurse.subject).toBe("A short follow-up, from one nurse to another");
    expect(nurse.text).toContain("as a Referral Partner in Nigeria");
    expect(nurse.html).toContain("utm_campaign=nurse_partner_followup");
    const hospital = renderPartnerProspectEmail(prospect({
      full_name: "Cardiocare Hospital",
      source: "Authority Discovery (web search)",
      outreach_status: "email_sent",
    }));
    expect(hospital.subject).toBe("Following up: a referral partnership with Cardiocare Hospital");
    expect(hospital.html).toContain("utm_campaign=hospital_partner_followup");
    for (const body of [nurse.text, nurse.html, hospital.text, hospital.html]) {
      expect(body).not.toMatch(/only reminder|one-time|Indeed|{{/);
    }
  });

  it("sends the second reminder text after one reminder", () => {
    const nurse = renderPartnerProspectEmail(prospect({ email_campaign_group: "Nurse Invitation", outreach_status: "email_sent", follow_up_count: 1 }));
    expect(nurse.subject).toBe("Second reminder: your invitation to join AfraMedico's partner network");
    expect(nurse.text).toContain("This is my second reminder about my invitation to join");
    expect(nurse.text).toContain("Receive training from us");
    expect(nurse.html).toContain("utm_campaign=nurse_partner_followup_2");
    const hospital = renderPartnerProspectEmail(prospect({
      full_name: "Cardiocare Hospital",
      source: "Authority Discovery (web search)",
      outreach_status: "email_sent",
      follow_up_count: 1,
    }));
    expect(hospital.subject).toBe("Second reminder: our invitation to Cardiocare Hospital to join the AfraMedico partner network");
    expect(hospital.html).toContain("utm_campaign=hospital_partner_followup_2");
    for (const body of [nurse.text, nurse.html, hospital.text, hospital.html]) {
      expect(body).not.toMatch(/independent|Indeed|{{/);
    }
  });

  it("keeps the applicant invitation for everyone else", () => {
    const applicant = prospect({});
    expect(getTemplateType(applicant)).toBe("standard");
    expect(renderPartnerProspectEmail(applicant).text).toContain("Dear Ada,");
  });
});
