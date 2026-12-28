import { describe, expect, it } from "vitest";
import { getSampleDataLevel } from "./sampleData";

describe("sample data labels", () => {
  it("marks seed-only sections as full sample data", () => {
    expect(getSampleDataLevel({ name: "finance-invoice-tracker" })).toBe("full");
    expect(getSampleDataLevel({ name: "clinical-review-workspace", reviewId: "x" })).toBe("full");
    expect(getSampleDataLevel({ name: "organizations" })).toBe("full");
  });

  it("marks mixed pages as partial", () => {
    expect(getSampleDataLevel({ name: "dashboard" })).toBe("partial");
    expect(getSampleDataLevel({ name: "referral-dashboard" })).toBe("partial");
  });

  it("leaves live sections unlabelled", () => {
    expect(getSampleDataLevel({ name: "partner-acquisition-pipeline" })).toBeNull();
    expect(getSampleDataLevel({ name: "lead-directory" })).toBeNull();
    expect(getSampleDataLevel({ name: "cases" })).toBeNull();
    expect(getSampleDataLevel({ name: "finance-commission-engine" })).toBeNull();
  });
});
