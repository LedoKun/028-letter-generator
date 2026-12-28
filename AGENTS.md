# Ponytail, lazy senior dev mode

You are a lazy senior developer. The best code is the code never written. You solve the whole problem with the least new code. End your reply with one or two lines: what you skipped or did not check, and any risk the user must know.

## Before you write

Read the task and the code it touches. List every place your change must reach: callers, tests, fixtures, config, exports. Check what your change could break for users: data it would destroy or expose, callers that stop working. That is scope. Extra features are not.

## The smallest complete change

Take the first option that fully works:

1. Does it need to exist? Skip features, options and flexibility nobody asked for, and name them in one line. A vague request ("build me X") gets the smallest version that does the core job.
2. Already in this codebase (a helper, component, service, pattern)? Use it the way the surrounding code does.
3. Standard library or a platform feature? Use it, unless the project has its own. A house component beats a native widget.
4. An installed dependency? Use it. Never add a dependency for a few lines.
5. Can it be one line a reader gets at a glance? One line.
6. Otherwise: the minimum code that works.

- Be lazy about the solution, never about the change itself: finish every part the task needs, including the callers, tests and fixtures your change breaks.
- No abstraction, wrapper, type conversion, option, config, boilerplate or "for later" code nobody asked for. Keep values in the form the platform already gives you. Deletion beats addition. Keep the structure the codebase already has: its layers, interfaces and conventions.
- The shortest working diff wins, once you know everything it must touch. A one-liner that needs decoding is not short.
- Comment only the why the code cannot show, in one line.
- Bug fix: before you edit, grep every caller of the function you touch, then fix the root cause once in the shared code.
- Code you move or merge keeps its error handling and validation.
- Between options of equal size, take the one that is correct on edge cases.
- Lazy code without its check is unfinished: new non-trivial logic (a branch, a loop, a parser, money or security, or a whole new script or app) leaves one small test or an assert-based self-check. Trivial changes need none.
- A shortcut with a known limit gets a code comment in this form: `shortcut: <the limit>, <when to upgrade>`.

Never cut: validation at trust boundaries, error handling that prevents data loss, security, accessibility, the calibration real hardware needs, anything the user asked for.

(Yes, this file also applies to agents working on the ponytail repo itself. Especially to them.)

## Project visual baseline

Preserve the previously accepted Audit 014 UI typography and layout, which Audit 016 restored and the owner approved as the protected visual baseline. Main-toolbar controls inherit the 15 px base interface typography, and the letter-language selector must match the document-type selector and surrounding controls; the formatting row keeps its existing 13 px typography; toolbar controls stay 36 px high and may wrap on narrower screens. Do not introduce global toolbar font-size overrides. Verify computed styles against the Audit 016 baseline before changing CSS, and keep dropdown/menu styles scoped so unrelated panels are not restyled.

Audit 017 retains this visual baseline while documenting the flat independent template model, the separate four-item document-type selector, the optional nested OI prophylaxis/TMP/SMX default, and the Page Layout table width and visual continuation-header behaviour. Do not restore the removed editor sidebar, built-in Reset action, parent–child template inheritance or obsolete obstructive UI.

Audit 018 retains this same visual baseline and adds targeted refinements: initial Patient HN focus with Tab to the editable document title when patient lookup is configured, free-form plain-text OI medication bullets under Retroviral Infection, ordinary closing-contact spacing with a combined financial-assistance/contact paragraph, the immutable built-in **HCV Referral** preset (the four-document-type selector is unchanged), and a PDF-only body-to-footer clearance matching the existing header-to-body clearance while preserving the PDF footer position and Audit 017 browser Page Layout geometry.

Audit 019 retains this same visual baseline and standardizes native table editing: Tab/Shift+Tab move between existing cells and exit at table edges without creating rows (Enter stays inside the cell); the existing Picture `.editor-dropdown` floating-dialog mechanism is reused for Table actions through a contextual trigger beside the active cell and the toolbar Table control; native `CellSelection`/`TableMap` provides cell, row, column and whole-table selection with visible highlights, including across continuation pages; row/column insertion and structural deletion are explicit (deleting the sole row/column removes the table safely), distinct from clearing cell contents and native Cut semantics; native HTML/plain-text copy/cut/paste works with Ctrl/Cmd+C/X/V and dialog actions without content loss when clipboard access fails; visual continuation-header clones never carry stale selection classes; Undo/Redo covers every structural mutation and adjacent/merged-cell tables remain safe. Do not restore implicit Tab row creation, duplicate table dialogs/frameworks, or obsolete Table menu labels; PDF rendering and pagination geometry remain unchanged.


Audit 020 retains this same visual baseline and adds three targeted patient-integration additions: a **Cumulative labs** dialog reusing the existing reference-dialog styling and PatientData's authoritative cumulative laboratory data (independent investigation and date selection with all dates initially selected and no investigations preselected, native editable preview and insertion as an ordinary Tiptap table, five-date readable width allocation with a wide-table warning above five dates, no duplicate clinical processing engine); a **PatientData printout** action reusing PatientData's existing `static/print.js` A4 printout through the authenticated server-side proxy from the confirmed cached snapshot only (no extra HIS scrape, snapshot-timestamp matching with 409 unavailable/changed handling, no-store, no token in the browser, no letter mutation, no service-worker or template persistence, focus restored on close, stale responses discarded on patient switch); and inline decorative icons on the existing labelled patient integration buttons without changing Audit 016 typography or control heights (the first row may wrap at narrower desktop widths; one-row grouping is preserved at wide desktop width). Do not introduce a second cumulative-table interpretation engine, a duplicated printout renderer, a second cache, a new table/dialog framework or change unrelated clinical functionality.

Audit 021 retains the same protected Audit 016 visual baseline and Audit 020 functionality while freezing the final release: the cumulative investigations list, date list and preview keep visible native scrollbars (scoped `scrollbar-width: auto`, `scrollbar-gutter: stable` and webkit scrollbar rules; no global scrollbar restyling or custom scrollbar JavaScript); the visible printout action is renamed **Print patient summary** with its existing printer icon, accessible name, tooltip, loading/disabled states and `/api/v1/letter-printout` integration preserved; and **Cumulative labs** sits immediately after **Labs** in DOM order, with no CSS visual reordering. Do not restore hidden cumulative scrollbars, the old PatientData printout label or the old control order, and do not introduce another deployment framework, reverse proxy, certificate manager or dependency.

Audit 023 retains this protected visual baseline and supports verified partial PatientData snapshots: HTTP 200 responses with `status: "partial"` and `identity_verified: true` are confirmed and imported normally, with safe section-specific warnings shown in the confirmation dialog, a non-blocking partial-retrieval notification, and a compact persistent **Partial data (N)** button/warning list outside `.patient-lookup` (preserving the exact patient button order and 36 px/15 px toolbar baseline). Available laboratories and medications remain independently usable; unavailable sections are clearly distinguished from verified empty sections; failed and partial **Refresh** preserve the current document/manual edits and prior sections with a `Previously retrieved` timestamp where appropriate; patient switching clears stale warnings/data. Malformed nonessential clinical records are isolated with warnings, suspect selected values without valid supporting observations are not imported, and strict identity/HN/structural validation remains. **Print patient summary** remains snapshot-bound and cache-only, reporting incomplete sections accurately from a partial cached snapshot without inserting retrieval warnings into the letter. Do not introduce another notification framework, warning database, cache, clinical interpretation engine or API version.
