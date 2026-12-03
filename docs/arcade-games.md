# Arcade Games: domain model and proposed contracts

Status: **approved**. The first PR implements the infrastructure plus Question Swap, Three-Clue Object, One-Sentence Story and Prediction Envelope. The second PR adds Gentle Dare, Two Truths, Treasure Hunt, Same Question, Would You Rather and the Sync Sketch scaffold. Where this proposal and the code differ, the code and `docs/decisions.md` win. In the first PR the differences are:
- the intent field is `game`, not `session`;
- Question Swap's start can carry the starter's answer;
- the views use `me`/`them` instead of slot numbers.

## 1. What already exists and what it means for this brief

| Area | What the repo has | Consequence |
|---|---|---|
| Runtime | One Cloudflare Worker and one SQLite Durable Object per Space (ADR 0001) | Space isolation comes from the architecture. A Device token only ever reaches its own Space's DO, and there is no `space_id` query anyone could forge. |
| Identity | Device tokens with no accounts (ADR 0005). A Partner is a **slot**, `0 \| 1` (`PartnerIndex`). `view.me` is the caller. | `turn_owner_id`, `author_id` and `created_by` become `PartnerIndex`. There are no user ids. |
| Writes | `POST /api/space/intent` with a client UUID, applied at most once through the `applied` table, plus an offline replay queue in `state/store.ts` | New game moves are new intents. Idempotency and offline replay come for free. |
| Live updates | A hibernatable WebSocket per Device. Every change pushes the full `SpaceView` to both Partners. The client reconnects with backoff and refetches on focus, visibility and online. | **Conflict:** the brief asks for "polling, no WebSocket layer". A socket already exists and costs nothing while idle. See decision D1. |
| Validation | Hand-written parsers (`worker/validate.ts`, `parseIntent`). Zod 4.6.7 is used only in `content/`. | Zod goes in `packages/protocol` for the new game intents only. The web app imports types only, so it adds 0 bytes to the client. |
| Content | ADR 0003: content is written ahead in `content/packs/*.json`, schema-checked with Zod, linted, and bundled into both worker and web via `@pack` | **Conflict:** the brief asks for `games/content.ts`. See decision D3. |
| Photos | `compressPhoto` → `POST /api/space/blob` (WebP/JPEG ≤ 200 KB) → `blobId`. Ownership is checked with `UNREFERENCED`, and `GET /api/space/blob/:id` is scoped to the DO. | Reused as-is. Reports carry a `blobId`, never a URL. |
| Push | Web Push with an **empty payload** and fixed text, sent by `afterChange(notifySlot)` only when that Partner has no open socket | Reused. "Partner B receives a notification" means the same content-free ping. VAPID is still not live in production. |
| Time | `PartnerView.tz` (IANA, required at join), engine `dayKey`, web `localTime`, `nextDayStart` | Reused. One new engine helper is needed: the instant of a given wall-clock time in a timezone. |
| Weather | `lib/weather.ts` calls Open-Meteo **from the browser**, only for a city the Partner chose to share (`PartnerView.lat/lon`) | Treasure Hunt builds its prompt on the sender's device. The server never fetches weather. |
| UI | React 19, TanStack Router, `motion` (lazy, 19 KB gz), Tailwind 4 imported but most styling is hand-written in `main.css` | Match `main.css` (`.card`, `.game-card`, pills). No new design system. |
| Budget | First load is **122.7 KB gz of 170 KB** | Game bodies must be lazy chunks. Only the shelf summary is on first paint. |
| Existing Arcade | Daily Moment, Moment Hunter, Couple's Trivia and the Dice card on `/`, as kv singletons with rounds | Overlap. See decision D4. |

## 2. Decisions this proposal makes (approve or veto)

