// POST /api/nurse-discovery/find-pages
// Body: { country, target: "schools" | "hospitals", limit? }
// Runs a few Tavily web searches (no OpenAI) aimed straight at nursing
// staff / faculty pages and returns the ranked page addresses. The client
// then crawls each page for nurses with /api/nurse-discovery/crawl.

import { requireStaff } from "../_lib/requireStaff.js";
import { buildStaffPageQueries, institutionFromTitle, rankStaffPages } from "./services/staffPageSearch.js";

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

export default async function handler(request, response) {
  if (request.method !== "POST") {
    return response.status(405).json({ error: "Only POST requests are supported." });
  }
  if (!(await requireStaff(request, response))) return;

  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    return response.status(503).json({ error: "The web search is not configured (TAVILY_API_KEY is missing)." });
  }

  const body = parseRequestBody(request);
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

  const pages = rankStaffPages(results, { limit }).map((page) => ({
    url: page.url,
    title: page.title,
    institution: institutionFromTitle(page.title, page.host),
    country,
  }));
  return response.status(200).json({ pages, searches: queries.length, rawResults: results.length });
}
