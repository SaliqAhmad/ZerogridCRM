# ZeroGrid proposal pipeline integration audit

**Audit date** November 28, 2026  
**Scope** Manual J engineering drafts for Turnkey and General Rebates  
**Status** Implemented and tested locally for PDF extraction and ducted equipment selection. Signed-in CRM persistence and ductless optimization remain rollout checks. Customer quote amounts remain pending.

## What we integrated

The CRM retains its React and TypeScript proposal builder, TanStack Start server functions, and Supabase records. The supplied calculation engine runs as a separate FastAPI service in Python. Keeping the engine in Python preserves the supplied extraction and equipment selection logic, including OR-Tools. The CRM controls lead access, workflow eligibility, and draft storage.

| Module | Integration |
| --- | --- |
| Manual J extraction | Reads the original Conduit Tech PDF and returns the report address, heating and cooling loads, room count, ducted stories, and review flags. |
| Equipment selection | Uses the bundled equipment catalog and manufacturer pairing data. Returns equipment quantities, assemblies, zones, room coverage, and issues requiring engineering review. |
| Pricing and savings | Module 3 implements the approved margin and Abode ceiling policy. Installed pricing, rebates, financing, and savings remain pending in the draft flow. |

[Python service](../services/proposal-engine/app.py) · [Runtime dependencies](../services/proposal-engine/requirements.txt) · [Equipment selection](../services/proposal-engine/Equipment%20Selection%20Layer/selection.py)

## CRM workflow and implementation

1. Open a Turnkey or General Rebates lead at the proposal stage and select **Generate from Manual J**. This opens a separate engineering draft view in the Proposal Builder.
2. Upload the Conduit Tech PDF and select **Read load report**. Compare the report address and loads with the lead before confirming.
3. Choose the existing fuel, system option, equipment preferences, and applicable accessories. For ducted properties, group stories into equipment zones and specify backup where applicable. The initial ductless intake uses the report's room layout.
4. Select **Generate internal draft**. The CRM server checks proposal creation permission, lead access, and workflow stage before calling Python.
5. Python reads the PDF again, checks its SHA-256 hash against the reviewed file, and selects equipment. The CRM validates the response and checks that it matches the reviewed PDF and requested option.
6. Review the result and any warnings. With draft storage available, the CRM keeps the latest draft for each workspace, lead, and system option. Generating the same option replaces its previous draft. The manual builder remains available for proposals and agreements.

[Proposal builder](../src/routes/_authenticated/proposals/builder.tsx) · [Draft UI](../src/components/proposals/EngineeringDraft.tsx) · [CRM server functions](../src/lib/proposal-engine.functions.ts) · [Data contracts](../src/lib/proposals/engine.ts)

## Pricing policy

The client approved a **45% gross-margin target**. The **35% position within the Abode range** is a separate rule from the supplied guide.

- The margin-floor price is direct job cost divided by 0.55, rounded up to the next cent.
- The market target is Abode Low plus 35% of the difference between Abode High and Abode Low.
- The installed price takes the higher of those two amounts, capped at Abode High.
- If the ceiling prevents the 45% target, Module 3 records an internal review flag.

The Python tests cover the market target, margin floor, and cap. The current engineering draft endpoint keeps customer amounts pending. [Pricing code](../services/proposal-engine/saving_engine/pricing.py) · [Pricing tests](../services/proposal-engine/test_drafts.py)

## Access, storage, and configuration

| Area | Implementation |
| --- | --- |
| CRM access | Both draft endpoints require sign-in, proposal creation permission, and access to the lead. PDF processing also checks the proposal stage. |
| Python access | The CRM calls Python server-to-server using a shared secret. HTTPS is required except for loopback development. The URL and secret are server environment settings. |
| PDF handling | Uploads are limited to 4 MB. Python uses a temporary file for extraction. Drafts store the report summary and hash, equipment, zones, and review warnings. The CRM does not archive the PDF. |
| Financial fields | The draft API returns equipment models and quantities. Catalog costs, gross and net margins, commissions, and the internal ledger are excluded from its response. |
| Persistence | Migration 0053 adds a service-role-only table. The CRM scopes reads and writes by workspace and lead. When the table is absent, draft results stay available in the current builder session. |
| Performance | The CRM waits up to 45 seconds for Python. Report inspection and generation are separate requests. Generation currently resends and reparses the PDF. |

[Draft storage migration](../db/migrations/0053_engine_proposal_drafts.sql) · [Service Dockerfile](../services/proposal-engine/Dockerfile) · [Setup guide](lead-proposal-workflows.md#manual-j-engineering-drafts)

## Verification record

| Check | Observed result |
| --- | --- |
| Supplied Manual J PDFs | All five were read by the local inspection endpoint. The Alisha report returned 15 rooms and both heating and cooling loads. |
| Ducted dual fuel | Two supplied reports produced preliminary selections with separate story zones and a cabinet width. One returned two equipment lines, and the other returned four. The selections used test intake values. |
| Ducted full electric | The same tests returned incomplete drafts with available equipment and flags for unresolved air-handler or backup scope. |
| Python checks | Two tests passed covering API authentication, invalid PDF handling, and the pricing cap. |
| CRM checks | 494 automated tests, TypeScript, the production build, and the server authentication inventory passed during integration checks. |
| Local smoke test | The CRM preview responded on port 8081. The Python API on port 8090 processed an 18-room report and returned a preliminary draft with two equipment lines and pending pricing. |
| Signed-in CRM upload and save | Full browser verification is pending. After the reported configuration error, the selected PDF was verified directly through the local Python API. |
| Ductless optimization | Windows application control blocked a native dependency in the OR-Tools import chain. Verification with the supplied ductless reports is pending on Linux. |

## Troubleshooting and rollout checks

- **The proposal engine has not been configured.** The current CRM process lacks the engine URL or secret. The verified local preview ran at http://127.0.0.1:8081 and the Python service at http://127.0.0.1:8090. The existing port 8080 CRM instance was left running.
- **Draft storage is unavailable.** Apply migration 0053 in the connected Supabase SQL Editor to save and reopen drafts. A missing draft table does not block PDF reading.
- **Equipment review required.** Review the missing equipment or design inputs listed in the draft before treating it as a completed selection.

1. Run the container on Linux staging and verify a complete ductless case with the supplied catalog and manufacturer data.
2. Verify upload, generation, and saved draft reopening in a signed-in CRM session for both Turnkey and General Rebates. Check that users without access to the lead cannot read or generate its draft.
3. Measure upload, extraction, and equipment selection separately on representative reports. Use the timings to decide whether to reuse inspected uploads or move generation to a background job.
4. Keep customer amounts pending until the approved price book, job costs, Abode bounds, rates, and eligibility evidence are available.
