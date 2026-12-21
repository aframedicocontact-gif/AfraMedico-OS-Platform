import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { AppView } from "../../app/App";
import type { Lead } from "../../types/lead";
import { LeadStatusBadge } from "../leads/leadUi";
import { Badge } from "../ui/badge";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

type Props = {
  leads: Lead[];
  loading?: boolean;
  error?: string | null;
  onNavigate: (view: AppView) => void;
};

type PartnerSummary = {
  key: string;
  name: string;
  code: string;
  total: number;
  active: number;
  last30: number;
  lastReferral: string;
  stages: Record<string, number>;
};

const CLOSED_STAGES = new Set(["closed_won", "closed_lost", "lost", "completed", "not_qualified", "archived"]);

function stageLabel(stage: string) {
  return (stage || "new_lead").replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function referralDate(lead: Lead) {
  return lead.firstReferralDate || lead.createdAt || lead.createdDate || "";
}

function formatDate(value: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
}

export function PartnerReferralsReport({ leads, loading, error, onNavigate }: Props) {
  const [query, setQuery] = useState("");
  const [partnerFilter, setPartnerFilter] = useState("all");
  const [stageFilter, setStageFilter] = useState("all");

  const referred = useMemo(
    () =>
      leads
        .filter((lead) => lead.partnerId || lead.partnerCode || lead.leadSource === "Referral Partner")
        .sort((a, b) => referralDate(b).localeCompare(referralDate(a))),
    [leads],
  );

  const partners = useMemo(() => {
    const map = new Map<string, PartnerSummary>();
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    for (const lead of referred) {
      const key = lead.partnerId ?? lead.partnerCode ?? lead.referralPartner ?? "unknown";
      const entry =
        map.get(key) ??
        { key, name: lead.referralPartner || "Unknown partner", code: lead.partnerCode ?? "—", total: 0, active: 0, last30: 0, lastReferral: "", stages: {} };
      entry.total += 1;
      const stage = String(lead.pipelineStage || "new_lead");
      entry.stages[stage] = (entry.stages[stage] ?? 0) + 1;
      if (!CLOSED_STAGES.has(stage)) entry.active += 1;
      const date = referralDate(lead);
      if (date && new Date(date).getTime() >= cutoff) entry.last30 += 1;
      if (date > entry.lastReferral) entry.lastReferral = date;
      map.set(key, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [referred]);

  const stages = useMemo(() => Array.from(new Set(referred.map((lead) => String(lead.pipelineStage || "new_lead")))).sort(), [referred]);

  const rows = useMemo(() => {
    const term = query.trim().toLowerCase();
    return referred.filter((lead) => {
      const key = lead.partnerId ?? lead.partnerCode ?? lead.referralPartner ?? "unknown";
      if (partnerFilter !== "all" && key !== partnerFilter) return false;
      if (stageFilter !== "all" && String(lead.pipelineStage || "new_lead") !== stageFilter) return false;
      if (!term) return true;
      return [lead.patientName, lead.leadCode, lead.partnerCode, lead.referralPartner, lead.country, lead.interestedTreatment]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
  }, [partnerFilter, query, referred, stageFilter]);

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm font-medium text-primary">Lead Management</p>
        <h2 className="mt-1 text-2xl font-semibold sm:text-3xl">Partner Referrals</h2>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Every patient referred by a partner, with the partner name and code and the patient's latest CRM stage.
        </p>
      </div>

      {error ? <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
      {loading ? <p className="text-sm text-muted-foreground">Loading referrals...</p> : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border bg-white p-4">
          <p className="text-xs text-muted-foreground">Referred patients</p>
          <p className="mt-1 text-2xl font-semibold">{referred.length}</p>
        </div>
        <div className="rounded-lg border bg-white p-4">
          <p className="text-xs text-muted-foreground">Partners who referred</p>
          <p className="mt-1 text-2xl font-semibold">{partners.length}</p>
        </div>
        <div className="rounded-lg border bg-white p-4">
          <p className="text-xs text-muted-foreground">Still in progress</p>
          <p className="mt-1 text-2xl font-semibold">{partners.reduce((sum, p) => sum + p.active, 0)}</p>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border bg-white">
        <Table className="min-w-[860px]">
          <TableHeader>
            <TableRow className="bg-emerald-50/70">
              <TableHead>Partner</TableHead>
              <TableHead>Code</TableHead>
              <TableHead>Patients</TableHead>
              <TableHead>In progress</TableHead>
              <TableHead>Last 30 days</TableHead>
              <TableHead>Last referral</TableHead>
              <TableHead>By stage</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {partners.length === 0 && !loading ? (
              <TableRow><TableCell colSpan={7} className="text-muted-foreground">No partner referrals yet.</TableCell></TableRow>
            ) : null}
            {partners.map((partner) => (
              <TableRow key={partner.key} className="cursor-pointer" onClick={() => setPartnerFilter(partner.key)}>
                <TableCell className="font-medium text-emerald-950">{partner.name}</TableCell>
                <TableCell>{partner.code}</TableCell>
                <TableCell className="font-semibold">{partner.total}</TableCell>
                <TableCell>{partner.active}</TableCell>
                <TableCell>{partner.last30}</TableCell>
                <TableCell>{formatDate(partner.lastReferral)}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {Object.entries(partner.stages).map(([stage, count]) => (
                      <Badge key={stage} tone="muted">{stageLabel(stage)}: {count}</Badge>
                    ))}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="grid gap-3 md:grid-cols-[1fr_240px_200px]">
        <label className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search patient, lead code, partner, country, treatment" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <Select value={partnerFilter} onChange={(event) => setPartnerFilter(event.target.value)}>
          <option value="all">All partners</option>
          {partners.map((partner) => <option key={partner.key} value={partner.key}>{partner.name} ({partner.code})</option>)}
        </Select>
        <Select value={stageFilter} onChange={(event) => setStageFilter(event.target.value)}>
          <option value="all">All stages</option>
          {stages.map((stage) => <option key={stage} value={stage}>{stageLabel(stage)}</option>)}
        </Select>
      </div>

      <div className="overflow-x-auto rounded-lg border bg-white">
        <Table className="min-w-[1100px]">
          <TableHeader>
            <TableRow className="bg-emerald-50/70">
              <TableHead>Referred</TableHead>
              <TableHead>Lead</TableHead>
              <TableHead>Patient</TableHead>
              <TableHead>Country</TableHead>
              <TableHead>Treatment</TableHead>
              <TableHead>Partner</TableHead>
              <TableHead>CRM stage</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Records</TableHead>
              <TableHead>Last update</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((lead) => (
              <TableRow key={lead.id} className="cursor-pointer" onClick={() => onNavigate({ name: "lead-profile", leadId: lead.id })}>
                <TableCell>{formatDate(referralDate(lead))}</TableCell>
                <TableCell className="font-medium">{lead.leadCode ?? "—"}</TableCell>
                <TableCell className="font-medium text-emerald-950">{lead.patientName}</TableCell>
                <TableCell>{lead.country}</TableCell>
                <TableCell className="max-w-56">{lead.interestedTreatment}</TableCell>
                <TableCell>
                  <div>{lead.referralPartner || "—"}</div>
                  <div className="text-xs text-muted-foreground">{lead.partnerCode ?? ""}</div>
                </TableCell>
                <TableCell><Badge tone="info">{stageLabel(String(lead.pipelineStage))}</Badge></TableCell>
                <TableCell><LeadStatusBadge status={lead.currentStatus} /></TableCell>
                <TableCell>{lead.documentsReceived ? <Badge tone="success">Received</Badge> : <Badge tone="warning">Needed</Badge>}</TableCell>
                <TableCell>{formatDate(lead.updatedAt ?? lead.lastContact)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
