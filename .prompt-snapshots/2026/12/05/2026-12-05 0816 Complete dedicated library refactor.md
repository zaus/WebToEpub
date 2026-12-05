---
description: Complete the separation of acquisition and library pages and restore full library workflows.
timestamp: 2026-12-05T08:16:11-05:00
model: GitHub Copilot / Claude Sonnet 5.5
applyTo: "{plugin/**,unitTest/**}"
---

# Complete dedicated library refactor

## User prompts

> - remove legacy library renderer
> - restore the library pages missing features that were readded afterwards

> commit all the latest changes., then continue from where you left off.

## Summary

- Removed the popup-specific library renderer, shelf form, metadata form, upload hover helpers and DOM render notifications from `Library.js`; library core now emits change/error events.
- Kept storage, EPUB merge/import/export, metadata rewrite, queueing and adapter logic reusable from the dedicated page.
- Rebuilt `LibraryPage.js` with editable EPUB metadata, source URL/filename editing, sorting, drag/drop, selection, update/preview handoff, update-all-unlocked, lock, merge, upload, import/export, clear, selected delete/download and URL-list acquisition.
- Added an acquisition-task handoff in `main.js`; library actions now open the existing acquisition page and process queued jobs there.
- Kept the acquisition page free of library-management markup and moved download-after-update configuration to `library.html`.
- Focused dedicated-library, storage, archive, preferences and integration tests pass; targeted lint and full packaging lint pass.
- Manifest is 1.0.14.80.
