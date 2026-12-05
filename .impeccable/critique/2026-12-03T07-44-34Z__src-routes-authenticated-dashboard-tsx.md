---
target: Dashboard
total_score: 25
max_score: 40
na_heuristics:
p0_count: 0
p1_count: 3
target_identity: "file:C:\\Users\\imsal\\OneDrive\\Pictures\\Wesbsitee\\zerogrid\\ZerogridCRM\\src\\routes\\_authenticated\\dashboard.tsx"
target_fingerprint: "sha256:af3f31df80f639028320b98d132b9864aed41f347a32f4f945a1fa1d70e0365d"
target_path: "C:\\Users\\imsal\\OneDrive\\Pictures\\Wesbsitee\\zerogrid\\ZerogridCRM\\src\\routes\\_authenticated\\dashboard.tsx"
timestamp: 2026-12-03T07-44-34Z
slug: src-routes-authenticated-dashboard-tsx
closed: true
---
Method: dual-agent (A: design_review Â· B: detector_review)

# Dashboard critique

## Design health Â· 25/40 (Acceptable)

| Heuristic | Score | Key observation |
| --- | ---: | --- |
| Visibility of system status | 2 | Failed calendar requests resemble a schedule with no due work. |
| Match with real work | 3 | Contractor workflow terminology fits. Upcoming overstates the date range. |
| User control and freedom | 3 | Escape dismisses the date agenda and restores focus. |
| Consistency and standards | 2 | Calendar filters are positioned near both panels and affect one. |
| Error prevention | 2 | Date range and filter scope can mislead. |
| Recognition rather than recall | 3 | Work titles and links are visible. Icons and initials carry some row context. |
| Flexibility and efficiency | 2 | Phone users scroll past the calendar to triage overdue items. |
| Aesthetic and minimalist design | 3 | The desktop layout is clean. Overview repeats some totals. |
| Error recovery | 2 | The calendar retry appears after opening a date. |
| Help and documentation | 3 | Deadline help and the calendar legend support the schedule. |
| **Total** | **25/40** | **Acceptable** |

## Design specificity and overall impression

Overdue work, installation stages, and direct links to filtered lead records give the Dashboard a clear role in contractor operations. The desktop Schedule pairs a month view with a practical overdue queue. On a phone, scanning that queue requires moving past the calendar. Overview's repeated totals make the generic metrics presentation less useful than the operational views.

The independent detector reported one `side-tab` warning in `src/routes/_authenticated/dashboard.tsx:788`. The stripe marks Due today rows alongside explicit text. Browser inspection confirmed the stripe and label. The scan found no warnings in the calendar or overview-metrics components.

## What's working

- Desktop Schedule places the calendar beside the oldest overdue work, with direct links to records.
- Workflows tracks contractor-specific stages and offers links to filtered lead lists.
- The date agenda restores keyboard focus on Escape. Headless browser checks found no workspace horizontal overflow on the tested desktop and phone widths.

## Priority issues

1. **P1 â€” Calendar failure resembles an empty schedule.** A failed request leaves the grid without due indicators. Users must open a date to find the error and retry. Show a calendar-level status and retry beside the Calendar heading. Suggested command `$impeccable harden Dashboard`. Evidence: `src/components/app/dashboard-calendar.tsx:463`.
2. **P1 â€” Mobile Schedule delays overdue work.** At 390 Ã— 844, Needs attention starts around 726 px down and the first overdue title is only partly visible. Put a compact overdue and due-today summary with direct access above the calendar using existing counts. Suggested command `$impeccable adapt Dashboard`. Evidence: `src/components/app/dashboard-calendar.tsx:518`.
3. **P1 â€” Upcoming overstates the horizon.** The interface says â€œ7â€“14 days,â€ while the server caps task and workflow lists at seven days. Label it â€œNext 7 daysâ€ and ensure its empty state covers both item types. Suggested command `$impeccable clarify Dashboard`. Evidence: `src/routes/_authenticated/dashboard.tsx:259`, `src/lib/orgs.functions.ts:450`, `src/lib/orgs.functions.ts:559`.
4. **P2 â€” Calendar filter scope is unclear.** Choosing Workflows as the work type leaves overdue tasks visible beside the filtered calendar. Place these controls visibly within Calendar or label their scope explicitly. Suggested command `$impeccable clarify Dashboard`. Evidence: `src/components/app/dashboard-calendar.tsx:317`.
5. **P2 â€” Section titles are missing from heading navigation.** Overview and Workflows use styled card titles for several sections. Render them as semantic headings so users can navigate directly to Pipeline distribution and the workflow tracker. Suggested command `$impeccable audit Dashboard`. Evidence: `src/routes/_authenticated/dashboard.tsx:341`, `src/routes/_authenticated/dashboard.tsx:906`, `src/components/ui/card.tsx:23`.

## Cognitive load and user journeys

Moderate cognitive load. Three checklist gaps are visual priority, visible choices, and working memory between day previews and the agenda. Five global tabs and eight workflow stage links are manageable when scanning a known destination. For a field rep, the mobile sequence delays the work that needs immediate attention. A manager can mistake calendar filters for schedule-wide filters. A screen-reader user can close the agenda and return to the date, but misses several sections in heading navigation. The strongest moment is opening a named overdue item directly from the queue. The weakest is seeing a blank calendar with no visible explanation.

## Minor observations

At 390 px, â€œAll team membersâ€ clips in its select. Overview repeats Open, Won, and New metrics. Repeated urgency styling on every Due today row weakens the cue within that list.

## Questions to consider

Should mobile Schedule put overdue work or today's plan first? How much of the next refinement should cover filters and heading navigation?
