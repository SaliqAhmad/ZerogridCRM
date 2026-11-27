# ZeroGrid CRM

**Product overview and context for brainstorming · November 27, 2026**

ZeroGrid CRM is a workspace-based sales and operations tool for Massachusetts home energy contractors. Its main workflow supports heat-pump and HVAC projects, from finding a property or receiving an inquiry through sales follow-up, proposal, and installation. Sales staff, managers, and administrators use a shared record to track who owns the opportunity, what has happened, and what needs to happen next.

## How work moves through the CRM

1. **Find a property or receive an inquiry.** Staff can use Property Explorer to search Massachusetts addresses and streets, inspect assessor parcel records, and shortlist properties. Website inquiries and CSV imports can enter Pre-Leads. The Leads page also supports direct entry and CSV import for existing pipeline records.
2. **Assign and follow up.** Eligible team members take ownership of a household, record outreach outcomes and notes, and schedule follow-ups. A pre-lead can be reviewed and assigned before it enters the sales pipeline.
3. **Qualify and move to Leads.** Staff explicitly move a pre-lead into the pipeline and select a workflow such as **General Rebates**, **Turnkey**, or a workspace-defined workflow. The sales status describes the deal’s progress, while the workflow stage tracks operational steps such as assessments, documentation, or installation milestones.
4. **Prepare a proposal.** An eligible lead can start a proposal at its workflow’s proposal stage. The builder supports equipment, add-ons, pricing, incentives, and agreement documents. Existing proposals can be reopened from the proposal library.
5. **Track the outcome.** Won leads appear in Customers. The dashboard, tasks, and activity history help the team follow up on outstanding work and track the pipeline.

## Main areas

| Area | What it does |
| --- | --- |
| Dashboard | Summarizes pipeline activity, overdue work, due tasks, and upcoming milestones. |
| Pre-Leads | Brings together Property Explorer, incoming inquiries, assigned households, Sales performance, and saved estimates. |
| Leads | Tracks owners, contact details, sales status, workflow stage, notes, activity, and tasks. Includes CSV preview, duplicate detection, and row-level import feedback. |
| Proposals and Customers | Supports quotations and agreements, an equipment and pricing catalog, and a view of won leads. |
| Tasks and Chat | Supports team follow-ups, task assignments, workspace conversations, and notifications. |
| Resources | Gives the team a searchable library of links. Quick Links appear at the top, Featured resources get extra emphasis, and Regular resources appear in the main list. |
| Team and Settings | Manages invitations, roles, permissions, workflow stages, and integration API keys. |

## Access and publishing

- Each workspace has its own members, records, and settings. Built-in roles include Super Admin, Admin, Manager, Sales, and Viewer. Effective permissions determine what each member can see and do.
- Admins and super-admins manage resources. A link can be visible to **admins and super-admins only**, **all CRM members**, or **the CRM and public website**. Public visibility takes effect on the website after publishing. Placement and audience are separate choices.
- The latest CRM changes let super-admins assign pre-leads to themselves, other super-admins, admins, and eligible Sales team members. Admins can assign them to eligible Sales team members. The expanded assignment options require the matching CRM database migration.

## Current status and opportunities

This overview describes the current implementation in the workspace. Deployment and database migration status can vary by environment.

- **Pre-Lead estimates.** New estimates and recalculation are temporarily paused while the workflow and interface are redesigned. Saved estimates are still available. A design question is what the Sales team needs to learn from an early estimate before deciding to qualify a household.
- **Lead migration.** CSV import can bring records into Pre-Leads or directly into Leads. The CRM checks for matching email addresses case-insensitively and matching phone numbers within each workspace. An open question is which fields from tools like Airtable should become structured CRM fields, appear in the activity history, or remain in the original archive.
- **Training.** The Training page is a placeholder. The existing Resources library already gives the team a place for onboarding links and reference material.

## Technical context

The CRM uses React, TypeScript, TanStack Start, and Supabase for authentication and PostgreSQL data. It uses Massachusetts public parcel data for Property Explorer. The public ZeroGrid website uses a separate Payload CMS backed by Turso. The CRM manages public resource content through the website’s server API, while CRM-only links are stored in the CRM database.
