# Decisions log

Smaller calls made while building. Hard-to-reverse ones are ADRs in `docs/adr/`.

## Milestone 1

- **Review fixes (Milestone 1 review)**: Rolls are guarded by `lastRollAt` compared as Days in the Partner's *current* timezone, so switching timezone cannot grant extra Rolls (before the fix, alternating Kiritimati and GMT-12 gave six Rolls in one Day). `apply` now returns `bad_partner`, `bad_time` and `bad_content` instead of throwing. State records the pack (`id@version`). A pending choice whose Tile vanished from the pack can be skipped with CONTINUE.

- **Monorepo with pnpm workspaces**: `packages/engine`, `content`, later `apps/web` and `apps/worker`. pnpm is already installed and is strict about phantom deps.
- **TypeScript 6.0, not 7.0**: 7.0 (native port) is out, but Vite/Vitest/Workers tooling has had less time on it. Revisit at Milestone 5.
- **"Moment tile" vs "Daily Moment"**: kept both words but they are different things (glossary). Code uses `moment` for the Road tile kind and `daily` for Daily Moments to keep them apart.
- **"Ending" vs "Ending a Space"**: the Season's Ending is a noun; ending a Space is always written as the full phrase. Code uses `ending` and `endSpace`.
- **Road layout is decided at Season start from the seed**: positions get a kind (choice, moment, milestone, companion); which Tile of that kind appears is drawn when a Partner lands, so Flags set earlier shape it. Milestones sit at fixed quarters so both Partners pass them.
- **Each landing draws its own Tile**: two Partners landing on the same position at different times can see different Tiles. Simpler than freezing the position, and landing at the same time on the same position becomes a Companion event anyway.
- **Bond is 0..100, starts at 50, clamped**. Choice effects are limited to -10..+10 by lint.
- **Playful tone includes sweet tiles; sweet tone excludes playful tiles.** Sweet is the safer subset.
- **Engine-set Flags**: the engine sets `companion.arrived` so content can require it. Lint treats it as always reachable.
- **Companion naming**: either Partner can name the Companion while it is unnamed; the first name wins and clears the prompt for both. The name is a ContentBlob id. Companion Story Entries have no single Partner (`partner: null`) because a meeting belongs to both.
- **A meeting outranks the Tile it happens on**, milestones included. Accepted: the milestone is a marker, and meeting your Partner is the bigger moment.
- **Finishing**: a Partner who reaches the last position stops rolling. When both have finished the engine picks the first Ending (by pack order) whose Flag and Bond conditions match. Lint requires one Ending with no conditions as the fallback.
- **Engine returns results, does not throw**: `apply` returns `{ ok: true, state, entries } | { ok: false, error }` so the DO can answer clients without try/catch on expected cases (already rolled today, not your pending tile...).
- **Workers test package**: the brief names `@cloudflare/vitest-pool-workers`; Cloudflare renamed it to `@cloudflare/vitest-plugin` (v1, Aug 2026, supports Vitest 5). Using the new name.
- **DO class declaration**: Cloudflare now declares Durable Object classes with an `exports` map (`"storage": "sqlite"`) instead of the `migrations` array; once deployed with `exports` you cannot go back. Using `exports` from the first deploy since there is no history to preserve. New namespaces must be SQLite-backed anyway (July 2026 change), and SQLite DOs are on the Workers Free plan, so Milestone 2 needs no paid resource.

## Milestones 2–4 (security audit)

- **Re-invite cannot be used to take over a present Partner.** "Re-invite my partner" is the lost-phone path, so it must work without the other Device. But the audit showed either Partner could re-invite and redeem the code on their own phone, locking the other out. Now a rebind code only works if the target slot has had no activity for 12 hours. The target Partner sees "Your partner opened a re-invite for your place" with a Cancel, and either Partner can cancel. Trade-off: recovery after a lost phone waits until 12 hours after the last use of the old phone. That is acceptable for a once-in-a-while event.
- **WebSocket auth uses a 30-second single-use ticket**, not the long-lived token in the URL, so the token never shows up in edge logs.
- **Push endpoints are allowlisted** to the real browser push services, and every recipient gets at most one notification per 10 minutes.
- **Blob storage stays in the Space's own SQLite** (no R2 yet, since R2 needs a billing plan): 50 MB per Space, 300 blobs per Partner, and unreferenced uploads are deleted after an hour.

## Together update (UX pass after launch)

The problem: next to WhatsApp, Amorly gave couples a game and a question, but not the two things long-distance couples work out by hand every day: when they can actually talk across the time gap, and how long until they're together. Amorly stays deliberately not a chat. Its job is to create the reason and the moment to talk; the talking happens wherever they already talk.