- **D1 · Realtime: reuse the existing WebSocket, no polling.** Every move already reaches the other Partner in about 100 ms. Polling every 3–5 s would wake the DO 12–20 times a minute per open card and duplicate a working path. The existing fallback is refetch on focus, visibility and online, plus reconnect with backoff. This meets the brief's intent (no *new* socket layer, persistence first, graceful async). If you still want polling, it would be a 20-line hook that runs only while the socket is closed.
- **D2 · Storage: two tables in the Space DO**, `games` and `game_turns`. There is no `space_id` column because the DO is the Space. This is the brief's model, mapped onto the existing DO.
- **D3 · Content lives in the content pack, not `games/content.ts`.** The new arrays go into `content/packs/couple-v1.json` under the existing Zod schema and lint (unique ids, lengths, no explicit content), and get the same humanizer pass. The worker validates `promptId`s against the pack, so a client cannot invent prompts. Adding content is a JSON edit with no backend *code* change, which keeps the brief's intent. A separate `games/content.ts` would be a second, unlinted content pipeline that conflicts with ADR 0003.
- **D4 · Overlap with what already shipped:**
  - **Question Swap** and **Daily Moment** are the same hidden-until-both mechanic. Daily Moment stays because it feeds Our Story and the daily bonus roll. Question Swap becomes the on-demand version and the default: it is first in "+ Start a game" and the empty state's only button.
  - **Same Question, Different Answers** is Question Swap plus a "How close?" slider. It stays a separate type, as briefed, but shares one component and one rules module.
  - **D1 Photo Prompt is Moment Hunter**, which already ships, so no disabled duplicate card. **D3 Daily This-or-That** already exists as Daily Moment's `choice` prompts. Only **Sync Sketch** is scaffolded as disabled, with two "already here" pointers.
  - Hunt and Trivia stay as kv singletons for this PR, to preserve existing functionality without refactoring. Moving them into `games` is follow-up debt.
- **D5 · Anti-goal conflicts, resolved toward the product rules:**
  - **No typing indicator** in Two Truths. `decisions.md` bans typing indicators and read receipts.
  - **No `reveal_at = now + 10 min`** in Same Question. The brief itself says to hold the reveal until the second answer, so the field would be dead state that reads like a countdown. The sync reward is the live reveal over the socket.
  - **Dare ideas that need audio** ("voice note of you humming") become text or photo, because no audio upload exists.
  - **Wrong/correct language** becomes "Got it / Not quite". There is no score anywhere.
- **D6 · Lifecycle:** `active → completed`, or `active → abandoned` only by an explicit Put away. Nothing expires and there is no alarm-based abandonment. At most **12 active sessions** per Space, to bound storage.
- **D7 · Past games:** the newest 20 summaries are in `SpaceView`. Older ones, and their photo blobs, are deleted on the existing Space alarm, matching how Postcards are capped at 60.
- **D8 · Envelope reveal time:** **08:00 on the target date in the receiver's snapshotted timezone**, not midnight, so the push doesn't arrive at 00:00. A DO alarm at `revealAt` broadcasts the view, because otherwise nothing would change at that instant and the socket would never push.
- **D9 · Bonus roll:** completing **any** game today counts toward the existing `"arcade"` bonus. It is still at most once a day, and the cap stays at 4.

## 3. Domain model

### Entities and relationships

```
Space (1 DO) ──has 2── Partner (slot 0|1, tz, optional city/lat/lon)
   │
   └──has 0..12 active / 0..20 past── GameSession
                                         ├─ type        (one of 9 GameTypes)
                                         ├─ status      active | completed | abandoned
                                         ├─ turn        PartnerIndex | "either" | null
                                         ├─ createdBy   PartnerIndex
                                         ├─ state       per-type JSON (the fold of its turns)
                                         └──has 1..n── GameTurn (author slot, move payload, at)
GameTurn.move may reference ── Blob (photo, owned by author, unreferenced before use)
```

- A **GameSession** belongs to exactly one Space, and both Partners can always read it through a **redacted view**.
- **Turn ownership** is derived. `turn` is a pure function of `(type, state)` and is stored only so the dashboard can sort. The rules module is the single authority.
- `"either"` is a real value: Story's first sentence, and Question Swap, Same Question and WYR before anyone has answered. Either Partner may move.

### Invariants (enforced server-side; each one gets a worker test)

