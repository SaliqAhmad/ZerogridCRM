# TypeScript deployment checks

The 75 TypeScript diagnostics were resolved with strict compiler options unchanged. No dependencies or database migrations are required for these corrections. The existing parcel feature's separate SQL migration is still required to enable saved prospects; see property-explorer.md.

## Changes

- Declare the workflow configuration already returned by listLeads, so Leads and Incoming inquiries receive a correctly typed response.
- Omit absent optional payload fields while retaining explicit nulls (including clearing workflow due dates).
- Guard indexed role, equipment and history lookups; model built-in stage, role and addon lists as nonempty arrays.
- Preserve equipment records when applying patches; normalize omitted equipment BTU to null.
- Give workspace theme resolution its actual non-null return contract and default the API-key query data to an empty list while unavailable.
- Share workflow configuration defaults between dashboard and lead details. Workspaces with missing/partial deadline settings now receive the normal defaults on the dashboard too; explicitly disabled deadlines remain disabled.
- Use a named neutral color fallback rather than relying on a numeric array position.

## Verified locally

- TypeScript: zero diagnostics (`bun run typecheck`). Strictness options remain enabled; no suppression comments were introduced.
- Regression suite: 163 passing tests across 22 files (`bun run test`), including nine new workflow checks for defaults, explicit disablement, overdue classification, unknown stages, colors, history, notes and due-date changes.
- Production Vite/Nitro build: passed (`bun run build`).
- Changed-file ESLint: zero errors; two existing Fast Refresh warnings in leads-ui.tsx.
- Full-repository ESLint remains unclean due to pre-existing formatting/line-ending issues and explicit-any errors in lead-dedupe.ts and settings.tsx. These are outside the TypeScript correction; no repository-wide formatting rewrite was performed.

## Before production deployment

These checks establish local compilation and regression coverage, not a completed authenticated production end-to-end audit. In staging, smoke-test sign-in and workspace selection, Leads and Incoming inquiries (custom status colors, filtering and export), API-key loading, proposal equipment creation/editing, workflow stage transitions and due-date clearing, team invitations/removal, and property search/save/link flows. Confirm Vercel/Supabase URL settings and apply any previously approved feature migrations through your SQL Editor.

No production deployment or database writes were performed during this correction.
