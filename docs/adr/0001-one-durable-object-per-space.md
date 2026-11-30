# 0001. One Durable Object per Space is the only authority for that Space

Date: 2026-11-30 · Status: accepted

## Context
Two Devices act on the same shared state, often hours apart and sometimes at the same moment. We need ordering, atomic updates, live updates when both are online, and hard deletion of everything a couple ever made.

## Decision
Each Space is one `SpaceDO` instance using Durable Object SQLite storage. It holds the Partners, Device token hashes, Road state, Flags, Daily Moments, Story Entries and push subscriptions. Every intent goes through it. There is no global database of Spaces; the Worker routes by Space id to the DO.

## Alternatives
- **D1 with a row per Space**: easy reporting, but concurrent writes need explicit transactions and live updates need a second system.
- **KV**: eventually consistent; two Rolls could both pass "one per Day".

## Consequences
- Single-threaded per Space, so "one Roll per Day" and "a third Partner is impossible" are plain code, not locking.
- Deleting a Space is `deleteAll()` plus R2 prefix deletion.
- No cross-Space queries. Aggregate counts go to Workers Analytics Engine instead, content-free.
- Moving off Cloudflare later means rewriting the persistence layer, not the engine.
