---
description: Replace the library export with directly usable version 3 folders and real media files.
timestamp: 2026-12-06T07:51:59-05:00
model: GitHub Copilot / Claude Sonnet 5.5
applyTo: "{plugin/js/Library.js,plugin/js/LibraryPage.js,unitTest/LibraryArchive.test.cjs,unitTest/BrowserEpubStorage.test.cjs,unitTest/DedicatedLibrary.test.cjs}"
---

# Usable library archive format

## User prompt

> export-import format isn't very usable -- each book folder should be `<index>_<book-filename-without-extension>` rather than just `<index>`, and within each book subfolder the files should be directly usable rather than named according to their property: `cover.<ext>` is the cover image, `<book filename>.epub` is the actual book, full metadata should just be exported directly as a JSON file `metadata.json`

The user clarified that backwards compatibility with old archives is not needed.

## Summary

- Added library archive format version 3 and made the importer require it.
- Each folder is `Library/<index>_<sanitized filename>`.
- Each folder contains a real `<filename>.epub`, a real `cover.<detected extension>` when present, and a human-readable `metadata.json` containing full EPUB/browser metadata and archive file references.
- Export is centralized in `Library.LibCreateArchive()` and used by both the full-page library and existing export API.
- Added archive structure and round-trip test coverage; focused archive/storage tests and full extension packaging lint pass.
