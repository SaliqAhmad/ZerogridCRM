## Project rules

- Read [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) before working on the CRM frontend, server, database, or integrations.
- Keep [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) as the single living project status/context doc and update its status, verification, and next tasks whenever completed work is committed or pushed to GitHub.
- Lead duplicate rule (same org, same email case-insensitive or same phone) lives in `src/lib/lead-dedupe.ts`; CSV import and the public lead API must both use it so behavior stays consistent.
- Pure CSV/normalization helpers live in `src/lib/lead-import.ts` (browser- and server-safe, unit tested); keep server-only code out of it.
- Schema changes ship as additive SQL the user runs in their own Supabase SQL Editor; code reading new tables must degrade gracefully until applied (see tasks `unavailable` flag).
- UI primitive packages are listed in `optimizeDeps.include` in `vite.config.ts`; add new ones there so the first page using one doesn't crash the preview with a stale-module error.
- Pipeline classification and valuation use the pure `src/lib/pipeline.ts` helpers so dashboard open-lead calculations stay consistent and testable.
- Structured lead interactions use `src/lib/lead-activity.ts` validation and existing `lead_activities` storage so logging requires no separate schema or duplicate notes.
- Contact outcomes, notes and happened-at timestamps live in activity metadata; created_at remains the immutable recording time, so backdated contacts retain their audit trail and recent logging order.
- Resolve timeline author profiles through the shared server-side ID lookup, not embedded profile joins; activity and note owner foreign keys reference auth.users rather than profiles.
- Use the shared count-label helper for lead, task and deal count nouns to keep singular/plural handling consistent without changing page behavior.
- Scope the light CRM theme to WorkspaceShell with semantic CSS variables; keep authentication branding separate so workspace redesigns do not alter sign-in.
- Dashboard charts visualize the existing aggregate response only; never invent time-series trends, comparison percentages or new server data for presentation changes.
