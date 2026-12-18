import { Loader2, Stethoscope, UserPlus } from "lucide-react";
import { useMemo, useState } from "react";
import {
  addNursesToProspects,
  crawlNursingWebsite,
  type NurseWithInstitution,
} from "../../services/nurseDiscoveryService";
import { ExternalFieldLink } from "../common/ExternalFieldLink";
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

  async function crawlTargets(targets: NurseCrawlTarget[]) {
    setIsCrawling(true);
    setMessages([]);
    const notes: Message[] = [];
    for (const [index, target] of targets.entries()) {
      setCrawlProgress(`Crawling ${index + 1} of ${targets.length}: ${target.name || target.website}`);
      const response = await crawlNursingWebsite({
        url: target.website,
        institution: target.name,
        country: target.country,
      });
      if (response.error || !response.data) {
        notes.push({ tone: "error", text: `${target.name || target.website}: ${response.error ?? "crawl failed."}` });
        continue;
      }
      const { people, pagesVisited, institution: foundInstitution, warning } = response.data;
      const name = target.name || foundInstitution || target.website;
      mergeFound(people.map((person) => ({ ...person, institution: name, country: target.country })));
      notes.push({
        tone: people.length ? "success" : "info",
        text: `${name}: ${people.length} people found on ${pagesVisited.length} pages checked.${warning ? ` ${warning}` : ""}`,
      });
    }
    setMessages(notes);
    setCrawlProgress("");
    setIsCrawling(false);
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
            {crawlProgress} (up to a minute per website)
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
