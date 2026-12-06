---
description: Fix the library page select-all handler being shadowed by a DOM element property.
timestamp: 2026-12-06T07:33:09-05:00
model: GitHub Copilot / Claude Sonnet 5.5
applyTo: "{plugin/js/LibraryPage.js,unitTest/DedicatedLibrary.test.cjs}"
---

# Fix library select all

## User prompt

> select-all action doesn't seeme to be firing

## Summary

- Found `LibraryPage.selectAll()` was shadowed by `this.selectAll`, which referenced the checkbox DOM element.
- Renamed the element reference to `selectAllInput` so the event handler calls the method correctly.
- Added a regression assertion preventing the method-name collision.
- Focused tests and lint pass.
