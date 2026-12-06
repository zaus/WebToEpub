---
description: Make automated library updates independent of optional local EPUB downloads
timestamp: 2026-12-06 08:11
model: GitHub Copilot (Copilot SDK in VS Code)
applyTo: "plugin/**/*.{js,json}, unitTest/**/*.cjs"
---

# Remove update download dependency

## Exact user prompt

> when updating the book it requires saving a local copy before proceeding with chapter updates -- why? remove that dependency, as updating should proceed without user input.

## Summary

Automated library acquisition/update tasks now force optional EPUB downloads to background mode without a Save As prompt and no longer wait for the local download before returning from a completed library update. The merged EPUB is persisted first; optional download completion clears the new-chapter marker, while download failures are reported without failing or blocking the library update.

## Decisions and changes

- Added an explicit `waitForDownload` control to `Library.LibAddToLibrary` while retaining the prior awaited behavior for direct/manual callers.
- Marked library tasks consumed through `popup.html?task=1` as automated background updates.
- Forced automated task downloads to use non-interactive browser download mode.
- Added regression tests for non-blocking completion, background mode, asynchronous marker cleanup, and non-fatal download errors.
- Bumped the extension manifest to `1.0.14.85`.

## Verification

- `node --test unitTest/DedicatedLibrary.test.cjs unitTest/BrowserEpubStorage.test.cjs` — passed.
- `npm run lint` — passed, including packaging and ESLint.

## Follow-up prompt at 2026-12-06 09:09

> commit, push.
>
> what's the status of local filesystem library sync?

The WebToEpub and WepubLibrary changes are being committed and pushed separately. Local filesystem storage remains a basic loopback happy-path implementation: load/save/delete/browse and EPUB persistence are available, but durable synchronization, migration, metadata sync, stale-revision handling, cross-context coordination, restart recovery, and production filesystem validation remain incomplete.
