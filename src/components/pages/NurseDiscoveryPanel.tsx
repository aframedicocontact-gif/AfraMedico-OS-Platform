import { Loader2, Sparkles, Stethoscope, UserPlus } from "lucide-react";
import { useMemo, useState } from "react";
import {
  addNursesToProspects,
  crawlNursingWebsite,
  type NurseWithInstitution,
} from "../../services/nurseDiscoveryService";
import { runAuthorityDiscovery } from "../../services/authorityDiscoveryService";
import type { OrganizationCategory } from "../../types/organization";
import { ExternalFieldLink } from "../common/ExternalFieldLink";
import { Select } from "../ui/select";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScrollContainer,
} from "../ui/table";

export type NurseCrawlTarget = { name: string; website: string; country: string };

type NurseDiscoveryPanelProps = {
  // Selected Discovery results in the nursing categories, crawled one by one.
  selectedTargets: NurseCrawlTarget[];
  defaultCountry: string;
  onOpenPartnerAcquisition: () => void;
};

type Message = { tone: "success" | "error" | "info"; text: string };

const AUTO_SOURCES: { label: string; category: OrganizationCategory }[] = [
  { label: "Nursing schools & faculties", category: "Nursing Schools & Faculties" },
  { label: "Teaching hospitals", category: "Teaching Hospitals" },
];

// Websites that list many schools (directories, news) are not the school itself.
const DIRECTORY_HOSTS = /(myschool|schoolgist|nigerianfinder|wikipedia|facebook|linkedin|instagram|twitter|x\.com|youtube|google|naija|blogspot|wordpress\.com|medium\.com)/i;

function usableWebsite(value: string) {
  const website = value.trim();
  if (!website || website.toLowerCase() === "not found") return "";
  if (DIRECTORY_HOSTS.test(website)) return "";
  return website;
}

// Runs async work over a list, a few at a time.
async function runInBatches<T>(items: T[], size: number, worker: (item: T, index: number) => Promise<void>) {
  for (let start = 0; start < items.length; start += size) {
    await Promise.all(items.slice(start, start + size).map((item, offset) => worker(item, start + offset)));
  }
}

