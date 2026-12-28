import { describe, expect, it } from "vitest";
import { getPartnerReferralStage } from "./partnerReferralStage";

describe("getPartnerReferralStage", () => {
  it.each([
    "new_lead", "contact_attempted", "contacted", "qualification", "medical_records_pending", "clinical_review",
    "hospital_matching", "quotation_received", "patient_decision", "converted", "closed",
  ])("explains the pipeline stage %s", (stage) => {
    const { label, description } = getPartnerReferralStage(stage);
    expect(label).toMatch(/^[A-Z]/);
    expect(label).not.toContain("_");
    expect(description).not.toBe("");
  });

  it("falls back to a readable label for an unknown stage", () => {
    expect(getPartnerReferralStage("some_new_stage")).toEqual({ label: "Some New Stage", description: "" });
    expect(getPartnerReferralStage(null).label).toBe("In Progress");
  });
});
