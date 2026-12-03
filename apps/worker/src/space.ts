import { DurableObject } from "cloudflare:workers";
import {
  gameView,
  MAX_ACTIVE_GAMES,
  moveGame,
  putAwayGame,
  startGame,
  turnOf,
  wakeAt,
  type Game,
  type GameResult,
  type GamesView,
  answer,
  answerTrivia,
  firstHunt,
  firstTrivia,
  huntView,
  nextRound,
  triviaView,
  type HuntRound,
  type TriviaRound,
  apply,
  canRoll,
  checkWeekEdit,
  createRoad,
  MAX_BLOCKS,
  prune,
  replaceRange,
  rollsToday,
  type AvailBlock,
  dayKey,
  isValidTimezone,
  type Action,
  type CompanionKind,
  type PartnerIndex,
  type RoadError,
  type RoadState,
  type StoryEntry,
  type Tone,
} from "@amorly/engine";
import type {
  ApiError,
  ApiErrorCode,
  ContentBlob,
  CreateSpaceRequest,
  DailyView,
  Duration,
  Intent,
  IntentResponse,
  PartnerView,
  PhotoView,
  Postcard,
  PostcardKind,
  PostItem,
  Reaction,
  RollAllowance,
  ServerMessage,
  SpaceStatus,
  SpaceView,
  StoryItem,
  Visit,
} from "@amorly/protocol";
import { PHOTO_EXPIRE_MS, PHOTO_FADE_MS, POSTCARD_TEXT_MAX } from "@amorly/protocol";
import { GameIntentSchema } from "@amorly/protocol/games";
import type { AppEnv } from "./env";
import { imageType } from "./image";
import { content, pack, packRef } from "./pack";
import { formatCode, hashCode, newCode, pairingStub } from "./pairing";
import { parseSubscription, sendPush, type StoredSubscription } from "./push";
import { cleanText, isRecord, randomHex, rollDie, safeEqual, sha256Hex } from "./util";
import type { IntentX, SpaceViewX } from "./wire";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const GRACE_MS = 7 * DAY;
const ABANDON_MS = 7 * DAY; // an unjoined Space is deleted after this long
const THINK_COOLDOWN_MS = 10 * 60 * 1000;
const MAX_BLOB_BYTES = 200 * 1024;
const MAX_SPACE_BLOB_BYTES = 50 * 1024 * 1024;
const MAX_BLOBS_PER_SLOT = 300;
const BLOB_GRACE_MS = HOUR;
const PUSH_COOLDOWN_MS = 10 * 60 * 1000;
const REBIND_IDLE_MS = 12 * HOUR;
const TICKET_TTL_MS = 30_000;
const MAX_APPLIED = 500;
const MAX_SOCKETS_PER_SLOT = 4;
const TEST_ALARM_PARK_MS = 6 * HOUR;

const UNREFERENCED = `kind='webp'
  AND NOT EXISTS (SELECT 1 FROM postcards p WHERE p.json LIKE '%' || blobs.id || '%')
  AND NOT EXISTS (SELECT 1 FROM answers a WHERE a.json LIKE '%' || blobs.id || '%')
  AND NOT EXISTS (SELECT 1 FROM daily d WHERE d.json LIKE '%' || blobs.id || '%')
  AND NOT EXISTS (SELECT 1 FROM kv WHERE kv.k LIKE 'arcade:%' AND kv.v LIKE '%' || blobs.id || '%')`;

const HUNT_IDS = pack.hunts.map((h) => h.id);
const SWAP_IDS = new Set(pack.swaps.map((p) => p.id));
const MAX_PAST_GAMES = 20;
const TRIVIA_IDS = pack.trivia.map((q) => q.id);

type Slot = PartnerIndex;
const other = (s: Slot): Slot => (s === 0 ? 1 : 0);

interface Invite {
  code: string; // plaintext, shown only to the inviter, deleted when used or expired
  codeHash: string;
  expiresAt: number;
  inviter: Slot;
  /** true: replaces the other Partner's Device (re-invite). false: first join code. */
  rebind: boolean;
}

interface Meta {
  status: SpaceStatus;
  tone: Tone;
  companion: CompanionKind;
  duration: Duration;
  createdAt: number;
  expiresAt: number | null;
  graceEndsAt: number | null;
  keepGoing: Slot[];
  seed: number;
  pack: string;
  warned48: boolean;
  warned24: boolean;
  lastThink: [number | null, number | null];
  invite: Invite | null;
}

interface PartnerRow {
  slot: Slot;
  name: string | null;
  tz: string | null;
  city: string | null;
  lat: number | null;
  lon: number | null;
  token_hash: string | null;
  joined: number;
}

type Handled = { ok: false; error: ApiErrorCode } | { ok: true; roll?: number; notify?: boolean; broadcast?: boolean };
type Result<T> = ({ ok: true } & T) | ApiError;
const fail = (error: ApiErrorCode): ApiError => ({ ok: false, error });
const REACTIONS: readonly Reaction[] = ["heart", "laugh", "hug", "tellme"];
const VISIT_MAX_AHEAD = 2 * 366 * DAY;
const MAX_POSTCARDS = 60;
const MAX_REPLIES = 40;
const POSTCARD_KINDS: readonly PostcardKind[] = ["note", "question", "photo"];
const POSTCARDS_TABLE = "CREATE TABLE IF NOT EXISTS postcards (id TEXT PRIMARY KEY, at INTEGER NOT NULL, json TEXT NOT NULL)";
// Arcade Games (docs/arcade-games.md). No space_id: this DO is the Space. `json` is the whole engine Game;
// status/turn/updated_at/wake_at are copies for sorting and the alarm. `wake_at`: a sealed Envelope's opening.
const GAMES_TABLES = [
  "CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, type TEXT NOT NULL, status TEXT NOT NULL, turn TEXT, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, wake_at INTEGER, json TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS games_status ON games(status, updated_at)",
  "CREATE TABLE IF NOT EXISTS game_turns (game TEXT NOT NULL, n INTEGER NOT NULL, author INTEGER NOT NULL, at INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY (game, n))",
];

interface StoredPhoto {
  blobId: string | null;
  openedAt: number | null;
  gone: boolean;
}
interface StoredItem {
  id: string;
  from: Slot;
  at: number;
  text: string | null;
  photo: StoredPhoto | null;
}
interface StoredCard extends StoredItem {
  kind: PostcardKind;
  replies: StoredItem[];
  reactions: Partial<Record<Slot, Reaction>>;
}
const photoDue = (p: StoredPhoto, at: number) => (p.openedAt !== null ? p.openedAt + PHOTO_FADE_MS : at + PHOTO_EXPIRE_MS);


export class SpaceDO extends DurableObject<AppEnv> {
  private ready = false;
  private offset = 0; // test clock only
  private inviting = false;