export function NurseDiscoveryPanel({ selectedTargets, defaultCountry, onOpenPartnerAcquisition }: NurseDiscoveryPanelProps) {
  const [url, setUrl] = useState("");
  const [institution, setInstitution] = useState("");
  const [country, setCountry] = useState(defaultCountry);
  const [nurses, setNurses] = useState<NurseWithInstitution[]>([]);
  const [selectedEmails, setSelectedEmails] = useState<string[]>([]);
  const [isCrawling, setIsCrawling] = useState(false);
  const [crawlProgress, setCrawlProgress] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [autoCountry, setAutoCountry] = useState(defaultCountry);
  const [autoCategory, setAutoCategory] = useState<OrganizationCategory>("Nursing Schools & Faculties");
  const [autoLimit, setAutoLimit] = useState(20);

  const selectedNurses = useMemo(
    () => nurses.filter((nurse) => selectedEmails.includes(nurse.email)),
    [nurses, selectedEmails],
  );

  function mergeFound(found: NurseWithInstitution[]) {
    setNurses((current) => {
      const known = new Set(current.map((nurse) => nurse.email));
      const fresh = found.filter((nurse) => !known.has(nurse.email));
      // Pre-select people found on nursing pages or with a nursing title.
      setSelectedEmails((selected) =>
        Array.from(new Set([...selected, ...fresh.filter((nurse) => nurse.nursingRelevant).map((nurse) => nurse.email)])),
      );
      return [...current, ...fresh];
    });
  }

  async function crawlTargets(targets: NurseCrawlTarget[], intro: Message[] = []) {
    setIsCrawling(true);
    setMessages(intro);
    const notes: Message[] = [...intro];
    let done = 0;
    let totalPeople = 0;
    setCrawlProgress(`Searching ${targets.length} websites for nurses (0 done)`);
    await runInBatches(targets, 3, async (target) => {
      const response = await crawlNursingWebsite({
        url: target.website,
        institution: target.name,
        country: target.country,
      });
      done += 1;
      if (response.error || !response.data) {
        notes.push({ tone: "error", text: `${target.name || target.website}: ${response.error ?? "crawl failed."}` });
      } else {
        const { people, pagesVisited, institution: foundInstitution, warning } = response.data;
        const name = target.name || foundInstitution || target.website;
        totalPeople += people.length;
        mergeFound(people.map((person) => ({ ...person, institution: name, country: target.country })));
        notes.push({
          tone: people.length ? "success" : "info",
          text: `${name}: ${people.length} people found on ${pagesVisited.length} pages checked.${warning ? ` ${warning}` : ""}`,
        });
      }
      setCrawlProgress(`Searching ${targets.length} websites for nurses (${done} done, ${totalPeople} people so far)`);
      setMessages([...notes]);
    });
    if (targets.length > 1) {
      notes.unshift({ tone: totalPeople ? "success" : "info", text: `Finished: ${totalPeople} people found across ${targets.length} websites.` });
    }
    setMessages(notes);
    setCrawlProgress("");
    setIsCrawling(false);
  }

  // One click: find the institutions with the live web search, then crawl
  // each institution's own website for its nurses.
  async function findAutomatically() {
    setIsCrawling(true);
    setMessages([]);
    setCrawlProgress(`Finding ${autoCategory.toLowerCase()} in ${autoCountry} with the live web search...`);
    const discovery = await runAuthorityDiscovery({
      searchText: "",
      country: autoCountry,
      category: autoCategory,
      treatmentKeyword: "",
      maximumResults: autoLimit,
      sourceType: "Live AI Web Search (Tavily + OpenAI)",
    });
    const seenHosts = new Set<string>();
    const targets: NurseCrawlTarget[] = [];
    for (const result of discovery.results) {
      const website = usableWebsite(result.website) || usableWebsite(result.sourceUrl ?? "");
      if (!website) continue;
      let host = website;
      try {
        host = new URL(website.startsWith("http") ? website : `https://${website}`).hostname.replace(/^www\./, "");
      } catch {
        continue;
      }
      if (seenHosts.has(host)) continue;
      seenHosts.add(host);
      targets.push({ name: result.organization, website, country: autoCountry });
    }
    if (targets.length === 0) {
      setMessages([
        {
          tone: "error",
          text: discovery.errorMessage || `No institution websites were found for ${autoCountry}. Try again or switch the type.`,
        },
      ]);
      setCrawlProgress("");
      setIsCrawling(false);
      return;
    }
    await crawlTargets(targets, [
      { tone: "info", text: `Found ${targets.length} institutions in ${autoCountry}. Now searching each website for its nurses.` },
    ]);
  }

  async function handleAdd() {
    setIsAdding(true);
    const response = await addNursesToProspects(selectedNurses);
    setIsAdding(false);
    if (response.error || !response.data) {
      setMessages([{ tone: "error", text: response.error ?? "Unable to add nurses." }]);
      return;
    }
    const { imported, duplicateEmails } = response.data;
    const parts = [`${imported} nurses added to Partner Acquisition in the "Nurse Invitation" group. Nothing was emailed.`];
    if (duplicateEmails.length) parts.push(`${duplicateEmails.length} were already in the list.`);
    setMessages([{ tone: "success", text: parts.join(" ") }]);
    setSelectedEmails([]);
  }

  function toggle(email: string) {
    setSelectedEmails((current) => (current.includes(email) ? current.filter((item) => item !== email) : [...current, email]));
  }

  const messageClass = {
    success: "border-emerald-200 bg-emerald-50 text-emerald-900",
    error: "border-red-200 bg-red-50 text-red-900",
    info: "border-amber-200 bg-amber-50 text-amber-900",
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Stethoscope className="h-4 w-4 text-emerald-700" />
          Nurse Discovery: find individual nurses
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Crawls a nursing school's or hospital's own website (staff, faculty and profile pages) and lists each person
          with the email the institution publishes for them. Free: no Tavily or OpenAI credit is used. Nothing is saved
          or emailed until you add the people you choose.
        </p>
        <div className="space-y-3 rounded-md border border-emerald-200 bg-emerald-50/60 p-3">
          <p className="text-sm font-medium text-emerald-950">
            Automatic: choose a country and the system finds the institutions and then their nurses.
          </p>
          <div className="grid gap-3 md:grid-cols-[1.2fr_1.5fr_0.8fr_auto] md:items-end">
            <label className="space-y-1 text-sm">
              <span className="font-medium">Country</span>
              <Input value={autoCountry} onChange={(event) => setAutoCountry(event.target.value)} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">Where to look</span>
              <Select value={autoCategory} onChange={(event) => setAutoCategory(event.target.value as OrganizationCategory)}>
                {AUTO_SOURCES.map((source) => (
                  <option key={source.category} value={source.category}>
                    {source.label}
                  </option>
                ))}
              </Select>
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">Institutions</span>
              <Select value={String(autoLimit)} onChange={(event) => setAutoLimit(Number(event.target.value))}>
                {[10, 20, 30, 50].map((count) => (
                  <option key={count} value={count}>
                    up to {count}
                  </option>
                ))}
              </Select>
            </label>
            <Button disabled={!autoCountry.trim() || isCrawling} type="button" onClick={() => void findAutomatically()}>
              {isCrawling ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              Find institutions and nurses
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Uses one live web search (Tavily + OpenAI credit, same as a normal Discovery search). Searching each website for
            nurses is free. Takes a few minutes; keep this page open.
          </p>
        </div>
        <p className="text-sm font-medium">Or search one website you already know:</p>
        <div className="grid gap-3 md:grid-cols-[2fr_1.5fr_1fr_auto] md:items-end">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Website or staff page</span>
            <Input placeholder="e.g. https://university.edu.ng/nursing/staff" value={url} onChange={(event) => setUrl(event.target.value)} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Institution (optional)</span>
            <Input placeholder="Faculty of Nursing, University of ..." value={institution} onChange={(event) => setInstitution(event.target.value)} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Country</span>
            <Input value={country} onChange={(event) => setCountry(event.target.value)} />
          </label>
          <Button
            disabled={!url.trim() || isCrawling}
            type="button"
            onClick={() => void crawlTargets([{ name: institution.trim(), website: url.trim(), country: country.trim() }])}
          >
            {isCrawling ? <Loader2 className="h-4 w-4 animate-spin" /> : <Stethoscope className="h-4 w-4" />}
            Find nurses
          </Button>
        </div>
        {selectedTargets.length ? (
          <div className="flex flex-col gap-2 rounded-md border bg-slate-50 p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <span className="text-muted-foreground">
              {selectedTargets.length} selected nursing organizations above have a website.
            </span>
            <Button disabled={isCrawling} type="button" variant="secondary" onClick={() => void crawlTargets(selectedTargets)}>
              Find nurses in selected organizations ({selectedTargets.length})
            </Button>
          </div>
        ) : null}
        {crawlProgress ? (
          <div className="flex items-center gap-2 text-sm text-emerald-900">
            <Loader2 className="h-4 w-4 animate-spin" />
            {crawlProgress}
          </div>
        ) : null}
        {messages.map((message, index) => (
          <div key={index} className={`rounded-md border p-3 text-sm ${messageClass[message.tone]}`}>
            {message.text}
            {message.tone === "success" && message.text.includes("Partner Acquisition") ? (
              <button className="ml-2 font-medium underline" type="button" onClick={onOpenPartnerAcquisition}>
                Open Partner Acquisition
              </button>
            ) : null}
          </div>
        ))}
        {nurses.length ? (
          <>
            <div className="flex flex-col gap-2 rounded-md border bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-sm text-muted-foreground">
                {selectedNurses.length} selected of {nurses.length} people found. Check each source page before sending.
              </span>
              <Button disabled={selectedNurses.length === 0 || isAdding} type="button" onClick={() => void handleAdd()}>
                {isAdding ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                Add to Partner Acquisition as Nurse Invitation ({selectedNurses.length})
              </Button>
            </div>
            <TableScrollContainer className="w-full shadow-none">
              <Table className="min-w-[1200px] table-fixed">
                <TableHeader>
                  <TableRow className="bg-emerald-50/70">
                    <TableHead className="w-[56px]">
                      <input
                        aria-label="Select all people"
                        checked={selectedNurses.length === nurses.length}
                        type="checkbox"
                        onChange={() =>
                          setSelectedEmails(selectedNurses.length === nurses.length ? [] : nurses.map((nurse) => nurse.email))
                        }
                      />
                    </TableHead>
                    <TableHead className="w-[220px]">Name</TableHead>
                    <TableHead className="w-[260px]">Title / role</TableHead>
                    <TableHead className="w-[240px]">Email</TableHead>
                    <TableHead className="w-[200px]">Institution</TableHead>
                    <TableHead className="w-[110px]">Country</TableHead>
                    <TableHead className="w-[120px]">Nursing</TableHead>
                    <TableHead className="w-[220px]">Source page</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {nurses.map((nurse) => (
                    <TableRow key={nurse.email}>
                      <TableCell>
                        <input
                          aria-label={`Select ${nurse.fullName}`}
                          checked={selectedEmails.includes(nurse.email)}
                          type="checkbox"
                          onChange={() => toggle(nurse.email)}
                        />
                      </TableCell>
                      <TableCell className="font-medium">{nurse.fullName}</TableCell>
                      <TableCell>{nurse.title || "—"}</TableCell>
                      <TableCell className="break-all">{nurse.email}</TableCell>
                      <TableCell>{nurse.institution}</TableCell>
                      <TableCell>{nurse.country || "—"}</TableCell>
                      <TableCell>
                        {nurse.nursingRelevant ? <Badge tone="success">Nursing page</Badge> : <Badge tone="warning">Check role</Badge>}
                      </TableCell>
                      <TableCell>
                        <ExternalFieldLink type="website" value={nurse.sourceUrl} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableScrollContainer>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
