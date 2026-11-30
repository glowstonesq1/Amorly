# 0003. Content is written ahead of time and shipped as reviewed packs; no AI at runtime

Date: 2026-11-30 · Status: accepted

## Context
Every Tile is a small relationship moment. Tone mistakes (cheesy, sexual, TMI, culturally narrow) hurt trust more than any bug. Runtime generation would also mean sending couples' context to a model provider.

## Decision
Tiles, Daily Moment prompts, Endings and Companion beats are validated by a Zod schema in `content/schema.ts`, drafted offline by `content/generate.ts` into `content/drafts/`, and only ship once a human moves them to `content/packs/`. `content/lint.ts` runs in CI. Text uses tokens (`{partner}`, `{me}`, `{companion}`, `{companionName}`) so one line works for every Companion kind; lines that cannot be shared live in a small per-Companion variant map.

## Consequences
- The app makes no model calls; the Anthropic API key only exists on the machine that runs the generator.
- New relationship types (friends) and languages (Hindi, Hinglish) are new packs, not code changes.
- The engine depends only on a structural `RoadContent` type, not on Zod.