1. **I-turn.** A move is accepted only if `turn === author || turn === "either"`, and the move is legal for the current state. Otherwise the server returns `not_your_turn` (new) or `bad_request`. This is checked inside the DO's single-threaded `apply`, so it cannot race.
2. **I-hidden.**
   - In simultaneous games, the other Partner's answer is `null` in my view until I have answered. This is the same rule as Daily Moment.
   - In Two Truths, `lieIndex` is absent from the guesser's view until they guess.
   - In Envelope, `prediction` is absent from the receiver's view while `now < revealAt`.
   - A guess or answer is never in the author's view before the reveal condition.
3. **I-blob.** A photo move must reference the author's own unreferenced blob (the existing `UNREFERENCED` check plus a `games` clause). A blob becomes referenced the moment the move commits.
4. **I-final.** `completed` and `abandoned` are terminal. The only exception is post-completion **flourishes** that change no outcome: the Same Question closeness slider and the Dare reaction (which is the completing move itself).
5. **I-no-expiry.** No transition is triggered by time except the Envelope becoming *readable*, which is visibility only and not a state change. A session waiting three days, or three months, is untouched.
6. **I-tz.** The Envelope's `revealAt` is computed once, at creation, from `(targetDate, 08:00, receiverTz)`. It is stored as an epoch-ms instant with `receiverTzSnapshot`. Later `SET_PROFILE` tz changes by either Partner never recompute it.
7. **I-cap.** At most 12 active sessions. `GAME_START` past the cap returns `bad_request`, and the UI hides the picker.
8. **I-idempotent.** Each intent id is applied once (existing). WYR `next` carries the round it advances from, the same as `ARCADE_NEXT`.

### Prediction Envelope timezone check (worked)

- A is in London. B is in `Asia/Tokyo`. A picks the default, "tomorrow for B".
- Now is 2026-12-04 20:00 London, which is 2026-12-05 05:00 Tokyo. So B's tomorrow is **2026-12-06**.
- `revealAt` = 2026-12-06 08:00 Tokyo = **2026-12-05T23:00Z**, with `receiverTzSnapshot = "Asia/Tokyo"`.
- B moves to Los Angeles on the 5th and changes their tz. `revealAt` stays `…05T23:00Z`, which is 15:00 on the 5th in LA. The card reads "Opens Sun 6 Dec, 8:00 (Tokyo time)", so the snapshot stays visible and the reveal is never surprising.
- A DST-crossing target is computed by the new helper `instantAt(date, "08:00", tz)`. It is tested on both 2026 transitions and for a zone with no 08:00 gap issue. A nonexistent wall time rolls forward.
- Validation: the target date must be **≥ tomorrow and ≤ +365 days in the receiver's tz**. "Tomorrow" is judged in the receiver's tz, not the writer's.
- Enforcement: `view()` omits `prediction` for the receiver while `now < revealAt`. The alarm at `revealAt` pushes the fresh view and a content-free push.

### Async/sync behaviour (all types)

Every state above persists in the DO, so a Partner who returns days later resumes at the same state. "Sync" is never a separate code path: when both are connected, the socket delivers each move instantly, and the UI plays the reveal animation when the view changes to revealed while the card is on screen. Nothing waits on presence.

## 4. State machines

`→` is a move by the turn owner. `[x]` is the resulting `turn`.

| Game | States and moves |
|---|---|
| **Question Swap** (default) | `start{promptId}` [either] → `answer` by P1 [other] → `answer` by P2 → **completed** (side by side) |
| **Three-Clue Object** | `start{clues×3}` by A [B] → `guess` by B [A] → `judge{gotIt, note?}` by A → **completed** |
| **One-Sentence Story** | `start{sentence}` by A [B] → `add` alternates … → 12th sentence → **completed** (story card and "Save as text") |
| **Prediction Envelope** | `start{prediction, targetDate}` by A [B, but *sealed* until `revealAt`] → `judge{cameTrue}` by B, only once `now ≥ revealAt` → **completed** |
| **Gentle Dare** | `start{kind, text}` by A [B] → (`reassign` or `cancel` by A while unreported) → `report{text?, blobId?}` by B [A] → `ack{reaction?}` by A → **completed** |
| **Two Truths & a Lie** | `start{statements×3, lieIndex}` by A [B] → `guess{index}` by B → **completed** (reveal for both) |
| **Treasure Hunt** | `start{prompt, weather?}` by A [B] → `reply{text?, blobId?}` by B → **completed**. A Weather Match badge shows if both weather kinds were equal at send time. |
| **Same Question** | `start{promptId}` [either] → `answer` P1 → `answer` P2 → **completed** (side by side), then `closeness{1..5}` by either, any time |
| **Would You Rather** (light or intimate) | `start{deck}` [either] → round r: `choose{r, a\|b}` by each, revealed when both have chosen, with a reaction line → `next{r}` by either → round r+1 … Stays **active** until put away. Round history is capped at 30. |

