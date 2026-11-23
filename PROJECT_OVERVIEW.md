# ZeroGrid CRM — Project Overview and Operating Guide

**Reviewed:** November 13, 2026  
**Audience:** Project owners, administrators, sales and installation teams, developers, and deployment maintainers.  
**Basis:** Current local application code, SQL migrations, bundled reference data, and supporting documentation.

> This describes what the repository currently implements. It does not certify that every migration or local change is installed on the deployed application. Live Supabase configuration, email delivery, production data, and authenticated production workflows were not inspected for this report. No credentials, recovery links, or customer records are included.

## Contents

1. [Purpose and scope](#1-purpose-and-scope)
2. [Core concepts](#2-core-concepts)
3. [Application navigation](#3-application-navigation)
4. [End-to-end business workflow](#4-end-to-end-business-workflow)
5. [Pre-Leads and Property Explorer](#5-pre-leads-and-property-explorer)
6. [Property estimation](#6-property-estimation)
7. [Leads, pipelines, and installation workflows](#7-leads-pipelines-and-installation-workflows)
8. [Proposals, pricing, and documents](#8-proposals-pricing-and-documents)
9. [Tasks, communication, and notifications](#9-tasks-communication-and-notifications)
10. [Accounts, teams, and permissions](#10-accounts-teams-and-permissions)
11. [Dashboard and reporting](#11-dashboard-and-reporting)
12. [Technical architecture](#12-technical-architecture)
13. [Database and identity model](#13-database-and-identity-model)
14. [Public integration API and CSV](#14-public-integration-api-and-csv)
15. [Environment, deployment, and migrations](#15-environment-deployment-and-migrations)
16. [Reliability, security, and performance](#16-reliability-security-and-performance)
17. [Current limitations and review findings](#17-current-limitations-and-review-findings)
18. [Testing and operational verification](#18-testing-and-operational-verification)
19. [Developer source guide](#19-developer-source-guide)
20. [Practical operating scenarios](#20-practical-operating-scenarios)

## 1. Purpose and scope

ZeroGrid CRM is an organization-based sales and operations application for a contractor business. Its principal implemented journey is discovering Massachusetts residential properties, reviewing incoming inquiries, preparing preliminary heat-pump estimates, converting suitable opportunities into leads, creating proposals, and tracking work through installation and related program steps.

The CRM supports multiple organizations/workspaces, each with its own members, leads, access settings, proposals, workflow configuration, tasks, chat, saved properties, and estimates. A person's login identity is global; their membership and permissions are organization-specific.

The validated service categories currently declared by the application are **solar, HVAC, and roofing**. Most recent property research, estimation, and installation workflow functionality focuses on HVAC/heat pumps. These category labels do not establish equivalent automated estimation engines for all three services.

The application provides:

- A property map and incoming inquiry intake workspace.
- Preliminary household estimates with saved versions and PDF output.
- Separate General Rebates, Turnkey, and administrator-defined workflows.
- Lead contact history, notes, ownership, values, and tasks.
- Equipment-based proposals and installation agreement documents.
- Team invitations, permissions, shared chat, profiles, workspace search, and notifications.
- A dashboard and an organization-scoped public lead submission API.

It is not currently an accounting system, engineering load-calculation package, utility-bill data service, payment processor, or automatically connected rebate-filing platform.

## 2. Core concepts

| Concept                   | Meaning in this project                                                                                           |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Organization/workspace    | The tenant boundary for CRM data and access.                                                                      |
| Auth user                 | A Supabase login identity, potentially belonging to more than one workspace.                                      |
| Profile                   | A person's display name and avatar, resolved wherever that person appears.                                        |
| Membership                | The relationship between a user and an organization, including role and acceptance state.                         |
| Parcel/assessment         | An external public-property record. One map footprint can contain more than one assessment.                       |
| Saved property/prospect   | An organization shortlist entry; saving it does not automatically create a lead.                                  |
| Incoming inquiry/pre-lead | An intake record awaiting qualification or explicit conversion.                                                   |
| Estimation intake         | A queued property estimation request, possibly not yet matched to a parcel.                                       |
| Household estimate        | A persistent estimate container for one organization, assessment, and canonical household/unit identity.          |
| Estimate version          | A saved snapshot of inputs, options, prices, assumptions, sources, and results.                                   |
| Lead                      | A pipeline record, separate from intake placement, that can follow an assigned installation workflow.             |
| Sales status              | New, Contacted, Qualified, Quoted, Won, or Lost.                                                                  |
| Workflow type             | General Rebates, Turnkey, or a configured custom workflow.                                                        |
| Workflow stage            | The current operational step within the selected workflow.                                                        |
| Proposal                  | A separately saved client quotation with customer details, equipment options, pricing, and agreement information. |
| Customer                  | Currently a won-lead view, rather than a separate customer master record.                                         |

**Do not confuse sales status with workflow stage.** For example, a lead can have sales status Qualified while its installation stage is Manual J. Similarly, an estimate being completed does not mean a lead is won, a proposal is accepted, or funding is approved.

Terms used later: **GIS** means geographic information system; **Manual J** is a residential heating/cooling load calculation; **COP** describes heat delivered relative to electricity consumed; **RLS** means database row-level security; **RPC** means calling a database function; and **SMTP** is an email-delivery protocol. HPC, Energy Hero, and Coral appear as business-process labels in this project; a stage with one of those names does not establish a software connection to that organization or service.

## 3. Application navigation

| Page                  | Route                   | Main responsibility                                                          |
| --------------------- | ----------------------- | ---------------------------------------------------------------------------- |
| Sign-in               | `/auth`                 | Supabase email/password authentication.                                      |
| Forgot password       | `/auth/forgot-password` | Requests provider-managed recovery email.                                    |
| Password reset        | `/auth/reset-password`  | Handles recovery credentials and password update.                            |
| Accept invitation     | `/auth/accept-invite`   | Accepts a private workspace invitation.                                      |
| Dashboard             | `/dashboard`            | Pipeline totals, operational alerts, tasks, and workflow summaries.          |
| Pre-Leads             | `/inbox`                | Property Explorer, Incoming Inquiries, and Estimates views.                  |
| Property Estimation   | `/property-evaluation`  | Dedicated saved estimation workspace. The route retains its historical name. |
| Leads                 | `/leads`                | Pipeline search/filter/list and manual lead entry.                           |
| Lead detail           | `/leads/$leadId`        | Contact details, status, stage updates, activity, notes, and tasks.          |
| Proposals             | `/proposals`            | Saved proposal library and entry to lead-based creation.                     |
| Proposal builder      | `/proposals/builder`    | Customer, equipment, incentives/options, and review/agreement steps.         |
| Proposal agreement    | `/proposals/contract`   | Existing proposal agreement view.                                            |
| Equipment and pricing | `/proposals/catalog`    | Equipment, add-ons, costs, margins, and related settings.                    |
| Tasks                 | `/tasks`                | Personal/team open tasks by due-date group.                                  |
| Customers             | `/customers`            | Won leads, linked back to their lead detail.                                 |
| Chat                  | `/chat`                 | General workspace chat and additional named rooms.                           |
| Team                  | `/team`                 | Members, invitations, roles, and member access management.                   |
| Account               | `/account`              | Display name and profile photograph.                                         |
| API keys              | `/api-keys`             | Organization integration key creation and revocation.                        |
| Settings              | `/settings`             | Roles, workflow stages, deadlines/colors, and audit-related controls.        |
| Public lead endpoint  | `/api/public/v1/leads`  | Server-to-server lead submission.                                            |

Visible controls depend on the current membership and effective permissions. The workspace header provides global search and a notification bell.

## 4. End-to-end business workflow

```mermaid
flowchart TD
    A[Incoming form or CSV inquiry] --> B[Pre-Leads: Incoming Inquiries]
    C[Property Explorer: select parcel] --> D[Property Estimation]
    B --> D
    D --> E[Saved estimate and version history]
    B --> F[Move to Leads: select workflow]
    E --> F
    F --> G[Lead in General Rebates, Turnkey, or custom workflow]
    G --> H[Assessment and applicable Manual J step]
    H --> I[Create a Proposal stage]
    I --> J[Proposal builder and saved proposal]
    J --> K[Remaining documentation, funding and installation stages]
    G --> L[Sales status Won]
    L --> M[Customers view]
```

Important operating rules:

1. Browsing a property does not automatically create a sales lead.
2. Incoming pre-leads remain in intake until explicitly moved. Placement uses `is_prelead`, not just sales status.
3. Estimation is useful for qualification but is not a mandatory dependency for every inquiry conversion.
4. Workflow selection happens during **Move to Leads**, from either inquiry conversion or estimate handoff.
5. Lead details allow stage updates within the assigned workflow. The workflow-change panel has been removed; the retired reassignment application endpoint rejects requests.
6. A new proposal requires a converted, non-deleted lead at its configured proposal-creation stage. The server checks eligibility when saving.
7. Existing proposals remain editable after the lead advances. Their lead association cannot be changed through proposal editing.
8. The Leads page still supports direct manual lead creation. Such a record is not proof that intake conversion assigned a workflow; unassigned historical/manual records need deliberate handling before proposal creation. The standard operational path remains pre-lead conversion.

## 5. Pre-Leads and Property Explorer

### 5.1 Three connected views

**Property Explorer** is the map-first discovery interface. **Incoming Inquiries** holds submitted/imported contacts. **Estimates** provides the central queue of initiated and saved household estimates. Navigation counts are obtained from relevant organization records rather than fixed display numbers.

### 5.2 Property search and map interaction

The Canvas map draws town boundaries and parcel geometry from the MassGIS ArcGIS APIs. The search UI provides a combined address/street entry with autocomplete, search modes, and property-type filtering. Search resolution identifies a town and the intended property or street scope.

- Address searches scope parcel interactions to the matched property.
- Street searches scope relevant properties to that street within the resolved town.
- Users can pan the surrounding map for geographic context; unrelated properties outside the search scope remain non-interactive.
- Clearing the search removes the scope restriction.
- Selecting an unambiguous parcel opens its property details directly in the sidebar.
- Shared geometries or multiple assessment matches can still require a record choice; the map footprint alone is not always a unique household identifier.
- Saved properties and saved/recalculated estimates have visual indicators.

Parcel querying is bounded. Current constants include **500 records per parcel response** and **minimum parcel zoom 15**. Broad zoom levels should not be interpreted as a complete statewide inventory. Server helpers resolve bounded address/street scopes and surface incomplete or unavailable upstream results.

### 5.3 External property sources

Configured sources in `src/lib/parcels.ts`:

| Purpose             | Configured endpoint                                                                                                     |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Parcel records      | `https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Property_Tax_Parcels/FeatureServer/0` |
| Municipality lookup | `https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/AGOL/L3_FTP_Download/FeatureServer/0`                 |
| Address suggestions | `https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/MASSMAPPER_COMPOSITE/GeocodeServer`                   |

These are the service endpoints used by the code, not a claim of an externally guaranteed uptime, request allowance, or update schedule. The ArcGIS Experience webpage is not treated as the API.

Available parcel attributes include address/town/ZIP, assessment identifiers, footprint/LOC_ID, owner and mailing address, use classification, assessed value and fiscal year, building/residential area, year built, land area, and recorded units where supplied. Missing fields remain missing. Assessed value is not a market price or project value, and recorded units do not establish the number of residents.

### 5.4 Detailed assessor enrichment

The detailed assessor pilot covers **Chelmsford (town ID 56)** and **Lowell (160)** through their Vision Government Solutions sites. The current adapter performs an address lookup through the site's `async.asmx/GetDataAddress` endpoint, then fetches and parses a matched `Parcel.aspx` card.

This is a website adapter, not an implemented official bulk assessor feed. It cross-checks assessment and address identity and accepts a unique match. It returns `found`, `unmatched`, `ambiguous`, or `unavailable`; it does not silently use a nearby property.

The extracted record can contain heating fuel/type, assessor sections/tables, media links, source URL, and retrieval timestamp. Building-specific fields depend on what that municipality actually publishes. A single building's heating data must not be presumed to describe every apartment.

The adapter limits response sizes, uses an eight-second lookup timeout, coalesces simultaneous requests, limits pending lookups, and maintains a bounded in-memory cache. Found records cache for 30 minutes; non-found responses cache for one minute. These caches are per process, not shared durable caches across hosting instances.

### 5.5 Incoming inquiry operations

Inquiries can be reviewed, searched, imported/exported, qualified, or archived. Their contact information, notes, source, and activity remain associated with the underlying lead record. Opening estimation for an inquiry can create a pending intake before the parcel is known; the property must then be matched explicitly.

Conversion selects the workflow and initial pipeline information. The backend conversion updates placement and workflow together. Rejecting/archiving an inquiry does not constitute conversion into an active lead.

## 6. Property estimation

### 6.1 Purpose and entry points

The dedicated page is called Property Estimation in the interface, while several internal files, SQL functions, and routes retain `evaluation` names for compatibility. Both Property Explorer and Incoming Inquiries converge on this page.

Opening a new supported property collects source data, evaluates available packages, and automatically saves a preliminary result. A processing view is shown while generation/save/loading is pending. Missing engineering or household information can produce a saved **Needs review** result rather than invented figures.

Opening an existing estimate loads its saved snapshots. It does not automatically recompute prices or savings simply because the page was viewed or a PDF was requested.

### 6.2 Identity, duplicate prevention, and history

The estimate identity is **organization + assessment key + canonical household/unit key**. Unit labels such as equivalent apartment prefixes are normalized. The database's unconditional unique constraint includes archived records.

- One household container holds multiple versions; recalculation is a revision, not another active estimate.
- Stable request IDs recognize retries and avoid duplicate saves.
- Expected-version checks reject stale competing revisions.
- A different identified apartment can have its own estimate.
- An unresolved multifamily record may be retained as a building screening; that is not an apartment-level assessment.
- Archive retains the estimate, its identity reservation, and history. Restore is required before revision.
- Permanent deletion is available for archived estimates after confirmation and deletes estimate history while preserving a linked Lead.
- Removing a saved-property shortlist entry is separate from deleting an estimate.

### 6.3 Automatically populated inputs and corrections

The editor fills available area, fuel, and heating-type values from the saved effective property data. Area preference is a unique assessor living/finished-area entry, then MassGIS residential area, then building area as an explicitly labeled proxy.

Users update missing or inaccurate details rather than re-entering the entire property. Unchanged prefilled values are not turned into manual corrections. Corrections retain a source note and are saved with a revision; original GIS and assessor snapshots remain available. Prior corrections carry forward during recalculation.

GIS does **not** supply verified resident count, actual income, electricity tariff, bills, air leakage, equipment condition, panel capacity, or a complete room-by-room heating load. The CRM does not infer household size from recorded building units.

### 6.4 Heating recommendations and equipment packages

The automatic engine uses configured packages assembled from the existing proposal catalog. A package is excluded if any of its required catalog components is unavailable.

Current package families include Bosch supplemental wall-mounted systems, Fujitsu multi-zone scenarios, Bosch heat-pump/new-furnace alternatives, and Bosch heat-pump additions that retain the existing gas furnace. This is a bounded package library, not an unrestricted engineering equipment selector.

Default recommendation behavior:

1. Recorded gas forced-air heating supports a **conditional ducted addition retaining the furnace**.
2. Otherwise, supplemental ductless options allow existing heating to remain without presuming reusable ducts.
3. Within the applicable candidates, modeled heating coverage ranks first and lower installed cost breaks ties.
4. Without a supported energy cohort, an available candidate is clearly a provisional budget option; missing savings stay unavailable.
5. Furnace/coil/control compatibility, actual capacity, zone layout, ducts, and electrical scope require confirmation.

Whole-home replacement appears as a separate design alternative. The code does not relabel a partial-coverage scenario as a fully designed whole-home replacement. Final selection needs load calculations and confirmed distribution/site requirements.

Users can compare available package options and save another selection. That selection is stored as a revision using authoritative saved prices, so reopening and PDF export can reproduce it. Previewing an unsaved alternative prevents exporting it as though it were the saved choice. This is package selection; it is not a general-purpose automatic design editor for arbitrary matched components.

### 6.5 Cost calculation

Equipment and catalog labor reuse the proposal pricing helpers, organization cost overrides, equipment margin, and labor rate. An explicit installation allowance is added for uncertain materials, electrical connection, permits, commissioning, and additional labor scenarios.

```text
equipment retail = sum(quantity × retail unit price)
catalog labor = sum(quantity × labor hours) × labor rate
installed budget range = equipment retail + catalog labor + allowance range
```

Conditional components and excluded upgrades are disclosed. Panel upgrades, heat-pump water heaters, and oil-tank removal are not automatically charged or assumed covered for every home.

### 6.6 Annual operating-cost and savings scenarios

Automatic method ID: `automatic-heating-screen-v1`.

The bundled energy reference contains **6,656 simulated Massachusetts homes**, identified as `resstock-2025.1-amy2018-ma-v1`. It represents simulations using AMY2018 weather and stock circa 2018, not meter readings from the selected home.

The implemented detailed modeling pilot requires a single-household scope, supported area/fuel data, and Lowell or Chelmsford. Matching uses fuel, detached-home characteristics, floor-area similarity, vintage where available, and recorded distribution/heating type. It prefers Middlesex County when enough records exist, otherwise expands to statewide comparables. Fewer than 50 comparable records or an effective weighted sample below 50 withholds savings.

The model scales heating demand by area, applies saved reference fuel/electricity prices, and compares heating-coverage and seasonal COP scenarios. Supplemental coverage assumptions are 25/35/50%; other package scenarios use 50/65/80%, bounded by nominal capacity versus modeled peak load. COP sensitivity is 2.0/2.5/3.0. New-furnace dual-fuel scenarios additionally assume a 97% backup furnace; retained-furnace scenarios do not credit the existing furnace with that new efficiency.

Outputs are weighted scenario ranges with a median. They are **not calibrated confidence intervals**, an actual bill forecast, or a Manual J report. Negative savings are retained. Payback is withheld when the savings range is not consistently positive. Cooling, hot water, solar credits, financing, incentives, maintenance, and future price changes are outside the automatic heating-only model.

### 6.7 Permanent household-income PDF reference

`src/data/household-income.json` permanently stores **108 ZIP/place rows**, household-size ranges, source-page references, and review flags. Its metadata identifies `pdf-reference-v1`, marks verification as **unverified**, and does not establish an effective year or program.

The lookup checks ZIP, compatible town/place labels, and a provided household size. Supported size matching is 1–8; absent size, unknown location, conflicting place, or flagged rows return an explicit non-match/review state.

This dataset supplies reference ranges in the manual estimate path and in the automatic estimate's Income & ZIP screening panel. Resident count can be saved or cleared as an estimate revision. The panel labels valid listed ZIP/town matches **Qualified · ZIP screening**, missing ZIP coverage **Not qualified · ZIP screening**, and conflicting/source-flagged matches **Needs review**. These are internal list-based screening labels; actual income/program qualification remains unconfirmed. Covered locations show all eight annual reference ranges, while missing coverage shows a concise explanation. Source extraction was checked against all 108 PDF rows; program validity remains unverified. The reference does **not** reveal actual income, certify Turnkey eligibility, or drive automatic energy savings. That calculation uses property/heating data and simulated-home references instead. Household size can remain blank without blocking an otherwise saveable estimate. Move to Leads defaults to General Rebates while retaining explicit workflow selection.

### 6.8 Legacy/manual estimates

Previously saved manual estimates remain separate payloads under `manual-operating-costs-v1`. Their calculation uses explicitly supplied current/proposed annual costs, scope line items, and verified incentive evidence:

```text
annual savings = current annual operating cost − proposed annual operating cost
net investment = installed price − verified incentives
simple payback = net investment / positive annual savings
```

Manual and automatic payloads share version storage but retain their own calculation basis. Preliminary estimates never become actual proposals automatically.

### 6.9 Review, PDF, and lead handoff

The PDF review step exposes missing information and allows corrections or continuation with available data. Direct jsPDF generation outputs branding, property specifications, equipment quantities and retail prices, labor, allowances, supported financial figures, version/date, and concise qualifications. Supplier costs and margin percentages are not intended as client-facing PDF content. Direct export avoids browser-added URL headers; proposal/agreement printing uses a separate document path.

Move to Leads converts the original inquiry where possible, or uses contact matching to link/create a lead from a property-derived estimate. Contact matching avoids unnecessary duplicate leads. The estimate retains its association and shows Open Lead after successful handoff.

## 7. Leads, pipelines, and installation workflows

### 7.1 Pipeline management

Lead lists support search, pagination, service/status/owner/stage filters, CSV operations, and detail navigation. Lead details expose editable contact/service/value data, notes, status updates, tasks, and an activity timeline. Standard sales statuses are New, Contacted, Qualified, Quoted, Won, and Lost. A lost outcome can carry a reason.

The central pipeline helper treats New, Contacted, Qualified, and Quoted as open. Pipeline value sums their recorded estimated values; it is not recognized revenue. Intake placement filtering remains separate.

Lead deletion uses the application's deleted-record handling; it should not be equated with deleting a global Auth account or every associated business artifact. Specific permanent estimate deletion has its own dedicated operation.

### 7.2 General Rebates default stages

1. Assessment.
2. Manual J — optional in this workflow.
3. Create a Proposal.
4. Coral Instant Rebates.
5. Sign Contract.
6. Apply for Mass Save HEAT Loan.
7. Apply for Permits.
8. Send Material Order to Supplier.
9. Scheduling.
10. Install and Commissioning.
11. Inspections Scheduled.
12. Inspections Completed.

### 7.3 Turnkey default stages

1. Assessment.
2. Manual J — required.
3. Create a Proposal.
4. Sign Disclosure and Documents.
5. Sign Proposal.
6. Send Signed Proposal and Disclosure to HPC.
7. Send Documents and Proposal to Energy Hero.
8. Mass Save Funding Approved by HPC.
9. Apply for Permits.
10. Send Material Order to Supplier.
11. Scheduling.
12. Install and Commissioning.
13. Inspections Scheduled.
14. Inspections Completed.
15. Send Installation Photo to HPC for Funding Release.

These are operational tracking stages. Their names do not mean the CRM sends documents to HPC/Energy Hero, orders materials, obtains a permit, files a Coral rebate, or receives a funding decision through an implemented integration.

### 7.4 Stage controls and custom workflows

Administrators manage stage names, descriptions, order, colors, durations, and eligible additions/removals independently per workflow. Settings can add named custom workflows, initially copied from General Rebates defaults. Each workflow must retain exactly one proposal-creation stage; Turnkey must retain required Manual J. Stages in active use cannot simply be removed. The last stage marks completion.

Workflow transitions enforce configured required stages and restricted administrative steps. Material ordering and scheduling remain Admin/Super Admin-only even if customization tries to remove the restriction. Installation/commissioning and inspection steps are also admin-restricted in the defaults. Each Turnkey lead has one partner (Energy Hero by default or Colt Home Services) shared by both handoff steps. Admins can assign an external installer with name, company, contacts, license reference and installation scope without changing the lead's workflow or stage history. Deadlines use stage start, configured duration, and any explicit due date; warning, overdue, and severe states drive badges and operations views. Date strings and browser-local rendering warrant timezone checks during deployment.

Legacy Whole-Home definitions remain in compatibility/history code so older records are interpretable. They are no longer offered as an active workflow choice. Migration 0023 contains the previously approved one-time assignment of two named legacy records; it must be reviewed before execution. Normal lead details do not expose reassignment.

### 7.5 Contact activity and audit trail

Structured interactions support calls, texts, and visits with permitted outcomes and optional notes. The interaction's happened-at timestamp is kept in metadata; `created_at` remains when the CRM recorded it. Backdated interactions therefore retain their audit trail. Author names/avatars are resolved through shared profile lookups using stored IDs.

## 8. Proposals, pricing, and documents

### 8.1 Creation and ongoing editing

The Proposals page is a saved quotation library. Its create action directs the user to select a lead. New creation is eligible only when:

- The user has proposal creation permission.
- The lead belongs to the workspace, is not deleted, and is in the converted pipeline.
- A configured workflow is assigned.
- The current stage is the proposal stage, identified by `proposal` or the stage's `proposalStage` flag.

Direct new-builder links without an eligible lead display guidance. A new lead context initializes a fresh draft instead of inheriting another lead's browser draft. Existing saved proposals remain accessible after stage advancement, including legacy unlinked proposals. Their existing lead association cannot be changed through an edit.

### 8.2 Four builder steps

1. **Customer:** homeowner/contact, installation location, and project details.
2. **Equipment:** catalog items, quantities, add-ons, and labor scope.
3. **Incentives & Options:** configured rebate/tax-credit choices, payment and financing assumptions.
4. **Review & Contract:** quotation presentation and Massachusetts agreement/print output.

The builder supports a single option or Good/Better/Best tiers, a selected tier, notes, dates, deposit percentage, cash/HEAT-loan/other-loan financing fields, and representative/company branding. Local storage provides draft convenience; a server save is the organization record. Browser drafts should not be treated as backups.

### 8.3 Shared pricing rules

```text
retail unit price = cost / (1 − margin percentage / 100), rounded to cents
equipment total = sum(retail unit price × quantity)
labor hours = sum(line labor hours × quantity)
labor total = labor hours × configured labor rate
subtotal = equipment total + labor total
net amount = max(subtotal − configured incentives, 0)
deposit = subtotal × deposit percentage / 100
```

Fixed retail custom lines can bypass margin-derived unit pricing. Outdoor unit BTU totals drive nominal tonnage in pricing helpers. HEAT-loan and other-loan payments use configured limits, terms, and interest assumptions.

Proposal helpers include whole/basic/partial rebate settings and a federal-credit calculation option. **These are application settings, not automatic validation of current law or program eligibility.** Some defaults are legacy values. A responsible administrator must verify applicable program year, equipment eligibility, caps, utility territory, and evidence before presenting incentive-adjusted prices. Automatic property estimates intentionally exclude unverified incentives.

### 8.4 Storage and document behavior

Proposals, catalog customization, and pricing settings currently live under the organization's JSON `theme` field. A proposal save compares the organization snapshot to reject conflicting concurrent changes. This protection is not implemented uniformly across every other JSON-setting write path.

Proposal and agreement documents use shared branding and browser print styling. Property estimate PDFs use direct jsPDF export. There is no implemented payment collection, electronic-signature provider, supplier order API, or rebate-submission API simply because those concepts appear in a document or workflow stage.

## 9. Tasks, communication, and notifications

### 9.1 Tasks

Tasks belong to leads and include title, due date, open/done state, creator, and assignments. Multi-user assignment stores `assignee_ids`, while the earlier single `assigned_to` field remains for compatibility. Assigned people are validated against eligible workspace members.

Users can create/edit/delete tasks subject to access controls, complete them, and see personal or team lists grouped into overdue, today, and upcoming. The current open-task list query is bounded to 200 records; it is not an unlimited task export. New assignments generate per-recipient notification records. Older schemas fall back to single-assignee behavior or an unavailable state where supported.

### 9.2 Workspace chat

Chat provides bubble-style messages, a General workspace conversation, additional named rooms, member mentions, and a mentions filter. Authors can edit/delete their own messages; edited messages show an indicator and deleted messages are represented by deletion state rather than normal message content. Edits carry concurrency information.

Messages allow up to 4,000 characters and 20 mentioned user IDs; history loads in pages of 40. Sending uses request IDs to recognize retries. The membership-aware SQL policies and RPCs enforce room/workspace/author restrictions.

Chat currently **polls** messages approximately every five seconds and room/member information every 30 seconds. It is not a Supabase Realtime subscription implementation. Attachments, private direct messaging, threads, reactions, typing indicators, and participant read receipts are not established features of the current chat module.

### 9.3 System notifications

The notification bell combines:

- Task assignments.
- Lead assignments.
- Chat mentions.

Notifications have recipient-scoped read state, unread counts, pagination, and destination navigation. The feed refreshes roughly every 30 seconds. Mark-all-read uses a cutoff timestamp so newly arriving events are not inadvertently consumed. Task completion and removed/deleted references affect feed visibility.

These are in-app notifications. They are not a general email, SMS, operating-system push, or arbitrary workflow-event broadcast service.

### 9.4 Workspace search

Global search, including the Ctrl/Cmd+K command-style interface, searches permitted leads, inquiries, tasks, proposals, and estimation records. The server validates a 2–100 character term, escapes filter characters, scopes queries to the organization, checks module permissions, and returns bounded result groups. It is not statewide GIS search or an external search index.

## 10. Accounts, teams, and permissions

### 10.1 Login, recovery, and profile

Supabase Auth manages email/password sign-in, sessions, token refresh, and password recovery. Authenticated workspace routes are client-rendered and check the current browser session before entry. Server functions independently validate the user's authentication.

Account settings edit display name and avatar; sign-in email is displayed, not a general email-change workflow. Avatar uploads accept JPEG, PNG, or WebP up to 2 MB, validate signatures, and use user-scoped object paths in `profile-avatars`. Shared profile resolution and query invalidation propagate updates across supported author/member displays; other clients see changes as their data refreshes. Historical IDs remain stable.

### 10.2 Manual team invitations

The current invitation model is administrator-generated links delivered privately by the admin, without requiring SMTP for invitation delivery.

1. An authorized inviter enters the intended name/email and permitted role.
2. The server creates an organization invitation and returns the raw link once.
3. The database stores a SHA-256 token hash; tokens expire after seven days and are single-use.
4. The token is carried in the URL fragment and submitted to acceptance endpoints.
5. A genuinely new recipient chooses a password. Existing recipients authenticate as the matching account.
6. Membership, assigned role, and token consumption are accepted transactionally.

Generating the manual link does not itself create an Auth user or membership. New-account creation occurs on valid recipient registration. Manual link delivery is the trust mechanism; it is not proof of mailbox ownership through an emailed verification message. Regenerating a link invalidates the previous manual invitation token.

### 10.3 Member removal versus account deletion

Removing a member removes that organization's access, revokes relevant pending invitations, and cleans up supported lead/task assignments and per-user overrides. It intentionally keeps the global Auth user and memberships in other organizations. An Auth row remaining after member removal is therefore expected.

Some cleanup is multi-step rather than one transaction. Persistence errors and refreshed lists matter; an administrator should not assume every cleanup step completed solely because an initial action succeeded.

### 10.4 Roles

Database base roles are `admin` and `sales`. Application role definitions expand this into Super Admin, Admin, Manager, Sales, Viewer, and configured custom roles. Effective permissions can include per-member proposal-access overrides. Super Admin has full workspace access through a protected service-only grant. Admin retains CRM operations and customer-facing prices, but not organization financial totals, wholesale costs, margins, or profit. Financial and catalog-management permissions are reserved for Super Admin; custom Admin-based roles cannot bypass this boundary. Migration 0024 bootstraps the approved existing account and protects raw organization settings/member-role writes. See [access and installation release notes](docs/access-and-installation.md) for the role matrix and deployment checks.

Permission families cover Leads, Inbox, Team, Settings/Audit, API Keys, and Proposals/Catalog. Property and estimate service-only operations additionally check active membership, organization state, and relevant permissions. Chat uses its own joined-member database access checks. A visible menu or client-side hidden button is not the only authorization layer.

Platform-admin records and organization-management server helpers also exist. They should not be confused with a separately implemented full platform-administration UI; the current route inventory primarily exposes organization workspaces.

## 11. Dashboard and reporting

The dashboard combines recorded pipeline values and statuses with operations data such as overdue stages, due-today/upcoming tasks, pending follow-ups, and workflow-stage distributions. It uses existing aggregates rather than invented trends or comparison percentages. Configured custom workflow names and stages participate in reporting; unassigned records are identified as requiring assignment.

The Customers page currently queries won leads. It does not create a second customer row. One observed display limitation: its column labeled **Won on** currently renders the lead's `created_at`, not a distinct won-event timestamp. Do not rely on it as an actual closing-date report until corrected.

Proposal-library monetary summaries use default proposal settings when recomputing totals in that page, rather than a verified immutable financial-reporting snapshot. Treat these as application summaries, not accounting-grade revenue or profit reports.

## 12. Technical architecture

### 12.1 Stack

| Layer                    | Implementation                                                                         |
| ------------------------ | -------------------------------------------------------------------------------------- |
| UI                       | React 19, TypeScript, Tailwind CSS 4, Radix primitives, Lucide icons, Sonner feedback. |
| Application framework    | TanStack Start and TanStack Router file-based routes.                                  |
| Data fetching            | TanStack Query and authenticated server functions.                                     |
| Forms/validation         | React Hook Form and Zod; validation also exists on server boundaries.                  |
| Maps/geometry            | Canvas, MassGIS ArcGIS feature data, and Turf helpers.                                  |
| Charts                   | Recharts over existing aggregate data.                                                 |
| Assessor parsing         | Server-side fetch plus parse5.                                                         |
| Estimate PDFs            | jsPDF, dynamically loaded for export.                                                  |
| Persistence/Auth/Storage | Supabase PostgreSQL, Auth, and Storage.                                                |
| Build/hosting            | Vite 8, Nitro, configured Vercel output.                                               |
| Tests                    | Vitest and server/component/helper regression tests.                                   |

The exact installed dependency versions should be determined from the lockfile rather than assuming package.json ranges are exact pins.

### 12.2 Request lifecycle

```mermaid
flowchart LR
    U[React page or component] --> Q[TanStack Query / mutation]
    Q --> F[Validated server function]
    F --> A[Authentication and organization permissions]
    A --> DB[Supabase data/RPC]
    A --> GIS[Bounded property-source request]
    DB --> R[Scoped result or explicit error]
    GIS --> R
    R --> Q
    Q --> U
```

User-session clients respect database RLS. Server-only service-role clients can bypass RLS, so the access checks before those calls are essential. Server modules hold integration and privileged database work; pure normalization, identity, pricing, pipeline, and geometry helpers remain independently testable.

The custom `src/server.ts` wrapper normalizes catastrophic SSR failures into an application error page. It is an error-handling layer, not an external monitoring/alerting service.

### 12.3 Repository layout

```text
src/routes/                 Page routes, authentication screens, public API route
src/components/app/         CRM feature components and workspace shell
src/components/proposals/   Equipment builder, documents, agreement and wizard UI
src/components/ui/          Shared interface primitives
src/lib/                    Business helpers, server functions and domain modules
src/lib/proposals/          Catalog, pricing, types, validation and browser draft store
src/integrations/supabase/  Browser/server clients and authentication middleware
src/data/                   Permanent income and heating reference datasets
db/migrations/              Additive SQL migrations
db/recovery/                Guarded replacement-project recovery material
docs/                       Focused implementation, setup and audit notes
scripts/                    Reference-data preparation tooling
public/                     Static branding and other public assets
supabase/                   Supabase development configuration
```

Generated output directories such as `.vercel`, `.output`, and `.tanstack`, and local scratch/recovery files are not the canonical source of business rules.

## 13. Database and identity model

### 13.1 Main records

| Table/view                      | Responsibility                                                                    |
| ------------------------------- | --------------------------------------------------------------------------------- |
| `auth.users`                    | Provider-managed login identities; separate from workspace membership.            |
| `profiles`                      | Display names and avatar references keyed by Auth ID.                             |
| `platform_admins`               | Platform-administration identities.                                               |
| `organizations`                 | Workspace identity, state, branding, and JSON configuration.                      |
| `organization_members`          | Workspace membership, base role, and acceptance state.                            |
| `organization_roles`            | Custom-role schema; effective role/config helpers must also be consulted.         |
| `organization_invitations`      | Private manual-invitation hashes and lifecycle.                                   |
| `leads`                         | Intake/pipeline records, contact data, value, owner, sales status, and placement. |
| `lead_notes`                    | Lead notes linked to author and organization.                                     |
| `lead_activities`               | Recorded actions and structured contact/event metadata.                           |
| `lead_tasks`                    | Lead-linked tasks and multi-user assignments.                                     |
| `task_assignment_notifications` | Per-assignee task notification/read state.                                        |
| `property_prospects`            | Saved external-property shortlist records.                                        |
| `property_evaluation_intakes`   | Pending property/inquiry estimation and handoff associations.                     |
| `estimate_households`           | Unique estimate household identity, latest version, archive and lead links.       |
| `household_estimate_versions`   | Append-oriented calculation snapshots and request IDs.                            |
| `property_evaluation_queue`     | Combined pending intake and saved-estimate listing.                               |
| `chat_rooms` / `chat_messages`  | Workspace rooms, messages, mentions, edit/delete state.                           |
| `workspace_notifications`       | Lead-assignment and mention notification records.                                 |
| `workspace_notification_feed`   | Combined recipient feed including task notifications.                             |
| `organization_api_keys`         | Hashed integration keys, prefixes, usage, and revocation.                         |
| `api_rate_limits`               | Public API throttling records.                                                    |
| `api_idempotency_keys`          | Stored submission responses for request replay.                                   |
| `audit_log`                     | Recorded database/application audit events where configured.                      |

### 13.2 Organization JSON storage

Several major features use `organizations.theme` JSON rather than independent normalized tables:

- `workflow_config`: track stages, custom workflow names, sales-status definitions, and deadlines.
- `lead_workflows`: per-lead workflow type, current stage, dates, and stage history.
- `proposals`: saved quote objects keyed by proposal ID.
- `proposal_settings`: company/representative, margin, labor, incentives, financing and cost settings.
- `custom_equipment`, `deleted_equipment_ids`: catalog extension/hiding.
- `custom_roles`, `member_roles`, `proposal_access`: effective application access configuration.
- Branding/theme values.

Backing up only the `leads` table will therefore miss proposals, workflow history, and substantial configuration. This shared JSON row is also a scaling/concurrency concern as the workspace grows.

### 13.3 Identity boundaries

```mermaid
erDiagram
    AUTH_USER ||--|| PROFILE : displays
    AUTH_USER ||--o{ ORGANIZATION_MEMBER : joins
    ORGANIZATION ||--o{ ORGANIZATION_MEMBER : contains
    ORGANIZATION ||--o{ LEAD : owns
    LEAD ||--o{ LEAD_TASK : has
    LEAD ||--o{ LEAD_ACTIVITY : records
    ORGANIZATION ||--o{ ESTIMATE_HOUSEHOLD : owns
    ESTIMATE_HOUSEHOLD ||--o{ ESTIMATE_VERSION : preserves
```

This is a conceptual diagram, not a full foreign-key schema. For example, proposals and lead workflow objects are JSON members, and some lead/estimate links are optional. Auth IDs must remain stable during recovery to preserve assignments, authorship, membership, and profile relationships.

## 14. Public integration API and CSV

### 14.1 Lead submission API

`POST /api/public/v1/leads` accepts a JSON lead body with a required name and at least email or phone. Supported fields include address, service type, status, source, estimated value, and notes according to shared Zod validation.

- Authentication: `x-api-key` header.
- Optional replay control: `idempotency-key` or `x-idempotency-key`, 8–128 permitted characters.
- Current rate limit: 60 requests/minute per key.
- New record response: HTTP 201 with ID, creation timestamp, and `duplicate: false`.
- Existing matching lead: HTTP 200 with existing ID and `duplicate: true`.
- Invalid input/key/rate-limit/unavailable infrastructure: structured errors and relevant HTTP statuses.

API keys are generated by an administrator, shown once, hashed in storage, and revocable. This is intended as a **server-to-server** integration: a permissive CORS response is not permission to expose the key in a public website bundle.

Placement depends on the database pre-lead guard and normalized source. Known intake sources include website, CSV import, pre-lead, inquiry, and import. Integrators should use the intended intake sources; an arbitrary source label is not proof that every submitted record will enter the same placement path.

### 14.2 CSV and duplicate handling

CSV helpers support quoted fields, escaped quotes, CRLF, normalization, and export safety. Current import limit is 500 rows. The declared columns include name, email, phone, address, service type, status, source, estimated value, notes, owner email, and installation stage.

CSV import and public API share the duplicate rule: an active record in the **same organization** with the same case-insensitive email or matching phone representation. Source normalization produces lowercase dash-separated labels. Duplicate lookup is not a global identity merge and is not a database-wide unique contact constraint; simultaneous imports/submissions still deserve concurrency testing.

## 15. Environment, deployment, and migrations

### 15.1 Configuration inventory

| Variable                        | Intended use                                                | Exposure                                             |
| ------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------- |
| `VITE_SUPABASE_URL`             | Browser's Supabase project URL.                             | Public build-time configuration.                     |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Preferred browser public key.                               | Public; relies on appropriate RLS.                   |
| `VITE_SUPABASE_ANON_KEY`        | Legacy browser public-key alternative.                      | Public; not a service-role credential.               |
| `VITE_SUPABASE_PROJECT_ID`      | Project reference used where applicable.                    | Public configuration, not a replacement for URL/key. |
| `SUPABASE_URL`                  | Server project URL.                                         | Server environment.                                  |
| `SUPABASE_PUBLISHABLE_KEY`      | Server public/RLS client key.                               | Server environment, public-key privilege.            |
| `SUPABASE_SERVICE_ROLE_KEY`     | Privileged database/Auth/Storage operations.                | Secret, server-only.                                 |
| `APP_URL`                       | Canonical application origin for generated links/callbacks. | Server configuration.                                |
| `VERCEL` / `NITRO_PRESET`       | Hosting/build output selection.                             | Deployment/runtime configuration.                    |

Client and server must point to the same Supabase project. `VITE_` values are bundled at build time; changing them requires a rebuild/redeployment. Never place a service-role secret in a browser-prefixed variable.

Observed code still contains fallback Supabase project/public-key configuration. Explicit configuration is therefore important: unset variables may select a historical project rather than fail immediately. This report deliberately does not reproduce keys or project-specific fallback values.

### 15.2 Local commands

Use the repository's existing dependency manager/lockfile consistently. A Bun lockfile is present; README uses Bun. Node/npm scripts are also available.

```sh
bun install
bun run dev

# Equivalent script names when using npm with an installed dependency tree:
npm run dev
npm run typecheck
npm test
npm run build
npm run preview
```

Use the actual development server port it reports; do not assume localhost 8080 for every session. Configure `APP_URL` accordingly. Do not commit `.env`, recovery environment files, service keys, private exports, or recovery links.

### 15.3 Migration inventory

Apply reviewed additive SQL in the user's Supabase SQL Editor. There are **two different files prefixed 0006**; both matter. Migration filenames and their contents, not just a numeric prefix, define the schema.

| Migration                                 | Main addition/change                                                                                                                               |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0001_servn_init.sql`                     | Base organizations, users/profiles, leads, API/audit infrastructure and policies; review seed/setup content before use.                            |
| `0002_leads_lost_reason.sql`              | Lost-outcome reason.                                                                                                                               |
| `0003_leads_owner_qualified.sql`          | Lead ownership/qualification changes.                                                                                                              |
| `0004_lead_tasks.sql`                     | Lead tasks.                                                                                                                                        |
| `0005_quick_activity_guards.sql`          | Structured contact/activity safeguards.                                                                                                            |
| `0006_custom_roles_and_permissions.sql`   | Role-related schema and policy work.                                                                                                               |
| `0006_org_theme.sql`                      | Organization JSON configuration storage.                                                                                                           |
| `0007_lead_workflow_and_installation.sql` | Historical workflow/installation support.                                                                                                          |
| `0008_manual_team_invitations.sql`        | Private manual invitation lifecycle.                                                                                                               |
| `0009_property_prospects.sql`             | Saved property shortlist.                                                                                                                          |
| `0010_household_estimates.sql`            | Household estimate containers, versions, transactional append.                                                                                     |
| `0011_workspace_chat.sql`                 | Rooms/messages and chat access.                                                                                                                    |
| `0012_user_profiles.sql`                  | Avatar/profile support and storage validation.                                                                                                     |
| `0013_chat_message_actions.sql`           | Author edit/delete operations.                                                                                                                     |
| `0014_prelead_workflow_conversion.sql`    | Transactional conversion into a selected workflow.                                                                                                 |
| `0015_task_assignees.sql`                 | Multi-user tasks and assignment notices.                                                                                                           |
| `0016_prelead_placement.sql`              | Explicit intake/pipeline placement and conversion update.                                                                                          |
| `0017_property_evaluations.sql`           | Pending estimation intakes and combined queue.                                                                                                     |
| `0018_evaluation_actions.sql`             | Archive/restore/handoff associations.                                                                                                              |
| `0019_evaluation_delete.sql`              | Permanent archived-estimate deletion, retaining linked Lead.                                                                                       |
| `0020_workspace_notifications.sql`        | Mention/lead notifications and combined feed.                                                                                                      |
| `0021_automatic_evaluation_status.sql`    | Atomic automatic save and accurate queue status.                                                                                                   |
| `0022_estimate_archive_guard.sql`         | Database-level archive guard for new estimate revisions.                                                                                           |
| `0023_lead_proposal_workflows.sql`        | Custom-workflow conversion and approved one-time legacy assignments. Its historical reassignment RPC is not exposed by the current normal lead UI. |

Do not blindly rerun installers or assume a successful older migration includes later files. Missing optional tables/RPCs often return explicit unavailable/migration guidance; graceful degradation is not equivalent to full functionality without those migrations.

### 15.4 Hosting and domain changes

The Vite/Nitro configuration produces Vercel output. Hosting must have the matching browser and server Supabase variables and canonical `APP_URL`.

Production `APP_URL` requires HTTPS and rejects loopback origins. Generated links do not intentionally fall back to an arbitrary incoming request Host. Moving to a custom domain should consist of hosting/DNS/HTTPS setup, updating `APP_URL`, and redeployment, plus Supabase Site URL and exact callback allowlist updates where email recovery/callbacks are used.

Keep old invitation origins reachable until outstanding links expire or are replaced. Sessions are origin-specific, so users may need to sign in on the new domain. Configured domains and live aliases must be checked in the hosting dashboard; this document is not a verification of the current live deployment.

### 15.5 Recovery and backups

The repository contains a guarded replacement-project installer and recovery notes under `db/recovery`. It is not a universal backup of all production state and should not be run against a populated destination casually.

A complete recovery plan includes CRM tables, organization JSON, Auth identities, relevant Storage objects, RLS/RPCs/triggers, environment variables, callback settings, and any email provider configuration. API exports do not automatically include passwords, sessions, MFA information, managed-provider settings, or every schema. Preserve Auth UUIDs and use supported password recovery where hashes cannot be restored.

Private data exports and restoration material should remain outside shared source control. Review migration hashes and bundle coverage rather than assuming a historical recovery bundle is current through 0023.

## 16. Reliability, security, and performance

Implemented mechanisms include:

- Authentication middleware and organization-aware permission checks on server functions.
- Database RLS and narrowly granted SQL functions for several sensitive workflows.
- Active/joined membership checks for property services and chat-specific checks.
- Hashed invitation/API secrets and scoped invitation acceptance.
- Request-ID replay handling and optimistic versions for estimates/messages where implemented.
- Atomic conversion/estimate handoff functions and archive guards.
- Optimistic organization-snapshot writes for workflow settings and proposal saves.
- Bounded parcel queries, timeouts, source identity verification, assessor caching, and ambiguity handling.
- Paginated estimate history and lazy PDF loading instead of rendering every historical document.
- Avatar type/signature/size checks and user-scoped paths.
- Explicit public API validation, rate limits, and replay responses.
- Up-front Vite optimization of UI primitive packages to reduce stale dependency-module errors.

Important boundaries: service-role calls bypass RLS; they require correct server authorization. Not every legacy role-loader path performs equally strict active/joined checks, and not every JSON-setting write is concurrency-protected. These are reasons to keep access/concurrency regression coverage, not to claim uniform guarantees the code does not provide.

## 17. Current limitations and review findings

| Area                   | Current boundary or finding                                                                                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Deployment state       | Local implementation and migration presence do not prove production rollout.                                                                                                         |
| Engineering            | Automatic estimates are screening scenarios, not Manual J or final equipment design.                                                                                                 |
| Data coverage          | Detailed assessor adapter and energy modeling pilot focus on Lowell/Chelmsford; full statewide enrichment is not implemented.                                                        |
| GIS meaning            | A parcel, assessment, building, household, unit, and resident count are different concepts.                                                                                          |
| Income                 | The ZIP/household-size PDF reference is unverified and does not reveal actual household income or eligibility.                                                                       |
| Equipment              | Recommendations use a bounded package catalog; compatibility and field measurements remain conditional.                                                                              |
| Whole-home replacement | Presented as a design alternative; a confirmed fully priced design is not generated solely from GIS.                                                                                 |
| Incentives             | Proposal defaults can be legacy; current program rules and verified eligibility need review.                                                                                         |
| Financial accuracy     | Savings can be negative; proposal summaries are not accounting reports or reconciled actual bills.                                                                                   |
| Customer date          | The current Won on display uses creation time rather than a dedicated closing timestamp.                                                                                             |
| Data storage           | Proposals, workflow histories and several settings share a growing organization JSON row.                                                                                            |
| Concurrency            | Some writes use compare-and-set; others still need stronger shared-row concurrency handling.                                                                                         |
| Search                 | Bounded database/string matching, not a dedicated full-text/indexed search service.                                                                                                  |
| Duplicate contacts     | Shared application lookup is not a complete transactional database uniqueness strategy.                                                                                              |
| Chat/notifications     | Polling, with no established push/email delivery, threads, or chat attachments.                                                                                                      |
| Email                  | Manual invitations work without SMTP; password-recovery delivery still depends on Supabase/email configuration and limits.                                                           |
| Program integrations   | Workflow labels are tracking steps, not implemented Coral/HPC/utility/supplier integrations.                                                                                         |
| Legacy/manual leads    | Direct manual entry and old records can lack assigned conversion workflows; normal lead details intentionally do not permit workflow reassignment.                                   |
| Custom sales statuses  | Settings can hold additional status definitions, but core lead validation/database statuses remain the six standard values; an added label is not proof of an end-to-end new status. |
| Source adapters        | Vision HTML/lookup changes can break parsing; caches are per instance and transient.                                                                                                 |
| Environment            | Fallback Supabase configuration remains in source; explicit same-project configuration is essential.                                                                                 |
| Documentation          | Older README/planning documents can describe retired behavior; current code and this dated report take precedence for this snapshot.                                                 |

Recommended follow-on work, without changing current scope:

1. Verify applied migrations and authenticated end-to-end behavior in staging before deployment.
2. Remove historical project fallbacks and standardize fail-closed active-membership checks where gaps remain.
3. Extend compare-and-set or normalize shared JSON business records before heavy concurrent use.
4. Calibrate estimates against verified load reports, matched equipment performance, installations and bills; version changes explicitly.
5. Correct misleading reporting dates and maintain verified, dated incentive settings.
6. Add transactional duplicate protection and broader integration tests for concurrent submissions.
7. Introduce broader assessor coverage, shared caching, and Realtime/communication enhancements only as justified by usage.

## 18. Testing and operational verification

During this documentation review, **`npm test` passed: 301 tests across 46 files**. Tests cover many pure helpers and mocked server/component paths, including invitations, removal/access, property scope, identity, estimates, pricing, proposals/workflows, profiles, imports, API handling, and search permissions.

This is not evidence that hosted SQL functions, triggers, email delivery, browser interactions, or external sources all passed live integration testing. No migration, production record mutation, or deployment was performed for this report. Type-check and production-build success were recorded in the preceding implementation verification; they were not rerun merely to author this Markdown file.

Suggested staging acceptance sequence:

1. Verify client/server project alignment and applicable migration files.
2. Sign in as admin and as a restricted user; check cross-workspace boundaries.
3. Create/accept/revoke a private test invitation; check membership versus Auth identity.
4. Submit/import an inquiry, inspect duplicate handling, and confirm it stays out of Leads until conversion.
5. Search an address and street, pan outside the selected scope, and inspect unique/shared assessments.
6. Generate an estimate with complete and missing source data; reopen, revise, compare, export, archive, restore and delete a disposable record.
7. Move inquiries and property-derived estimates to Leads with each workflow; verify no unintended duplicate and preserved links.
8. Advance to Create a Proposal, save/reopen, move beyond the stage and edit the existing proposal; verify new creation is blocked at other stages.
9. Create a custom workflow, save independent stage changes, and verify conversion/filter/dashboard behavior.
10. Assign a task to two members and verify both personal lists and notifications.
11. Send a mention, edit/delete an own message, and verify another author cannot do the same.
12. Change a profile and inspect author/member surfaces after refresh.
13. Verify public API rate/error/replay behavior and recoverable database/source failures.
14. Check desktop/mobile layout, keyboard navigation, and date handling in the deployment timezone.

Use disposable staging records and deliberate cleanup. Never replace a live database with the fresh-project installer to perform these tests.

## 19. Developer source guide

Paths below are repository-relative identifiers for locating the implementation.

| Topic                                | Primary source locations                                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Route protection and shell           | `src/routes/_authenticated/route.tsx`, `src/components/app/workspace.tsx`                                                      |
| Auth middleware and clients          | `src/integrations/supabase/`                                                                                                   |
| Canonical URLs and recovery          | `src/lib/app-url*`, `src/lib/auth-flow.ts`, `src/lib/password-recovery.ts`, `src/routes/auth/`                                 |
| Membership and effective permissions | `src/lib/org.server.ts`, `src/lib/permissions.ts`, `src/lib/roles.server.ts`                                                   |
| Invitations/removal                  | `src/lib/invitations.server.ts`, `src/lib/manual-invitations.functions.ts`, `src/lib/team-removal.server.ts`                   |
| Intake and lead operations           | `src/lib/leads.functions.ts`, `src/lib/lead-placement.ts`, `src/routes/_authenticated/inbox.tsx`                               |
| Contact identity and CSV             | `src/lib/lead-dedupe.ts`, `src/lib/lead-import.ts`, `src/components/app/lead-csv.tsx`                                          |
| Property map/search                  | `src/components/app/property-explorer.tsx`, `parcel-map.tsx`, `parcel-address-search.tsx`; `src/lib/parcels*`, `parcel-scope*` |
| Assessor enrichment                  | `src/lib/assessor.ts`, `src/lib/assessor.server.ts`, `src/components/app/parcel-assessor.tsx`                                  |
| Estimation intake/actions            | `src/lib/property-evaluation.functions.ts`, `src/lib/evaluation-actions.functions.ts`                                          |
| Automatic model/save/UI              | `src/lib/automatic-evaluation.ts`, `automatic-evaluation.functions.ts`, `src/components/app/automatic-evaluation.tsx`          |
| Manual estimates/history             | `src/lib/household-estimates*`, `src/components/app/household-estimates.tsx`                                                   |
| Estimate PDF                         | `src/lib/evaluation-pdf.ts`, `src/components/app/EvaluationDocument.tsx`                                                       |
| Reference datasets                   | `src/data/household-income.json`, `src/data/ma-heating-reference.json`, `scripts/build-evaluation-reference.py`                |
| Workflows and deadlines              | `src/lib/workflow.ts`, `workflow.server.ts`, `workflow.functions.ts`                                                           |
| Pipeline totals                      | `src/lib/pipeline.ts`, `src/lib/orgs.functions.ts`                                                                             |
| Proposals                            | `src/lib/proposals.server.ts`, `proposals.functions.ts`, `src/lib/proposals/`, `src/components/proposals/`                     |
| Task/chat/profile                    | `src/lib/tasks.functions.ts`, `chat.functions.ts`, `profile.functions.ts`, corresponding app components                        |
| Search/notifications                 | `src/lib/workspace-search.functions.ts`, `workspace-notifications.functions.ts`, corresponding app components                  |
| Contact activity/authors             | `src/lib/lead-activity.ts`, `src/lib/activity-actors.server.ts`                                                                |
| Public API                           | `src/routes/api/public/v1/leads.ts`, `src/lib/api-keys.functions.ts`                                                           |
| Deployment/tests                     | `vite.config.ts`, `vitest.config.ts`, `package.json`, `db/migrations/`                                                         |

Focused documents in `docs/` cover authentication/domains, property sources, household estimates, automatic estimation, lead-proposal workflows, cutover, and deployment audit notes. Planning documents are historical proposals unless their behavior is confirmed in the current implementation.

Project rules in `AGENTS.md` require shared duplicate/import/pipeline/activity helpers, additive migrations with graceful unavailable states, profile-ID lookups, consistent count labels, scoped CRM theme variables, and dashboard charts based on real aggregates. Future work should preserve these conventions.

## 20. Practical operating scenarios

### A. An inquiry becomes a job

Review the incoming contact in Pre-Leads. Optionally match its property and save an estimate. Choose Move to Leads and select General Rebates or Turnkey. Work through assessment/Manual J as applicable. At Create a Proposal, prepare and save the client quotation. Continue operational documentation and installation tracking; update the sales outcome separately. A won lead appears in Customers.

### B. A property is discovered on the map

Search a street, select a residential assessment, and read its source details. Save it to the shortlist or open estimation. Review the automatic candidate, missing-data disclosures, and cost/savings ranges. Save any selected alternative as a version. When a real opportunity is identified, provide/confirm contact information and move/link it to Leads using duplicate checks and a selected workflow.

### C. A previously estimated household is revisited

Open it from Estimates rather than searching the map again. Read the saved version and history. Recalculate deliberately when inputs or prices need updating. Archive when it is no longer active; restoration reuses the same identity. Permanent deletion of an archived estimate removes its history but leaves a linked Lead intact.

### D. A teammate leaves

Remove the person's workspace membership and review cleanup feedback. Their global Auth record may remain, as may membership in other organizations. Historical authorship remains represented by stored IDs and available profile information. Removing access is not the same operation as deleting a customer lead or all historical data.

### E. The application moves to another domain or Supabase project

Treat domain migration as configuration, callbacks, hosting and session testing. Treat database replacement as a separate data/Auth/Storage recovery operation with preserved IDs, full organization JSON, reconciled exports and verified migrations. Changing an environment variable alone neither copies data nor verifies a successful migration.

## Access and installation release (migration 0024)

The latest access changes require `0024_super_admin_financial_access.sql` after the matching app deploy. The migration has not been applied automatically. Local checks cover role authority, redacted prices/history, the visible income chart, partner/installer assignments and workflow restrictions. See [the release guide](docs/access-and-installation.md) for the required Supabase steps and live acceptance checks.

## Lead handoff and workflow save release (migration 0025)

Both pre-lead conversion paths now require an active workspace owner and carry the saved customer installation budget into lead value. Stage/proposal saves use atomic request-body RPCs instead of oversized whole-theme URL filters. The lead edit dialog removes Service, progress distinguishes completed/skipped milestones with Admin-only optional skipping, and estimate PDFs emphasize system, cost and savings. See [release steps and verification](docs/lead-handoff-workflow-release.md) before applying migration 0025.
