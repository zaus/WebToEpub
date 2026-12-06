---
description: Fix the dedicated library page loading Util.js before EpubPacker metadata saves.
timestamp: 2026-12-06T07:56:08-05:00
model: GitHub Copilot / Claude Sonnet 5.5
applyTo: "{plugin/library.html,plugin/manifest.json,unitTest/DedicatedLibrary.test.cjs}"
---

# Fix library metadata save dependency

## User prompt

> saving book metadata fails with `ReferenceError: util is not defined` ... fix

## Summary

- Added `Util.js` to `library.html` before `EpubPacker.js` so the EPUB packer constructor has its expected utilities during metadata saves.
- Added a regression test asserting this script order.
- Bumped the extension to 1.0.14.84.
- Focused tests and full `npm run lint` pass.
