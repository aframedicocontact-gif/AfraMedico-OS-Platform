import { AlertTriangle, CheckCircle2, Download, Loader2, Search, ShieldCheck, UserPlus } from "lucide-react";
import { useMemo, useState } from "react";
import type { AppView } from "../../app/App";
import {
  getAuthorityDiscoveryHistory,
  runAuthorityDiscovery,
  updateAuthorityDiscoveryImportCount,
} from "../../services/authorityDiscoveryService";
import { importAuthorityDiscoveryResults } from "../../services/authorityImportService";
import { addDiscoveryResultsToProspects } from "../../services/partnerProspectService";
import { countryOptions } from "../../data/countryDataset";
import type {
  AuthorityDiscoveryHistoryItem,
  AuthorityDiscoveryParameters,
  AuthorityDiscoveryResult,
  AuthorityDiscoverySourceType,
  AuthorityDiscoveryStatus,
  AuthorityDiscoveryDiagnostics,
  AuthorityImportSummary,
} from "../../types/authorityDiscovery";
import type { Organization, OrganizationCategory } from "../../types/organization";
import { ExternalFieldLink } from "../common/ExternalFieldLink";
import { NurseDiscoveryPanel } from "./NurseDiscoveryPanel";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScrollContainer,
} from "../ui/table";

type AuthorityDiscoveryProps = {
  organizations: Organization[];
  onImport: (organizations: Organization[]) => void;
  onNavigate: (view: AppView) => void;
};

const categories: OrganizationCategory[] = [
  "Teaching Hospitals",
  "Private Hospitals & Clinics",
  "Medical Associations",
  "Universities",
  "NGOs",
  "News Media",
  "Health Blogs",
  "Business Directories",
  "Nursing Schools & Faculties",
  "Nursing Associations & Councils",
];
const dataSources: AuthorityDiscoverySourceType[] = [
  "Verified Internal Database",
  "Imported Organization Database",
  "Live AI Web Search (Tavily + OpenAI)",
];

const dataSourceDescriptions: Record<AuthorityDiscoverySourceType, string> = {
  "Verified Internal Database": "Organizations already stored inside Business Growth OS. Used for searching existing verified records only.",
  "Imported Organization Database": "Organizations previously imported from CSV files.",
  "Live AI Web Search (Tavily + OpenAI)":
    "Search the live web using Tavily, then analyze and structure the results using OpenAI before importing into Authority CRM.",
};

type DiscoveryProgressStatus = "Pending" | "In progress" | "Done" | "Failed" | "Fallback";
type DiscoveryProgressStep = {
  label: string;
  status: DiscoveryProgressStatus;
};

const discoveryStepLabels = [
  "Preparing search query",
  "Contacting Tavily Web Search",
  "Receiving web results",
  "Running OpenAI analysis",
  "Preparing discovery table",
  "Complete",
];

function createProgressSteps(status: DiscoveryProgressStatus = "Pending"): DiscoveryProgressStep[] {
  return discoveryStepLabels.map((label) => ({ label, status }));
}

