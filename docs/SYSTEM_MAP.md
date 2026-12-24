# AfraMedico Growth OS — Functional System Map

Living document. **Update the status and phase tables every time a module changes.**
Last updated: 2026-12-21. Visual version: the "Growth OS system map" artifact (Soheil's claude.ai artifacts).

Most modules were designed by Soheil earlier (in Codex). **Rule: extend what exists. Never build a parallel version of a designed module.**

## Status legend

| Status | Meaning |
|---|---|
| LIVE | Screens read and write Supabase (project sblaedmxxquiavmfdmwq) |
| EMPTY | Screens and tables are live, but no records exist yet |
| SAMPLE | Screens are designed but read `src/data/*.json`; nothing is saved |
| TABLES | Database tables exist, but no screen uses them |
| PLANNED | Menu item is disabled or not built |

## Two patient streams

1. **AfraMedico's own patients.** These come from aframedico.com (separate site, Supabase xixjiprzedskoqovbwea) and follow their own path.
2. **Partner-referred patients.** These come from the Partner Portal into a Lead, then go on to a Case in Growth OS.

Growth OS is the professional CRM. Both streams can later share the Case Workspace without merging the sites.

## Patient journey (the backbone)

```
Partner Portal ──refers──▶ Lead ──convert──▶ Case Workspace ──▶ Clinical / Medical Review
   (LIVE)                 (LIVE)            (SAMPLE)              (SAMPLE)
       │                    │                                         │
  uploads records ──▶ Medical Records (LIVE)                          ▼
                                                    Hospital Referral + Quotes (SAMPLE)
                                                                     │
                                         Travel & services (TABLES) ◀┘
                                                     │
                                       Treatment ─▶ Follow-up ─▶ Finance & Commission (SAMPLE)
Partner sees only the general stage (PLANNED) ◀──────────── Case stage
```

## Modules

### Growth (partners, authority, outreach)

| Module | Menu | Status | Data | Notes |
|---|---|---|---|---|
| Authority CRM | Authority CRM | LIVE | organizations | Discovery, scoring, opportunity intelligence, outreach workspace |
| Backlink Campaigns | Backlink Campaigns | LIVE | backlink services | |
| Referral Partners | Referral Partners | LIVE | partners (8), partner_agreements (6), partner_network_intake (8) | Directory, profile, agreements, countersign, WhatsApp button (text follows the partner stage) |
| Partner Acquisition | Partner Acquisition | LIVE | partner_prospects (487) | Outreach by email (Resend, partners.aframedico.com), CASL unsubscribe |
| Partner Portal | /partner/* | LIVE | partner_patient_referrals (8) | Activation, agreement, referral form, record upload, status list |
| Mission Control | Mission Control | SAMPLE | — | Top-level dashboard |

### Patients and cases

| Module | Menu | Status | Data | Notes |
|---|---|---|---|---|
| Lead Management | Lead Management | LIVE | leads (3), lead_activities, lead_notes, lead_documents | Dashboard, directory, pipeline, profile |
| Partner Referrals report | Partner Referrals | LIVE | leads + partners | Added 2026-12-21 |
| Medical Records | Lead profile card | LIVE | lead_documents + private bucket lead-documents | Added 2026-12-21; staff only |
| Patients / Cases lists | Patients, Cases | EMPTY | patients, cases | Lead → Case conversion not built yet |
| Case Workspace | Case Workspace | SAMPLE | case-profiles.json | Tables exist: case_notes, case_tasks, case_documents, case_messages, timeline_events |
| Clinical Decision Center | Clinical Decision Center | SAMPLE | clinical-reviews.json | Tables: clinical_reviews and 7 clinical_* tables |
| Medical Review | (inside Clinical) | SAMPLE | medical-reviews.json | |
| Referral Protection / Hospital Referrals | Referral Protection | SAMPLE | referral-protection.json | Tables: hospital_referrals, hospital_quotes and related |
| Healthcare Provider Network | Healthcare Provider Network | SAMPLE | hpn.json | Table providers (0) |
| Travel & patient services | — | TABLES | travel_plans, visa_processes, airport_transfers, interpreter_services, hotel/flight… | No screen yet |
| Operations Center | Operations Center | SAMPLE | operations.json | Tables: work_items, departments, teams |
| Finance & Commission | Finance & Commission | SAMPLE | finance.json | Tables: case_financials, invoices, payments, partner_commissions, settlements |
| Enterprise Task Board | — | SAMPLE | — | |
| Contacts, Activities, Tasks, Reports, Settings, Countries | menu (disabled) | PLANNED | — | |
| Roles & permissions | — | TABLES | roles, permissions, teams | Only 1 staff user today |

## Maturity roadmap (one phase at a time)

| Phase | Goal | Key steps | Status |
|---|---|---|---|
| 1. Patient core | Every referred patient becomes a tracked case | Lead → Case conversion (copies partner, records, notes); Case Workspace on live tables (stages, tasks, notes, files, timeline); Patients/Cases lists filled | NEXT |
| 2. Partner transparency | Partner sees progress without clinical detail | General stage + last update on the partner dashboard; email notice on stage change; staff request for missing records | |
| 3. Clinical & hospital | Medical review and hospital quotes saved for real | Clinical/Medical Review on live tables; hospital referral + quotes; HPN providers list (from real partner hospitals) | |
| 4. Travel & services | Coordinator, visa, transfer, interpreter, follow-up tracked | Travel screen on the travel_* tables, linked to the case | |
| 5. Finance & commission | Invoices, payments, partner commission and settlement | Finance Center on live tables; partner commission statement in the portal | |
| 6. Operations & team | Tasks, ownership, reports, roles | Task board, Operations Center, Reports, Settings, roles/permissions for more staff | |
| 7. Mission Control | One live top dashboard | Replace sample KPIs with live numbers from phases 1–6 | |

## Change log

- 2026-12-21: map created. Added the Partner Referrals report and Medical Records (partner upload + staff view).
- 2026-12-24: WhatsApp button on the partner profile (activation reminder, signature reminder, welcome for active partners). Staff send it themselves; no link in the text.
