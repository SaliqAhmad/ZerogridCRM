---
target: Dashboard
total_score: 27
max_score: 40
na_heuristics:
p0_count: 0
p1_count: 1
target_identity: "file:C:\\Users\\imsal\\OneDrive\\Pictures\\Wesbsitee\\zerogrid\\ZerogridCRM\\src\\routes\\_authenticated\\dashboard.tsx"
target_fingerprint: "sha256:410dacef953c9fdaed05dc2688e3f7e811b8f6018039d241babe7cff7f85c6bf"
target_path: "C:\\Users\\imsal\\OneDrive\\Pictures\\Wesbsitee\\zerogrid\\ZerogridCRM\\src\\routes\\_authenticated\\dashboard.tsx"
timestamp: 2026-12-03T08-47-53Z
slug: src-routes-authenticated-dashboard-tsx
closed: true
---
Method: dual-agent (A: dashboard_rescore Â· B: dashboard_rescan)

# Dashboard critique

## Design health

**27/40 (Acceptable), up 2 points from 25/40.**

| Heuristic | Original | Rerun | Evidence |
| --- | ---: | ---: | --- |
| System status | 2 | 3 | Calendar feedback now distinguishes failure from an empty schedule. |
| Match to real work | 3 | 3 | Installation stages fit the job and Upcoming now matches the seven-day window. |
| User control | 3 | 3 | Escape restores date focus. Schedule selections reset after switching tabs. |
| Consistency | 2 | 3 | Calendar filters have a named scope and affect only Calendar. |
| Error prevention | 2 | 2 | Stage tiles suggest a filtered view that loses the stage on arrival. |
| Recognition | 3 | 3 | Named work, due dates and navigation headings make content scannable. |
| Efficiency | 2 | 2 | Mobile leads with overdue work, but calendar selection requires workspace scrolling. |
| Visual hierarchy | 3 | 3 | Updated Schedule prioritizes urgency. Overview repeats several metrics. |
| Error recovery | 2 | 3 | Calendar offers an inline retry and reports partial data. |
| Help | 3 | 2 | This pass weighted the unexplained missing tasks and migration instruction more heavily. |
| **Total** | **25** | **27** | **+2/40** |

## Specificity and what's working

Schedule is authored around contractor work, with overdue tasks, workflow deadlines, and lead records. Overview provides conventional sales metrics. The phone Schedule opens with overdue work. The calendar and overdue queue sit side by side on desktop. Calendar errors surface near the heading, the filters remain inside Calendar, Upcoming uses the correct seven-day language, and Overview and Workflows use semantic headings. The date agenda returns keyboard focus to the selected day. Both reviewers used real components and synthetic records at 390 Ã— 844 and 1440 Ã— 900.

The source detector repeated one `side-tab` warning at `src/routes/_authenticated/dashboard.tsx:792` for a Due today row accent alongside explicit status text. The headless overlay returned an aggregate of five detections without individual evidence. This aggregate did not affect the score.

## Remaining issues

1. **P1 â€” Workflow stage links lose the selected stage.** The tile passes `installationStage`, but Leads initializes to `all` and does not consume the value. Read and validate the route parameter, then apply it to the initial Leads query. The first critique credited this as a working filtered drill-down. The rerun traced the destination and corrected that assessment. Suggested command `$impeccable polish Dashboard workflow drill-down`. Evidence: `src/routes/_authenticated/dashboard.tsx:960`, `src/routes/_authenticated/leads/index.tsx:80`.
2. **P2 â€” The mobile overdue preview pushes the week grid below the fold.** At 390 Ã— 844 with five overdue results, Calendar starts around y=709. Limit the inline preview and keep View all available so overdue work stays first with less scroll. Suggested command `$impeccable adapt Dashboard Schedule`.
3. **P2 â€” Unavailable data gets uneven feedback.** Household outreach shows migration instructions while My assigned tasks can disappear. Show a plain-language unavailable state for each panel and provide a retry when the cause is a request failure. Suggested command `$impeccable harden Dashboard Overview`. Evidence: `src/components/app/household-sales.tsx:540`, `src/routes/_authenticated/dashboard.tsx:1034`.
4. **P2 â€” Overview repeats open, won, and new counts.** Consolidate the repeated figures to make the analysis easier to reach on a phone. Suggested command `$impeccable distill Dashboard Overview`. Evidence: `src/components/app/dashboard-overview-metrics.tsx:18`.

## Cognitive load and personas

Cognitive load remains moderate. Five section choices and two header actions compete for the first scan, and the nested overdue list adds a scroll region before the mobile calendar. Seeing urgent priorities first is reassuring. Losing stage context at the Leads handoff interrupts that momentum. A manager following a stage count lands in the broad list. A screen-reader user can return from the date agenda reliably but receives no explanation if the assigned-task card disappears. A field rep sees overdue work first and needs to scroll to select a date.

## Minor observations

Workflows repeats the View all leads action. The second label wraps to three lines on the tested phone width.

## Questions to consider

Should the next pass focus on retaining stage context, shortening the overdue preview, or improving Overview's unavailable states and repeated metrics?
