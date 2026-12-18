// POST /api/nurse-discovery/crawl
// Body: { url, institution?, country? }
// Crawls one nursing school / hospital website and returns the individual
// people it lists with their own published email. Free: plain page fetches,
// no Tavily or OpenAI. Nothing is saved here; staff review the list in Growth
// OS and choose who to add to Partner Acquisition.

import { requireStaff } from "../_lib/requireStaff.js";
import { isPublicHttpUrl } from "../authority-discovery/services/contactEmailFinder.js";
import { crawlForNurses } from "./services/staffPageCrawler.js";

function parseRequestBody(request) {
  if (!request.body) return {};
  if (typeof request.body === "string") {
    try {
      return JSON.parse(request.body);
    } catch {
      return {};
    }
  }
  return request.body;
}

function text(value, max = 200) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function normalizeUrl(value) {
  const raw = text(value, 500);
  if (!raw) return "";
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    url.hash = "";
    return url.toString();
  } catch {
    return "";
  }
}

export default async function handler(request, response) {
  if (request.method !== "POST") {
    return response.status(405).json({ error: "Only POST requests are supported." });
  }
  if (!(await requireStaff(request, response))) return;

  const body = parseRequestBody(request);
  const url = normalizeUrl(body.url);
  if (!url || !isPublicHttpUrl(url)) {
    return response.status(400).json({ error: "Enter the website or staff page address of a nursing school or hospital." });
  }

  try {
    const result = await crawlForNurses(url);
    if (result.startFailed) {
      return response.status(200).json({
        people: [],
        pagesVisited: result.pagesVisited,
        pagesWithPeople: [],
        institution: text(body.institution),
        country: text(body.country, 80),
        warning: "The website did not open (it may be down or blocking automated visits). Try its staff page address directly.",
      });
    }
    return response.status(200).json({
      people: result.people,
      pagesVisited: result.pagesVisited,
      pagesWithPeople: result.pagesWithPeople,
      institution: text(body.institution) || result.institution,
      country: text(body.country, 80),
      warning: result.people.length
        ? ""
        : "No named people with their own email were found. Try the faculty's staff or directory page address directly.",
    });
  } catch (error) {
    console.error("Nurse discovery crawl failed:", error instanceof Error ? error.message : error);
    return response.status(500).json({ error: "The crawl failed. Try again or use the staff page address directly." });
  }
}