- **Our Week.** Each Partner marks their own hours as Free for you, Maybe (plans) or Busy (away). The categories are coarse on purpose, with no reasons asked for, nothing inferred, and nothing about the other person tracked. Blocks are stored as absolute instants (30-minute aligned), so each Device shows both lanes in its own time. Half-hour zones such as India's show up as half-filled hours rather than being rounded. A window runs from roughly yesterday to two weeks out; older blocks are pruned on read. Edits replace a range of at most 3 days, which keeps conflicts small and replays idempotent. Helpers live in `packages/engine/src/week.ts`: they are pure and shared by the Worker and the PWA, but they are not Road rules.
- **Overlap** ("Best time to talk") counts only time when both are Free. Maybe never counts, so plans are never quietly volunteered. It is shown in --leaf green because it belongs to neither Partner's colour. Night hours on the other side get a small moon as a hint, never as data.
- **Next together (Visit).** Either Partner sets one shared date, stored as the start of that local day. It is the only countdown in the app and it counts toward something, not away from it, so it doesn't conflict with the no-streaks rule.
- **Reactions** to the Daily Moment answer, available only after both answers are revealed: Love this, Ha, Hug, Tell me more. "Tell me more" is the bridge to an actual conversation. Reactions send no push notification. The bar for interrupting someone's phone stays at thinking-of-you and expiry.
- **Home becomes "Today".** The order is two clocks (the time gap is the core long-distance fact), then Next together and Best time to talk, then the Daily Moment, Bond and the Road. The Road is still there but is no longer the only reason to open the app.
- **Privacy.** Week blocks and the visit date are personal content. They are stored only in the Space's Durable Object and deleted with it, and in the E2EE phase they move behind the ContentBlob boundary with everything else.

## Postcards, bonus rolls, place search

- **Postcards replace "more chat".** Either Partner can Ask (a question), Tell (a small note) or Show (a photo). Replies go back and forth on the card, and the other Partner can react. Text stays while the Space lives, capped at the newest 60 postcards with up to 40 replies each. It is asynchronous on purpose: no typing indicators, no "online", no read receipts.
- **Photos fade.** A photo is sealed until the recipient taps to open it, and its id is not in their view until then. It fades 5 minutes after opening, or 10 days after sending if never opened. The bytes are deleted on the Space alarm, not just hidden. The recipient can save the photo while it's open. **The sender never learns when it was opened**: their own photo always reads "fades after they open it", so fading is not a read receipt. Only an actual reply or reaction tells you they saw it.
- **Bonus rolls, earned by connecting, not by grinding.** The base is still one roll per Day. A second roll unlocks when both Partners have answered today's Daily Moment, and a third when you write back to one of their postcards. Three a day was the hard cap in the engine (four since the Arcade, below). Unlimited rolls would finish a 60-tile Road in a day or two and turn the Road into a slot machine. Bonus rolls make opening the app pay off without punishing anyone who doesn't, and there are still no streaks.
- **Place search.** One box: type a city and pick a suggestion from Open-Meteo geocoding, which brings its own timezone, city and weather coordinates; or type a timezone name or "GMT+5:30". Some browsers list legacy zone names (Asia/Calcutta), so the app shows and stores the current names (Asia/Kolkata).
- **`keep_vars: true`** in wrangler.jsonc, so Git deploys keep variables set in the dashboard.

## iPhone photo uploads

- **Root cause, not a missing compressor.** Postcards already compressed photos the same way the Daily Moment did. Safari cannot encode WebP: `canvas.toBlob("image/webp")` quietly returns a PNG. That PNG was over the 200 KB cap and failed the Worker's WebP-only magic check, so every iPhone photo failed in both places.
- **Fix.** The client probes once per photo and encodes JPEG where WebP isn't supported, through the same quality/size loop. The Worker accepts WebP or JPEG by magic bytes and serves each with its real content type. The `blobs.kind` column still says `'webp'` (it means "image"); renaming it would need a migration for no behaviour change.
- **Kept the 200 KB cap, did not raise it to 1 MB.** At a 1280px long edge, 200 KB is visually lossless on a phone. The cap was never the bug. Five times the bytes would cost storage (50 MB per Space), upload time on 4G, and fade-deletion work for nothing a viewer can see.
- **No `browser-image-compression` dependency.** The canvas path is about 60 lines and the library would use part of the 170 KB JS budget. The library also calls `toBlob`, so it has the same Safari WebP problem.
- Re-encoding through a canvas strips EXIF, so GPS never leaves the phone. Orientation is applied before encoding: `createImageBitmap` uses `imageOrientation: "from-image"`, and the `<img>` fallback applies orientation by default.

## Arcade (Today becomes a dashboard)

