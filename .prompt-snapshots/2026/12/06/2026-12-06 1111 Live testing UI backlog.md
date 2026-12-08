---
description: Implement dedicated options navigation, help popovers, companion guidance, and recent library sorts
timestamp: 2026-12-06 11:11
model: GitHub Copilot (Copilot SDK in VS Code)
applyTo: "plugin/**/*.{html,css,js,json}, unitTest/**/*.cjs"
---

# Live testing UI backlog

## Exact user prompt

> Since those instructions (and links to open the pages) aren't readily visible, I've added it to a new backlog section -- please implement it along with the other items. commit after appropriately grouped changes, and push when finished.

## Summary

Implemented all items in the Live Testing Features + Bugfixs backlog: Recently Added/Updated sorting, a dedicated Options full page, Acquire/Library/Options navigation, companion setup and diagnostic links, and contextual Help popovers with external Learn more links.

## Key decisions

- Source-specific metadata, manual parser selection, reading-list controls, and diagnostics remain on acquisition.
- Persistent acquisition preferences moved to Options and continue using localStorage.
- Library creation and content-update timestamps are stored with books and exported/imported in version-3 archives.
- The Options page documents the current companion limitation rather than bypassing provider capability validation.

## Verification

- Focused Node tests passed.
- Unique page element IDs validated.
- Options controller syntax validated.
- `npm run lint` passed, including packaging and ESLint.

## Follow-up bug report at 2026-12-07 05:32

Exact prompt:

> moving the options broke the acquisition page:
>
> Uncaught (in promise) TypeError: Cannot read properties of null (reading 'addEventListener')
>     at addEventHandlers (main.js:535:60)
>     at window.onload (main.js:644:13)

The acquisition startup still referenced `manualDelayPerChapterTag`, which had moved to Options. Removed that acquisition-page listener and moved whole-number validation to `OptionsPage.js`. Bumped the extension to `1.0.14.87` and added a regression assertion. Focused tests and `npm run lint` pass.

## Second follow-up bug report at 2026-12-07

Exact prompt:

> acquisition page broke again
>
> TypeError: Cannot read properties of null (reading 'tagName')
>     at Object.isTextInputField (ext://js/Util.js:824:25)
>     at setUiFieldToValue (ext://js/main.js:99:18)
>     at populateMetaInfo (ext://js/main.js:93:9)

The translator and file-author-as controls are parser-populated per-book metadata, not persistent preferences. Restored both hidden rows to `popup.html`, removed them from Options, bumped the extension to `1.0.14.88`, and added regression assertions. Focused tests and `npm run lint` pass.

## Third follow-up bug report at 2026-12-07

Exact prompt:

> encountered another error; please launch each page and check for further errors
>
> TypeError: Cannot set properties of null (setting 'hidden')
>     at setUiToDefaultState (ext://js/main.js:67:70)

Removed acquisition dependencies on moved Options-only controls, including parser row visibility writes and the chapters-page checkbox. Filename templates now read from loaded preferences rather than the moved DOM control. Bumped to `1.0.14.89`, added regressions, and smoke-launched Acquire, Library, and Options through Playwright with a mocked extension API; all three reported no page errors. Focused tests and `npm run lint` pass.

## Library update feedback report at 2026-12-07

Exact prompt:

> I don't think 'autodownload new chapters' option is doing anything, and the library page used to show a green message when new chapters were available for a book -- the acquisition page for one of the books in my library has new 47th chapter, but it's not reflected on the library page

Found two issues: the library page initialized the autodownload runtime preference from the unchecked DOM default before restoring localStorage, and storage updates made by the acquisition tab did not refresh an already-open library tab. Restored the checkbox before constructing `Library.userPreferences`, added `chrome.storage.onChanged` reloads for library fields, and clarified that autodownload runs after an explicit Update action rather than polling sources. Bumped to `1.0.14.90`; smoke tests confirmed the persisted checkbox and no page errors, with focused tests and lint passing.

## Pending-update attribution report at 2026-12-07

Exact prompt:

> so the green 'new chapters' indicator only shows up after the library has been scanned for updates? I think it's showing up on the wrong book though -- I manually updated a new chapter from the first book in my library, and the second book should have a pending update, but the green indicator is now showing on the first book.

The original green count represented chapters already merged into a book but not yet downloaded locally, not chapters detected on another source. Implemented a distinct pending-source count: the card's Check action now loads the source through the acquisition parser, compares chapter URLs with the selected book EPUB by ID, and stores/refreshes that book's indicator. Updated cards show separate labels for available updates versus merged-but-undownloaded chapters. Successful merges clear the checked book's pending count. Bumped to `1.0.14.91`, with unit regressions and lint passing.
