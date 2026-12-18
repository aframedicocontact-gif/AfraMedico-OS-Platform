// Finds individual nurses (faculty, staff, clinical instructors) on a nursing
// school's or hospital's own website. Plain HTTP fetches only: no Tavily or
// OpenAI credit is spent. Only emails that the institution itself publishes
// next to a person's name are returned, so every result can be checked on
// its source page before anyone is contacted.

import {
  decodeCloudflareEmail,
  fetchPage,
  isPublicHttpUrl,
  isUsableEmail,
  registrableHost,
} from "../../authority-discovery/services/contactEmailFinder.js";

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,24}/gi;
const HAS_EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,24}/i;

// Links that usually lead to people listings.
const STAFF_LINK_WORDS =
  /staff|faculty|people|directory|academic|lecturer|our-team|team|members|personnel|profiles?|experts|instructors|tutors|nurses|who-we-are/i;
const NURSING_WORDS = /nurs|midwi/i;
// Support staff and other departments listed on a nursing site: kept in the
// list but not pre-selected, unless the role itself mentions nursing.
const NON_NURSING_ROLE =
  /office (assistant|secretary)|typist|computer operator|clerk|librar|accountant|cashier|store ?keeper|driver|security|guard|cleaner|peon|\bmlss\b|administrative|\bict\b|\bit officer|engineer|purchase|procurement|anatomy|biochemistry|physiology|pharmacology|microbiology|pathology|forensic|community medicine/i;
const SKIP_LINK_WORDS = /login|signin|sign-in|apply|admission|news|event|calendar|gallery|video|\.pdf$|\.docx?$|\.jpe?g$|\.png$/i;

// Mailboxes that belong to an office, not a person.
const GENERIC_LOCAL_PARTS =
  /^(info|admin|administrator|contact|contactus|office|dean|deanery|registrar|admissions?|enquir(y|ies)|inquir(y|ies)|support|help|helpdesk|webmaster|web|hod|secretary|sec|nursing|nursingschool|faculty|school|library|ict|it|hr|career|careers|jobs|news|media|press|pr|marketing|sales|billing|accounts?|finance|bursar|vc|provost|principal|president|reception|frontdesk|mail|postmaster|hello|team|staff|students?|alumni|research|editor|journal|feedback|complaints?|appointments?|records|clinic|hospital|cmd|md|ceo|general)\d*$/i;

const HONORIFICS =
  /^(?:(?:assoc(?:iate)?\.?\s+|asst\.?\s+|assistant\s+)?prof(?:essor)?\.?|dr\.?|mrs\.?|mr\.?|ms\.?|miss|rev\.?|engr\.?|pharm\.?|nurse|sister|sr\.?|matron|chief|barr\.?)\s+/i;

const NOT_NAME_WORDS = new Set(
  [
    "department", "faculty", "university", "school", "college", "nursing", "science", "sciences", "email", "e-mail",
    "phone", "tel", "telephone", "office", "contact", "contacts", "staff", "profile", "read", "more", "home", "about",
    "lecturer", "professor", "head", "dean", "director", "hospital", "centre", "center", "clinic", "academic", "unit",
    "management", "health", "medical", "medicine", "midwifery", "address", "website", "view", "click", "here", "page",
    "the", "of", "and", "for", "our", "with", "list", "members", "senior", "junior", "nurse", "nurses", "coordinator",
    "programme", "program", "admission", "admissions", "news", "events", "copyright", "rights", "reserved", "search",
    "menu", "login", "portal", "institute", "board", "council", "association", "secretary", "registrar", "library",
    "instructor", "tutor", "clinical", "assistant", "associate", "reader", "matron", "educator", "officer", "manager",
    "supervisor", "demonstrator", "principal", "fellow", "research", "lecturers", "professors", "emeritus", "visiting",
    "adjunct", "technologist", "midwife", "registered", "graduate", "postgraduate", "undergraduate", "student", "students",
    // button labels and organisation words ("Call Ojo", "Care City", "Majesty Global Foundation")
    "call", "mail", "message", "whatsapp", "send", "foundation", "global", "city", "care", "services", "service",
    "limited", "ltd", "international", "group", "team", "hub", "agency", "consult", "consulting", "ministry", "state",
  ],
);