  constructor(ctx: DurableObjectState, env: AppEnv) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      // Tables are created by init(), not here, so probing an unknown id leaves no storage behind.
      this.ready = this.sql("SELECT 1 FROM sqlite_master WHERE type='table' AND name='kv'").toArray().length > 0;
      if (this.ready) {
        this.sql(POSTCARDS_TABLE); // Spaces created before Postcards existed
        for (const q of GAMES_TABLES) this.sql(q); // ...and before Arcade Games
      }
      if (this.ready && env.TEST_CLOCK === "1") this.offset = this.getKv<number>("clock") ?? 0;
    });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  // ---------- plumbing ----------

  private sql(q: string, ...b: SqlStorageValue[]) {
    return this.ctx.storage.sql.exec(q, ...b);
  }
  private getKv<T>(k: string): T | null {
    const r = this.sql("SELECT v FROM kv WHERE k=?", k).toArray()[0];
    return r ? (JSON.parse(r.v as string) as T) : null;
  }
  private setKv(k: string, v: unknown) {
    this.sql("INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", k, JSON.stringify(v));
  }
  private meta(): Meta {
    return this.getKv<Meta>("meta")!;
  }
  private saveMeta(m: Meta) {
    this.setKv("meta", m);
  }
  private road(): RoadState | null {
    return this.getKv<RoadState>("road");
  }
  private partners(): [PartnerRow, PartnerRow] {
    const rows = this.sql("SELECT slot,name,tz,city,lat,lon,token_hash,joined FROM partners ORDER BY slot").toArray();
    return rows as unknown as [PartnerRow, PartnerRow];
  }
  /** The only clock the Space uses. Tests may move it, and only when env.TEST_CLOCK === "1". */
  private now(): number {
    return Date.now() + this.offset;
  }

  async testAdvance(ms: number): Promise<number> {
    if (this.env.TEST_CLOCK !== "1") throw new Error("test clock disabled");
    this.offset += ms;
    this.setKv("clock", this.offset);
    await this.reschedule();
    return this.now();
  }

  private async live(): Promise<boolean> {
    if (!this.ready) return false;
    await this.settle();
    return this.ready;
  }

  // ---------- creation and pairing ----------

  async init(req: CreateSpaceRequest): Promise<{ token: string; code: string; expiresAt: number }> {
    if (this.ready) throw new Error("already initialised");
    const token = randomHex(32);
    const tokenHash = await sha256Hex(token);
    const code = newCode();
    const codeHash = await hashCode(code);
    const spaceId = this.ctx.id.toString();
    const expiresAt = await pairingStub(this.env, codeHash).create({ spaceId, slot: 1, kind: "join" });
    const now = Date.now();
    this.ctx.storage.transactionSync(() => {
      this.sql("CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
      this.sql(
        "CREATE TABLE partners (slot INTEGER PRIMARY KEY, name TEXT, tz TEXT, city TEXT, lat REAL, lon REAL, token_hash TEXT, joined INTEGER NOT NULL DEFAULT 0)",
      );
      this.sql("CREATE TABLE story (seq INTEGER PRIMARY KEY, json TEXT NOT NULL)");
      this.sql(POSTCARDS_TABLE);
      for (const q of GAMES_TABLES) this.sql(q);
      this.sql("CREATE TABLE blobs (id TEXT PRIMARY KEY, kind TEXT NOT NULL, slot INTEGER NOT NULL, bytes BLOB NOT NULL, created INTEGER NOT NULL)");
      this.sql("CREATE TABLE tickets (h TEXT PRIMARY KEY, slot INTEGER NOT NULL, exp INTEGER NOT NULL)");
      this.sql("CREATE TABLE answers (seq INTEGER NOT NULL, slot INTEGER NOT NULL, json TEXT NOT NULL, PRIMARY KEY (seq, slot))");
      this.sql("CREATE TABLE daily (day TEXT NOT NULL, slot INTEGER NOT NULL, json TEXT NOT NULL, PRIMARY KEY (day, slot))");
      this.sql("CREATE TABLE push (slot INTEGER PRIMARY KEY, json TEXT NOT NULL)");
      this.sql("CREATE TABLE applied (n INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, roll INTEGER)");
      this.sql(
        "INSERT INTO partners(slot,name,tz,token_hash,joined) VALUES (0,?,?,?,1)",
        req.displayName.trim(),
        req.tz,
        tokenHash,
      );
      this.sql("INSERT INTO partners(slot,joined) VALUES (1,0)");
      const meta: Meta = {
        status: "waiting",
        tone: req.tone,
        companion: req.companion,
        duration: req.duration,
        createdAt: now,
        expiresAt: req.duration === null ? null : now + req.duration * DAY,
        graceEndsAt: null,
        keepGoing: [],
        seed: crypto.getRandomValues(new Uint32Array(1))[0]!,
        pack: packRef,
        warned48: false,
        warned24: false,
        lastThink: [null, null],
        invite: { code, codeHash, expiresAt, inviter: 0, rebind: false },
      };
      this.saveMeta(meta);
      this.setKv("seen", [now, null]);
    });
    this.ready = true;
    await this.reschedule();
    return { token, code: formatCode(code), expiresAt };
  }

  /** Called after a Pairing Code was redeemed. Fills an empty slot ("join") or replaces a Device ("rebind"). */
  async bind(
    slot: Slot,
    kind: "join" | "rebind",
    name: string,
    tz: string,
    adult: boolean,
  ): Promise<{ ok: true; token: string; partner: Slot } | { ok: false }> {
    if (!(await this.live())) return { ok: false };
    if (adult !== true || !isValidTimezone(tz)) return { ok: false };
    const cleanName = name.trim();
    if (cleanName.length < 1 || cleanName.length > 24) return { ok: false };
    const token = randomHex(32);
    const tokenHash = await sha256Hex(token);
    if (!this.ready) return { ok: false };

    const m = this.meta();
    const rows = this.partners();
    if (kind === "join") {
      if (m.status !== "waiting" || rows[slot].joined) return { ok: false };
    } else {
      if (m.status !== "active" || !rows[0].joined || !rows[1].joined) return { ok: false };
      // A Device that was seen recently (or is connected) cannot be replaced: the code stays open.
      const seen = this.getKv<[number | null, number | null]>("seen")?.[slot] ?? null;
      const now = this.now();
      if (this.ctx.getWebSockets(String(slot)).length > 0 || (seen !== null && now - seen < REBIND_IDLE_MS)) {
        return { ok: false };
      }
    }

    if (kind === "rebind") this.closeSlot(slot, 4001, "revoked"); // revoke the old Device before the new one is bound
    this.ctx.storage.transactionSync(() => {
      this.sql("UPDATE partners SET name=?, tz=?, token_hash=?, joined=1 WHERE slot=?", cleanName, tz, tokenHash, slot);
      this.sql("DELETE FROM push WHERE slot=?", slot);
      m.invite = null;
      this.touchSeen(slot, true);
      if (kind === "join") {
        const p0 = this.partners()[0];
        const now = this.now();
        this.setKv(
          "road",
          createRoad({
            pack: m.pack,
            seed: m.seed,
            relationship: "couple",
            tone: m.tone,
            companionKind: m.companion,
            timezones: [p0.tz!, tz],
          }),
        );
        m.status = "active";
        m.expiresAt = m.duration === null ? null : now + m.duration * DAY;
      } else {
        const road = this.road();
        if (road) {
          const r = apply(road, { type: "SET_TIMEZONE", partner: slot, tz }, content);
          if (r.ok) this.setKv("road", r.state);
        }
      }
      this.saveMeta(m);
    });
    await this.reschedule();
    this.afterChange(other(slot), true);
    return { ok: true, token, partner: slot };
  }

  async auth(token: string): Promise<Slot | null> {
    if (!this.ready || typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token)) return null;
    const hash = await sha256Hex(token);
    if (!this.ready) return null;
    let found: Slot | null = null;
    for (const p of this.partners()) {
      // Compare against every row so timing does not depend on which slot matched.
      if (p.joined && p.token_hash && safeEqual(p.token_hash, hash)) found = p.slot;
    }
    if (found !== null) this.touchSeen(found);
    return found;
  }

  // ---------- views ----------

  async view(slot: Slot): Promise<SpaceViewX | null> {
    if (!(await this.live())) return null;
    return this.buildView(slot);
  }

  private spaceDay(m: Meta, rows: PartnerRow[], now: number) {
    const tz0 = rows[0]!.tz ?? "UTC";
    const day = dayKey(now, tz0);
    const n = Math.max(0, Math.round((Date.parse(day) - Date.parse(dayKey(m.createdAt, tz0))) / DAY));
    const list = pack.daily.filter((d) => d.relationship === "couple" && (m.tone === "playful" || d.tone === "sweet"));
    return { day, prompt: list.length > 0 ? list[n % list.length]! : null };
  }

  private blobJson(json: string): ContentBlob {
    return JSON.parse(json) as ContentBlob;
  }

  private buildView(slot: Slot): SpaceViewX {
    const m = this.meta();
    const rows = this.partners();
    const now = this.now();
    const road =
      this.road() ??
      createRoad({
        pack: m.pack,
        seed: m.seed,
        relationship: "couple",
        tone: m.tone,
        companionKind: m.companion,
        timezones: [rows[0].tz!, rows[0].tz!],
      }); // provisional while waiting; replaced by the real Road when the second Partner joins
    const partnerView = (p: PartnerRow): PartnerView => ({
      joined: !!p.joined,
      name: p.name,
      tz: p.tz,
      city: p.city,
      lat: p.lat,
      lon: p.lon,
    });

    const mine = new Map<number, ContentBlob>();
    const theirs = new Map<number, ContentBlob>();
    for (const a of this.sql("SELECT seq, slot, json FROM answers").toArray()) {
      (a.slot === slot ? mine : theirs).set(a.seq as number, this.blobJson(a.json as string));
    }
    const story: StoryItem[] = this.sql("SELECT json FROM story ORDER BY seq")
      .toArray()
      .map((r) => {
        const e = JSON.parse(r.json as string) as StoryEntry;
        const item: StoryItem = { ...e };
        const my = mine.get(e.seq);
        // The other Partner's answer stays hidden until I have given mine (same rule as the Daily Moment).
        const their = my ? theirs.get(e.seq) : undefined;
        if (my || their) {
          item.answers = {};
          if (my) item.answers[slot] = my;
          if (their) item.answers[other(slot)] = their;
        }
        return item;
      });

    let companionName: string | null = null;
    if (road.companion?.nameRef) {
      const b = this.sql("SELECT bytes FROM blobs WHERE id=? AND kind='content'", road.companion.nameRef).toArray()[0];
      if (b) {
        const c = JSON.parse(new TextDecoder().decode(b.bytes as ArrayBuffer)) as ContentBlob;
        if (c.kind === "text") companionName = c.text;
      }
    }

    const { day, prompt } = this.spaceDay(m, rows, now);
    const dRows = this.sql("SELECT slot, json FROM daily WHERE day=?", day).toArray();
    const myD = dRows.find((r) => r.slot === slot);
    const theirD = dRows.find((r) => r.slot !== slot);
    const daily: DailyView = {
      day,
      promptId: prompt?.id ?? "",
      mine: myD ? this.blobJson(myD.json as string) : null,
      theirs: myD && theirD ? this.blobJson(theirD.json as string) : null,
      theyAnswered: !!theirD,
      myReaction: null,
      theirReaction: null,
    };
    if (myD && theirD) {
      const r = this.getKv<Partial<Record<Slot, Reaction>>>(`react:${day}`) ?? {};
      daily.myReaction = r[slot] ?? null;
      daily.theirReaction = r[other(slot)] ?? null;
    }

    const inv = m.invite && m.invite.inviter === slot && m.invite.expiresAt > now ? m.invite : null;
    return {
      spaceId: this.ctx.id.toString(),
      me: slot,
      status: m.status,
      relationship: "couple",
      tone: m.tone,
      companionKind: m.companion,
      createdAt: m.createdAt,
      expiresAt: m.expiresAt,
      graceEndsAt: m.graceEndsAt,
      keepGoing: m.keepGoing,
      duration: m.duration,
      partners: [partnerView(rows[0]), partnerView(rows[1])],
      road,
      companionName,
      canRoll: canRoll(road, slot, now, this.allowance(slot, road, now).allowed),
      story,
      daily,
      pendingInvite: inv ? { code: formatCode(inv.code), expiresAt: inv.expiresAt } : null,
      pendingRebind:
        m.invite && m.invite.rebind && m.invite.inviter !== slot && m.invite.expiresAt > now
          ? { expiresAt: m.invite.expiresAt }
          : null,
      week: [this.week(0, now), this.week(1, now)],
      visit: this.getKv<Visit>("visit"),
      postcards: this.cards().map((c) => this.cardView(c, slot)),
      rolls: this.allowance(slot, road, now),
      arcade: { hunt: huntView(this.hunt(m), slot), trivia: triviaView(this.trivia(m), slot) },
      games: this.gamesView(slot, now),
    };
  }

  // ---------- arcade games ----------

  private game(id: string): Game | null {
    const r = this.sql("SELECT json FROM games WHERE id=?", id).toArray()[0];
    return r ? (JSON.parse(r.json as string) as Game) : null;
  }

  /** Persist the Game row and the turn that produced it, then keep only the newest finished Games. */
  private saveGame(g: Game, author: Slot, payload: unknown) {
    const turn = turnOf(g);
    this.sql(
      `INSERT INTO games(id, type, status, turn, created_by, created_at, updated_at, wake_at, json) VALUES (?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET status=excluded.status, turn=excluded.turn, updated_at=excluded.updated_at, wake_at=excluded.wake_at, json=excluded.json`,
      g.id,
      g.state.type,
      g.status,
      turn === null ? null : String(turn),
      g.createdBy,
      g.createdAt,
      g.updatedAt,
      wakeAt(g) !== null && wakeAt(g)! > this.now() ? wakeAt(g) : null,
      JSON.stringify(g),
    );
    const n = (this.sql("SELECT COALESCE(MAX(n), 0) AS n FROM game_turns WHERE game=?", g.id).one().n as number) + 1;
    this.sql("INSERT INTO game_turns(game, n, author, at, payload) VALUES (?,?,?,?,?)", g.id, n, author, g.updatedAt, JSON.stringify(payload));
    if (g.status !== "active") {
      // Completed and put-away Games are capped separately, so putting Games away never pushes finished ones out.
      const old = this.sql("SELECT id FROM games WHERE status = ? ORDER BY updated_at DESC LIMIT -1 OFFSET ?", g.status, MAX_PAST_GAMES)
        .toArray()
        .map((r) => r.id as string);
      for (const id of old) {
        this.sql("DELETE FROM game_turns WHERE game=?", id);
        this.sql("DELETE FROM games WHERE id=?", id);
      }
    }
  }

  private gamesView(slot: Slot, now: number): GamesView {
    const load = (q: string) => this.sql(q).toArray().map((r) => gameView(JSON.parse(r.json as string) as Game, slot, now));
    return {
      active: load("SELECT json FROM games WHERE status='active' ORDER BY updated_at DESC"),
      past: load(`SELECT json FROM games WHERE status='completed' ORDER BY updated_at DESC LIMIT ${MAX_PAST_GAMES}`),
    };
  }

  /** GAME_START / GAME_MOVE / GAME_PUT_AWAY. The engine decides; this only loads, saves and maps errors. */
  private playGame(slot: Slot, intent: Extract<IntentX, { type: "GAME_START" | "GAME_MOVE" | "GAME_PUT_AWAY" }>, now: number): Handled {
    let r: GameResult;
    if (intent.type === "GAME_START") {
      const active = this.sql("SELECT COUNT(*) AS n FROM games WHERE status='active'").one().n as number;
      if (active >= MAX_ACTIVE_GAMES) return fail("bad_request");
      const receiverTz = this.partners()[other(slot)].tz;
      if (!receiverTz) return fail("not_ready");
      r = startGame(intent.game, slot, { id: randomHex(8), now, receiverTz, isPrompt: (id) => SWAP_IDS.has(id) });
    } else {
      const g = this.game(intent.game);
      if (!g) return fail("bad_request");
      r = intent.type === "GAME_MOVE" ? moveGame(g, slot, intent.move, now) : putAwayGame(g, slot, now);
    }
    if (!r.ok) return fail(r.error);
    this.saveGame(r.game, slot, intent.type === "GAME_START" ? intent.game : intent.type === "GAME_MOVE" ? intent.move : { putAway: true });
    // Content-free push to the other Partner only when it is now their move (never for putting a Game away).
    const t = turnOf(r.game);
    const theirMove = t === other(slot) || t === "either";
    return { ok: true, notify: intent.type !== "GAME_PUT_AWAY" && (theirMove || r.game.status === "completed") };
  }

  // ---------- arcade ----------

  private hunt(m: Meta): HuntRound {
    return this.getKv<HuntRound>("arcade:hunt") ?? firstHunt(m.seed, HUNT_IDS);
  }
  private trivia(m: Meta): TriviaRound {
    return this.getKv<TriviaRound>("arcade:trivia") ?? firstTrivia(m.seed, TRIVIA_IDS);
  }

  // ---------- postcards ----------

  private cards(): StoredCard[] {
    return this.sql("SELECT json FROM postcards ORDER BY at DESC").toArray().map((r) => JSON.parse(r.json as string) as StoredCard);
  }
  private saveCard(c: StoredCard) {
    this.sql("INSERT OR REPLACE INTO postcards(id, at, json) VALUES (?,?,?)", c.id, c.at, JSON.stringify(c));
  }
  private photoView(p: StoredPhoto | null, from: Slot, slot: Slot): PhotoView | null {
    if (!p) return null;
    if (from === slot) return { state: "sent" }; // never reveal whether it was opened
    if (p.gone || !p.blobId) return { state: "gone" };
    if (p.openedAt === null) return { state: "sealed" };
    return { state: "open", blobId: p.blobId, fadesAt: p.openedAt + PHOTO_FADE_MS };
  }
  private itemView(i: StoredItem, slot: Slot): PostItem {
    return { id: i.id, from: i.from, at: i.at, text: i.text, photo: this.photoView(i.photo, i.from, slot) };
  }
  private cardView(c: StoredCard, slot: Slot): Postcard {
    return { ...this.itemView(c, slot), kind: c.kind, replies: c.replies.map((r) => this.itemView(r, slot)), reactions: c.reactions };
  }

  /** Delete photo bytes that are due to fade. Returns whether anything changed. */
  private fadePhotos(now: number): boolean {
    let changed = false;
    for (const c of this.cards()) {
      let dirty = false;
      for (const item of [c, ...c.replies]) {
        const p = item.photo;
        if (!p || p.gone || photoDue(p, item.at) > now) continue;
        if (p.blobId) this.sql("DELETE FROM blobs WHERE id=?", p.blobId);
        p.blobId = null;
        p.gone = true;
        dirty = true;
      }
      if (dirty) {
        this.saveCard(c);
        changed = true;
      }
    }
    return changed;
  }
  private nextFade(): number | null {
    let next: number | null = null;
    for (const c of this.cards())
      for (const item of [c, ...c.replies])
        if (item.photo && !item.photo.gone) {
          const due = photoDue(item.photo, item.at);
          if (next === null || due < next) next = due;
        }
    return next;
  }

  /** Text (trimmed, <= 280) and/or a photo this Partner uploaded and has not used yet. */
  private checkItem(slot: Slot, raw: { text?: unknown; blobId?: unknown }): { text: string | null; photo: StoredPhoto | null } | null {
    let text: string | null = null;
    if (raw.text !== undefined) {
      if (typeof raw.text !== "string") return null;
      const tx = cleanText(raw.text);
      if (tx.length > POSTCARD_TEXT_MAX) return null;
      text = tx || null;
    }
    let photo: StoredPhoto | null = null;
    if (raw.blobId !== undefined) {
      if (typeof raw.blobId !== "string" || !/^[0-9a-f]{32}$/.test(raw.blobId)) return null;
      const own = this.sql(`SELECT 1 FROM blobs WHERE id=? AND slot=? AND ${UNREFERENCED}`, raw.blobId, slot).toArray().length > 0;
      if (!own) return null;
      photo = { blobId: raw.blobId, openedAt: null, gone: false };
    }
    if (!text && !photo) return null;
    return { text, photo };
  }

  private allowance(slot: Slot, road: RoadState, now: number): RollAllowance {
    const bonuses: RollAllowance["bonuses"] = [];
    const m = this.meta();
    const { day } = this.spaceDay(m, this.partners(), now);
    if ((this.sql("SELECT COUNT(*) AS n FROM daily WHERE day=?", day).one().n as number) >= 2) bonuses.push("daily");
    const tz = road.partners[slot].tz;
    const today = dayKey(now, tz);
    const replied = this.cards().some((c) => c.from !== slot && c.replies.some((r) => r.from === slot && dayKey(r.at, tz) === today));
    if (replied) bonuses.push("postcard");
    // One Arcade bonus a day, however many rounds: a reward for meeting, not for grinding.
    const finished = this.sql("SELECT updated_at FROM games WHERE status='completed' AND updated_at >= ?", now - 2 * DAY)
      .toArray()
      .map((r) => r.updated_at as number);
    const done = [this.hunt(m).doneAt, this.trivia(m).doneAt, ...finished].some((t) => t !== null && dayKey(t, tz) === today);
    if (done) bonuses.push("arcade");
    const used = rollsToday(road, slot, now);
    return { used: Number.isFinite(used) ? used : 1, allowed: 1 + bonuses.length, bonuses };
  }

  private week(slot: Slot, now: number): AvailBlock[] {
    return prune(this.getKv<AvailBlock[]>(`week:${slot}`) ?? [], now);
  }

  // ---------- intents ----------

  private parseIntent(raw: unknown): IntentX | null {
    if (!isRecord(raw)) return null;
    const { id, type } = raw;
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) return null;
    switch (type) {
      case "ROLL":
      case "CONTINUE":
      case "THINKING_OF_YOU":
      case "KEEP_GOING":
      case "REINVITE":
      case "CANCEL_REINVITE":
      case "DAILY_ANSWER":
      case "MOMENT_ANSWER":
      case "NAME_COMPANION":
      case "SET_PROFILE":
      case "CHOOSE":
      case "SET_WEEK":
      case "SET_VISIT":
      case "REACT":
      case "POST":
      case "REPLY":
      case "OPEN_PHOTO":
      case "REACT_POST":
      case "HUNT_ANSWER":
      case "TRIVIA_ANSWER":
      case "ARCADE_NEXT":
        return raw as unknown as IntentX; // field-level checks happen in the handlers
      case "GAME_START":
      case "GAME_MOVE":
      case "GAME_PUT_AWAY": {
        const r = GameIntentSchema.safeParse(raw); // Zod: shape, lengths, cleaned text
        return r.success ? r.data : null;
      }
      default:
        return null;
    }
  }

  async intent(slot: Slot, raw: unknown): Promise<IntentResponse> {
    if (!(await this.live())) return fail("unauthorized");
    const intent = this.parseIntent(raw);
    if (!intent) return fail("bad_request");
    const m = this.meta();
    if (m.status === "grace" && intent.type !== "KEEP_GOING") return fail("read_only");
    if (m.status === "waiting" && intent.type !== "SET_PROFILE" && intent.type !== "REINVITE") return fail("not_ready");

    const key = `${slot}:${intent.id}`;
    const seen = this.sql("SELECT roll FROM applied WHERE key=?", key).toArray()[0];
    if (seen) {
      const roll = seen.roll as number | null;
      return { ok: true, view: this.buildView(slot), ...(roll !== null ? { roll } : {}) };
    }

    let res: Handled;
    if (intent.type === "REINVITE") {
      res = await this.reinvite(slot, m);
    } else if (intent.type === "CANCEL_REINVITE") {
      res = await this.cancelReinvite();
    } else {
      res = this.ctx.storage.transactionSync(() => this.handle(slot, intent, m));
    }
    if (!res.ok) return res;

    const roll = res.roll;
    this.ctx.storage.transactionSync(() => {
      this.sql("INSERT INTO applied(key, roll) VALUES (?, ?)", key, roll ?? null);
      this.sql("DELETE FROM applied WHERE n <= (SELECT MAX(n) FROM applied) - ?", MAX_APPLIED);
    });
    await this.reschedule();
    if (intent.type === "THINKING_OF_YOU") this.thinkOfYou(other(slot));
    else this.afterChange(res.notify === false ? null : other(slot), res.broadcast !== false);
    return { ok: true, view: this.buildView(slot), ...(roll !== undefined ? { roll } : {}) };
  }

  private saveRoad(state: RoadState, entries: StoryEntry[]) {
    this.setKv("road", state);
    for (const e of entries) this.sql("INSERT INTO story(seq, json) VALUES (?, ?)", e.seq, JSON.stringify(e));
  }

  private engine(slot: Slot, action: Action): Result<{ state: RoadState; entries: StoryEntry[] }> {
    const road = this.road();
    if (!road) return fail("not_ready");
    const r = apply(road, action, content);
    if (!r.ok) return fail(r.error);
    return { ok: true, state: r.state, entries: r.entries };
  }

  /** Validate personal content against what the slot allows. Returns the normalised blob or null. */
  private checkBlob(v: unknown, kinds: ContentBlob["kind"][]): ContentBlob | null {
    if (!isRecord(v) || typeof v.kind !== "string" || !kinds.includes(v.kind as ContentBlob["kind"])) return null;
    switch (v.kind) {
      case "text": {
        if (typeof v.text !== "string") return null;
        const text = cleanText(v.text);
        return text.length >= 1 && text.length <= 140 ? { kind: "text", text } : null;
      }
      case "choice":
        return v.index === 0 || v.index === 1 ? { kind: "choice", index: v.index } : null;
      case "song": {
        if (typeof v.url !== "string" || v.url.length > 300) return null;
        try {
          const u = new URL(v.url);
          return u.protocol === "https:" ? { kind: "song", url: u.toString() } : null;
        } catch {
          return null;
        }
      }
      case "photo":
      case "doodle": {
        if (typeof v.blobId !== "string" || !/^[0-9a-f]{32}$/.test(v.blobId)) return null;
        const row = this.sql("SELECT 1 FROM blobs WHERE id=? AND kind='webp'", v.blobId).toArray();
        return row.length ? { kind: v.kind, blobId: v.blobId } : null;
      }
      default:
        return null;
    }
  }

  private handle(slot: Slot, intent: Exclude<IntentX, { type: "CANCEL_REINVITE" }>, m: Meta): Handled {
    const now = this.now();
    switch (intent.type) {
      case "ROLL": {
        const value = rollDie(); // any client-sent value is ignored
        const road = this.road();
        const allowance = road ? this.allowance(slot, road, now).allowed : 1;
        const r = this.engine(slot, { type: "ROLL", partner: slot, value, now, allowance });
        if (!r.ok) return r;
        this.saveRoad(r.state, r.entries);
        return { ok: true, roll: value };
      }

      case "CHOOSE": {
        if (typeof intent.option !== "number") return fail("bad_request");
        const r = this.engine(slot, { type: "CHOOSE", partner: slot, option: intent.option, now });
        if (!r.ok) return r;
        this.saveRoad(r.state, r.entries);
        return { ok: true };
      }

      case "CONTINUE": {
        const road = this.road();
        const pending = road?.partners[slot].pending;
        const needsAnswer = pending?.type === "tile" && pending.kind === "moment";
        let answer: ContentBlob | null = null;
        if (needsAnswer) {
          answer = this.checkBlob(intent.answer, ["text", "photo", "song", "doodle"]);
          if (!answer) return fail("bad_request");
        }
        const r = this.engine(slot, { type: "CONTINUE", partner: slot, now });
        if (!r.ok) return r;
        this.saveRoad(r.state, r.entries);
        const tileEntry = r.entries.find((e) => e.kind === "tile");
        if (answer && tileEntry) {
          this.sql("INSERT INTO answers(seq, slot, json) VALUES (?,?,?)", tileEntry.seq, slot, JSON.stringify(answer));
        }
        return { ok: true };
      }

      case "NAME_COMPANION": {
        if (typeof intent.name !== "string") return fail("bad_request");
        const name = this.checkName(intent.name);
        if (!name) return fail("bad_request");
        const nameRef = randomHex(16);
        const r = this.engine(slot, { type: "NAME_COMPANION", partner: slot, nameRef, now });
        if (!r.ok) return r;
        const blob: ContentBlob = { kind: "text", text: name };
        this.sql(
          "INSERT INTO blobs(id, kind, slot, bytes, created) VALUES (?, 'content', ?, ?, ?)",
          nameRef,
          slot,
          new TextEncoder().encode(JSON.stringify(blob)).buffer as ArrayBuffer,
          now,
        );
        this.saveRoad(r.state, r.entries);
        return { ok: true };
      }

      case "MOMENT_ANSWER": {
        const answer = this.checkBlob(intent.answer, ["text", "photo", "song", "doodle"]);
        if (!answer || !Number.isInteger(intent.seq)) return fail("bad_request");
        const row = this.sql("SELECT json FROM story WHERE seq=?", intent.seq).toArray()[0];
        if (!row) return fail("bad_request");
        const entry = JSON.parse(row.json as string) as StoryEntry;
        if (entry.kind !== "tile") return fail("bad_request");
        if (pack.tiles.find((t) => t.id === entry.tileId)?.kind !== "moment") return fail("bad_request");
        if (entry.partner === slot || entry.partner === null) return fail("bad_request");
        if (this.sql("SELECT 1 FROM answers WHERE seq=? AND slot=?", entry.seq, slot).toArray().length) {
          return fail("bad_request");
        }
        this.sql("INSERT INTO answers(seq, slot, json) VALUES (?,?,?)", entry.seq, slot, JSON.stringify(answer));
        return { ok: true };
      }

      case "DAILY_ANSWER": {
        const { day, prompt } = this.spaceDay(m, this.partners(), now);
        if (!prompt) return fail("bad_request");
        const kind: Record<string, ContentBlob["kind"]> = {
          line: "text",
          "this-or-that": "choice",
          photo: "photo",
          song: "song",
          doodle: "doodle",
        };
        const answer = this.checkBlob(intent.answer, [kind[prompt.type]!]);
        if (!answer) return fail("bad_request");
        if (this.sql("SELECT 1 FROM daily WHERE day=? AND slot=?", day, slot).toArray().length) {
          return fail("bad_request");
        }
        this.sql("INSERT INTO daily(day, slot, json) VALUES (?,?,?)", day, slot, JSON.stringify(answer));
        return { ok: true };
      }

      case "THINKING_OF_YOU": {
        const last = m.lastThink[slot];
        if (last !== null && now - last < THINK_COOLDOWN_MS && now >= last) return fail("rate_limited");
        m.lastThink[slot] = now;
        this.saveMeta(m);
        return { ok: true };
      }

      case "SET_PROFILE":
        return this.setProfile(slot, intent, m);

      case "SET_WEEK": {
        const edit = checkWeekEdit(intent, now);
        if (!edit) return fail("bad_request");
        const next = replaceRange(this.week(slot, now), edit.from, edit.to, edit.blocks);
        if (next.length > MAX_BLOCKS) return fail("bad_request");
        this.setKv(`week:${slot}`, next);
        return { ok: true, notify: false };
      }

      case "SET_VISIT": {
        const at = intent.at;
        if (at === null) {
          this.sql("DELETE FROM kv WHERE k=?", "visit");
          return { ok: true, notify: false };
        }
        if (typeof at !== "number" || !Number.isFinite(at) || at < now - DAY || at > now + VISIT_MAX_AHEAD) return fail("bad_request");
        this.setKv("visit", { at: Math.round(at), setBy: slot } satisfies Visit);
        return { ok: true };
      }

      case "POST": {
        if (!POSTCARD_KINDS.includes(intent.kind)) return fail("bad_request");
        const item = this.checkItem(slot, intent);
        if (!item) return fail("bad_request");
        if (intent.kind === "photo" ? !item.photo : !item.text || item.photo) return fail("bad_request");
        this.saveCard({ id: randomHex(8), from: slot, at: now, ...item, kind: intent.kind, replies: [], reactions: {} });
        // Keep the newest; older Postcards go, with any photo bytes.
        for (const old of this.cards().slice(MAX_POSTCARDS)) {
          for (const it of [old, ...old.replies]) if (it.photo?.blobId) this.sql("DELETE FROM blobs WHERE id=?", it.photo.blobId);
          this.sql("DELETE FROM postcards WHERE id=?", old.id);
        }
        return { ok: true };
      }

      case "REPLY": {
        const card = this.cards().find((c) => c.id === intent.postcard);
        if (!card || card.replies.length >= MAX_REPLIES) return fail("bad_request");
        const item = this.checkItem(slot, intent);
        if (!item) return fail("bad_request");
        card.replies.push({ id: randomHex(8), from: slot, at: now, ...item });
        this.saveCard(card);
        return { ok: true };
      }

      case "OPEN_PHOTO": {
        for (const c of this.cards()) {
          const it = [c, ...c.replies].find((x) => x.id === intent.item);
          if (!it) continue;
          if (it.from === slot || !it.photo || it.photo.gone) return fail("bad_request");
          if (it.photo.openedAt === null) {
            it.photo.openedAt = now;
            this.saveCard(c);
          }
          return { ok: true, notify: false, broadcast: false };
        }
        return fail("bad_request");
      }

      case "REACT_POST": {
        if (!REACTIONS.includes(intent.reaction)) return fail("bad_request");
        const card = this.cards().find((c) => c.id === intent.postcard);
        if (!card || card.from === slot) return fail("bad_request");
        card.reactions[slot] = intent.reaction;
        this.saveCard(card);
        return { ok: true, notify: false };
      }

      case "REACT": {
        if (!REACTIONS.includes(intent.reaction)) return fail("bad_request");
        const { day } = this.spaceDay(m, this.partners(), now);
        const n = this.sql("SELECT COUNT(*) AS n FROM daily WHERE day=?", day).one().n as number;
        if (n < 2) return fail("bad_request"); // reactions only once both answers are revealed
        const r = this.getKv<Partial<Record<Slot, Reaction>>>(`react:${day}`) ?? {};
        r[slot] = intent.reaction;
        this.setKv(`react:${day}`, r);
        return { ok: true, notify: false };
      }

      case "HUNT_ANSWER": {
        const blobId = intent.blobId;
        if (typeof blobId !== "string" || !/^[0-9a-f]{32}$/.test(blobId)) return fail("bad_request");
        // Only a fresh photo this Partner uploaded, not one already used anywhere else.
        if (!this.sql(`SELECT 1 FROM blobs WHERE id=? AND slot=? AND ${UNREFERENCED}`, blobId, slot).toArray().length) return fail("bad_request");
        const next = answer(this.hunt(m), slot, { blobId }, now);
        if (!next) return fail("bad_request");
        this.setKv("arcade:hunt", next);
        return { ok: true };
      }

      case "TRIVIA_ANSWER": {
        if (typeof intent.self !== "number" || typeof intent.guess !== "number") return fail("bad_request");
        const next = answerTrivia(this.trivia(m), slot, { self: intent.self, guess: intent.guess }, now);
        if (!next) return fail("bad_request");
        this.setKv("arcade:trivia", next);
        return { ok: true };
      }

      case "ARCADE_NEXT": {
        if (typeof intent.round !== "number") return fail("bad_request");
        if (intent.game === "hunt") {
          const cur = this.hunt(m);
          const next = nextRound(cur, intent.round, m.seed, "hunt", HUNT_IDS);
          if (!next) return fail("bad_request");
          if (next !== "same") {
            this.setKv("arcade:hunt", next);
            // Last round's photos go now, not at the next gc.
            for (const a of [cur.answers[0], cur.answers[1]]) if (a) this.sql("DELETE FROM blobs WHERE id=?", a.blobId);
          }
          return { ok: true, notify: false };
        }
        if (intent.game === "trivia") {
          const next = nextRound(this.trivia(m), intent.round, m.seed, "trivia", TRIVIA_IDS);
          if (!next) return fail("bad_request");
          if (next !== "same") this.setKv("arcade:trivia", next);
          return { ok: true, notify: false };
        }
        return fail("bad_request");
      }

      case "GAME_START":
      case "GAME_MOVE":
      case "GAME_PUT_AWAY":
        return this.playGame(slot, intent, now);

      case "KEEP_GOING": {
        if (m.duration === null || m.expiresAt === null) return fail("bad_request");
        if (m.keepGoing.includes(slot)) return { ok: true, notify: false, broadcast: false };
        m.keepGoing.push(slot);
        if (m.keepGoing.length >= 2) {
          m.expiresAt = Math.max(now, m.expiresAt) + m.duration * DAY;
          m.status = "active";
          m.keepGoing = [];
          m.graceEndsAt = null;
          m.warned48 = false;
          m.warned24 = false;
        }
        this.saveMeta(m);
        return { ok: true };
      }

      default:
        return fail("bad_request");
    }
  }

  private checkName(s: string): string | null {
    const t = cleanText(s);
    return t.length >= 1 && t.length <= 24 ? t : null;
  }

  private setProfile(slot: Slot, i: Extract<IntentX, { type: "SET_PROFILE" }>, m: Meta): Handled {
    const p = this.partners()[slot];
    let { name, tz, city, lat, lon } = p;
    if ("name" in i && i.name !== undefined) {
      const n = typeof i.name === "string" ? this.checkName(i.name) : null;
      if (!n) return fail("bad_request");
      name = n;
    }
    if ("tz" in i && i.tz !== undefined) {
      if (typeof i.tz !== "string" || !isValidTimezone(i.tz)) return fail("bad_timezone");
      tz = i.tz;
    }
    if ("city" in i && i.city !== undefined) {
      if (i.city === null) city = null;
      else if (typeof i.city === "string" && cleanText(i.city).length <= 60) city = cleanText(i.city) || null;
      else return fail("bad_request");
    }
    const coord = (v: unknown, max: number): number | null | undefined =>
      v === null ? null : typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= max ? v : undefined;
    if ("lat" in i && i.lat !== undefined) {
      const v = coord(i.lat, 90);
      if (v === undefined) return fail("bad_request");
      lat = v === null ? null : Math.round(v * 10) / 10;
    }
    if ("lon" in i && i.lon !== undefined) {
      const v = coord(i.lon, 180);
      if (v === undefined) return fail("bad_request");
      lon = v === null ? null : Math.round(v * 10) / 10;
    }
    if (tz !== p.tz && m.status !== "waiting") {
      const r = this.engine(slot, { type: "SET_TIMEZONE", partner: slot, tz: tz! });
      if (!r.ok) return r;
      this.saveRoad(r.state, r.entries);
    }
    this.sql("UPDATE partners SET name=?, tz=?, city=?, lat=?, lon=? WHERE slot=?", name, tz, city, lat, lon, slot);
    return { ok: true, notify: false };
  }

  private async reinvite(slot: Slot, m: Meta): Promise<Handled> {
    const rows = this.partners();
    const waiting = m.status === "waiting";
    if (!waiting && m.status !== "active") return fail("not_ready");
    if (waiting) {
      if (slot !== 0 || rows[1].joined) return fail("not_ready");
    } else if (m.status !== "active" || !rows[0].joined || !rows[1].joined) return fail("not_ready");
    const now = this.now();
    // While waiting, a new code replaces the open one; otherwise an open code is simply returned again.
    if (!waiting && m.invite && m.invite.expiresAt > now) {
      return m.invite.inviter === slot ? { ok: true, notify: false } : fail("bad_request");
    }
    if (this.inviting) return fail("bad_request");
    this.inviting = true;
    try {
      const code = newCode();
      const codeHash = await hashCode(code);
      const expiresAt = await pairingStub(this.env, codeHash).create({
        spaceId: this.ctx.id.toString(),
        slot: other(slot),
        kind: waiting ? "join" : "rebind",
      });
      if (!this.ready) return fail("unauthorized");
      const fresh = this.meta();
      if (fresh.invite) await pairingStub(this.env, fresh.invite.codeHash).revoke().catch(() => {});
      if (!this.ready) return fail("unauthorized");
      // The record follows the Space clock (identical to real time outside tests).
      fresh.invite = { code, codeHash, expiresAt: this.now() + (expiresAt - Date.now()), inviter: slot, rebind: !waiting };
      this.saveMeta(fresh);
      return { ok: true, notify: false };
    } finally {
      this.inviting = false;
    }
  }

  /** Server-side "last seen" per slot. Never exposed in a view. Writes are throttled to once a minute. */
  private touchSeen(slot: Slot, force = false) {
    const seen = this.getKv<[number | null, number | null]>("seen") ?? [null, null];
    const now = this.now();
    if (!force && seen[slot] !== null && now - seen[slot]! < 60_000 && now >= seen[slot]!) return;
    seen[slot] = now;
    this.setKv("seen", seen);
  }

  private async cancelReinvite(): Promise<Handled> {
    const m = this.meta();
    if (m.invite?.rebind) {
      const dead = m.invite;
      m.invite = null;
      this.saveMeta(m);
      await pairingStub(this.env, dead.codeHash).revoke().catch(() => {});
    }
    return { ok: true, notify: false };
  }

  // ---------- WebSocket tickets ----------

  /** A single-use, 30 s ticket to open the WebSocket without putting the Device token in a URL. */
  async wsTicket(slot: Slot): Promise<string | null> {
    if (!(await this.live())) return null;
    const ticket = randomHex(32);
    const h = await sha256Hex(ticket);
    if (!this.ready) return null;
    const now = this.now();
    this.sql("DELETE FROM tickets WHERE exp < ?", now);
    this.sql("DELETE FROM tickets WHERE h IN (SELECT h FROM tickets ORDER BY exp LIMIT max(0, (SELECT COUNT(*) FROM tickets) - 19))");
    this.sql("INSERT INTO tickets(h, slot, exp) VALUES (?,?,?)", h, slot, now + TICKET_TTL_MS);
    return ticket;
  }

  async redeemTicket(ticket: string): Promise<Slot | null> {
    if (!this.ready || typeof ticket !== "string" || !/^[0-9a-f]{64}$/.test(ticket)) return null;
    const h = await sha256Hex(ticket);
    if (!this.ready) return null;
    const row = this.sql("SELECT slot, exp FROM tickets WHERE h=?", h).toArray()[0];
    if (!row) return null;
    this.sql("DELETE FROM tickets WHERE h=?", h); // single use
    if ((row.exp as number) < this.now()) return null;
    const slot = row.slot as Slot;
    this.touchSeen(slot);
    return slot;
  }

  private thinkOfYou(to: Slot) {
    const msg: ServerMessage = { type: "thinking-of-you" };
    const socks = this.ctx.getWebSockets(String(to));
    for (const ws of socks) this.send(ws, msg);
    if (socks.length === 0) this.ctx.waitUntil(this.pushSlot(to));
  }

  // ---------- blobs and push subscriptions ----------

  async putBlob(slot: Slot, bytes: ArrayBuffer): Promise<Result<{ blobId: string }>> {
    if (!(await this.live())) return fail("unauthorized");
    const m = this.meta();
    if (m.status === "grace") return fail("read_only");
    if (m.status === "waiting") return fail("not_ready");
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_BLOB_BYTES) return fail("bad_request");
    if (!imageType(new Uint8Array(bytes, 0, Math.min(12, bytes.byteLength)))) return fail("bad_request");
    this.gcBlobs();
    const count = this.sql("SELECT COUNT(*) AS c FROM blobs WHERE kind='webp' AND slot=?", slot).one().c as number;
    const total = this.sql("SELECT COALESCE(SUM(length(bytes)), 0) AS n FROM blobs WHERE kind='webp'").one().n as number;
    if (count >= MAX_BLOBS_PER_SLOT || total + bytes.byteLength > MAX_SPACE_BLOB_BYTES) return fail("bad_request");
    const id = randomHex(16);
    this.sql("INSERT INTO blobs(id, kind, slot, bytes, created) VALUES (?, 'webp', ?, ?, ?)", id, slot, bytes, this.now());
    await this.reschedule();
    return { ok: true, blobId: id };
  }

  async getBlob(id: string): Promise<ArrayBuffer | null> {
    if (!(await this.live()) || !/^[0-9a-f]{32}$/.test(id)) return null;
    const r = this.sql("SELECT bytes FROM blobs WHERE id=? AND kind='webp'", id).toArray()[0];
    return r ? (r.bytes as ArrayBuffer) : null;
  }

  async setPush(slot: Slot, sub: unknown): Promise<boolean> {
    if (!(await this.live())) return false;
    const s = parseSubscription(sub);
    if (!s) return false;
    this.sql("INSERT INTO push(slot, json) VALUES (?,?) ON CONFLICT(slot) DO UPDATE SET json=excluded.json", slot, JSON.stringify(s));
    return true;
  }

  async deletePush(slot: Slot): Promise<boolean> {
    if (!(await this.live())) return false;
    this.sql("DELETE FROM push WHERE slot=?", slot);
    return true;
  }

  private async pushSlot(slot: Slot): Promise<void> {
    if (!this.ready) return;
    const r = this.sql("SELECT json FROM push WHERE slot=?", slot).toArray()[0];
    if (!r) return;
    // At most one push per recipient per 10 minutes, whatever the cause.
    const last = this.getKv<[number | null, number | null]>("pushAt") ?? [null, null];
    const now = this.now();
    if (last[slot] !== null && now >= last[slot]! && now - last[slot]! < PUSH_COOLDOWN_MS) return;
    last[slot] = now;
    this.setKv("pushAt", last);
    const result = await sendPush(this.env, JSON.parse(r.json as string) as StoredSubscription);
    if (result === "gone" && this.ready) this.sql("DELETE FROM push WHERE slot=?", slot);
  }

  // ---------- live updates ----------

  private send(ws: WebSocket, msg: ServerMessage) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* socket already closing */
    }
  }

  private closeSlot(slot: Slot, code: number, reason: string) {
    for (const ws of this.ctx.getWebSockets(String(slot))) {
      try {
        ws.close(code, reason);
      } catch {
        /* already closed */
      }
    }
  }

  /** Send each connected Partner their own view; push (content-free) to `notify` if they have no open socket. */
  private afterChange(notify: Slot | null, broadcast = true) {
    if (!this.ready) return;
    if (broadcast) {
      for (const slot of [0, 1] as const) {
        const socks = this.ctx.getWebSockets(String(slot));
        if (socks.length === 0) continue;
        const msg: ServerMessage = { type: "view", view: this.buildView(slot) };
        for (const ws of socks) this.send(ws, msg);
      }
    }
    if (notify !== null && this.ctx.getWebSockets(String(notify)).length === 0) {
      this.ctx.waitUntil(this.pushSlot(notify));
    }
  }

  async fetch(request: Request): Promise<Response> {
    const slotHeader = request.headers.get("x-amorly-slot");
    if (!(await this.live()) || (slotHeader !== "0" && slotHeader !== "1")) return new Response(null, { status: 401 });
    if (request.headers.get("Upgrade") !== "websocket") return new Response(null, { status: 426 });
    const slot = Number(slotHeader) as Slot;
    this.touchSeen(slot);
    const { 0: client, 1: server } = new WebSocketPair();
    const existing = this.ctx.getWebSockets(String(slot));
    if (existing.length >= MAX_SOCKETS_PER_SLOT) {
      try {
        existing[0]!.close(4000, "replaced");
      } catch {
        /* ignore */
      }
    }
    this.ctx.acceptWebSocket(server, [String(slot)]);
    this.send(server, { type: "view", view: this.buildView(slot) });
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    if (message === "ping") ws.send("pong");
  }

  webSocketClose(ws: WebSocket, code: number): void {
    try {
      ws.close(code >= 1000 && code < 5000 && code !== 1005 && code !== 1006 ? code : 1000, "");
    } catch {
      /* already closed */
    }
  }

  webSocketError(): void {}

  // ---------- lifecycle ----------

  private nextEvent(m: Meta): { at: number; kind: "warn48" | "warn24" | "expire" | "delete" | "invite" | "abandon" | "gc" | "fade" | "reveal" } | null {
    const ev: { at: number; kind: "warn48" | "warn24" | "expire" | "delete" | "invite" | "abandon" | "gc" | "fade" | "reveal" }[] = [];
    // A sealed Envelope opening: nothing changes in storage at that instant, so wake up to tell the receiver.
    const reveal = this.sql("SELECT MIN(wake_at) AS w FROM games WHERE wake_at IS NOT NULL").one().w as number | null;
    if (reveal !== null && m.status === "active") ev.push({ at: reveal, kind: "reveal" });
    const oldest = this.sql(`SELECT MIN(created) AS c FROM blobs WHERE ${UNREFERENCED}`).one().c as number | null;
    if (oldest !== null) ev.push({ at: oldest + BLOB_GRACE_MS, kind: "gc" });
    const fade = this.nextFade();
    if (fade !== null) ev.push({ at: fade, kind: "fade" });
    if (m.invite) ev.push({ at: m.invite.expiresAt, kind: "invite" });
    if (m.status === "waiting") ev.push({ at: m.createdAt + ABANDON_MS, kind: "abandon" });
    if (m.status === "active" && m.expiresAt !== null) {
      if (!m.warned48) ev.push({ at: m.expiresAt - 48 * HOUR, kind: "warn48" });
      if (!m.warned24) ev.push({ at: m.expiresAt - 24 * HOUR, kind: "warn24" });
      ev.push({ at: m.expiresAt, kind: "expire" });
    }
    if (m.status === "grace" && m.graceEndsAt !== null) ev.push({ at: m.graceEndsAt, kind: "delete" });
    ev.sort((a, b) => a.at - b.at);
    return ev[0] ?? null;
  }

  /** Delete uploads that no answer references one hour after they were uploaded. */
  private gcBlobs() {
    this.sql(`DELETE FROM blobs WHERE created <= ? AND ${UNREFERENCED}`, this.now() - BLOB_GRACE_MS);
  }

  private async reschedule() {
    if (!this.ready) return;
    const ev = this.nextEvent(this.meta());
    if (!ev) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    // In tests the alarm is parked far away so only runDurableObjectAlarm fires it.
    const at = this.env.TEST_CLOCK === "1" ? Date.now() + TEST_ALARM_PARK_MS : Math.max(ev.at - this.offset, Date.now());
    await this.ctx.storage.setAlarm(at);
  }

  /** Apply every lifecycle event that is due. Also called on each request so a late alarm never shows stale state. */
  private async settle() {
    for (let guard = 0; guard < 10 && this.ready; guard++) {
      const m = this.meta();
      const ev = this.nextEvent(m);
      if (!ev || ev.at > this.now()) return;
      const now = this.now();
      switch (ev.kind) {
        case "warn48":
        case "warn24": {
          const stale = m.expiresAt !== null && now >= m.expiresAt;
          if (ev.kind === "warn48") m.warned48 = true;
          else m.warned24 = true;
          this.saveMeta(m);
          if (!stale) this.ctx.waitUntil(Promise.all([this.pushSlot(0), this.pushSlot(1)]));
          break;
        }
        case "expire":
          m.status = "grace";
          m.graceEndsAt = m.expiresAt! + GRACE_MS;
          m.keepGoing = [];
          this.saveMeta(m);
          this.afterChange(null);
          this.ctx.waitUntil(Promise.all([this.pushSlot(0), this.pushSlot(1)]));
          break;
        case "delete":
          await this.wipe();
          return;
        case "invite": {
          const dead = m.invite!;
          m.invite = null;
          this.saveMeta(m);
          await pairingStub(this.env, dead.codeHash).revoke().catch(() => {});
          this.afterChange(null);
          break;
        }
        case "gc":
          this.gcBlobs();
          break;
        case "fade":
          if (this.fadePhotos(now)) this.afterChange(null);
          break;
        case "reveal": {
          const due = this.sql("SELECT created_by FROM games WHERE wake_at IS NOT NULL AND wake_at <= ?", now).toArray();
          this.sql("UPDATE games SET wake_at=NULL WHERE wake_at IS NOT NULL AND wake_at <= ?", now);
          const receivers = new Set(due.map((r) => other(r.created_by as Slot)));
          this.afterChange(null);
          for (const to of receivers) this.afterChange(to, false);
          break;
        }
        case "abandon":
          await this.wipe();
          return;
      }
    }
  }

  async alarm(): Promise<void> {
    if (!this.ready) return;
    await this.settle();
    await this.reschedule();
  }

  async end(): Promise<void> {
    if (!this.ready) return;
    await this.wipe();
  }

  /** Close everything and delete all storage, including the alarm. Later requests see an unknown Space. */
  private async wipe() {
    const invite = this.meta().invite;
    this.ready = false;
    for (const ws of this.ctx.getWebSockets()) {
      this.send(ws, { type: "ended" });
      try {
        ws.close(1000, "ended");
      } catch {
        /* already closed */
      }
    }
    if (invite) await pairingStub(this.env, invite.codeHash).revoke().catch(() => {});
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
