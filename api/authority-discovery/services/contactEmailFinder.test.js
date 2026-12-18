import { describe, expect, it } from "vitest";
import {
  enrichResultsWithEmails,
  extractEmails,
  findContactLinks,
  isPublicHttpUrl,
  rankEmails,
  websiteMatchesOrganization,
} from "./contactEmailFinder.js";

describe("isPublicHttpUrl", () => {
  it("allows public http(s) sites", () => {
    expect(isPublicHttpUrl("https://www.memorial.com.tr")).toBe(true);
    expect(isPublicHttpUrl("http://hospital.org/contact")).toBe(true);
  });

  it("blocks local, private and odd addresses", () => {
    for (const url of [
      "http://localhost",
      "http://127.0.0.1",
      "http://169.254.169.254/latest",
      "http://10.0.0.5",
      "http://[::1]",
      "http://intranet",
      "http://db.internal",
      "ftp://hospital.org",
      "file:///etc/passwd",
      "https://user:pw@hospital.org",
      "https://hospital.org:8443",
    ]) {
      expect(isPublicHttpUrl(url), url).toBe(false);
    }
  });
});

describe("extractEmails", () => {
  it("reads mailto links, plain text, entities and Cloudflare-protected emails", () => {
    const encoded = (email, key = 0x42) =>
      key.toString(16).padStart(2, "0") +
      [...email].map((char) => (char.charCodeAt(0) ^ key).toString(16).padStart(2, "0")).join("");
    const html = `
      <a href="mailto:Info@Hospital.org?subject=Hi">Mail us</a>
      <p>International office: international@hospital.org</p>
      <p>partners&#64;hospital&#46;org</p>
      <span class="__cf_email__" data-cfemail="${encoded("press@hospital.org")}">[email protected]</span>
    `;
    expect(extractEmails(html).sort()).toEqual(
      ["info@hospital.org", "international@hospital.org", "partners@hospital.org", "press@hospital.org"].sort(),
    );
  });

  it("drops junk addresses", () => {
    const html = "logo@2x.png noreply@hospital.org you@example.com abc@sentry.wixpress.com 0123456789abcdef0123@sentry.io";
    expect(extractEmails(html)).toEqual([]);
  });
});

describe("findContactLinks", () => {
  it("finds same-site contact pages only", () => {
    const html = `
      <a href="/en/contact-us">Contact</a>
      <a href="https://other.com/contact">Other contact</a>
      <a href="/about">About</a>
      <a href="/iletisim">Bize ulaşın</a>
    `;
    expect(findContactLinks(html, "https://www.hospital.com.tr/")).toEqual([
      "https://www.hospital.com.tr/en/contact-us",
      "https://www.hospital.com.tr/iletisim",
    ]);
  });
});

describe("rankEmails", () => {
  it("prefers the site's own domain and partnership mailboxes", () => {
    expect(rankEmails(["someone@gmail.com", "hr@hospital.org", "partnerships@hospital.org"], "www.hospital.org")).toEqual([
      "partnerships@hospital.org",
      "hr@hospital.org",
      "someone@gmail.com",
    ]);
  });
});

describe("enrichResultsWithEmails", () => {
  function fakeFetch(pages) {
    const calls = [];
    const impl = async (url) => {
      calls.push(url);
      const html = pages[url];
      return {
        ok: html !== undefined,
        url,
        headers: { get: () => "text/html; charset=utf-8" },
        text: async () => html ?? "",
      };
    };
    return { impl, calls };
  }

  it("fills email from the contact page and leaves existing emails alone", async () => {
    const { impl, calls } = fakeFetch({
      "https://hospital.org": '<a href="/contact">Contact us</a> info@hospital.org',
      "https://hospital.org/contact": '<a href="mailto:international@hospital.org">International patients</a>',
    });
    const { results, enrichedCount, sitesChecked } = await enrichResultsWithEmails(
      [
        { name: "Hospital", website: "https://hospital.org", email: null },
        { name: "Known", website: "https://known.org", email: "hello@known.org" },
        { name: "Local", website: "http://127.0.0.1", email: null },
      ],
      { fetchImpl: impl },
    );

    expect(sitesChecked).toBe(1);
    expect(enrichedCount).toBe(1);
    expect(results[0]).toMatchObject({
      email: "international@hospital.org",
      emailSource: "https://hospital.org/contact",
      otherEmails: ["info@hospital.org"],
    });
    expect(results[1].email).toBe("hello@known.org");
    expect(results[2].email).toBeNull();
    expect(calls.some((url) => url.includes("known.org") || url.includes("127.0.0.1"))).toBe(false);
  });
});

describe("websiteMatchesOrganization", () => {
  it("accepts the organization's own site", () => {
    expect(websiteMatchesOrganization("https://www.cardiocare.ng/", "Cardiocare")).toBe(true);
    expect(websiteMatchesOrganization("https://uuth.gov.ng", "University of Uyo Teaching Hospital")).toBe(true);
    expect(websiteMatchesOrganization("https://www.reddingtonhospital.com", "Reddington Hospital")).toBe(true);
    expect(websiteMatchesOrganization("https://www.memorial.com.tr", "Memorial Şişli Hospital")).toBe(true);
  });

  it("rejects a third-party site the search cited", () => {
    expect(websiteMatchesOrganization("https://world-heart-federation.org", "University of Uyo Teaching Hospital")).toBe(false);
    expect(websiteMatchesOrganization("https://www.vanguardngr.com", "Lagos Heart Clinic")).toBe(false);
  });

  it("does not look up emails on a mismatched site", async () => {
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(url);
      return { ok: true, url, headers: { get: () => "text/html" }, text: async () => "info@world-heart-federation.org" };
    };
    const { results } = await enrichResultsWithEmails(
      [{ name: "University of Uyo Teaching Hospital", website: "https://world-heart-federation.org", email: null }],
      { fetchImpl },
    );
    expect(results[0].email).toBeNull();
    expect(calls).toEqual([]);
  });
});

describe("websiteMatchesOrganization with directory sites", () => {
  it("rejects directory and ranking sites seen in real searches", () => {
    expect(websiteMatchesOrganization("https://www.bestcardiachospitals.com", "Abuja Clinics")).toBe(false);
    expect(websiteMatchesOrganization("https://infoguidenigeria.com", "Eko Hospitals")).toBe(false);
    expect(websiteMatchesOrganization("https://knownigeria.ng", "St. Nicholas Hospital")).toBe(false);
  });

  it("still accepts own sites", () => {
    expect(websiteMatchesOrganization("https://thecardiacclinic.ng/", "The Cardiac Clinic")).toBe(true);
    expect(websiteMatchesOrganization("https://www.royalheart.com.ng/", "Royal Heart Specialist Hospital")).toBe(true);
  });
});

describe("websiteMatchesOrganization with short names", () => {
  it("accepts a 3-letter first word at the start of the address", () => {
    expect(websiteMatchesOrganization("https://www.ekohospital.com/", "Eko Hospitals")).toBe(true);
    expect(websiteMatchesOrganization("https://infoguidenigeria.com", "Eko Hospitals")).toBe(false);
  });
});