const ROLE_WORDS =
  /lecturer|professor|reader|nurse|nursing|instructor|tutor|matron|head of|dean|director|coordinator|assistant|associate|senior|chief|principal|educator|clinical|midwi|preceptor|fellow|officer|research|teaching|\bRN\b|\bRM\b|BNSc|MSc|PhD|FWACN|demonstrator|supervisor|manager|in-charge|ward/i;

function decodeHtmlEntities(text) {
  return text
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#39;|&apos;|&rsquo;|&#8217;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&ndash;|&mdash;|&#8211;|&#8212;/gi, "-")
    .replace(/&#64;|&#x40;|&commat;/gi, "@")
    .replace(/&#46;|&#x2e;|&period;/gi, ".")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

// Turns a page into short text lines, in reading order, with every email
// written out in plain text (mailto links and Cloudflare-protected emails
// included).
export function htmlToLines(html) {
  if (typeof html !== "string" || !html) return [];
  let text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]*data-cfemail="([0-9a-f]+)"[^>]*>[\s\S]*?<\/[a-z]+>/gi, (_, encoded) => ` ${decodeCloudflareEmail(encoded)} `)
    .replace(/<a\b[^>]*href=["']mailto:([^"'?]+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi, (_, address, label) => {
      let decoded = address;
      try {
        decoded = decodeURIComponent(address);
      } catch {
        // keep the raw address
      }
      const labelText = label.replace(/<[^>]+>/g, " ");
      return labelText.includes("@") ? ` ${labelText} ` : ` ${labelText} ${decoded} `;
    })
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/td|\/th|\/h[1-6]|h[1-6]|p|div|li|tr|td|th|section|article|\/section|\/article|dt|dd|\/dt|\/dd|figcaption|ul|\/ul|table|\/table)\b[^>]*>/gi, "\n")
    .replace(/<span\b[^>]*class=["'][^"']*(name|title|position|designation|role)[^"']*["'][^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  text = decodeHtmlEntities(text)
    .replace(/\s*\[at\]\s*|\s*\(at\)\s*/gi, "@")
    .replace(/\s*\[dot\]\s*|\s*\(dot\)\s*/gi, ".");
  return text
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function stripLabels(line) {
  return line
    .replace(/^(name|staff name|full name)\s*[:-]\s*/i, "")
    .replace(/\b(e-?mail|email address|mail)\s*[:-]?\s*/gi, " ")
    .replace(EMAIL_PATTERN, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// "Dr. Grace A. Bello, RN, PhD" -> { honorific: "Dr.", name: "Grace A. Bello" }
export function parsePersonName(rawLine) {
  if (!rawLine) return null;
  let line = stripLabels(rawLine).replace(/^[\s\-–•|:,.]+|[\s\-–•|:,]+$/g, "");
  if (!line || line.length > 70 || /\d/.test(line)) return null;
  line = line.split(/\s*[,(|–]\s*|\s+-\s+/)[0].trim();

  let honorific = "";
  let match = line.match(HONORIFICS);
  while (match) {
    honorific = `${honorific} ${match[0].trim()}`.trim();
    line = line.slice(match[0].length).trim();
    match = line.match(HONORIFICS);
  }

  const tokens = line.split(/\s+/).filter(Boolean);
  if (tokens.length < 2 || tokens.length > 5) return null;
  for (const token of tokens) {
    if (NOT_NAME_WORDS.has(token.toLowerCase().replace(/[.,]/g, ""))) return null;
    // Capitalized word, initial ("A."), hyphenated or apostrophe names, or ALL CAPS surnames
    if (!/^(\p{Lu}[\p{L}'’-]*\.?|\p{Lu}\.)$/u.test(token)) return null;
  }
  const realWords = tokens.filter((token) => token.replace(/\./g, "").length >= 2);
  // "Professor P. C. Obutte" has one full word, which is enough after a title.
  if (realWords.length < (honorific ? 1 : 2)) return null;

  const name = tokens
    .map((token) => (token.length > 2 && token === token.toUpperCase() ? token[0] + token.slice(1).toLowerCase() : token))
    .join(" ")
    .replace(/(\p{L}{2,})\.$/u, "$1"); // "Onwuadi." -> "Onwuadi"
  return { honorific: honorific.replace(/\s+/g, " "), name };
}

const OFFICE_WORDS = new Set([
  "dean", "vc", "dvc", "hod", "head", "office", "consult", "registrar", "director", "provost", "bursar", "admin",
  "info", "support", "faculty", "dept", "department", "college", "school", "unit", "centre", "center", "desk",
  "secretary", "sec", "nursing", "clinic", "hospital", "ict", "portal", "pg", "postgraduate", "students", "student",
]);

// "grace.bello@unilag.edu.ng" -> "Grace Bello"; office boxes give null.
export function nameFromEmail(email) {
  const localPart = email.split("@")[0].toLowerCase();
  if (GENERIC_LOCAL_PARTS.test(localPart)) return null;
  const parts = localPart.split(/[._-]+/).filter((part) => /^[a-z]{2,}$/.test(part));
  if (parts.length < 2 || parts.length > 3) return null;
  // "dean.education@", "vc.unn@", "unn.consult@" are offices, not people.
  const domainLabels = new Set(email.split("@")[1].toLowerCase().split("."));
  if (parts.some((part) => OFFICE_WORDS.has(part) || NOT_NAME_WORDS.has(part) || domainLabels.has(part) || part.length > 12)) return null;
  // Teaching-hospital acronyms such as "oauthc", "luth", "unth" are not names.
  if (parts.some((part) => part !== "ruth" && /^[a-z]{1,4}uthc?$/.test(part))) return null;
  return parts.map((part) => part[0].toUpperCase() + part.slice(1)).join(" ");
}

// True when a word of the name (3+ letters) appears in the email address.
function nameMatchesEmail(name, localPart) {
  const local = localPart.toLowerCase();
  return name
    .toLowerCase()
    .split(/[\s'’-]+/)
    .map((part) => part.replace(/[^a-z]/g, ""))
    .some((part) => part.length >= 3 && local.includes(part));
}

// "Professor P. C. Obutte (Dean)" -> "Dean"
function roleFromNameLine(line) {
  const rest = line.match(/[,(|–]\s*(.+)$/);
  if (!rest) return "";
  const text = rest[1].replace(/[()]/g, "").trim();
  return ROLE_WORDS.test(text) ? cleanRole(text) : "";
}

function isRoleLine(line) {
  return line.length <= 140 && ROLE_WORDS.test(line) && !HAS_EMAIL.test(line);
}

function cleanRole(line) {
  return stripLabels(line).replace(/^(designation|position|title|rank|role)\s*[:-]\s*/i, "").slice(0, 120);
}

// Pulls named people with their own email out of one page.
export function extractPeopleFromHtml(html, pageUrl, { pageTitle = "" } = {}) {
  const lines = htmlToLines(html);
  const pageIsNursing = NURSING_WORDS.test(pageUrl) || NURSING_WORDS.test(pageTitle) || lines.some((line) => /nurs/i.test(line));
  const people = new Map();

  lines.forEach((line, index) => {
    const emails = [...new Set((line.match(EMAIL_PATTERN) ?? []).map((email) => email.toLowerCase().replace(/^[._-]+|[._-]+$/g, "")))];
    if (emails.length === 0) return;
    // A line listing many addresses is a footer or a general list, not a person card.
    if (emails.length > 2) return;

    for (const email of emails) {
      if (!isUsableEmail(email) || people.has(email)) continue;
      const localPart = email.split("@")[0];

      // Collect possible names on this line and a few lines above it, then
      // trust the one with a title (Dr., Prof., ...) or that matches the email.
      const candidates = [];
      let role = "";
      const consider = (text, distance) => {
        const parsed = parsePersonName(text);
        if (parsed) {
          candidates.push({ ...parsed, distance, roleHint: roleFromNameLine(text) });
          return true;
        }
        return false;
      };
      consider(line, 0);
      for (let back = 1; back <= 6 && index - back >= 0; back += 1) {
        const previous = lines[index - back];
        if (HAS_EMAIL.test(previous)) break; // reached the previous person's card
        if (!consider(previous, back) && !role && isRoleLine(previous)) role = cleanRole(previous);
      }
      // Some cards put the title after the email.
      if (!role && lines[index + 1] && isRoleLine(lines[index + 1]) && !parsePersonName(lines[index + 1])) {
        role = cleanRole(lines[index + 1]);
      }

      const scored = candidates
        .map((candidate) => ({
          ...candidate,
          score: (candidate.honorific ? 2 : 0) + (nameMatchesEmail(candidate.name, localPart) ? 2 : 0),
        }))
        .sort((a, b) => b.score - a.score || a.distance - b.distance);
      let person = scored[0] && scored[0].score > 0 ? scored[0] : null;
      if (!person) {
        const guessed = nameFromEmail(email);
        if (guessed) {
          person = { honorific: "", name: guessed };
        } else if (scored[0] && scored[0].distance <= 2 && role && !GENERIC_LOCAL_PARTS.test(localPart)) {
          person = scored[0]; // plain "Name / Role / email" card
        } else {
          continue; // a heading or office mailbox, not a named person
        }
      } else if (GENERIC_LOCAL_PARTS.test(localPart) && !nameMatchesEmail(person.name, localPart)) {
        continue; // an office mailbox (info@, nursing@) printed near a name is not that person's email
      }
      if (!role && person.roleHint) role = person.roleHint;

      const nameParts = person.name.split(" ");
      // Pre-select only when the email looks personal (matches the name);
      // shared boxes like "fbms@" stay unticked for a manual check.
      const personalEmail = nameMatchesEmail(person.name, localPart);
      const otherRole = NON_NURSING_ROLE.test(role) && !NURSING_WORDS.test(role);
      const nursingRelevant = personalEmail && !otherRole && (pageIsNursing || NURSING_WORDS.test(role));
      people.set(email, {
        fullName: [person.honorific, person.name].filter(Boolean).join(" "),
        firstName: nameParts[0],
        lastName: nameParts.length > 1 ? nameParts[nameParts.length - 1] : "",
        honorific: person.honorific,
        title: role,
        email,
        sourceUrl: pageUrl,
        nursingRelevant,
      });
    }
  });

  return [...people.values()];
}

function pageTitleOf(html) {
  const match = typeof html === "string" ? html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) : null;
  return match ? decodeHtmlEntities(match[1]).replace(/\s+/g, " ").trim().slice(0, 200) : "";
}

// Same-site links worth following from a page: staff listings, nursing
// sections, and (on a listing) links to individual profile pages.
export function findPeopleLinks(html, baseUrl) {
  if (typeof html !== "string" || !html) return { listingLinks: [], profileLinks: [] };
  let base;
  try {
    base = new URL(baseUrl);
  } catch {
    return { listingLinks: [], profileLinks: [] };
  }
  const listing = new Map();
  const profiles = new Map();

  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = match[1].trim();
    if (/^(mailto|tel|javascript):/i.test(href)) continue;
    const text = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    let url;
    try {
      url = new URL(href, base);
    } catch {
      continue;
    }
    url.hash = "";
    const value = url.toString();
    if (value === base.toString() || !isPublicHttpUrl(value)) continue;
    if (registrableHost(url.hostname) !== registrableHost(base.hostname)) continue;
    if (SKIP_LINK_WORDS.test(url.pathname)) continue;

    // A link whose text is a person's name is a profile page, wherever it sits.
    if (parsePersonName(text)) {
      profiles.set(value, text);
      continue;
    }
    const nursing = NURSING_WORDS.test(url.pathname) || NURSING_WORDS.test(text);
    const staff = STAFF_LINK_WORDS.test(url.pathname) || STAFF_LINK_WORDS.test(text);
    if (staff || nursing) {
      const score = (nursing ? 2 : 0) + (staff ? 1 : 0);
      listing.set(value, Math.max(listing.get(value) ?? 0, score));
    }
  }

  return {
    listingLinks: [...listing.entries()].sort((first, second) => second[1] - first[1]).map(([url]) => url),
    profileLinks: [...profiles.keys()],
  };
}

async function fetchMany(urls, options, concurrency = 6) {
  const results = [];
  for (let start = 0; start < urls.length; start += concurrency) {
    const batch = urls.slice(start, start + concurrency);
    results.push(...(await Promise.all(batch.map((url) => fetchPage(url, options)))));
  }
  return results;
}

// Crawls from a start page (homepage, nursing faculty page or staff list):
//   level 0: the start page
//   level 1: nursing sections and staff listings linked from it
//   level 2: staff listings inside nursing sections, then profile pages
// At most `maxPages` pages are fetched in total.
export async function crawlForNurses(
  startUrl,
  { fetchImpl = fetch, timeoutMs = 6000, maxPages = 24, maxProfiles = 12, deadlineMs = 45_000 } = {},
) {
  const startedAt = Date.now();
  const options = { fetchImpl, timeoutMs };
  const visited = new Set();
  const people = new Map();
  const pagesWithPeople = [];
  const timeLeft = () => Date.now() - startedAt < deadlineMs;

  function collect(page) {
    const title = pageTitleOf(page.html);
    const found = extractPeopleFromHtml(page.html, page.url, { pageTitle: title });
    for (const person of found) if (!people.has(person.email)) people.set(person.email, person);
    if (found.length) pagesWithPeople.push(page.url);
    return found.length;
  }

  if (!isPublicHttpUrl(startUrl)) return { people: [], pagesVisited: [], pagesWithPeople: [], institution: "" };
  visited.add(startUrl);
  const start = await fetchPage(startUrl, options);
  if (!start) return { people: [], pagesVisited: [startUrl], pagesWithPeople: [], institution: "", startFailed: true };
  visited.add(start.url);
  const institution = pageTitleOf(start.html);
  collect(start);

  const startLinks = findPeopleLinks(start.html, start.url);
  let profileQueue = [...startLinks.profileLinks];
  const levelOne = startLinks.listingLinks.filter((url) => !visited.has(url)).slice(0, 8);
  levelOne.forEach((url) => visited.add(url));
  const levelOnePages = timeLeft() ? (await fetchMany(levelOne, options)).filter(Boolean) : [];

  const levelTwo = [];
  for (const page of levelOnePages) {
    visited.add(page.url);
    const count = collect(page);
    const links = findPeopleLinks(page.html, page.url);
    for (const url of links.listingLinks) if (!visited.has(url) && !levelTwo.includes(url)) levelTwo.push(url);
    // Profile links on a listing page that itself showed no emails are the
    // most promising: the emails are probably on each person's page.
    profileQueue = count === 0 ? [...links.profileLinks, ...profileQueue] : [...profileQueue, ...links.profileLinks];
  }

  const budgetTwo = Math.max(0, maxPages - visited.size - maxProfiles);
  const levelTwoUrls = levelTwo.slice(0, budgetTwo);
  levelTwoUrls.forEach((url) => visited.add(url));
  const levelTwoPages = timeLeft() ? (await fetchMany(levelTwoUrls, options)).filter(Boolean) : [];
  for (const page of levelTwoPages) {
    const count = collect(page);
    const links = findPeopleLinks(page.html, page.url);
    if (count === 0) profileQueue = [...links.profileLinks, ...profileQueue];
  }

  const profileUrls = [...new Set(profileQueue)].filter((url) => !visited.has(url)).slice(0, Math.max(0, Math.min(maxProfiles, maxPages - visited.size)));
  profileUrls.forEach((url) => visited.add(url));
  const profilePages = timeLeft() ? (await fetchMany(profileUrls, options)).filter(Boolean) : [];
  for (const page of profilePages) collect(page);

  return {
    people: [...people.values()],
    pagesVisited: [...visited],
    pagesWithPeople,
    institution,
  };
}