- **Today is a grid of small games.** The order is the clocks, then Together, then the Daily Moment (full width), then Moment Hunter, Couple's Trivia and the Road tile. Postcards sit below. The grid is two columns on phones and three from 900px. A tapped game opens in place, across the row.
- **The Road moved to its own screen (`/board`), it was not removed.** Rolls are what every bonus pays out in, so hiding the Road would make "+1 Bonus Roll" meaningless. The engine and stored state are unchanged. The Road tile on Today shows your tile, whether a roll is ready, and how to earn the next one.
- **One shape for every Arcade game.** Both Partners answer the same prompt, nobody sees the other's answer until both have, and then either Partner can start the next round. `ARCADE_NEXT` names the round it is ending, so two taps can't skip a round. Rules are pure functions in `packages/engine/src/arcade.ts`, shared by the Worker and the dev mock, and stored as one kv row per game.
- **Moment Hunter.** A gentle photo prompt (30 in the pack), with photos going through the fixed upload path. The answer must be a fresh photo the Partner uploaded, not one already used elsewhere. Last round's photos are deleted when the next round starts.
- **Couple's Trivia.** One question with four answers (25 in the pack). Each Partner picks their own answer and guesses the other's. The pick is the answer key, so there is no separate "correct answer" to set up and nothing to cheat. The reveal shows both picks and both guesses.
- **No streaks, on purpose.** The brief asked for a streak counter. The product rule from day one is no streaks: a streak turns a missed day into a loss, and in a long-distance relationship that guilt lands on the person who was busy or asleep. Instead the cards count what you've done together (rounds finished, times you read each other right). These counts only go up. Changing to a real streak would be a small UI change, but it should be a deliberate product call.
- **Bonus roll.** Finishing any Arcade round together grants one "arcade" bonus Roll per day, however many rounds are played. `MAX_ROLLS_PER_DAY` goes from 3 to 4: one base roll plus three ways to connect.
- **Push.** Answering a round notifies the other Partner with the usual content-free push. Starting the next round doesn't.

## Arcade Games (turn-based Games; first PR of two)

The full model, state machines and invariants are in `docs/arcade-games.md`. The first PR ships the infrastructure and four games: Question Swap, Three-Clue Object, One-Sentence Story and Prediction Envelope.
- **No polling. The existing WebSocket carries every move.** The brief asked for polling every 3–5 s. The Space already pushes each Partner a fresh view after every change, and the store refetches on focus, visibility and reconnect. Polling would wake the Durable Object 12–20 times a minute per open card and give a second sync path that could disagree with the first. A reveal shows within about 100 ms when both are looking, which covers the "sync" case. When one isn't looking, the Game simply waits in storage.
- **Two tables in the Space DO, `games` and `game_turns`.** There is no `space_id` column, because the DO is the Space (ADR 0001). That makes a cross-Space read or write impossible by construction, not by a `WHERE` clause. `games.json` is the whole engine `Game`. `status`, `turn`, `updated_at` and `wake_at` are copies kept for sorting and the alarm. Every accepted move is also written to `game_turns`.
- **Rules live in the engine, validation in Zod.** `packages/engine/src/games.ts` decides whose turn it is (`turnOf`), what a move does (`moveGame`) and what each Partner may see (`gameView`). The Worker and the dev mock both call it. The Worker parses `GAME_*` intents with Zod schemas in `@amorly/protocol/games`, which are typed `satisfies z.ZodType<…>` against the engine's types so they can't drift. Only the Worker imports Zod, so the PWA bundle is unchanged by it.
- **Turn ownership is enforced on the server** and answered with `not_your_turn` (HTTP 409). Each game has a fixed owner per step: the guesser guesses, the clue giver judges, Story alternates, and only the receiver opens and judges an Envelope.
- **Hidden until it should be seen, on the server.**
  - Question Swap: their answer is `null` in my view until I have answered.
  - Envelope: the prediction is `null` for the receiver until it opens.
  - Tests check that the raw JSON doesn't contain the hidden text.
- **Envelopes open at 08:00 on the chosen date, in the receiver's timezone at the moment it was sealed.**
  - The instant and the timezone name are stored. A later timezone change by either Partner doesn't move it.
  - 08:00 rather than midnight, so the push doesn't arrive at 00:00.
  - Because nothing changes in storage at that moment, the Space alarm wakes at `wake_at` to push the new view and a content-free notification.
  - Valid dates are tomorrow to a year ahead, judged in the receiver's own calendar.
- **No expiry, no auto-abandonment.** The only end besides finishing is *Put away*: the starter can do it, and only before the other Partner has played. At most 12 Games can be active at once, to bound storage. The newest 20 finished Games are kept as Past games, and older ones are deleted with their turns.
- **Content lives in the pack, not a `games/content.ts`.** The 30 Question Swap prompts and 20 Three-Clue object ideas are in `couple-v1.json` under the same schema, lint and style guide as everything else. The Worker checks prompt ids against the pack, so a client can't invent prompts.
- **Overlaps with what shipped earlier.** Question Swap is the on-demand cousin of the Daily Moment. The Daily Moment stays, because it feeds Our Story and the daily bonus. Question Swap is the default way in: it's first in "Start a game" and the only button on the empty shelf. Moment Hunter and Couple's Trivia keep their existing storage.
- **Bonus roll.** Finishing any Game counts toward the existing once-a-day "arcade" bonus.
- **Push.** A move that makes it the other Partner's turn, or finishes a Game, sends the usual content-free push. Putting a Game away doesn't.
- **Personal text and ADR 0004.**
  - Game text (answers, clues, sentences, predictions) is stored as plain strings typed `Personal` in the engine, not as ContentBlobs. That keeps the rules readable now, and gives phase-2 encryption one type to find.
  - `game_turns.payload` repeats that text. It is the turn log the brief asked for, so encryption must cover both tables. That is a known cost of keeping the log.
- **An opened Envelope can't be put away**, because the receiver may already have read it.
