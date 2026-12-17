import { describe, expect, it } from "vitest";
import { pathToView, viewToPath } from "./routes";

describe("staff routes", () => {
  it("maps literal paths both ways", () => {
    expect(pathToView("/")).toEqual({ name: "dashboard" });
    expect(pathToView("/finance/invoices")).toEqual({ name: "finance-invoice-tracker" });
    expect(viewToPath({ name: "operations-handoffs" })).toBe("/operations/handoffs");
  });

  it("prefers literal paths over :id paths", () => {
    expect(pathToView("/leads/new")).toEqual({ name: "add-lead" });
    expect(pathToView("/authority/discovery")).toEqual({ name: "authority-discovery" });
    expect(pathToView("/providers/new")).toEqual({ name: "hpn-add-provider" });
  });

  it("round-trips views with ids, including characters that need encoding", () => {
    const view = { name: "organization-details", organizationId: "org 1/a" } as const;
    const path = viewToPath(view);
    expect(path).toBe("/authority/org%201%2Fa");
    expect(pathToView(path!)).toEqual(view);
    expect(pathToView("/clinical/reviews/R-9/opinion")).toEqual({ name: "preliminary-medical-opinion", reviewId: "R-9" });
  });

  it("returns null for special or unknown routes", () => {
    expect(viewToPath({ name: "login" })).toBeNull();
    expect(pathToView("/nope/at/all")).toBeNull();
  });
});
