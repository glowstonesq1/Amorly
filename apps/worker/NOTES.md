# @amorly/worker notes

Cloudflare Worker + three SQLite-backed Durable Objects. No R2, KV, D1, analytics or paid resources.

## Layout
- `src/index.ts` router only. `src/space.ts` `SpaceDO` (all Space state and rules). `src/pairing.ts` code generation and `PairingCodeDO`. `src/ratelimit.ts` `RateLimitDO`. `src/push.ts` VAPID web push. `src/pack.ts` the one place that picks the content pack (currently `couple-sample.json`; switch to `couple-v1.json` there).
- Secrets: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (base64url, raw P-256), `VAPID_SUBJECT`; optional `RATE_SALT`. `pnpm --filter @amorly/worker vapid [--write]` generates them (`--write` fills the gitignored `.dev.vars`).
- Durable Objects are declared with the `exports` map in `wrangler.jsonc` (see docs/decisions.md), not `migrations`.

## Things worth knowing
- Plaintext invite code: the `SpaceDO` keeps the plaintext Pairing Code only inside the inviter-facing `invite` in its meta row, with its expiry, so `view.pendingInvite` can show it again. It is deleted when the code is redeemed, expires (alarm event) or the Space ends. `PairingCodeDO` stores only `{spaceId, slot, kind, expiresAt}` and is addressed by SHA-256 of the code. This is acceptable because the inviter already has the code.
- Tables are created in `init()`, not in the constructor, so a request to a random never-created id leaves no storage behind. The constructor only checks whether tables exist.
- One DO alarm per Space, always set to the next of: invite expiry, 48 h and 24 h warnings, Expiry, hard delete. Every request also settles due events itself (`settle()`), so a late alarm never shows stale state.
- Test clock: `SpaceDO.testAdvance(ms)` exists but throws unless `env.TEST_CLOCK === "1"` (only set by `vitest.config.ts`). In that mode the real alarm is parked 6 h ahead so only `runDurableObjectAlarm` fires it.
- A waiting Space survives its code expiring (REINVITE by slot 0 mints a fresh join code, replacing the old one); it is deleted if still unjoined 7 days after creation.
- The other Partner's Moment-tile answer is hidden until you have answered, same rule as the Daily Moment, enforced in `view`.
- Push: subscriptions keep only the endpoint (no keys are needed without a payload). Endpoints must be https, non-IP, non-localhost. Pushes are empty-bodied. A push is sent to the other Partner only if they have no open socket. Expiry reminders go to both.
- No counters / analytics of any kind (skipped on purpose for now).
- Unknown `/api/*` returns 404 `{ok:false,error:"bad_request"}`; an unexpected exception returns 500 with the same body.
- Success bodies are the bare contract types (`CreateSpaceResponse`, `JoinResponse`, `SpaceView`); `IntentResponse` has `ok:true`. Errors are always `{ok:false,error}`.
