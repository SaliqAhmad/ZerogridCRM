# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

ZeroGrid CRM serves Massachusetts home energy contractors. Sales staff research properties, qualify inquiries, follow up with households, and prepare proposals. Operations and installation teams coordinate handoffs, track required steps, and schedule work. Managers monitor pipeline progress and workload. Administrators manage workspace access, workflows, and integrations. Product decisions should consider the full CRM and the handoffs between these roles.

## Product Purpose

ZeroGrid CRM gives a contractor one shared workspace for moving residential heat pump and HVAC opportunities from property discovery or inquiry through qualification, proposal, and installation. At each handoff, the team can see who owns the work, what happened, and what needs to happen next.

## Positioning

The CRM connects Massachusetts parcel and assessor research with sales intake and contractor operations. Teams can prospect by address or street, qualify an opportunity, build a proposal from equipment and pricing, and track installation and rebate milestones in a workspace-defined workflow.

## Operating Context

- Property Explorer supports parcel and address research. Website inquiries, CSV imports, and manual entry are also intake paths. Pre-Leads supports review, ownership, and qualification before a team member explicitly moves an opportunity into Leads.
- Lead records carry contact outcomes, notes, follow-up tasks, sales status, and operational workflow stages. General Rebates, Turnkey, and workspace-defined workflows support different paths through assessment, documentation, proposal, and installation. Won leads appear in Customers.
- Proposals support equipment, add-ons, pricing, incentives, and agreement documents. The dashboard brings pipeline totals, due work, and milestones into view. Chat, Resources, and Training support team coordination and onboarding.
- Each workspace has its own records, members, roles, and settings. Permissions govern access to records, assignment actions, financial details, and administrative controls.

## Capabilities and Constraints

- Sales status tracks the deal's progress. Workflow stage tracks the current operational step. Preserve both meanings across lists, dashboards, and lead details.
- CSV import and the public lead API share the organization-scoped duplicate rule. A case-insensitive email match or a phone match identifies a duplicate within the same organization.
- Activity history preserves both when a contact happened and when it was recorded. Backdated contacts retain their audit trail and recording order.
- Database changes ship as additive Supabase SQL. Features that depend on newly added tables must degrade gracefully before migrations are applied.
- Dashboard charts use existing aggregate data. Trend lines and comparison percentages require supporting data.
- Workspace theming belongs in `WorkspaceShell`. Authentication has its own branding.

## Brand Commitments

The product name is ZeroGrid CRM. Existing ZeroGrid logo assets are in `public/icons/` and `public/zerogrid-logo.png`.

## Evidence on Hand

- `CRM_CONTEXT.md` and `PROJECT_OVERVIEW.md` describe the contractor workflow. Current routes and implementation establish which capabilities are available in the codebase.
- `docs/property-explorer.md` documents the Massachusetts parcel sources and coverage limits. `docs/mobile-responsiveness.md` documents supported interaction patterns and the local device-size checks.

## Product Principles

- Make ownership, the next action, and the current stage easy to find at every handoff.
- Preserve the distinction between preliminary research, a qualified lead, and committed installation work.
- Keep customer history and its provenance visible across follow-up and handoffs.
- Make record visibility and available actions reflect the member's workspace permissions.

## Accessibility & Inclusion

Support desktop and mobile web, including keyboard navigation, visible focus, focus restoration from dialogs and the mobile navigation drawer, and access to primary actions at narrow widths and high zoom. Preserve pinch zoom and keep forms and dialogs usable on short viewports.
