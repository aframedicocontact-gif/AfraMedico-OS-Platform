// Builds a few search angles for one discovery request. Works the same for
// every country and category: the user's own text, the category written as
// plain search words, and a contact-focused angle that tends to surface the
// organisations' own websites rather than news or directory pages.

const CATEGORY_SEARCH_TERMS = {
  "Teaching Hospitals": "teaching hospital university hospital",
  "Private Hospitals & Clinics": "private hospital specialist clinic diagnostic centre",
  "Medical Associations": "medical association professional society",
  Universities: "university medical school faculty of medicine",
  NGOs: "health NGO patient foundation charity",
  "News Media": "health news medical journalist",
  "Health Blogs": "health blog patient stories",
  "Business Directories": "healthcare directory medical tourism directory",
};

function clean(value) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

export function categorySearchTerms(category) {
  return CATEGORY_SEARCH_TERMS[category] || clean(category);
}

export function buildSearchQueries({ query, treatmentKeyword, country, category }, maxQueries = 3) {
  const keyword = clean(treatmentKeyword);
  const place = clean(country);
  const terms = categorySearchTerms(category);

  const base = clean(query);
  const candidates = [
    keyword && !base.toLowerCase().includes(keyword.toLowerCase()) ? `${base} ${keyword}` : base,
    clean(`${keyword} ${terms} in ${place}`),
    clean(`${terms} ${place} ${keyword} official website contact email`),
  ];

  const seen = new Set();
  return candidates
    .filter((item) => item && !seen.has(item.toLowerCase()) && seen.add(item.toLowerCase()))
    .map((item) => item.slice(0, 380))
    .slice(0, maxQueries);
}

// Merges results from several searches, one entry per URL, keeping order.
export function mergeSearchResults(resultLists) {
  const seen = new Set();
  const merged = [];
  for (const list of resultLists) {
    for (const item of list || []) {
      const key = String(item?.url || "").replace(/\/+$/, "").toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}
