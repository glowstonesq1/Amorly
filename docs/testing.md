# Testing strategy

What breaks this product is not a crash. It is a third person getting into a Space, a Partner rolling twice and the Road drifting out of sync, a notification that shows a private answer on a locked screen, or a Space that says "deleted" and isn't. Tests are weighted toward those.

## Layers

| Layer | Tool | Runs | What it owns |
|---|---|---|---|
| Engine unit + property | Vitest, fast-check | every push, < 5 s | Road rules: Days, Rolls, Bond bounds, Flags, draws, Companion, Endings, determinism |
| Content | `content/lint.ts`, Vitest | every push | schema, banned words, lengths, unreachable Tiles/Endings, all Endings reachable by play |
| Durable Objects | `@cloudflare/vitest-plugin` (workerd; the brief names its old package `vitest-pool-workers`, renamed Aug 2026) | every push | pairing, tokens, access control, persistence, alarms, deletion |
| Worker HTTP | same pool, `SELF.fetch` | every push | routing, auth header handling, rate limits, error shapes |
| Web components | Vitest + Testing Library (jsdom) | every push | forms, dialogs, reduced-motion fallbacks, i18n keys present |
| End to end | Playwright, two browser contexts | PRs touching `apps/` | the two-Partner journey, one context in Asia/Kolkata, one in America/New_York |
| Budgets | Lighthouse CI | PRs touching `apps/web` | JS < 170 KB gz first load, LCP < 2.5 s (Moto G Power, 4G), a11y score ≥ 95 |

No mocks of our own modules. Fakes only at true external seams: the clock (passed in), the die (passed in), Open-Meteo (fixture responses), Web Push endpoints (a local receiver).

## Must-have cases

### Engine (done in Milestone 1)
- One Roll per local Day across timezones and both DST transitions; property test over random time jumps.
- Bond never leaves 0..100. Positions stay on the Road. Same state + action = same result.
- Same-position meeting starts the Companion once, then grows it; never at start or finish.
- An Ending is always reached when both keep playing; Flag/Bond selection is exact.

### Pairing and access (Milestone 2)
- Two simultaneous redemptions of one Pairing Code: exactly one succeeds, the other gets "code not valid".
- A code is dead after redemption, after 10 minutes (alarm fires and storage is empty), and after a wrong-Space use.
- A third redemption on a full Space is impossible even with a freshly made code (only Re-invite makes codes for a full Space, and it rebinds a slot).
- Wrong, missing, revoked or other-Space token → 401 with no detail; no endpoint reveals whether a Space exists.
- Only token hashes are stored: read raw DO storage in the test and assert no token appears.
- Rate limit on code creation and redemption per IP.

### Road over the wire (Milestone 2)
- Dice are produced server-side; a client-sent `value` is ignored.
- ROLL from both Partners in the same millisecond: both apply, in some order, state consistent.
- WebSocket: both connected Partners receive the same state after an intent; hibernation and wake keep the socket usable.
- HTTP-only Partner (no socket) can play a full Day.

### Moments, presence, push (Milestone 3)
- Daily Moment answer hidden from the other Partner until they answer (API, not just UI).
- Photo > 200 KB or not WebP is rejected server-side.
- Push payloads contain no Space content: assert the exact payload bytes.
- "Thinking of you" rate limit.
- Offline: queued intents replay once on reconnect and are idempotent (intent ids).

### Life of a Space (Milestone 4)
- Expiry pushes at 48 h and 24 h; Renewal needs both Partners; one tap alone does nothing.
- Grace Period is read-only (every write intent rejected) and Keepsake still downloads.
- Hard delete at the end of Grace and on Ending a Space: DO storage empty, R2 prefix empty, push subscriptions gone; later requests get the neutral "this space is closed" response.
- Re-invite revokes the old Device's token before the new one is bound.

### End to end (Milestones 2–4)
Partner A (Asia/Kolkata) and Partner B (America/New_York) in two browser contexts: create, share code, pair, both roll, choose, meet on a Tile and name the Companion, answer a Daily Moment and see the reveal, end the Space and see the neutral screen on B.

## Coverage targets

Line coverage is not a target. Every rule in the brief that has a "must", "only", "never" or "exactly" has at least one test named after it. The engine and `SpaceDO` aim for every error code exercised.

## Gaps today

- Engine has no test for SET_TIMEZONE granting an extra Roll (accepted risk, see decisions).
- No visual regression; the board is canvas-free HTML so Playwright screenshots can be added in Milestone 5 if drift becomes a problem.
