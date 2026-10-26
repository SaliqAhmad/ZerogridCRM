# First audit improvements

Implement the first three recommendations as one focused release:

- Count only **new, contacted, qualified, and quoted** leads in Pipeline value. Keep Won value separate; correct the “1 leads” label.
- Add **Call / Text / Visit** logging with a short note on each lead. Saved entries show the action, note, author, and date in the existing timeline.
- Show the **lead name and person responsible** in Dashboard Recent activity, retaining the link to the lead.

No public sign-up, notification emails, or changes to services in this release. Account settings, time zone, notifications, and dashboard filters remain subsequent phases.

## Technical details

Use existing authenticated functions and lead activity storage; no new tables are needed. Add tests for the open-status rule and activity validation. Check the live flow where authenticated access is available; otherwise clearly report the verification limitation.
