// Builds web-search queries that land directly on nursing staff / faculty
// pages (not institution home pages) and ranks the result URLs so the
// crawler starts where the people are listed.

const NURSING = /nurs|midwi/i;
const STAFF = /staff|faculty|people|directory|academic|lecturer|profile|team|members|personnel|instructor|tutor|who-we-are|our-people/i;
const EMAIL_HINT = /@|e-?mail/i;

// Sites that write about many institutions, or social networks: not the
// institution's own staff page.
const NOT_INSTITUTION_HOSTS =
  /(^|\.)(myschool|schoolgist|nigerianfinder|wikipedia|facebook|linkedin|instagram|twitter|x|youtube|google|blogspot|medium|researchgate|academia|scribd|pinterest|tiktok|indeed|glassdoor|jobberman|naijanews|legit|punchng|vanguardngr|guardian|premiumtimesng|thecable|edugist|myschoolgist|allschoolsforms|nairaland|ngscholars|campusbiz|scholarsworld|universitiesinnigeria|nigeriaschools)\./i;

// Journals and publishers list authors from many countries, not one
// institution's staff.
const PUBLISHER_HOST = /journal|publish|press|proceedings|conference/i;

// Country names to their internet country code, so a search for one country
// skips websites that clearly belong to another (e.g. ".ac.in" for India when
// the target is Bangladesh). Generic hosts (.com, .org, .edu) are kept, and any
// email address on the page is fine: people often use personal mailboxes.
const COUNTRY_CODES = {
  afghanistan: "af", algeria: "dz", argentina: "ar", australia: "au", bangladesh: "bd", bhutan: "bt",
  botswana: "bw", brazil: "br", cameroon: "cm", canada: "ca", china: "cn", egypt: "eg", ethiopia: "et",
  ghana: "gh", india: "in", indonesia: "id", iraq: "iq", jordan: "jo", kenya: "ke", kuwait: "kw",
  lebanon: "lb", liberia: "lr", malawi: "mw", malaysia: "my", morocco: "ma", mozambique: "mz",
  myanmar: "mm", nepal: "np", nigeria: "ng", oman: "om", pakistan: "pk", philippines: "ph", qatar: "qa",
  rwanda: "rw", "saudi arabia": "sa", senegal: "sn", "sierra leone": "sl", singapore: "sg",
  "south africa": "za", "sri lanka": "lk", sudan: "sd", tanzania: "tz", thailand: "th", tunisia: "tn",
  turkey: "tr", uganda: "ug", "united arab emirates": "ae", uae: "ae", "united kingdom": "uk", uk: "uk",
  vietnam: "vn", yemen: "ye", zambia: "zm", zimbabwe: "zw",
};
const KNOWN_CODES = new Set(Object.values(COUNTRY_CODES));

export function countryCode(country) {
  return COUNTRY_CODES[String(country || "").trim().toLowerCase()] || "";
}

// True when the host ends in another country's code (".ac.in", ".edu.pk", ".in").
export function isOtherCountryHost(host, country) {
  const wanted = countryCode(country);
  if (!wanted) return false;
  const tld = String(host || "").split(".").pop();
  return KNOWN_CODES.has(tld) && tld !== wanted;
}

const FILE_EXTENSION = /\.(pdf|docx?|xlsx?|pptx?|jpe?g|png|zip)(\?|$)/i;

export function buildStaffPageQueries(country, target = "schools") {
  const place = String(country || "").trim();
  if (target === "hospitals") {
    return [
      `teaching hospital nursing services department staff ${place}`,
      `teaching hospital "director of nursing services" email ${place}`,
      `hospital nurse educator clinical instructor email ${place}`,
      `teaching hospital school of nursing tutors staff ${place}`,
      `"school of midwifery" tutors staff email ${place}`,
    ];
  }
  return [
    `"department of nursing" academic staff email ${place}`,
    `"faculty of nursing" lecturers profile email ${place}`,
    `"nursing science" department staff list university ${place}`,
    `"school of nursing" tutors staff email ${place}`,
    `nursing lecturer profile "@" university ${place}`,
  ];
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

// Turns raw search results into crawl targets: own-institution pages only,
// nursing staff pages first, at most `perHost` pages per website.
export function rankStaffPages(results, { perHost = 2, limit = 30, country = "" } = {}) {
  const seenUrls = new Set();
  const scored = [];
  for (const result of results || []) {
    const url = typeof result?.url === "string" ? result.url.trim() : "";
    if (!/^https?:\/\//i.test(url) || FILE_EXTENSION.test(url)) continue;
    const host = hostOf(url);
    if (!host || NOT_INSTITUTION_HOSTS.test(`.${host}`) || PUBLISHER_HOST.test(host)) continue;
    if (isOtherCountryHost(host, country)) continue;
    const key = url.replace(/#.*$/, "").replace(/\/$/, "").toLowerCase();
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    const title = typeof result.title === "string" ? result.title : "";
    const content = typeof result.content === "string" ? result.content : "";
    const where = `${url} ${title}`;
    const score =
      (NURSING.test(where) ? 3 : NURSING.test(content) ? 1 : 0) +
      (STAFF.test(where) ? 2 : STAFF.test(content) ? 1 : 0) +
      (EMAIL_HINT.test(content) ? 2 : 0);
    if (score < 2) continue;
    scored.push({ url, host, title: title.slice(0, 160), score });
  }
  scored.sort((a, b) => b.score - a.score);
  const perHostCount = new Map();
  const picked = [];
  for (const item of scored) {
    const count = perHostCount.get(item.host) ?? 0;
    if (count >= perHost) continue;
    perHostCount.set(item.host, count + 1);
    picked.push(item);
    if (picked.length >= limit) break;
  }
  return picked;
}

// Best guess at the institution name from a page title such as
// "Academic Staff – Department of Nursing | University of Lagos".
export function institutionFromTitle(title, host) {
  const parts = String(title || "")
    .split(/\s[|\-–—:]\s/)
    .map((part) => part.trim())
    .filter(Boolean);
  const named = parts.find((part) => /universit|college|hospital|school|institute|polytechnic/i.test(part));
  return (named || parts[parts.length - 1] || host || "").slice(0, 120);
}
