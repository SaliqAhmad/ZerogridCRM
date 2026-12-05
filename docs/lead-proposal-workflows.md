# Lead workflows and proposal creation

## Reset an installation stage for testing

Set `INSTALLATION_TEST_LEAD_ID` to the UUID from a disposable lead’s CRM URL in
`.env.local` or the Vercel Preview environment. Restart local development or
redeploy the preview. Admins can choose **Reset stage** on the current stage
card or open any stage in the stepper and reset to it.

The reset clears stage history and evidence from the selected stage onward.
Saved proposals remain available. A proposal created after the reset completes
the proposal step for the new test run.

## Manual J Google Drive test

Manual J uses the report filename or link entered in the CRM by default. To
resume the separate Drive trial, set `MANUAL_J_DRIVE_AUTOMATION_ENABLED=true`
for the configured test lead.

1. Enable the Google Drive API in a Google Cloud project and create a service
   account for the CRM test. Share one private test folder with that account's
   email as **Viewer**.
2. Inside the test folder, add a folder named exactly like the configured CRM
   lead. Put the final Manual J PDF directly inside the lead folder. For
   example, `Test clients / Alisha Example / Alisha manual-j-report.pdf`.
3. In local server environment variables or Vercel **Preview** variables, set
   `MANUAL_J_GOOGLE_DRIVE_ROOT_ID` to the parent test folder ID and
   `MANUAL_J_GOOGLE_SERVICE_ACCOUNT_JSON` to the service account JSON. Set
   `MANUAL_J_TEST_ORG_ID` and `MANUAL_J_TEST_LEAD_ID` for the disposable lead.
   Restart local development or redeploy the preview. Keep credentials in server
   environment variables.
4. Open the lead's **Manual J** step. The CRM checks Google Drive immediately and
   every 30 seconds while the lead page is active. **Check Google Drive** runs
   another check on demand. A unique matching PDF completes Manual J, records
   the report, and advances to the next configured stage.

The Drive connection uses metadata-only access. Reviewers open the report using
their own Drive access. Missing, duplicate, draft, or inaccessible reports leave
the lead at Manual J. To replay the upload, remove the report from the test
folder before resetting the demo stage, then upload it again.

## Manual J test Drive

This fixture mode is used when the Google Drive folder ID is unset.

### Client preview

1. In the preview workspace, create a disposable lead named `Alisha Example`
   with a Turnkey or General Rebates workflow. Give the reviewers lead edit
   access and access to that record.
2. Set `MANUAL_J_TEST_ORG_ID` and `MANUAL_J_TEST_LEAD_ID` in the Vercel Preview
   environment for the branch you're sharing. Enable Vercel system environment
   variables and deploy the updated preview. The dummy Drive is bundled with
   the app. No fixture path or Google credentials are needed for the preview.
3. Open the demo lead and enter **Manual J**. Click **Simulate report upload**.
   The CRM matches the bundled PDF name, records it in stage history, and
   advances to the next configured stage. The completed record remains available
   for reviewers to inspect.

Use the Vercel preview share link if Deployment Protection is enabled.
Reviewers still sign in to the CRM. The demo is scoped to the configured lead
and is disabled on the production deployment.

To replay the demo as an admin, open **Installation**, select **Manual J** in
the stepper, and choose **Reset stage**. The reset control is available
on every configured installation stage on the demo lead. It clears workflow
history and evidence starting at the selected stage and returns the lead to
that stage.

### Local development

In local development, create a disposable lead named `Alisha Example` and assign
it a Turnkey or General Rebates workflow. Set `MANUAL_J_TEST_ORG_ID` and
`MANUAL_J_TEST_LEAD_ID` in `.env.local` to the test workspace and lead UUIDs, then
restart the CRM. The [bundled fixture](examples/manual-j-test-drive.json) has an
`Alisha Example` folder containing `Alisha manual-j-report.pdf`.

Move the lead into Manual J, then select **Simulate report upload** to trigger
the check. To test a missing or ambiguous report, copy the fixture to a local
file and set `MANUAL_J_TEST_DRIVE_FIXTURE` to its path before restarting. You
can change the file and run the check again. A single eligible PDF completes Manual J and advances
to the next configured stage. Missing folders and PDFs, or multiple
matching folders or PDFs, leave the lead at Manual J.

For other leads, open the active **Manual J** step, enter the report filename
or link, and select **Complete Manual J** to record the report and move to the
next configured stage.

For the naming convention, use the lead's full name for its client folder and
include `Manual J` or `manual-j` in the final PDF's name. Keep one matching final
report in the client folder. The fixture uses simulated Drive metadata.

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

General Rebates and Turnkey are the two built-in workflows. Settings lists
them alongside any previously configured custom workflows. Admins and
super-admins can change stage colors and target durations there. Stage names,
order, and rules are fixed in Settings. A target of zero days leaves the stage
without a default deadline. Existing custom workflows remain available for
conversion, lead filters, and dashboard aggregates.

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
new creation is blocked before/after the proposal stage. Save a stage color and
target duration in Settings, then verify that the workflow definition is intact.

Existing built-in conversion and viewing remain available; custom-workflow
conversion requires the updated SQL function from 0023. Removing the workflow
change panel and rejecting the old app endpoint requires no additional migration.
