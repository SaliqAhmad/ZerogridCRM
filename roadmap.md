# Roadmap

- [x] Refresh dashboard and sidebar in a full light Servn design; preserve existing metrics, logos and workflows (build OK; 4 existing dashboard regression tests passed)
- [ ] Verify dashboard layout and navigation signed-in — preview redirects to Sign in; no authenticated session available for the connected Supabase account

- [x] Quick activity MVP: outcomes, optional 500-character notes, past contact times, admin/sales-only logging, timeline icons and Contacted suggestion (14 regression tests passed)
- [ ] User: run db/migrations/0005_quick_activity_guards.sql in Supabase SQL Editor
- [ ] Verify quick activity save/read-back with connected Supabase — authenticated access required

- [x] Small fixes: consistent open totals, shared count labels, batched recent activity with safe deleted-lead links (no migration; 6 regression tests passed)
- [ ] Verify small fixes in signed-in dashboard — blocked by unavailable authenticated session for connected Supabase

- [x] Correct unsupported profile joins in dashboard activity and lead timeline; regression tests added

- [x] Audit phase 1: open-only pipeline value, singular labels, structured activity logging, enriched dashboard activity (11 tests passed)
- [ ] Verify phase 1 save/read-back through signed-in lead timeline and dashboard — blocked by unavailable authenticated session for the connected Supabase account

- [x] Lead edit requires email or phone (matches database rule)
- [x] Forgot / reset password flow
- [x] Resend invite for pending teammates
- [x] CSV export (filtered) and bounded CSV import with duplicate skipping
- [x] Lead capture API hardening (duplicates, source normalization, clearer errors, docs)
- [x] Organization settings + audit log view (admins)
- [x] Tasks: lead tasks, "My tasks" on dashboard — needs staged tasks table applied in Supabase
- [ ] User: run pending SQL (lost_reason, owner/qualified, tasks) in Supabase SQL Editor
- [ ] User: add `/auth/reset-password` to Supabase Auth redirect URLs
