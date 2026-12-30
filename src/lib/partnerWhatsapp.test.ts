import { describe, expect, it } from "vitest";
import { buildCourseWhatsappLink, buildPartnerWhatsappLink, getPartnerWhatsappStage, toWhatsappNumber } from "./partnerWhatsapp";

const base = { partnerStatus: "prospect", lifecycleStage: "invitation_sent", authLinkStatus: "invited", agreementStatus: null };

describe("toWhatsappNumber", () => {
  it.each([
    ["+92 03001234567", "923001234567"],
    ["+92 3001234567", "923001234567"],
    ["+233 024 123 4567", "233241234567"],
    ["+254 (0)712345678", "254712345678"],
    ["+39 0612345678", "390612345678"],
    ["+2348031234567", "2348031234567"],
    ["00234 8031234567", "2348031234567"],
  ])("normalizes %s", (input, expected) => expect(toWhatsappNumber(input)).toBe(expected));

  it.each([null, "", "03001234567", "+92 12"])("rejects %s", (input) => expect(toWhatsappNumber(input)).toBeNull());
});

describe("getPartnerWhatsappStage", () => {
  it("follows the onboarding steps", () => {
    expect(getPartnerWhatsappStage({ ...base, authLinkStatus: null })).toBe("not_invited");
    expect(getPartnerWhatsappStage(base)).toBe("invited");
    expect(getPartnerWhatsappStage({ ...base, authLinkStatus: "active" })).toBe("activated_unsigned");
    expect(getPartnerWhatsappStage({ ...base, authLinkStatus: "active", agreementStatus: "pending_aframedico_signature" })).toBe("awaiting_countersignature");
    expect(getPartnerWhatsappStage({ ...base, authLinkStatus: "active", agreementStatus: "fully_executed" })).toBe("active");
    expect(getPartnerWhatsappStage({ ...base, partnerStatus: "active" })).toBe("active");
  });
});

describe("buildPartnerWhatsappLink", () => {
  it("prefills the stage text without any link in it", () => {
    const link = buildPartnerWhatsappLink("+92 03001234567", "Test Nurse", "invited")!;
    const text = new URL(link).searchParams.get("text")!;
    expect(link.startsWith("https://wa.me/923001234567?text=")).toBe(true);
    expect(text).toContain("Hello Test Nurse, this is Soheil");
    expect(text).toContain("activation email");
    expect(text).not.toMatch(/https?:/);
  });

  it("welcomes active partners instead of reminding them", () => {
    const text = new URL(buildPartnerWhatsappLink("+92 3001234567", "Test Nurse", "active")!).searchParams.get("text")!;
    expect(text).toContain("Welcome to our Partner Network");
    expect(text).toContain("register them in your partner portal");
    expect(text).not.toMatch(/activat|https?:/i);
  });
});

describe("buildCourseWhatsappLink", () => {
  it("includes the course steps and code", () => {
    const text = new URL(buildCourseWhatsappLink("+92 3001234567", "Test Nurse")!).searchParams.get("text")!;
    expect(text).toContain("Hello Test Nurse, this is Soheil Najafi Mehri");
    expect(text).toContain("AfraPartners100");
    expect(text).toContain("start your work as a partner today");
  });

  it("needs a usable phone number", () => expect(buildCourseWhatsappLink("0300", "Test Nurse")).toBeNull());
});
