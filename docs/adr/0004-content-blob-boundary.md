# 0004. Personal content lives only in opaque ContentBlobs, apart from game mechanics

Date: 2026-11-30 · Status: accepted

## Context
End-to-end encryption is phase 2. If names, answers and photos are mixed into the same structures the engine and server reason about, adding encryption later means rewriting the engine and every query.

## Decision
Anything a Partner writes or uploads (display names, the Companion's name, Moment answers, Daily Moment answers, photos) is a `ContentBlob`, handled by one module. The engine and the server's mechanics only hold ids that point to blobs. Today a blob is plaintext JSON or an R2 key; in phase 2 the same module encrypts on the Device and the server stores ciphertext.

## Consequences
- The server can still enforce every rule (Days, Rolls, Flags, Bond) because none of them depend on personal text.
- Server-side features that read personal text (search, moderation) are ruled out by design.
- Push notifications never contain content, which is also a product rule.