export function AuthorityDiscovery({ organizations, onImport, onNavigate }: AuthorityDiscoveryProps) {
  const [parameters, setParameters] = useState<AuthorityDiscoveryParameters>({
    searchText: "",
    country: "Nigeria",
    category: "Teaching Hospitals",
    treatmentKeyword: "Cancer",
    maximumResults: 25,
    sourceType: "Live AI Web Search (Tavily + OpenAI)",
    csvText: "",
  });
  const [results, setResults] = useState<AuthorityDiscoveryResult[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [history, setHistory] = useState<AuthorityDiscoveryHistoryItem[]>(() => getAuthorityDiscoveryHistory());
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);
  const [importSummary, setImportSummary] = useState<AuthorityImportSummary | null>(null);
  const [discoveryError, setDiscoveryError] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [searchStartedAt, setSearchStartedAt] = useState("");
  const [progressSteps, setProgressSteps] = useState<DiscoveryProgressStep[]>(() => createProgressSteps());
  const [diagnostics, setDiagnostics] = useState<AuthorityDiscoveryDiagnostics | null>(null);
  const [safeMessage, setSafeMessage] = useState("");
  const [isAddingProspects, setIsAddingProspects] = useState(false);
  const [prospectMessage, setProspectMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const selectedResults = useMemo(
    () => results.filter((result) => selectedIds.includes(result.id)),
    [results, selectedIds],
  );
  const selectedWithEmail = useMemo(
    () => selectedResults.filter((result) => result.contactEmail.includes("@")),
    [selectedResults],
  );
  const selectedNursingTargets = useMemo(
    () =>
      selectedResults
        .filter((result) => /nurs|midwi/i.test(`${result.category} ${result.organization}`) && result.website.trim() && result.website !== "Not found")
        .map((result) => ({ name: result.organization, website: result.website, country: result.country })),
    [selectedResults],
  );
  const selectableResults = useMemo(
    () => results.filter((result) => result.status === "New"),
    [results],
  );

  async function handleDiscovery() {
    setImportSummary(null);
    setDiscoveryError("");
    setSafeMessage("");
    setDiagnostics(null);
    setIsSearching(true);
    setSearchStartedAt(new Date().toISOString());
    setProgressSteps([
      { label: "Preparing search query", status: "Done" },
      { label: "Contacting Tavily Web Search", status: parameters.sourceType === "Live AI Web Search (Tavily + OpenAI)" ? "In progress" : "Done" },
      { label: "Receiving web results", status: parameters.sourceType === "Live AI Web Search (Tavily + OpenAI)" ? "Pending" : "Done" },
      { label: "Running OpenAI analysis", status: parameters.sourceType === "Live AI Web Search (Tavily + OpenAI)" ? "Pending" : "Done" },
      { label: "Preparing discovery table", status: "Pending" },
      { label: "Complete", status: "Pending" },
    ]);

    const discovery = await runAuthorityDiscovery(parameters);
    setResults(discovery.results);
    setHistory(discovery.history);
    setActiveHistoryId(discovery.historyItem.id);
    setSelectedIds([]);
    setDiscoveryError(discovery.errorMessage);
    setDiagnostics(discovery.diagnostics);
    setSafeMessage(discovery.errorMessage || discovery.warningMessage || discovery.diagnostics?.safeMessage || "");
    setProgressSteps(buildFinalProgressSteps(parameters.sourceType, discovery.errorMessage, discovery.results.length, discovery.diagnostics));
    setIsSearching(false);
  }

  function toggleSelected(resultId: string) {
    setSelectedIds((current) =>
      current.includes(resultId)
        ? current.filter((id) => id !== resultId)
        : [...current, resultId],
    );
  }

  function toggleAll() {
    setSelectedIds((current) =>
      current.length === selectableResults.length ? [] : selectableResults.map((result) => result.id),
    );
  }

  async function handleAddToPartnerAcquisition() {
    setIsAddingProspects(true);
    setProspectMessage(null);
    const response = await addDiscoveryResultsToProspects(selectedResults);
    setIsAddingProspects(false);

    if (response.error || !response.data) {
      setProspectMessage({ tone: "error", text: response.error ?? "Unable to add prospects." });
      return;
    }

    const { imported, duplicateNames, missingEmailNames } = response.data;
    const parts = [`${imported} added to Partner Acquisition as new prospects. Nothing was emailed.`];
    if (duplicateNames.length) parts.push(`${duplicateNames.length} already in the list: ${duplicateNames.join(", ")}.`);
    if (missingEmailNames.length) parts.push(`${missingEmailNames.length} skipped with no email.`);
    setProspectMessage({ tone: "success", text: parts.join(" ") });
  }

  function handleImport() {
    const importResult = importAuthorityDiscoveryResults(organizations, selectedResults);
    const selectedIdSet = new Set(selectedResults.map((result) => result.id));
    const duplicateNameSet = new Set(importResult.summary.duplicateNames);
    const nextResults = results.map((result) =>
      selectedIdSet.has(result.id)
        ? {
            ...result,
            status: (duplicateNameSet.has(result.organization) ? "Duplicate" : "Imported") as AuthorityDiscoveryStatus,
          }
        : result,
    );

    setResults(nextResults);
    setSelectedIds([]);
    setImportSummary(importResult.summary);
    onImport(importResult.organizations);

    if (activeHistoryId) {
      setHistory(updateAuthorityDiscoveryImportCount(activeHistoryId, importResult.summary.importedOrganizations));
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm font-medium text-primary">Authority CRM</p>
          <h2 className="mt-1 text-2xl font-semibold sm:text-3xl">Authority Discovery</h2>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Discover, qualify, and import real authority targets into the existing AfraMedico Authority CRM.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Badge tone="success">Real Data Mode</Badge>
            <Badge tone="info">Source: {parameters.sourceType}</Badge>
          </div>
        </div>
        <Button variant="secondary" type="button" onClick={() => onNavigate({ name: "organizations" })}>
          Manage Authority CRM
        </Button>
      </div>

      <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
        Verified Internal Database and Imported Organization Database searches run locally. Live AI Web Search runs
        through the secure backend route and requires server-side Vercel environment variables. OpenAI intelligence
        runs server-side only and extracts factual fields from Tavily evidence.
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-700" />
            Discovery Search
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 lg:grid-cols-[1.2fr_160px_210px_1fr_150px_220px_auto]">
            <label className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                className="pl-9"
                value={parameters.searchText}
                onChange={(event) => setParameters((current) => ({ ...current, searchText: event.target.value }))}
                placeholder="Search organization, website, source"
              />
            </label>
            <Select
              aria-label="Country"
              value={parameters.country}
              onChange={(event) => setParameters((current) => ({ ...current, country: event.target.value }))}
            >
              {countryOptions.map((country) => (
                <option key={country.code} value={country.name}>
                  {country.name}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Category"
              value={parameters.category}
              onChange={(event) =>
                setParameters((current) => ({
                  ...current,
                  category: event.target.value as OrganizationCategory,
                }))
              }
            >
              {categories.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </Select>
            <Input
              aria-label="Treatment or keyword"
              value={parameters.treatmentKeyword}
              onChange={(event) => setParameters((current) => ({ ...current, treatmentKeyword: event.target.value }))}
              placeholder="Treatment / Keyword"
            />
            <Input
              aria-label="Maximum results"
              min={1}
              max={100}
              type="number"
              value={parameters.maximumResults}
              onChange={(event) =>
                setParameters((current) => ({
                  ...current,
                  maximumResults: Number(event.target.value),
                }))
              }
            />
            <Select
              aria-label="Data source"
              value={parameters.sourceType}
              onChange={(event) =>
                setParameters((current) => ({
                  ...current,
                  sourceType: event.target.value as AuthorityDiscoverySourceType,
                }))
              }
            >
              {dataSources.map((source) => (
                <option key={source} value={source}>
                  {source}
                </option>
              ))}
            </Select>
            <Button disabled={isSearching} type="button" onClick={() => void handleDiscovery()}>
              {isSearching ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {isSearching ? "Searching..." : "Run Discovery"}
            </Button>
          </div>
          <div className="mt-3 rounded-md border bg-slate-50 p-3 text-sm text-muted-foreground">
            <p className="font-medium text-emerald-950">{parameters.sourceType}</p>
            <p className="mt-1">{dataSourceDescriptions[parameters.sourceType]}</p>
            <div className="mt-3 grid gap-2 md:grid-cols-3">
              <ProviderHelpLine label="Verified Internal Database" value="Search existing organizations already inside the CRM." />
              <ProviderHelpLine label="Imported Organization Database" value="Search organizations imported from CSV." />
              <ProviderHelpLine label="Live AI Web Search (Tavily + OpenAI)" value="Discover new organizations from the live web using AI." />
            </div>
          </div>

          {parameters.sourceType === "Imported Organization Database" ? (
            <div className="mt-3">
              <label className="text-xs font-medium uppercase text-muted-foreground">
                CSV real-data input
              </label>
              <textarea
                className="mt-2 min-h-28 w-full rounded-md border p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                placeholder="organization_name,country,category,website,contact_email,linkedin,tags"
                value={parameters.csvText}
                onChange={(event) => setParameters((current) => ({ ...current, csvText: event.target.value }))}
              />
            </div>
          ) : null}

          {parameters.sourceType === "Live AI Web Search (Tavily + OpenAI)" ? (
            <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Live AI Web Search uses POST /api/authority-discovery/search. If server-side provider keys are missing,
              discovery will return a configuration error instead of fake results.
            </div>
          ) : null}
        </CardContent>
      </Card>

      <NurseDiscoveryPanel
        defaultCountry={parameters.country}
        selectedTargets={selectedNursingTargets}
        onOpenPartnerAcquisition={() => onNavigate({ name: "partner-acquisition-pipeline" })}
      />

      {(isSearching || searchStartedAt || diagnostics || safeMessage) ? (
        <DiscoveryProgressPanel
          diagnostics={diagnostics}
          isSearching={isSearching}
          provider={parameters.sourceType}
          resultsCount={results.length}
          safeMessage={safeMessage}
          searchStartedAt={searchStartedAt}
          steps={progressSteps}
        />
      ) : null}

      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="min-w-0">
          <CardHeader>
            <div>
              <CardTitle>Discovery Results</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                Real search results require human verification before outreach. No authority, backlink, or referral value is estimated here.
              </p>
            </div>
          </CardHeader>
          <CardContent className="min-w-0">
            {importSummary ? (
              <div className="mb-4 flex flex-col gap-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <p className="font-medium">{importSummary.importedOrganizations} organizations imported successfully.</p>
                  <p>Skipped {importSummary.duplicateOrganizations} duplicates. Create a Backlink Campaign?</p>
                </div>
                <Button
                  disabled={importSummary.importedIds.length === 0}
                  type="button"
                  onClick={() =>
                    onNavigate({
                      name: "backlink-campaigns",
                      organizationIds: importSummary.importedIds,
                      campaignType: "Resource Page Backlink",
                      openWizard: true,
                    })
                  }
                >
                  Create Campaign
                </Button>
              </div>
            ) : null}
            {discoveryError ? (
              <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                {discoveryError}
              </div>
            ) : null}
            <div className="mb-3 flex flex-col gap-2 rounded-md border bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-muted-foreground">
                {selectedResults.length} selected from {selectableResults.length} import-ready results.
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={selectedWithEmail.length === 0 || isAddingProspects}
                  title="Adds selected organizations that have an email to Partner Acquisition. No email is sent."
                  type="button"
                  variant="secondary"
                  onClick={() => void handleAddToPartnerAcquisition()}
                >
                  {isAddingProspects ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                  Add to Partner Acquisition ({selectedWithEmail.length})
                </Button>
                <Button disabled={selectedResults.length === 0} type="button" onClick={handleImport}>
                  <Download className="h-4 w-4" />
                  Import Selected
                </Button>
              </div>
            </div>
            {prospectMessage ? (
              <div
                className={
                  prospectMessage.tone === "success"
                    ? "mb-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"
                    : "mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900"
                }
              >
                {prospectMessage.text}
                {prospectMessage.tone === "success" ? (
                  <button
                    className="ml-2 font-medium underline"
                    type="button"
                    onClick={() => onNavigate({ name: "partner-acquisition-pipeline" })}
                  >
                    Open Partner Acquisition
                  </button>
                ) : null}
              </div>
            ) : null}
            <TableScrollContainer className="w-full shadow-none">
              <Table className="min-w-[3660px] table-fixed">
                <TableHeader className="sticky top-0 z-10 bg-white">
                  <TableRow className="bg-emerald-50/70">
                    <TableHead className="w-[56px] min-w-[56px] bg-emerald-50">
                      <input
                        aria-label="Select all results"
                        checked={selectableResults.length > 0 && selectedIds.length === selectableResults.length}
                        type="checkbox"
                        onChange={toggleAll}
                      />
                    </TableHead>
                    <TableHead className="w-[260px] min-w-[260px] bg-emerald-50">Organization</TableHead>
                    <TableHead className="w-[140px] min-w-[140px] bg-emerald-50">Country</TableHead>
                    <TableHead className="w-[200px] min-w-[200px] bg-emerald-50">Category</TableHead>
                    <TableHead className="w-[260px] min-w-[260px] bg-emerald-50">Description</TableHead>
                    <TableHead className="w-[180px] min-w-[180px] bg-emerald-50">Organization Type</TableHead>
                    <TableHead className="w-[180px] min-w-[180px] bg-emerald-50">Medical Specialty</TableHead>
                    <TableHead className="w-[180px] min-w-[180px] bg-emerald-50">Treatment Focus</TableHead>
                    <TableHead className="w-[200px] min-w-[200px] bg-emerald-50">Partnership Type</TableHead>
                    <TableHead className="w-[130px] min-w-[130px] bg-emerald-50">Confidence</TableHead>
                    <TableHead className="w-[180px] min-w-[180px] bg-emerald-50">Website</TableHead>
                    <TableHead className="w-[180px] min-w-[180px] bg-emerald-50">Contact Page</TableHead>
                    <TableHead className="w-[220px] min-w-[220px] bg-emerald-50">Source URL</TableHead>
                    <TableHead className="w-[260px] min-w-[260px] bg-emerald-50">Snippet</TableHead>
                    <TableHead className="w-[300px] min-w-[300px] bg-emerald-50">AI Summary</TableHead>
                    <TableHead className="w-[180px] min-w-[180px] bg-emerald-50">LinkedIn</TableHead>
                    <TableHead className="w-[220px] min-w-[220px] bg-emerald-50">Email</TableHead>
                    <TableHead className="w-[180px] min-w-[180px] bg-emerald-50">Raw Search Source</TableHead>
                    <TableHead className="w-[170px] min-w-[170px] bg-emerald-50">Verification Status</TableHead>
                    <TableHead className="w-[240px] min-w-[240px] bg-emerald-50">Suggested Next Step</TableHead>
                    <TableHead className="w-[120px] min-w-[120px] bg-emerald-50">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {results.length === 0 ? (
                    <TableRow>
                      <TableCell className="py-8 text-center text-sm text-muted-foreground" colSpan={21}>
                        <div className="mx-auto max-w-2xl space-y-2">
                          <p className="font-medium text-emerald-950">No results were returned.</p>
                          <p>
                            {safeMessage ||
                              (parameters.sourceType === "Live AI Web Search (Tavily + OpenAI)"
                                ? "No real organizations found from Tavily for this search."
                                : "No real organizations found in configured sources. Import CSV or configure a real search provider.")}
                          </p>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    results.map((result) => (
                      <TableRow key={result.id}>
                        <TableCell className="w-[56px] min-w-[56px]">
                          <input
                            aria-label={`Select ${result.organization}`}
                            checked={selectedIds.includes(result.id)}
                            disabled={result.status !== "New"}
                            type="checkbox"
                            onChange={() => toggleSelected(result.id)}
                          />
                        </TableCell>
                        <TableCell className="w-[260px] min-w-[260px] font-medium text-emerald-950">
                          {result.organization}
                        </TableCell>
                        <TableCell className="w-[140px] min-w-[140px]">{result.country}</TableCell>
                        <TableCell className="w-[200px] min-w-[200px]">{result.category}</TableCell>
                        <TableCell className="w-[260px] min-w-[260px] break-words text-sm">
                          {result.description || "Not found"}
                        </TableCell>
                        <TableCell className="w-[180px] min-w-[180px]">{result.organizationType || "Unknown"}</TableCell>
                        <TableCell className="w-[180px] min-w-[180px]">{result.primaryMedicalSpecialty || "Unknown"}</TableCell>
                        <TableCell className="w-[180px] min-w-[180px]">{result.treatmentFocus || "Unknown"}</TableCell>
                        <TableCell className="w-[200px] min-w-[200px]">{result.partnershipType || "Unknown"}</TableCell>
                        <TableCell className="w-[130px] min-w-[130px]">
                          <Badge tone={result.aiConfidence === "High" ? "success" : result.aiConfidence === "Medium" ? "gold" : "muted"}>
                            {result.aiConfidence || "Unknown"}
                          </Badge>
                        </TableCell>
                        <TableCell className="w-[180px] min-w-[180px]">
                          <ExternalFieldLink type="website" value={result.website} />
                        </TableCell>
                        <TableCell className="w-[180px] min-w-[180px]">
                          <ExternalFieldLink type="website" value={result.contactPage || ""} />
                        </TableCell>
                        <TableCell className="w-[220px] min-w-[220px]">
                          <ExternalFieldLink type="website" value={result.sourceUrl || result.website} />
                        </TableCell>
                        <TableCell className="w-[260px] min-w-[260px] break-words text-sm text-muted-foreground">
                          {result.snippet || "Not found"}
                        </TableCell>
                        <TableCell className="w-[300px] min-w-[300px] break-words text-sm">
                          {result.aiSummary || "Not found"}
                        </TableCell>
                        <TableCell className="w-[180px] min-w-[180px]">
                          <ExternalFieldLink type="linkedin" value={result.linkedin} />
                        </TableCell>
                        <TableCell className="w-[220px] min-w-[220px]">
                          <ExternalFieldLink type="email" value={result.contactEmail} />
                          {result.emailSource ? (
                            <div className="mt-1 break-words text-xs text-muted-foreground">
                              Found on{" "}
                              <a className="underline" href={result.emailSource} rel="noreferrer" target="_blank">
                                {result.emailSource.replace(/^https?:\/\//, "")}
                              </a>
                            </div>
                          ) : null}
                          {result.otherEmails?.length ? (
                            <div className="mt-1 break-words text-xs text-muted-foreground">
                              Also: {result.otherEmails.join(", ")}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="w-[180px] min-w-[180px]">
                          <div className="font-medium">{result.sourceType}</div>
                          <div className="text-xs text-muted-foreground">{result.rawSearchSource || result.sourceNote}</div>
                        </TableCell>
                        <TableCell className="w-[170px] min-w-[170px]">
                          <Badge tone={result.confidence === "Verified" ? "success" : result.confidence === "Needs verification" ? "warning" : "muted"}>
                            {result.verificationStatus || result.confidence}
                          </Badge>
                        </TableCell>
                        <TableCell className="w-[240px] min-w-[240px] break-words">{result.suggestedNextAction}</TableCell>
                        <TableCell className="w-[120px] min-w-[120px]">
                          <Badge tone={result.status === "Imported" ? "success" : result.status === "Duplicate" ? "warning" : "info"}>
                            {result.status}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableScrollContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Discovery History</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {history.length === 0 ? (
                <p className="text-sm text-muted-foreground">No discovery runs yet.</p>
              ) : (
                history.map((item) => (
                  <div key={item.id} className="rounded-md border bg-slate-50 p-3 text-sm">
                    <div className="font-medium text-emerald-950">
                      {item.parameters.country} / {item.parameters.category}
                    </div>
                    <div className="mt-1 text-muted-foreground">
                      Search: {item.parameters.searchText || "Any"} - Treatment: {item.parameters.treatmentKeyword || "Any"} - Max{" "}
                      {item.parameters.maximumResults}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {item.parameters.sourceType}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Badge tone="info">{item.resultCount} results</Badge>
                      <Badge tone={item.importedCount > 0 ? "success" : "muted"}>{item.importedCount} imported</Badge>
                    </div>
                    <div className="mt-2 text-xs text-muted-foreground">
                      {new Date(item.searchedAt).toLocaleString()}
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function buildFinalProgressSteps(
  sourceType: AuthorityDiscoverySourceType,
  errorMessage: string,
  resultCount: number,
  diagnostics: AuthorityDiscoveryDiagnostics | null,
): DiscoveryProgressStep[] {
  if (sourceType !== "Live AI Web Search (Tavily + OpenAI)") {
    return discoveryStepLabels.map((label) => ({
      label,
      status: errorMessage ? "Failed" : "Done",
    }));
  }

  const hasError = Boolean(errorMessage);
  const tavilyCount = diagnostics?.tavilyResultsCount ?? 0;
  const fallbackUsed = Boolean(diagnostics?.fallbackUsed);
  const openAiAttempted = Boolean(diagnostics?.openAiAnalysisAttempted);
  const openAiEnabled = Boolean(diagnostics?.openAiEnabled);
  const tavilyZero = diagnostics?.errorCode === "TAVILY_ZERO_RESULTS";

  return [
    { label: "Preparing search query", status: "Done" },
    { label: "Contacting Tavily Web Search", status: hasError ? "Failed" : "Done" },
    { label: "Receiving web results", status: hasError || tavilyZero ? "Failed" : tavilyCount > 0 ? "Done" : resultCount > 0 ? "Done" : "Failed" },
    {
      label: "Running OpenAI analysis",
      status: hasError
        ? "Failed"
        : openAiAttempted && !fallbackUsed
          ? "Done"
          : openAiEnabled || fallbackUsed
            ? "Fallback"
            : "Fallback",
    },
    { label: "Preparing discovery table", status: hasError ? "Failed" : "Done" },
    { label: "Complete", status: hasError || tavilyZero ? "Failed" : fallbackUsed ? "Fallback" : "Done" },
  ];
}

function DiscoveryProgressPanel({
  diagnostics,
  isSearching,
  provider,
  resultsCount,
  safeMessage,
  searchStartedAt,
  steps,
}: {
  diagnostics: AuthorityDiscoveryDiagnostics | null;
  isSearching: boolean;
  provider: AuthorityDiscoverySourceType;
  resultsCount: number;
  safeMessage: string;
  searchStartedAt: string;
  steps: DiscoveryProgressStep[];
}) {
  const completedSteps = steps.filter((step) => ["Done", "Fallback"].includes(step.status)).length;
  const progressPercent = Math.round((completedSteps / steps.length) * 100);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {isSearching ? <Loader2 className="h-4 w-4 animate-spin text-emerald-700" /> : <ShieldCheck className="h-4 w-4 text-emerald-700" />}
          Discovery Status
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="h-2 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${progressPercent}%` }} />
        </div>
        <div className="grid gap-3 lg:grid-cols-3">
          {steps.map((step) => (
            <div key={step.label} className="flex items-center gap-3 rounded-md border bg-white p-3 text-sm">
              <ProgressIcon status={step.status} />
              <div>
                <p className="font-medium text-emerald-950">{step.label}</p>
                <p className="text-xs text-muted-foreground">{step.status}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="grid gap-3 rounded-lg border bg-slate-50 p-4 text-sm md:grid-cols-2 xl:grid-cols-4">
          <DiagnosticItem label="Search started" value={searchStartedAt ? new Date(searchStartedAt).toLocaleString() : "Not started"} />
          <DiagnosticItem label="Provider selected" value={provider} />
          <DiagnosticItem label="Results found" value={`${resultsCount}`} />
          <DiagnosticItem label="Tavily raw results" value={`${diagnostics?.tavilyResultsCount ?? 0}`} />
          <DiagnosticItem label="AI extracted" value={`${diagnostics?.openAiResultsCount ?? 0}`} />
          <DiagnosticItem label="OpenAI enabled" value={diagnostics?.openAiEnabled ? "Yes" : "No"} />
          <DiagnosticItem label="Fallback used" value={diagnostics?.fallbackUsed ? "Yes" : "No"} />
          <DiagnosticItem label="Error code" value={diagnostics?.errorCode || "None"} />
        </div>
        {safeMessage ? (
          <div className="flex gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{safeMessage}</span>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ProgressIcon({ status }: { status: DiscoveryProgressStatus }) {
  if (status === "In progress") return <Loader2 className="h-4 w-4 animate-spin text-emerald-700" />;
  if (status === "Done") return <CheckCircle2 className="h-4 w-4 text-emerald-700" />;
  if (status === "Fallback") return <AlertTriangle className="h-4 w-4 text-amber-600" />;
  if (status === "Failed") return <AlertTriangle className="h-4 w-4 text-red-600" />;
  return <span className="h-4 w-4 rounded-full border border-slate-300" />;
}

function DiagnosticItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase text-muted-foreground">{label}</p>
      <p className="mt-1 font-semibold text-emerald-950">{value}</p>
    </div>
  );
}

function ProviderHelpLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border bg-white p-3">
      <p className="font-medium text-emerald-950">{label}</p>
      <p className="mt-1 text-xs text-muted-foreground">{value}</p>
    </div>
  );
}
