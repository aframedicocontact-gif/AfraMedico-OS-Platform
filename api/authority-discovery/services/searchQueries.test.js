import { describe, expect, it } from "vitest";
import { buildSearchQueries, findOwnWebsites, mergeSearchResults } from "./searchQueries.js";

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

describe("findOwnWebsites", () => {
  it("finds the organisation's own site and skips directory hits", async () => {
    const queries = [];
    const search = async (query) => {
      queries.push(query);
      return [
        { url: "https://infoguidenigeria.com/eko-hospitals" },
        { url: "https://www.ekohospitals.com/contact" },
      ];
    };
    const { results, lookups, found } = await findOwnWebsites(
      [
        { name: "Eko Hospitals", website: null, email: null },
        { name: "Cardiocare", website: "https://www.cardiocare.ng/", email: "frontdesk@cardiocare.ng" },
      ],
      { country: "Nigeria", search },
    );
    expect(results[0].website).toBe("https://www.ekohospitals.com/");
    expect(results[1].website).toBe("https://www.cardiocare.ng/");
    expect(lookups).toBe(1);
    expect(found).toBe(1);
    expect(queries).toEqual(["Eko Hospitals Nigeria official website contact"]);
  });

  it("leaves the website empty when no matching site is found", async () => {
    const { results } = await findOwnWebsites([{ name: "Abuja Clinics", website: null, email: null }], {
      country: "Nigeria",
      search: async () => [{ url: "https://www.bestcardiachospitals.com/abuja" }],
    });
    expect(results[0].website).toBeNull();
  });
});