Put away (abandon): the creator, while the other Partner has made no move yet, or Gentle Dare's `cancel`. It never happens automatically.

## 5. Proposed Zod schemas (`packages/protocol/src/games.ts`)

```ts
import { z } from "zod";

const Slot = z.union([z.literal(0), z.literal(1)]);
const Line = (max: number) => z.string().trim().min(1).max(max);   // cleanText applied after parse, as today
const Id = z.string().regex(/^[a-z0-9-]{1,48}$/);
const BlobId = z.string().regex(/^[0-9a-f]{32}$/);
const Report = z.object({ text: Line(280).optional(), blobId: BlobId.optional() })
  .refine((r) => r.text !== undefined || r.blobId !== undefined);

export const GameType = z.enum([
  "question_swap", "three_clue", "story", "envelope", "dare", "truths", "treasure", "same_question", "wyr",
]);

/** GAME_START payload, one shape per type. */
export const GameStart = z.discriminatedUnion("type", [
  z.object({ type: z.literal("question_swap"), promptId: Id }),
  z.object({ type: z.literal("three_clue"), clues: z.tuple([Line(80), Line(80), Line(80)]) }),
  z.object({ type: z.literal("story"), sentence: Line(200) }),
  z.object({ type: z.literal("envelope"), prediction: Line(280), targetDate: z.iso.date() }),
  z.object({ type: z.literal("dare"), kind: z.enum(["task", "dare"]), text: Line(140), ideaId: Id.optional() }),
  z.object({ type: z.literal("truths"), statements: z.tuple([Line(120), Line(120), Line(120)]), lieIndex: z.int().min(0).max(2) }),
  z.object({ type: z.literal("treasure"), prompt: Line(160), weather: z.object({ mine: WeatherKind, theirs: WeatherKind }).optional() }),
  z.object({ type: z.literal("same_question"), promptId: Id }),
  z.object({ type: z.literal("wyr"), deck: z.enum(["light", "intimate"]) }),
]);

/** GAME_MOVE payload. Which moves are legal *now* is decided by the engine, not the schema. */
export const GameMove = z.discriminatedUnion("move", [
  z.object({ move: z.literal("answer"), text: Line(280) }),                 // question_swap, same_question
  z.object({ move: z.literal("guess"), text: Line(80) }),                   // three_clue
  z.object({ move: z.literal("judge"), gotIt: z.boolean(), note: Line(140).optional() }), // three_clue
  z.object({ move: z.literal("add"), sentence: Line(200) }),                // story
  z.object({ move: z.literal("came_true"), value: z.boolean() }),           // envelope
  z.object({ move: z.literal("reassign"), kind: z.enum(["task", "dare"]), text: Line(140) }), // dare
  z.object({ move: z.literal("report"), report: Report }),                  // dare, treasure (reply)
  z.object({ move: z.literal("ack"), reaction: Reaction.optional() }),      // dare (reuses the existing Reaction)
  z.object({ move: z.literal("pick_lie"), index: z.int().min(0).max(2) }),  // truths
  z.object({ move: z.literal("closeness"), value: z.int().min(1).max(5) }), // same_question, after reveal
  z.object({ move: z.literal("choose"), round: z.int().min(0), pick: z.enum(["a", "b"]) }), // wyr
  z.object({ move: z.literal("next"), round: z.int().min(0) }),             // wyr
]);

/** New intents, added to the existing Intent union (types inferred from these schemas). */
export const GameIntent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("GAME_START"), game: GameStart }),
  z.object({ type: z.literal("GAME_MOVE"), session: Id, move: GameMove }),
  z.object({ type: z.literal("GAME_PUT_AWAY"), session: Id }),            // creator before any reply; Gentle Dare's cancel
]);
```

