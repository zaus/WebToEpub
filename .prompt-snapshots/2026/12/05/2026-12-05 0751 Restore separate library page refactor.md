---
description: Checkpoint the revert to separate acquisition and library pages plus partial cleanup.
timestamp: 2026-12-05T07:51:06-05:00
model: GitHub Copilot / Claude Sonnet 5.5
applyTo: "{plugin/**,unitTest/**}"
---

# Restore separate library page refactor

## User prompts

> due to browser extension height limitations (popup can't be taller than 600px), we need to go back to the previous separate acquisition and library full-pages -- revert to commit 91435b8ef5f2d8f6683d8b236503bc1bdc4cdac3, then bump the plugin version back up. I want to all library-specific elements out of the acquisition page (such as the redundant 'Library' button next to the 'Advanced Options' button).

> - remove legacy library renderer
> - restore the library pages missing features that were readded afterwards

> commit all the latest changes., then continue from where you left off.

## Summary

- Restored `plugin/` and `unitTest/` from the dedicated library-page commit `91435b8e` without rewriting pushed history.
- Removed the popup library button, hidden library section, templates and metadata dialog from `popup.html`; only the acquisition-side Add to Library action remains.
- Made the extension launch directly into the acquisition page when the active tab has a registered parser, otherwise into `library.html`.
- Added popup-independent preference handling for library-only controls, moved download-after-update configuration into `library.html`, and added a return-to-acquisition control.
- Added tests asserting the separate-page boundary and bumped the manifest to 1.0.14.80.
- Work is intentionally mid-refactor: legacy `Library.js` rendering methods and some library-page restoration remain to be removed/completed in follow-up commits.
