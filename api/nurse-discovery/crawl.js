// POST /api/nurse-discovery/crawl
// Body: { url, institution?, country? }
//   or  { action: "find-pages", country, target: "schools" | "hospitals", limit? }
//       runs a few Tavily searches (no OpenAI) aimed straight at nursing
//       staff / faculty pages and returns their addresses for crawling.
// (One route for both keeps the project under Vercel's function limit.)
// Crawls one nursing school / hospital website and returns the individual
// people it lists with their own published email. Free: plain page fetches,
// no Tavily or OpenAI. Nothing is saved here; staff review the list in Growth
// OS and choose who to add to Partner Acquisition.

import { requireStaff } from "../_lib/requireStaff.js";
import { isPublicHttpUrl } from "../authority-discovery/services/contactEmailFinder.js";
import { buildStaffPageQueries, institutionFromTitle, rankStaffPages } from "../_lib/staffPageSearch.js";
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

async function tavilySearch(query, apiKey) {
  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      search_depth: "basic",
      max_results: 10,
      include_answer: false,
      include_raw_content: false,
    }),
  });
  if (!response.ok) throw new Error(`TAVILY_SEARCH_FAILED:${response.status}`);
  const payload = await response.json();
  return Array.isArray(payload.results) ? payload.results : [];
}

async function handleFindPages(body, response) {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    return response.status(503).json({ error: "The web search is not configured (TAVILY_API_KEY is missing)." });
  }

  const country = typeof body.country === "string" ? body.country.trim().slice(0, 80) : "";
  if (!country) return response.status(400).json({ error: "Choose a country." });
  const target = body.target === "hospitals" ? "hospitals" : "schools";
  const limit = Math.max(5, Math.min(Number(body.limit) || 20, 50));

  const queries = buildStaffPageQueries(country, target);
  const settled = await Promise.allSettled(queries.map((query) => tavilySearch(query, apiKey)));
  const results = settled.flatMap((item) => (item.status === "fulfilled" ? item.value : []));
  if (results.length === 0 && settled.every((item) => item.status === "rejected")) {
    console.error("Nurse page search failed:", settled[0].reason?.message);
    return response.status(502).json({ error: "The web search failed. Try again in a minute." });
  }

  const pages = rankStaffPages(results, { limit, country }).map((page) => ({
    url: page.url,
    title: page.title,
    institution: institutionFromTitle(page.title, page.host),
    country,
  }));
  return response.status(200).json({ pages, searches: queries.length, rawResults: results.length });
}

export default async function handler(request, response) {
  if (request.method !== "POST") {
    return response.status(405).json({ error: "Only POST requests are supported." });
  }
  if (!(await requireStaff(request, response))) return;

  const body = parseRequestBody(request);
  if (body.action === "find-pages") return handleFindPages(body, response);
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