### Stored state (engine types; the fold of all turns)

```ts
type Pair<T> = [T, T];                      // indexed by PartnerIndex
QuestionSwap   { promptId; answers: Pair<string|null> }
ThreeClue      { clues: [s,s,s]; guess: string|null; gotIt: boolean|null; note: string|null }
Story          { sentences: { by: PartnerIndex; text: string }[]; target: 12 }
Envelope       { prediction; targetDate; revealAt: number; receiverTzSnapshot: string; cameTrue: boolean|null }
Dare           { kind: "task"|"dare"; text; report: { text?; blobId? }|null; reaction: Reaction|null;
                 phase: "assigned"|"reported"|"acknowledged" }
Truths         { statements: [s,s,s]; lieIndex: 0|1|2; pick: 0|1|2|null }
Treasure       { prompt; weatherMatch: boolean; reply: { text?; blobId? }|null }
SameQuestion   { promptId; answers: Pair<string|null>; closeness: Pair<1..5|null> }
WouldYouRather { deck: "light"|"intimate"; round: number; questionId; picks: Pair<"a"|"b"|null>;
                 history: { questionId; picks: ["a"|"b","a"|"b"] }[] /* ≤ 30 */ }
```

Free text and blob ids are personal content under ADR 0004. They are typed as `Personal<string>` (an alias), so the phase-2 encryption has one type to find.

### View contract (added to `SpaceView`)

```ts
games: {
  active: GameView[];    // newest-updated first, ≤ 12
  past: GameSummary[];   // newest first, ≤ 20, no personal text beyond a one-line title
}
GameView = { id; type; status; turn: PartnerIndex | "either" | null; createdBy; updatedAt }
         & RedactedState<type>     // built by engine view(state, viewer, now); the only path to the client
```

### Persistence (DO SQLite, added with `CREATE TABLE IF NOT EXISTS` like `postcards`)

```sql
CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, status TEXT NOT NULL,
  turn TEXT,                       -- '0' | '1' | 'either' | NULL
  created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  state TEXT NOT NULL              -- JSON, validated on write by the engine
);
CREATE INDEX IF NOT EXISTS games_status ON games(status, updated_at);
CREATE TABLE IF NOT EXISTS game_turns (
  session TEXT NOT NULL, n INTEGER NOT NULL, author INTEGER NOT NULL, at INTEGER NOT NULL,
  payload TEXT NOT NULL, PRIMARY KEY (session, n)
);
```

`UNREFERENCED` gains `AND NOT EXISTS (SELECT 1 FROM games WHERE state LIKE '%' || blobs.id || '%')`. Ending the Space already deletes the whole DO.

### Module seams (codebase-design)

- **`packages/engine/src/games/`** is one deep module with two functions:
  - `apply(session | null, actor, intent, ctx) → Result<{state, turn, status}>`
  - `view(session, viewer, now) → GameView`

  Nine per-type rule files sit behind it as internal seams. The worker DO and the web mock are the two adapters (a real seam, the same as `arcade.ts` today). Every invariant above is tested here and through the worker.
- **`apps/worker/src/space.ts`** gets three `case`s that parse with Zod, call `apply`, persist the row and the turn, then `afterChange(notify)`. No game logic lives in the worker.
- **`apps/web/src/components/arcade/`**:
  - `GameShelf` goes on `/` directly below the existing Arcade grid and above Postcards. It shows up to 3 active sessions, "+ Start a game", "View all", and a Past games link in the header.
  - `useArcadeGame(id)` is a selector on the existing store plus `send()`, the same optimistic-and-queued path as today. It never sets intervals.
  - Each game body is a `React.lazy` chunk. Question Swap and Same Question share `AnswerPairGame`. WYR takes a `deck` prop.
  - `/games` is the View all and Past games route.

## 6. Proposed glossary entries (added once approved)

- **Game**: one play of an Arcade game type between the two Partners, from start until completed or put away. It is never lost by waiting.
- **Turn**: whose move a Game is waiting for: one Partner, or either.
- **Put away**: ending a Game by choice before it finishes. Only the Partner who started it can do this, and only before the other has played.
- **Envelope**: a sealed prediction that the other Partner can open on a chosen date in their own time.
