# Lead workflows and proposal creation

## Manual J engineering drafts

At the existing proposal stage, use **Generate from Manual J** on a new proposal
for a Turnkey or General Rebates lead. Review the extracted loads and address,
confirm that the report matches the lead, describe the proposed system, and
generate an internal draft. Matching and sizing use the bundled equipment
catalog and manufacturer data. Configure ducted stories with the same zone name
when they share equipment. The intake includes thermostat and add-on choices.
The builder uses the report's room layout for ductless sizing.

Run the Python service from `services/proposal-engine` with Python 3.12.
Install `requirements.txt`, set `PROPOSAL_ENGINE_SECRET` in the service
environment, and start `python -m uvicorn app:app --host 127.0.0.1 --port 8090`.
For staging, deploy the service separately behind HTTPS using the service's
Dockerfile. Set the CRM's
server-only `PROPOSAL_ENGINE_URL` to the service base URL and use the same
long random secret in both environments. Allow at least 6 MB for the
service-side JSON request and 45 seconds for the CRM's downstream request.
Keep service request-body logging disabled. The CRM accepts PDFs up to 4 MB,
and the service reads them in temporary storage for the current request.

Apply `0053_engine_proposal_drafts.sql` in the target Supabase SQL Editor to
retain the latest draft per lead and system option. Until then results remain
available in the current builder session. The draft stores report identity,
load summary, equipment, and engineering warnings. Quote, agreement, and
customer export continue through the separate existing manual builder.

The draft service keeps customer pricing, rebates, financing, and savings
pending. The Module 3 pricing code uses a 45% target margin and the 35% point
between Abode Low and Abode High, capped at Abode High. If the cap prevents the
target margin, the internal pricing calculation flags the conflict. Keep live
pricing gated until the approved price book, rates, and evidence are connected.

Apply migrations through `0025_lead_handoff_and_workflow_saves.sql` with the matching app. See [the 0025 release guide](lead-handoff-workflow-release.md) for deployment order and verification. This migration is additive: it preserves lead IDs,
proposals, estimate links, and existing workflow history.

## Proposal entry

New proposals require a converted, non-deleted lead in the same workspace, with
an assigned workflow and its proposal-creation stage active. The server verifies
this again when saving. The default workflows use stage ID `proposal`; custom
workflows may use a stage with `proposalStage: true`. Display names are editable
without changing the action. Every workflow must retain exactly one proposal
stage. Turnkey must retain required Manual J.

The Proposals page remains the library for opening, printing, and editing saved
proposals. Its create action now directs users to select a lead. The lead detail
page shows Create Proposal only at the proper stage. Direct new-builder URLs
without an eligible lead show guidance instead of an unrelated browser draft.
Starting for another lead initializes a fresh draft and its contact data.

Existing proposals, including older unlinked proposals, remain editable after
the lead advances. Their lead association cannot be changed through proposal
editing. Proposal writes use a request-body RPC to compare the specific proposal and creation-stage context, avoiding oversized URL filters and preserving unrelated workspace updates.

## Workflow management

General Rebates and Turnkey are the two built-in workflows. Admins can add named
custom workflows in Settings, edit their stages independently, and select them
when converting incoming inquiries or moving estimates to Leads. New workflows
start as copies of the General Rebates defaults; edits take effect after Save.
Custom workflows also appear in lead filters and dashboard aggregates.

The legacy Whole-Home workflow is no longer offered as an active editable
workflow. Historical unassigned records display Workflow assignment required.
Workflow selection happens only while moving a pre-lead to Leads, from either
Incoming Inquiries or Property Explorer estimates. Lead details show the assigned
workflow and allow stage updates within it; there is no workflow-change panel.
The retired reassignment endpoint rejects even administrator requests without
writing data. Existing assignments, start times, deadlines and history remain
unchanged by this UI/API refinement.

## Approved legacy assignments

Migration 0023 assigns Ana Torres to General Rebates and Seraphina Stone to
Turnkey at Manual J, only if they do not already have an assigned workflow.
It requires exactly one workspace containing exactly one active converted lead
with each name. Multiple qualifying workspaces abort the migration; if the pair
is absent or non-unique within a workspace it prints a notice and makes no
automatic assignment. Any unresolved historical record needs an explicit,
reviewed data migration rather than a workflow-change control on lead details.

No other historical leads are assigned automatically. The SQL Editor operation
logs assignment activity with a null actor. That one-time legacy repair is
separate from normal pre-lead conversion.

## Checks

Run `npm run typecheck`, `npm test`, and `npm run build`. After SQL deployment,
check both named records' Manual J history, advance each to Create a Proposal,
save/reopen a proposal, advance the lead and edit the saved proposal, and confirm
new creation is blocked before/after the proposal stage. Create a custom workflow
in Settings, save it, convert a pre-lead into it and verify filters/dashboard.

Existing built-in conversion and viewing remain available; custom-workflow
conversion requires the updated SQL function from 0023. Removing the workflow
change panel and rejecting the old app endpoint requires no additional migration.
