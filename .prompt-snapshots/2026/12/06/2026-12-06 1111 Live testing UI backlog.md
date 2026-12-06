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
