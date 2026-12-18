# AfraMedico Operating System

## Changelog

This changelog records the official evolution history of the AfraMedico Operating System.

Every Sprint represents a meaningful step in the evolution of the platform. Architecture, documentation, product philosophy, frontend modules, and backend milestones are equally important because this repository records the growth of an operating system, not merely a sequence of code commits.

This file captures the history of the product at a high level. Detailed technical information remains inside `/docs`.

---

## Version 0.2.0

### Live Partner Network and Hardening Release

Date: 2026-12-17

### Summary

Covers the work since 0.1.0: the partner network, agreements and partner portal went live on Supabase, lead management and the partner acquisition pipeline were added, and on 2026-12-17 the platform was handed over from Codex to Claude and hardened.

### Live on Supabase (2026-07)

- Referral partner network intake, activation emails, and an isolated partner portal.
- Partner agreements with bilateral e-signatures and executed PDFs.
- Partner patient referrals that create leads.
- Lead management with activities.
- Partner acquisition pipeline with test and invitation emails (Resend).
- Campaign CSV import and export.

### Security and reliability (2026-12-17)

- Deployed edge function code synced into the repository.
- Paid AI routes (OpenAI, Tavily) require a signed-in staff session.
- The Supabase session refreshes instead of signing staff out after an hour.
- Only organization administrators can send partner invitations; test emails go only to the caller or AfraMedico addresses.
- The app fails closed when Supabase configuration is missing.
- Send Test works when every prospect has already been invited.

### Platform

- Every staff page has its own URL, so pages can be linked, bookmarked and refreshed.
- Pages that still show bundled sample data carry a "Sample data" or "Partly sample data" banner. Clinical, Medical Review, Referral Protection, Operations, Provider Network, Finance and Authority CRM have no real records yet.
- CI (GitHub Actions "Validate") runs on main: TypeScript lint, Vitest tests, build.

---

## Version 0.1.0

### Enterprise Foundation Release

Date: 2026-06-27

### Summary

This is the first official repository release after connecting the project to GitHub.

It establishes the enterprise foundation of the AfraMedico Operating System and ICOS platform direction: a case-centered, patient-aware, partner-protected, provider-connected, SaaS-ready operating system for complex healthcare and medical tourism operations.

### Architecture

- Mission Control architecture.
- Case Workspace architecture.
- Clinical Decision Center architecture.
- Operations Center architecture.
- Healthcare Provider Network architecture.
- Patient Journey architecture.
- SaaS architecture.
- Product documentation framework.
- Book documentation framework.

### Frontend

- Mission Control.
- Authority CRM.
- Referral Partners.
- Lead Management.
- Case Workspace.
- Clinical Decision Center.
- Referral Protection.
- Operations Center.
- Healthcare Provider Network.

### Backend

Completed:

#### Backend Sprint 1

- SaaS Foundation.
- Organizations.
- User Profiles.
- Patients.
- Cases.
- Providers.
- Partners.
- Timeline.
- Work Items.
- Audit Events.

#### Backend Sprint 2

- Case Notes.
- Case Tasks.
- Case Documents.
- Internal Case Messages.

### Documentation

Created architecture documentation for:

- Healthcare Provider Network.
- Patient Journey.
- Backend Foundation.
- SaaS Foundation.
- Repository architecture.
- Product evolution.

### Repository

- GitHub repository initialized.
- Version control established.
- Initial repository baseline completed.

---

## Roadmap

Upcoming planned milestones:

- Phase 2 frontend-backend connection.
- Phase 2 Sprint 2 Supabase authentication foundation.
- Phase 2 Sprint 3 first organization and admin bootstrap foundation.
- Phase 2 Sprint 4 live Supabase environment connection.
- Phase 2 Sprint 5 Organization Management module.
- Phase 2 Sprint 6 Patient Management module.
- Phase 2 Sprint 7 Case Management module.
- Phase 2 Sprint 8 Case Detail Workspace.
- Phase 2 Sprint 9 Live Case Workspace Integration.
- Phase 2 Sprint 10 Development Auth and RLS Bootstrap.
- Phase 2 Sprint 11 First End-to-End Operational Workflow.
- Backend Sprint 3.
- Clinical Decision Foundation.
- Travel Workflow backend.
- Finance backend.
- Authentication.
- Provider Portal.
- AI integrations.
- Production deployment.

---

## Versioning Policy

AfraMedico Operating System uses semantic versioning:

`Major.Minor.Patch`

### Major

Platform milestone.

### Minor

Completed Sprint.

### Patch

Bug fixes and maintenance.

---

## Business Principle

"The repository documents not only the evolution of software, but also the evolution of ideas, architecture, and operational knowledge."

---

## Documentation Audit Update

Date: 2026-06-30

This audit fills missing historical documentation across frontend, backend, deployment, authentication, Authority CRM, and Authority Discovery work.

### Historical Items Added To Master Docs

- Backend Foundation v1.0 freeze and eight Supabase migrations.
- Supabase setup, RLS dependency, and development admin provisioning.
- Frontend-backend connection through Supabase client and service layer.
- Authentication foundation, password recovery, and internal auth guard.
- Organization, Patient, Case, Case Detail Workspace, Timeline integration, and first operational workflow.
- Authority CRM evolution from local list to discovery, outreach, and opportunity intelligence.
- Fake-data cleanup and real-only discovery source rules.
- Clickable external links and enterprise horizontal table scrolling.
- Tavily Web Search provider through a secure Vercel serverless API route.
- OpenAI Intelligence Layer for evidence-bound organization extraction.

### New Master Documentation

- `docs/PROJECT-DEVELOPMENT-HISTORY.md`
- `docs/README-OPERATIONS.md`
- `docs/ARCHITECTURE.md`

### Notes

Several early sprint dates and deployment verification states are marked `Needs verification` because they were not fully recoverable from the current file contents alone.

---

## Product Roadmap Update

Date: 2026-06-30

Added the long-term product roadmap for AfraMedico Business Growth OS / ICOS:

- Version 1.0: Foundation
- Version 1.1: Revenue Engine
- Version 1.2: SEO & Authority Intelligence
- Version 2.0: AI Business Agent
- Version 3.0: Autonomous Growth OS

Created:

- `docs/PRODUCT-ROADMAP.md`
