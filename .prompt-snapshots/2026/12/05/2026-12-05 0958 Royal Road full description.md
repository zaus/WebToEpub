---
description: Prevent Royal Road JSON-LD or Open Graph teasers from truncating acquired EPUB descriptions.
timestamp: 2026-12-05T09:58:38-05:00
model: GitHub Copilot / Claude Sonnet 5.5
applyTo: "{plugin/js/parsers/RoyalRoadParser.js,plugin/manifest.json}"
---

# Royal Road full description

## User prompt

> fix the metadata description during acquisition -- it's currently truncating, but should save the full text

## Summary

- Changed Royal Road metadata extraction to compare JSON-LD, page-body and Open Graph description candidates.
- Selects the longest complete paragraph set so a short structured-data teaser no longer replaces the full blurb available in the page body.
- Bumped the extension manifest from 1.0.14.80 to 1.0.14.81.
- Verified the selection logic with a focused Node probe; parser lint and full extension packaging/lint pass.
