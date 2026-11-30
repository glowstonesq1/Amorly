# Proposed protocol changes (none applied)

The Worker implements `packages/protocol` as written. These would make the client simpler or fix gaps; none are required.

1. **Applied:** `REINVITE` while `waiting` (slot 0 only) mints a fresh join code for slot 1 and replaces `pendingInvite`. An unjoined Space is deleted after 7 days.
2. **`SpaceView.road` is non-null while `waiting`.** The Worker returns a provisional Road (same seed, creator timezone twice); the real Road replaces it when the second Partner joins. `canRoll` is meaningless then; clients must check `status`. Proposal: `road: RoadState | null`.
3. **Moment-tile answers are hidden until you answered** (same gating as Daily Moment). The view has no explicit `theyAnswered` for Moment tiles; clients infer it from `entry.partner !== me` and no answer for me. Proposal: add `answered: PartnerIndex[]` to `StoryItem`.
4. **Intent error codes.** A Moment-tile CONTINUE without a valid answer returns `bad_request`; a second THINKING_OF_YOU inside 10 minutes returns `rate_limited` (HTTP 429). HTTP statuses: 400 bad_request/code_invalid/engine errors, 401 unauthorized, 403 read_only, 409 not_ready, 429 rate_limited.
5. **Revoked Device sockets** are closed with code 4001 ("revoked"); clients should treat it as "show the re-pair screen". Replaced sockets (more than 4 per Partner) close with 4000.
6. **`ServerMessage`**: no change needed; `ended` is sent right before a close with code 1000.

## Additions the Worker already implements (packages/protocol NOT edited; types live in `src/wire.ts`)
Please add these to `packages/protocol/src/index.ts` (additive):
```ts
// SpaceView
pendingRebind: { expiresAt: number } | null; // set for the TARGET of an open re-invite; null otherwise
// Intent union
| { type: "CANCEL_REINVITE" } // either Partner; revokes the open re-invite code; no-op if none
// Endpoints
// POST /api/space/ws-ticket -> WsTicketResponse; GET /api/space/ws?ticket=<spaceId>.<ticket>  (?auth= deprecated)
export interface WsTicketResponse { ticket: string } // 64 hex, single use, 30 s
```
Behaviour: a re-invite code is refused (`code_invalid`, code stays open) while the target Device is connected or was seen in the last 12 h, so a re-invite only works for a lost phone.
