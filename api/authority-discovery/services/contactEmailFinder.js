// Finds public contact emails by reading an organization's own website
// (homepage plus a few contact pages). Plain HTTP fetches only, so no
// Tavily or OpenAI credit is spent.

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,24}/gi;
const CONTACT_PATHS = ["/contact", "/contact-us", "/contactus", "/en/contact", "/about/contact"];
const CONTACT_LINK_WORDS = /contact|kontakt|contacto|contato|iletisim|iletişim|تماس|اتصل/i;
const IGNORED_EMAIL_DOMAINS = [
  "example.com",
  "example.org",
  "domain.com",
  "email.com",
  "yourdomain.com",
  "sentry.io",
  "sentry-next.wixpress.com",
  "wixpress.com",
  "wix.com",
  "godaddy.com",
  "schema.org",
  "w3.org",
];
const IGNORED_EMAIL_ENDINGS = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".css", ".js"];
const IGNORED_LOCAL_PARTS = ["noreply", "no-reply", "donotreply", "do-not-reply", "user", "name", "email", "test"];
const PREFERRED_LOCAL_PARTS = [
  "partnership",
  "partners",
  "international",
  "patients",
  "info",
  "contact",
  "hello",
  "enquiries",
  "inquiries",
  "office",
  "admin",
];

export function isPublicHttpUrl(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== "80" && parsed.port !== "443") return false;

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host.includes(".")) return false;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return false;
  }
  if (/^[\d.]+$/.test(host) || host.includes(":")) return false; // literal IPv4 / IPv6
  return true;
}

