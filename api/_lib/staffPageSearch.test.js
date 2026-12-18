import { describe, expect, it } from "vitest";
import { buildStaffPageQueries, institutionFromTitle, rankStaffPages } from "./staffPageSearch.js";

describe("staff page search", () => {
  it("builds nursing staff queries for the country", () => {
    const queries = buildStaffPageQueries("Ghana");
    expect(queries.length).toBe(5);
    expect(queries.every((query) => query.includes("Ghana"))).toBe(true);
    expect(buildStaffPageQueries("Ghana", "hospitals")[0]).toMatch(/hospital/);
  });

  it("keeps institution staff pages, drops directories, files and weak matches", () => {
    const pages = rankStaffPages([
      { url: "https://unilag.edu.ng/nursing/academic-staff", title: "Academic Staff | Department of Nursing", content: "email: a.b@unilag.edu.ng" },
      { url: "https://unilag.edu.ng/nursing/academic-staff/", title: "dup", content: "" },
      { url: "https://myschoolgist.com/nursing-schools", title: "Nursing schools in Nigeria", content: "list" },
      { url: "https://uniben.edu/nursing/staff.pdf", title: "Nursing staff", content: "" },
      { url: "https://example.edu.ng/news/sports-day", title: "Sports day", content: "" },
      { url: "https://oauife.edu.ng/faculty/nursing", title: "Faculty of Nursing - OAU", content: "" },
    ]);
    expect(pages.map((page) => page.url)).toEqual([
      "https://unilag.edu.ng/nursing/academic-staff",
      "https://oauife.edu.ng/faculty/nursing",
    ]);
  });

  it("limits pages per website", () => {
    const results = [1, 2, 3].map((n) => ({ url: `https://ui.edu.ng/nursing/staff/${n}`, title: "Nursing staff", content: "" }));
    expect(rankStaffPages(results, { perHost: 2 })).toHaveLength(2);
  });

  it("guesses the institution from the page title", () => {
    expect(institutionFromTitle("Academic Staff – Department of Nursing | University of Lagos", "unilag.edu.ng")).toBe(
      "University of Lagos",
    );
    expect(institutionFromTitle("", "ui.edu.ng")).toBe("ui.edu.ng");
  });
});

describe("country filter", () => {
  it("skips other countries' websites and journals, keeps generic hosts", () => {
    const pages = rankStaffPages(
      [
        { url: "https://bsmmu.edu.bd/nursing/faculty", title: "Faculty of Nursing staff", content: "email" },
        { url: "https://ngiguwahati.ac.in/nursing/faculty", title: "Nursing faculty", content: "email" },
        { url: "https://matjournals.com/editorial-board", title: "Nursing staff board", content: "email" },
        { url: "https://tmssnursing.org/staff", title: "Nursing college staff", content: "email" },
      ],
      { country: "Bangladesh" },
    );
    expect(pages.map((page) => page.host)).toEqual(["bsmmu.edu.bd", "tmssnursing.org"]);
  });

  it("does nothing for a country it does not know", () => {
    const pages = rankStaffPages([{ url: "https://rguhs.ac.in/nursing/staff", title: "Nursing staff", content: "" }], {
      country: "Atlantis",
    });
    expect(pages).toHaveLength(1);
  });
});
