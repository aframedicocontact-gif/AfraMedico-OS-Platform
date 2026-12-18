import { describe, expect, it } from "vitest";
import { getTemplateType } from "./partnerProspectEmailTemplates";
import { NURSE_PROSPECT_SOURCE, nursesToProspectCandidates } from "./nurseDiscoveryService";
import type { PartnerProspect } from "../types/partnerProspect";

const nurse = {
  fullName: "Dr. Grace A. Bello",
  firstName: "Grace",
  lastName: "Bello",
  honorific: "Dr.",
  title: "Senior Lecturer, Medical-Surgical Nursing",
  email: "Grace.Bello@unilag.edu.ng",
  sourceUrl: "https://unilag.edu.ng/nursing/staff",
  nursingRelevant: true,
  institution: "University of Lagos",
  country: "Nigeria",
};

describe("nursesToProspectCandidates", () => {
  it("turns each nurse into a Nurse Invitation prospect with the evidence", () => {
    const plan = nursesToProspectCandidates([nurse], []);
    expect(plan.candidates).toHaveLength(1);
    const candidate = plan.candidates[0];
    expect(candidate).toMatchObject({
      full_name: "Dr. Grace A. Bello",
      first_name: "Grace",
      last_name: "Bello",
      email: "grace.bello@unilag.edu.ng",
      country: "Nigeria",
      profession: "Senior Lecturer, Medical-Surgical Nursing",
      email_campaign_group: "Nurse Invitation",
      personalized_email_type: "Nurse Invitation",
      source: NURSE_PROSPECT_SOURCE,
      outreach_status: "new",
    });
    expect(candidate.reason_for_assignment).toContain("University of Lagos");
    expect(candidate.reason_for_assignment).toContain("https://unilag.edu.ng/nursing/staff");
    expect(getTemplateType(candidate as unknown as PartnerProspect)).toBe("nurse");
  });

  it("skips emails already in Partner Acquisition and repeats in the same batch", () => {
    const plan = nursesToProspectCandidates(
      [nurse, { ...nurse, email: "grace.bello@unilag.edu.ng" }, { ...nurse, email: "ngozi.eze@unilag.edu.ng" }],
      [{ email: "NGOZI.EZE@unilag.edu.ng " }],
    );
    expect(plan.candidates.map((candidate) => candidate.email)).toEqual(["grace.bello@unilag.edu.ng"]);
    expect(plan.duplicateEmails).toEqual(["grace.bello@unilag.edu.ng", "ngozi.eze@unilag.edu.ng"]);
  });
});
