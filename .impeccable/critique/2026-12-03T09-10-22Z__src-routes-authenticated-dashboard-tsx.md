---
target: Dashboard
total_score: 28
max_score: 40
na_heuristics:
p0_count: 0
p1_count: 1
target_identity: "file:C:\\Users\\imsal\\OneDrive\\Pictures\\Wesbsitee\\zerogrid\\ZerogridCRM\\src\\routes\\_authenticated\\dashboard.tsx"
target_fingerprint: "sha256:0f5a784686bd1a3853b869891352cabcc2ad567e6b31947e16467cd58e765b36"
target_path: "C:\\Users\\imsal\\OneDrive\\Pictures\\Wesbsitee\\zerogrid\\ZerogridCRM\\src\\routes\\_authenticated\\dashboard.tsx"
timestamp: 2026-12-03T09-10-22Z
slug: src-routes-authenticated-dashboard-tsx
closed: true
---
Method: dual-agent (A: dashboard_third_design Â· B: dashboard_third_detector)

# Dashboard critique

## Design health

**28/40 (Good), up 1 point from the previous 27/40 and 3 from the original 25/40.**

| Heuristic | Original | Previous | Current | Evidence |
| --- | ---: | ---: | ---: | --- |
| System status | 2 | 3 | 2 | Operations can present a partial or failed task query as complete. |
| Match to real work | 3 | 3 | 3 | Contractor deadlines, ownership, and installation stages are familiar. |
| User control | 3 | 3 | 4 | Stage links, filter clearing, Back, and dialog focus return work. |
| Consistency | 2 | 3 | 3 | Calendar filter scope is clear; some row actions remain visually terse. |
| Error prevention | 2 | 2 | 2 | Incomplete counts may lead users to plan around missing tasks. |
| Recognition | 3 | 3 | 3 | Visible labels and counts support scanning. Compact rows rely on some icons and initials. |
| Efficiency | 2 | 2 | 2 | Users can drill down from workflow stages, but calendar state resets. |
| Visual hierarchy | 3 | 3 | 3 | The phone preview is shorter and overdue work comes first. Date selection still requires a scroll. |
| Error recovery | 2 | 3 | 3 | Calendar and assigned-task failures provide a visible retry. |
| Help | 3 | 2 | 3 | Assigned tasks and outreach explain unavailable states, and deadline help is available. |
| **Total** | **25** | **27** | **28** | **+1 from previous, +3 from original.** |

## Specificity and strengths

The Schedule is built around contractor work. It ties overdue items to households, ownership, and actual installation deadlines. The phone shows two overdue items first and keeps the full queue under View all. Workflows now hands off its selected stage to the Leads filter. Overview consolidates repeated counts and labels unavailable panels in plain language.

The bundled source detector reported one existing `side-tab` warning at `src/routes/_authenticated/dashboard.tsx:792` for an accent paired with explicit status text. No findings were returned for the calendar or metrics components. Both assessments used current route components and synthetic records in independent Chromium runs at 390 Ã— 844 and 1440 Ã— 900. They verified the five tabs, the overdue dialog, calendar agenda focus restoration, the stage-filter handoff and Back, and the assigned-task retry.

## Priority issues

1. **P1 Â· Partial task data can look complete.** The operations query takes only the oldest 100 open tasks and uses an empty array when the task query fails. Needs attention, Due today and Upcoming can present missing tasks as an all-clear. Distinguish incomplete task coverage from a genuine empty state beside the affected counts. The lower score for system status reflects newly reviewed behavior. Evidence: `src/lib/orgs.functions.ts:248`, `src/lib/orgs.functions.ts:305`. Suggested command `$impeccable harden Dashboard task coverage`.
2. **P2 Â· Date selection is below the first phone viewport.** At 390 Ã— 844 with five overdue items, the Calendar heading starts near y=651 and the week grid follows below the fold. â€œAll team membersâ€ clips in the filter. Keep overdue work first and give the calendar more room by tightening its surrounding controls and the preview. Evidence: `src/components/app/dashboard-calendar.tsx:303`. Suggested command `$impeccable adapt Dashboard Schedule`.
3. **P2 Â· Schedule selections reset after leaving the tab.** Date, person, work type, and week/month live inside the Calendar component. Preserve the working selection across tab and record navigation so returning users can resume where they left off. Evidence: `src/components/app/dashboard-calendar.tsx:105`, `src/routes/_authenticated/dashboard.tsx:208`. Suggested command `$impeccable harden Dashboard Schedule state`.
4. **P2 Â· Personal work sits below the Overview analytics.** My assigned tasks follows metrics, outreach, charts, and activity. Give users looking for their own next action a direct path from Schedule or Due today. Evidence: `src/routes/_authenticated/dashboard.tsx:618`. Suggested command `$impeccable layout Dashboard personal work`.

## Cognitive load and personas

Cognitive load is moderate. Five peer tabs and two header actions compete for first attention, while phone users scroll before selecting a date. The named overdue work and direct filtered handoff support repeat use. A field rep can open the full overdue queue quickly, a manager can reach the right Leads stage but must rebuild Schedule filters on return, and a keyboard user gets predictable focus restoration after closing the agenda. Trust is most vulnerable when a successful-looking empty state conceals an incomplete task list.

## Minor observations

Workflows exposes two links to the broad Leads view; one wraps onto three lines on a phone. Desktop calendar chips truncate longer titles and their full content is available in the agenda.

## Questions to consider

What should take priority after communicating incomplete task coverage: making phone date selection faster, preserving Schedule context, or moving personal work closer to daily planning?
