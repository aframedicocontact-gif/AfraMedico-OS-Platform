import { describe, expect, it } from "vitest";
import {
  crawlForNurses,
  extractPeopleFromHtml,
  findPeopleLinks,
  nameFromEmail,
  parsePersonName,
} from "./staffPageCrawler.js";

describe("parsePersonName", () => {
  it("keeps the honorific and drops credentials", () => {
    expect(parsePersonName("Dr. Grace A. Bello, RN, PhD")).toEqual({ honorific: "Dr.", name: "Grace A. Bello" });
    expect(parsePersonName("Assoc. Prof. OKONKWO Chinedu")).toEqual({ honorific: "Assoc. Prof.", name: "Okonkwo Chinedu" });
  });

  it("rejects headings and office names", () => {
    expect(parsePersonName("Department of Nursing Science")).toBeNull();
    expect(parsePersonName("Contact Us")).toBeNull();
    expect(parsePersonName("Senior Lecturer")).toBeNull();
    expect(parsePersonName("Room 204")).toBeNull();
  });
});

describe("nameFromEmail", () => {
  it("reads first.last mailboxes and ignores office boxes", () => {
    expect(nameFromEmail("grace.bello@unilag.edu.ng")).toBe("Grace Bello");
    expect(nameFromEmail("info@unilag.edu.ng")).toBeNull();
    expect(nameFromEmail("nursing@unilag.edu.ng")).toBeNull();
    expect(nameFromEmail("gbello@unilag.edu.ng")).toBeNull();
    expect(nameFromEmail("dean.education@unn.edu.ng")).toBeNull();
    expect(nameFromEmail("vc.unn@unn.edu.ng")).toBeNull();
  });
});

describe("extractPeopleFromHtml", () => {
  it("finds each staff card with name, title and email", () => {
    const html = `
      <h1>Department of Nursing Science - Academic Staff</h1>
      <div class="card"><h3>Dr. Grace A. Bello</h3><p>Senior Lecturer, Medical-Surgical Nursing</p>
        <a href="mailto:grace.bello@unilag.edu.ng">Email</a></div>
      <div class="card"><h3>Mrs. Ngozi Eze</h3><p>Clinical Instructor</p>
        <p>Email: <a href="/cdn-cgi/l/email-protection" class="__cf_email__" data-cfemail="${encodeCf("neze@unilag.edu.ng")}">[email&#160;protected]</a></p></div>
      <footer>Faculty office: <a href="mailto:info@unilag.edu.ng">info@unilag.edu.ng</a></footer>`;
    const people = extractPeopleFromHtml(html, "https://unilag.edu.ng/nursing/staff");
    expect(people).toEqual([
      expect.objectContaining({
        fullName: "Dr. Grace A. Bello",
        firstName: "Grace",
        lastName: "Bello",
        title: "Senior Lecturer, Medical-Surgical Nursing",
        email: "grace.bello@unilag.edu.ng",
        nursingRelevant: true,
      }),
      expect.objectContaining({ fullName: "Mrs. Ngozi Eze", title: "Clinical Instructor", email: "neze@unilag.edu.ng" }),
    ]);
  });

  it("reads table rows", () => {
    const html = `<table><tr><th>Name</th><th>Rank</th><th>Email</th></tr>
      <tr><td>Prof. Adaeze Okafor</td><td>Professor of Nursing</td><td>adaeze.okafor@unn.edu.ng</td></tr>
      <tr><td>Mr. Tunde Bakare</td><td>Lecturer II</td><td>tbakare@gmail.com</td></tr></table>`;
    const people = extractPeopleFromHtml(html, "https://unn.edu.ng/nursing-sciences/staff");
    expect(people.map((person) => [person.fullName, person.title, person.email])).toEqual([
      ["Prof. Adaeze Okafor", "Professor of Nursing", "adaeze.okafor@unn.edu.ng"],
      ["Mr. Tunde Bakare", "Lecturer II", "tbakare@gmail.com"],
    ]);
  });

  it("takes the titled person, not a nearby page heading", () => {
    const html = `<h2>Transforming Education Through Collaboration</h2>
      <p>Professor P. C. Obutte (Dean)</p><p>pc.obutte@ui.edu.ng</p>
      <h3>Unilag Statistics</h3><p>cstat@unilag.edu.ng</p>
      <p>Professor Helen Aderemi (Pioneer Head of Department)</p><p>info@ui.edu.ng</p>`;
    const people = extractPeopleFromHtml(html, "https://ui.edu.ng/law");
    expect(people).toEqual([
      expect.objectContaining({ fullName: "Professor P. C. Obutte", title: "Dean", email: "pc.obutte@ui.edu.ng" }),
    ]);
  });

  it("skips office mailboxes that have no person", () => {
    const html = `<p>For admissions write to admissions@school.edu or info@school.edu</p>`;
    expect(extractPeopleFromHtml(html, "https://school.edu/nursing")).toEqual([]);
  });
});

