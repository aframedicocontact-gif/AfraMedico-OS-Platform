import { describe, expect, it } from "vitest";
import { buildSearchQueries, mergeSearchResults } from "./searchQueries.js";

describe("buildSearchQueries", () => {
  it("builds general angles for any country and category", () => {
    const queries = buildSearchQueries({
      query: "Cardiac Private Hospitals & Clinics Kenya",
      treatmentKeyword: "Cardiac",
      country: "Kenya",
      category: "Private Hospitals & Clinics",
    });
    expect(queries).toEqual([
      "Cardiac Private Hospitals & Clinics Kenya",
      "Cardiac private hospital specialist clinic diagnostic centre in Kenya",
      "private hospital specialist clinic diagnostic centre Kenya Cardiac official website contact email",
    ]);
  });

  it("drops duplicates and respects the limit", () => {
    const queries = buildSearchQueries({ query: "NGOs Ghana", treatmentKeyword: "", country: "Ghana", category: "NGOs" }, 2);
    expect(queries).toHaveLength(2);
    expect(new Set(queries).size).toBe(2);
  });
});

describe("mergeSearchResults", () => {
  it("keeps one entry per URL", () => {
    const merged = mergeSearchResults([
      [{ url: "https://a.com/" }, { url: "https://b.com" }],
      [{ url: "https://A.com" }, { url: "https://c.com" }],
    ]);
    expect(merged.map((item) => item.url)).toEqual(["https://a.com/", "https://b.com", "https://c.com"]);
  });
});