export function registrableHost(hostname) {
  const parts = hostname.toLowerCase().replace(/^www\./, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  const secondLevel = parts[parts.length - 2];
  // co.uk, com.tr, org.ng, gov.gh, edu.ng and similar
  if (secondLevel.length <= 3 || ["gov", "edu", "org", "com", "net", "ac"].includes(secondLevel)) {
    return parts.slice(-3).join(".");
  }
  return parts.slice(-2).join(".");
}

export function decodeCloudflareEmail(encoded) {
  try {
    const key = parseInt(encoded.slice(0, 2), 16);
    let email = "";
    for (let index = 2; index < encoded.length; index += 2) {
      email += String.fromCharCode(parseInt(encoded.slice(index, index + 2), 16) ^ key);
    }
    return email;
  } catch {
    return "";
  }
}

function decodeEntities(html) {
  return html
    .replace(/&#64;|&#x40;|&commat;/gi, "@")
    .replace(/&#46;|&#x2e;|&period;/gi, ".")
    .replace(/\s*\[at\]\s*|\s*\(at\)\s*/gi, "@")
    .replace(/\s*\[dot\]\s*|\s*\(dot\)\s*/gi, ".");
}

export function isUsableEmail(email) {
  const lowered = email.toLowerCase();
  const [localPart, domain] = lowered.split("@");
  if (!localPart || !domain) return false;
  if (IGNORED_EMAIL_ENDINGS.some((ending) => lowered.endsWith(ending))) return false;
  if (IGNORED_EMAIL_DOMAINS.some((ignored) => domain === ignored || domain.endsWith(`.${ignored}`))) return false;
  if (IGNORED_LOCAL_PARTS.includes(localPart)) return false;
  if (/^[0-9a-f]{16,}$/.test(localPart)) return false; // tracking ids
  return true;
}

export function extractEmails(html) {
  if (typeof html !== "string" || !html) return [];
  const found = new Set();

  for (const match of html.matchAll(/data-cfemail="([0-9a-f]+)"/gi)) {
    const decoded = decodeCloudflareEmail(match[1]);
    if (decoded) found.add(decoded.toLowerCase());
  }

  for (const match of html.matchAll(/mailto:([^"'?\s>]+)/gi)) {
    try {
      found.add(decodeURIComponent(match[1]).toLowerCase());
    } catch {
      found.add(match[1].toLowerCase());
    }
  }

  for (const match of decodeEntities(html).matchAll(EMAIL_PATTERN)) {
    found.add(match[0].toLowerCase());
  }

  return [...found]
    .map((email) => email.replace(/^[._-]+|[._-]+$/g, ""))
    .filter((email) => /^[^\s@]+@[^\s@]+\.[a-z]{2,24}$/.test(email))
    .filter(isUsableEmail);
}

export function findContactLinks(html, baseUrl) {
  if (typeof html !== "string" || !html) return [];
  let base;
  try {
    base = new URL(baseUrl);
  } catch {
    return [];
  }

  const links = new Set();
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = match[1];
    const text = match[2].replace(/<[^>]+>/g, " ");
    if (!CONTACT_LINK_WORDS.test(href) && !CONTACT_LINK_WORDS.test(text)) continue;
    try {
      const url = new URL(href, base);
      if (registrableHost(url.hostname) === registrableHost(base.hostname) && isPublicHttpUrl(url.toString())) {
        url.hash = "";
        links.add(url.toString());
      }
    } catch {
      // ignore malformed links
    }
  }
  return [...links].slice(0, 3);
}

export function rankEmails(emails, websiteHost) {
  const siteDomain = websiteHost ? registrableHost(websiteHost) : "";
  const score = (email) => {
    const [localPart, domain] = email.split("@");
    let value = 0;
    if (siteDomain && registrableHost(domain) === siteDomain) value += 100;
    const preferredIndex = PREFERRED_LOCAL_PARTS.findIndex((word) => localPart.includes(word));
    if (preferredIndex >= 0) value += 50 - preferredIndex;
    return value;
  };
  return [...new Set(emails)].sort((first, second) => score(second) - score(first));
}

export async function fetchPage(url, { fetchImpl, timeoutMs }) {
  if (!isPublicHttpUrl(url)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; AfraMedicoGrowthOS/1.0; contact discovery)",
        Accept: "text/html,application/xhtml+xml",
      },
    });
    if (!response.ok) return null;
    if (response.url && !isPublicHttpUrl(response.url)) return null;
    const contentType = response.headers?.get?.("content-type") ?? "text/html";
    if (!/html|text/i.test(contentType)) return null;
    const text = await response.text();
    return { url: response.url || url, html: text.slice(0, 600_000) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function findEmailsForWebsite(website, { fetchImpl = fetch, timeoutMs = 4000 } = {}) {
  if (!website || !isPublicHttpUrl(website)) return { emails: [], sourceUrl: null };
  const origin = new URL(website).origin;
  const host = new URL(website).hostname;

  const homepage = await fetchPage(origin, { fetchImpl, timeoutMs });
  const homepageEmails = homepage ? extractEmails(homepage.html) : [];

  const linkedContactPages = homepage ? findContactLinks(homepage.html, homepage.url) : [];
  const contactUrls = [...new Set([...linkedContactPages, ...CONTACT_PATHS.slice(0, 2).map((path) => `${origin}${path}`)])].slice(0, 3);
  const contactPages = (await Promise.all(contactUrls.map((url) => fetchPage(url, { fetchImpl, timeoutMs })))).filter(Boolean);

  const byEmail = new Map();
  for (const page of contactPages) {
    for (const email of extractEmails(page.html)) if (!byEmail.has(email)) byEmail.set(email, page.url);
  }
  for (const email of homepageEmails) if (!byEmail.has(email)) byEmail.set(email, homepage.url);

  const ranked = rankEmails([...byEmail.keys()], host);
  return {
    emails: ranked.slice(0, 5),
    sourceUrl: ranked.length ? byEmail.get(ranked[0]) : null,
    contactPage: contactPages[0]?.url ?? null,
  };
}

const NAME_STOPWORDS = new Set(["of", "the", "and", "for", "de", "la", "le", "du", "&"]);
const GENERIC_NAME_WORDS = new Set([
  "hospital", "hospitals", "clinic", "clinics", "medical", "health", "healthcare", "centre", "center",
  "university", "teaching", "specialist", "general", "international", "limited", "ltd", "group", "care",
]);

// True when the website looks like the organization's own site, not a news,
// directory or association page the search happened to cite. Uses distinctive
// name words (e.g. "cardiocare") or the initials (e.g. "uuth").
export function websiteMatchesOrganization(website, name) {
  if (!website || !name) return false;
  let host;
  try {
    host = new URL(website).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return false;
  }
  const label = host.split(".").slice(0, -1).join("").replace(/[^a-z0-9]/g, "");
  const words = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word && !NAME_STOPWORDS.has(word));
  if (!label || words.length === 0) return false;

  const distinctive = words.filter((word) => word.length >= 4 && !GENERIC_NAME_WORDS.has(word));
  if (distinctive.some((word) => label.includes(word))) return true;
  // Short first words ("Eko Hospitals" -> ekohospital.com) count when the
  // address starts with them.
  if (words[0].length === 3 && !GENERIC_NAME_WORDS.has(words[0]) && label.startsWith(words[0])) return true;

  const initials = words.map((word) => word[0]).join("");
  if (initials.length >= 3 && label.includes(initials)) return true;

  // Names made only of generic words ("General Hospital Lagos" -> "generalhospitallagos")
  const joined = words.join("");
  return joined.length >= 6 && label.includes(joined.slice(0, 12));
}

function canEnrich(result) {
  return (
    !result.email &&
    result.website &&
    isPublicHttpUrl(result.website) &&
    websiteMatchesOrganization(result.website, result.name)
  );
}

// Adds email / emailSource / otherEmails to results that have a website but
// no email yet. Works on at most `maxSites` distinct sites, in parallel.
export async function enrichResultsWithEmails(results, { fetchImpl = fetch, maxSites = 12, timeoutMs = 4000 } = {}) {
  const byOrigin = new Map();
  for (const result of results) {
    if (!canEnrich(result)) continue;
    const origin = new URL(result.website).origin;
    if (!byOrigin.has(origin) && byOrigin.size < maxSites) byOrigin.set(origin, null);
  }

  await Promise.all(
    [...byOrigin.keys()].map(async (origin) => {
      byOrigin.set(origin, await findEmailsForWebsite(origin, { fetchImpl, timeoutMs }));
    }),
  );

  let enrichedCount = 0;
  const enriched = results.map((result) => {
    if (!canEnrich(result)) return result;
    const found = byOrigin.get(new URL(result.website).origin);
    if (!found || found.emails.length === 0) return result;
    enrichedCount += 1;
    return {
      ...result,
      email: found.emails[0],
      emailSource: found.sourceUrl,
      otherEmails: found.emails.slice(1),
      contactPage: result.contactPage || found.contactPage,
    };
  });

  return { results: enriched, sitesChecked: byOrigin.size, enrichedCount };
}