describe("findPeopleLinks", () => {
  it("prefers nursing staff listings and collects profile links on the same site", () => {
    const html = `
      <a href="/news">News</a>
      <a href="/faculty-of-nursing/staff">Our Staff</a>
      <a href="/about">About</a>
      <a href="/people/grace-bello">Dr. Grace Bello</a>
      <a href="https://other.org/staff">Partner staff</a>`;
    const links = findPeopleLinks(html, "https://school.edu.ng/");
    expect(links.listingLinks[0]).toBe("https://school.edu.ng/faculty-of-nursing/staff");
    expect(links.listingLinks).not.toContain("https://other.org/staff");
    expect(links.profileLinks).toEqual(["https://school.edu.ng/people/grace-bello"]);
  });
});

describe("crawlForNurses", () => {
  it("follows the nursing staff listing and profile pages", async () => {
    const pages = {
      "https://school.edu.ng/": `<title>Example University</title><a href="/nursing">Faculty of Nursing</a>`,
      "https://school.edu.ng/nursing": `<a href="/nursing/staff">Academic Staff</a>`,
      "https://school.edu.ng/nursing/staff": `<ul><li><a href="/nursing/staff/ada-obi">Dr. Ada Obi</a></li></ul>`,
      "https://school.edu.ng/nursing/staff/ada-obi": `<h1>Dr. Ada Obi</h1><p>Reader, Community Health Nursing</p><p>ada.obi@school.edu.ng</p>`,
    };
    const fetchImpl = async (url) => {
      const body = pages[url];
      return {
        ok: Boolean(body),
        url,
        headers: { get: () => "text/html" },
        text: async () => body ?? "",
      };
    };
    const result = await crawlForNurses("https://school.edu.ng/", { fetchImpl });
    expect(result.institution).toBe("Example University");
    expect(result.people).toEqual([
      expect.objectContaining({
        fullName: "Dr. Ada Obi",
        title: "Reader, Community Health Nursing",
        email: "ada.obi@school.edu.ng",
        sourceUrl: "https://school.edu.ng/nursing/staff/ada-obi",
      }),
    ]);
  });
});

function encodeCf(email) {
  const key = 0x2a;
  return (
    key.toString(16).padStart(2, "0") +
    [...email].map((character) => (character.charCodeAt(0) ^ key).toString(16).padStart(2, "0")).join("")
  );
}

describe("junk names", () => {
  it("ignores button labels, organisations and hospital acronyms as names", () => {
    const html = `<h1>Department of Nursing Staff</h1>
      <div><h3>Call Ojo</h3><p>Senior Lecturer</p><a href="mailto:ojo.call@example.edu.ng">Email</a></div>
      <div><h3>Care City</h3><p>Registered Nurse</p><p>carecity@outlook.com</p></div>
      <div><p>oauthc.ileife@yahoo.com</p></div>
      <div><h3>Dr. Ruth Bello</h3><p>Lecturer I</p><p>ruth.bello@example.edu.ng</p></div>`;
    const names = extractPeopleFromHtml(html, "https://example.edu.ng/nursing/staff").map((person) => person.fullName);
    expect(names).not.toContain("Call Ojo");
    expect(names).not.toContain("Care City");
    expect(names).not.toContain("Oauthc Ileife");
    expect(names).toContain("Dr. Ruth Bello");
  });
});
