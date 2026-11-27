# Mobile CRM layout changes

## Scope

- Workspace navigation becomes a labeled, permission-filtered drawer below 768px. Desktop sidebar collapse remains independent. Escape restores focus to the menu trigger; choosing a page closes the drawer. Switching to desktop closes an open drawer.
- The compact workspace bar stays visible. Large page headers scroll normally on phones and short landscape screens so actions do not cover the content.
- Lead, customer, team, API-key and catalog record tables use labeled cards below 640px. Salesperson performance uses the same layout. Desktop table columns and controls remain available. Comparison tables retain local horizontal scrolling.
- Pre-Leads section navigation scrolls horizontally rather than occupying multiple header rows. Existing role-specific defaults and query parameters remain unchanged.
- Dialogs and confirmations have viewport-bounded width and height, scrollable content, larger close targets and spaced action buttons. Menus, selectors and popovers are width-bounded.
- Mobile fields use 16px text to avoid focus zoom, larger touch controls, wrapping action labels and responsive form grids. Long API-key text wraps within its panel.
- Income screening preserves its existing meanings: potential match requires verification; unlisted ZIPs indicate absent dataset coverage, not ineligibility. Qualification remains unconfirmed. No calculation or dataset changes.
- Chat uses the available content height. The workspace follows VisualViewport height on mobile, including resize events, while preserving pinch zoom. Real keyboard behaviour varies by browser.
- Proposal comparisons stack on small screens. Estimate/proposal previews use one column on phones and preserve two-column printed layouts.

## Verification

`npm run test`, `npm run typecheck`, `npm run build`.

`node scripts/check-mobile-layouts.mjs` uses the real WorkspaceShell, record table, income-screening component, dashboard metric cards, dialogs and chat components, with synthetic service responses. It blocks requests outside the local preview. Install its optional runtime with `npm install --prefix tmp/mobile-qa --no-save --package-lock=false playwright-core`; it uses installed Chrome, or the `CRM_QA_BROWSER` executable override. Fixtures and screenshots remain under ignored `tmp/mobile-qa`; app dependencies are unchanged.

The browser check covers 320x568, 360x640, 375x667, 390x844, 414x896, 640x360, 768x1024, 1024x768 and 1440x900. It verifies content overflow, drawer accessibility/focus restoration, viewport-bounded long dialogs, reachable save controls, and chat composer position. Table tests verify column-label alignment with permission-dependent selection columns.

This component check does not prove authenticated production page behaviour, touch map gestures, downloads on iOS Safari or physical soft-keyboard handling. Those require live acceptance testing on iOS Safari and Android Chrome. No live records, permissions or database schema are changed by this release. No migration is required for these layout changes.
