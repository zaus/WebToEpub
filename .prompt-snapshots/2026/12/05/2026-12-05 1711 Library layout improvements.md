---
description: Reorganize the dedicated library toolbar and card actions for clearer responsive use.
timestamp: 2026-12-05T17:11:45-05:00
model: GitHub Copilot / Claude Sonnet 5.5
applyTo: "{plugin/library.html,plugin/css/library.css,plugin/js/LibraryPage.js,plugin/manifest.json,unitTest/DedicatedLibrary.test.cjs}"
---

# Library layout improvements

## User prompt

> fix layout issues with library view: align top-bar options, shorten autodownload label, group batch actions, move acquire actions, confirmations, metadata title headers, hover selection, selected highlight, split button menus.

## Summary

- Aligned the library title, autodownload setting and sort control in the top bar.
- Shortened the autodownload label to “Autodownload New Chaps” with the full original text as a tooltip.
- Grouped Selected, Library and Acquire actions in semantic fieldsets with explanatory titles; moved Original page beside From URLs.
- Preserved confirmation prompts for individual delete, selected delete and clear library.
- Uses the EPUB metadata title for shelf headers, clamps card titles to two lines, and moves hover/focus selection next to the title with a subtle selected-card highlight.
- Replaced the card button grid with Update and Preview split actions and secondary menus for metadata/lock/merge/delete and source/download.
- Bumped the manifest to 1.0.14.82. Focused tests and full packaging lint pass.
