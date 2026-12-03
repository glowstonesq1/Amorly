// In-memory implementation of the wire contract, for `VITE_MOCK=1`. Two Partners in one browser:
// the dev bar switches which Device the UI is acting as. The rules come from the real engine.
import { gameView, MAX_ACTIVE_GAMES, moveGame, putAwayGame, startGame, type Game, type GameResult, answer, answerTrivia, apply, canRoll, checkWeekEdit, firstHunt, firstTrivia, huntView, nextRound, triviaView, type HuntRound, type TriviaRound, rollsToday, createRoad, dayKey, prune, replaceRange, type Action, type AvailBlock, type PartnerIndex, type RoadState, type StoryEntry } from "@amorly/engine";
import type {
  ContentBlob,
  Credentials,
  CreateSpaceRequest,
  Intent,
  IntentResponse,
  PairingCode,
  PartnerView,
  Postcard,
  PostItem,
  ServerMessage,
  SpaceStatus,
  SpaceView,
  StoryItem,
} from "@amorly/protocol";
import { dailyPromptFor, huntIds, packRef, roadContent, swapIds, triviaIds } from "@/content";
import { ApiFailure, type Api, type SocketHandlers } from "./types";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DAY = 86_400_000;
const GRACE = 7 * DAY;

interface Slot {
  name: string;
  tz: string;
  city: string | null;
  lat: number | null;
  lon: number | null;
  token: string;
}

interface Space {
  id: string;
  createdAt: number;
  tone: "sweet" | "playful";
  companionKind: SpaceView["companionKind"];
  duration: SpaceView["duration"];
  expiresAt: number | null;
  slots: [Slot, Slot | null];
  road: RoadState;
  story: StoryItem[];
  daily: Record<string, Partial<Record<PartnerIndex, ContentBlob>>>;
  keepGoing: PartnerIndex[];
  invite: (PairingCode & { inviter: PartnerIndex; rebind: boolean }) | null;
  names: Record<string, string>;
  done: string[];
  lastThink: [number, number];
  week?: [AvailBlock[], AvailBlock[]];
  visit?: SpaceView["visit"];
  cards?: MockCard[];
  reactions?: Record<string, Partial<Record<PartnerIndex, SpaceView["daily"]["myReaction"]>>>;
  hunt?: HuntRound;
  trivia?: TriviaRound;
  games?: Game[];
}

const huntOf = (s: Space) => (s.hunt ??= firstHunt(s.road.seed, huntIds));
const triviaOf = (s: Space) => (s.trivia ??= firstTrivia(s.road.seed, triviaIds));

interface MockItem {
  id: string;
  from: PartnerIndex;
  at: number;
  text: string | null;
  photo: { blobId: string | null; openedAt: number | null } | null;
}
type MockCard = MockItem & { kind: Postcard["kind"]; replies: MockItem[]; reactions: Postcard["reactions"] };
const FADE = 5 * 60_000;
const EXPIRE = 10 * DAY;

function itemView(i: MockItem, me: PartnerIndex): PostItem {
  let photo: PostItem["photo"] = null;
  if (i.photo) {
    const due = i.photo.openedAt !== null ? i.photo.openedAt + FADE : i.at + EXPIRE;
    if (i.from === me) photo = { state: "sent" };
    else if (!i.photo.blobId || due <= now()) photo = { state: "gone" };
    else if (i.photo.openedAt === null) photo = { state: "sealed" };
    else photo = { state: "open", blobId: i.photo.blobId, fadesAt: due };
  }
  return { id: i.id, from: i.from, at: i.at, text: i.text, photo };
}

function allowanceOf(s: Space, me: PartnerIndex) {
  const a = s.daily[dayOf(s)] ?? {};
  const bonuses: SpaceView["rolls"]["bonuses"] = [];
  if (a[0] && a[1]) bonuses.push("daily");
  const tz = s.road.partners[me].tz;
  if ((s.cards ?? []).some((c) => c.from !== me && c.replies.some((r) => r.from === me && dayKey(r.at, tz) === dayKey(now(), tz)))) bonuses.push("postcard");
  const finished = (s.games ?? []).filter((g) => g.status === "completed").map((g) => g.updatedAt);
  if ([huntOf(s).doneAt, triviaOf(s).doneAt, ...finished].some((d) => d !== null && dayKey(d, tz) === dayKey(now(), tz))) bonuses.push("arcade");
  const used = rollsToday(s.road, me, now());
  return { used: Number.isFinite(used) ? used : 1, allowed: 1 + bonuses.length, bonuses };
}

interface DB {
  spaces: Record<string, Space>;
  codes: Record<string, string>; // code -> spaceId
  offset: number;
}

const STORE_KEY = "amorly.mock.v1";
let db: DB = load();
const blobs = new Map<string, Blob>();
const listeners = new Set<{ c: Credentials; h: SocketHandlers }>();

function load(): DB {
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw) as DB;
  } catch {
    /* fresh */
  }
  return { spaces: {}, codes: {}, offset: 0 };
}
function save() {
  try {
    sessionStorage.setItem(STORE_KEY, JSON.stringify(db));
  } catch {
    /* ignore */
  }
}

const now = () => Date.now() + db.offset;
const hex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const makeCode = () =>
  Array.from({ length: 8 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join("").replace(/^(.{4})(.{4})$/, "$1-$2");

function spaceFor(c: Credentials): { s: Space; me: PartnerIndex } {
  const s = db.spaces[c.spaceId];
  if (!s) throw new ApiFailure("unauthorized");
  const me = s.slots[0].token === c.token ? 0 : s.slots[1]?.token === c.token ? 1 : -1;
  if (me < 0) throw new ApiFailure("unauthorized");
  return { s, me: me as PartnerIndex };
}

function statusOf(s: Space): SpaceStatus {
  if (!s.slots[1]) return "waiting";
  if (s.expiresAt !== null && now() > s.expiresAt) return "grace";
  return "active";
}

function pruneExpired(s: Space): boolean {
  return s.expiresAt !== null && now() > s.expiresAt + GRACE;
}

function dayOf(s: Space) {
  return dayKey(now(), s.slots[0].tz);
}

function viewFor(s: Space, me: PartnerIndex): SpaceView {
  const status = statusOf(s);
  const day = dayOf(s);
  const dayIndex = Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY);
  const prompt = dailyPromptFor(s.tone, dayIndex);
  const answers = s.daily[day] ?? {};
  const other: PartnerIndex = me === 0 ? 1 : 0;
  const mine = answers[me] ?? null;
  const pv = (i: PartnerIndex): PartnerView => {
    const p = s.slots[i];
    return p
      ? { joined: true, name: p.name, tz: p.tz, city: p.city, lat: p.lat, lon: p.lon }
      : { joined: false, name: null, tz: null, city: null, lat: null, lon: null };
  };
  const nameRef = s.road.companion?.nameRef ?? null;
  return {
    spaceId: s.id,
    me,
    status,
    relationship: "couple",
    tone: s.tone,
    companionKind: s.companionKind,
    createdAt: s.createdAt,
    expiresAt: s.expiresAt,
    graceEndsAt: status === "grace" && s.expiresAt !== null ? s.expiresAt + GRACE : null,
    keepGoing: s.keepGoing,
    duration: s.duration,
    partners: [pv(0), pv(1)],
    road: s.road,
    companionName: nameRef ? (s.names[nameRef] ?? null) : null,
    canRoll: status === "active" ? canRoll(s.road, me, now(), allowanceOf(s, me).allowed) : status === "grace" ? "season_over" : null,
    story: s.story,
    daily: {
      day,
      promptId: prompt?.id ?? "none",
      mine,
      theirs: mine ? (answers[other] ?? null) : null,
      theyAnswered: Boolean(answers[other]),
      myReaction: (mine && answers[other] && s.reactions?.[day]?.[me]) || null,
      theirReaction: (mine && answers[other] && s.reactions?.[day]?.[other]) || null,
    },
    pendingInvite: s.invite && s.invite.inviter === me && now() < s.invite.expiresAt ? { code: s.invite.code, expiresAt: s.invite.expiresAt } : null,
    pendingRebind: null,
    week: [prune(s.week?.[0] ?? [], now()), prune(s.week?.[1] ?? [], now())],
    visit: s.visit ?? null,
    postcards: (s.cards ?? []).map((c) => ({ ...itemView(c, me), kind: c.kind, replies: c.replies.map((r) => itemView(r, me)), reactions: c.reactions })),
    rolls: allowanceOf(s, me),
    arcade: { hunt: huntView(huntOf(s), me), trivia: triviaView(triviaOf(s), me) },
    games: {
      active: (s.games ?? []).filter((g) => g.status === "active").sort((x, y) => y.updatedAt - x.updatedAt).map((g) => gameView(g, me, now())),
      past: (s.games ?? []).filter((g) => g.status === "completed").sort((x, y) => y.updatedAt - x.updatedAt).slice(0, 20).map((g) => gameView(g, me, now())),
    },
  };
}

function broadcast(s: Space) {
  for (const l of listeners) {
    if (l.c.spaceId !== s.id) continue;
    const me = s.slots[0].token === l.c.token ? 0 : s.slots[1]?.token === l.c.token ? 1 : null;
    if (me === null) continue;
    l.h.onMessage({ type: "view", view: viewFor(s, me) } satisfies ServerMessage);
  }
}


function intentFor(s: Space, me: PartnerIndex, intent: Intent): IntentResponse & { roll?: number } {
  if (s.done.includes(intent.id)) return { ok: true, view: viewFor(s, me) };
  const status = statusOf(s);
  const err = (error: Extract<IntentResponse, { ok: false }>["error"]): IntentResponse => ({ ok: false, error });
  const gameplay = intent.type !== "SET_PROFILE" && intent.type !== "KEEP_GOING" && intent.type !== "REINVITE";
  if (status === "waiting" && gameplay) return err("not_ready");
  if (status === "grace" && gameplay) return err("read_only");
  const t = now();
  let roll: number | undefined;

  const run = (action: Action): IntentResponse | null => {
    const res = apply(s.road, action, roadContent);
    if (!res.ok) return err(res.error);
    s.road = res.state;
    const items: StoryItem[] = res.entries.map((e: StoryEntry) => ({ ...e }));
    s.story.push(...items);
    return null;
  };

  switch (intent.type) {
    case "ROLL": {
      roll = 1 + Math.floor(Math.random() * 6);
      const e = run({ type: "ROLL", partner: me, value: roll, now: t, allowance: allowanceOf(s, me).allowed });
      if (e) return e;
      break;
    }
    case "CHOOSE": {
      const e = run({ type: "CHOOSE", partner: me, option: intent.option, now: t });
      if (e) return e;
      break;
    }
    case "CONTINUE": {
      const pending = s.road.partners[me].pending;
      if (pending?.type === "tile" && pending.kind === "moment" && !intent.answer) return err("bad_request");
      const before = s.story.length;
      const e = run({ type: "CONTINUE", partner: me, now: t });
      if (e) return e;
      const entry = s.story[before];
      if (intent.answer && entry && entry.kind === "tile") entry.answers = { [me]: intent.answer };
      break;
    }
    case "NAME_COMPANION": {
      const name = intent.name.trim().slice(0, 24);
      if (!name) return err("bad_request");
      const ref = `blob-${hex(4)}`;
      s.names[ref] = name;
      const e = run({ type: "NAME_COMPANION", partner: me, nameRef: ref, now: t });
      if (e) return e;
      break;
    }
    case "MOMENT_ANSWER": {
      const entry = s.story.find((x) => x.seq === intent.seq);
      if (!entry || entry.kind !== "tile") return err("bad_request");
      entry.answers = { ...entry.answers, [me]: intent.answer };
      break;
    }
    case "POST":
    case "REPLY": {
      const text = intent.text?.trim() || null;
      const item: MockItem = { id: Math.random().toString(16).slice(2, 10), from: me, at: t, text, photo: intent.blobId ? { blobId: intent.blobId, openedAt: null } : null };
      if (!text && !item.photo) return err("bad_request");
      s.cards ??= [];
      if (intent.type === "POST") s.cards.unshift({ ...item, kind: intent.kind, replies: [], reactions: {} });
      else {
        const c = s.cards.find((x) => x.id === intent.postcard);
        if (!c) return err("bad_request");
        c.replies.push(item);
      }
      break;
    }
    case "OPEN_PHOTO": {
      const it = (s.cards ?? []).flatMap((c) => [c, ...c.replies]).find((x) => x.id === intent.item);
      if (!it?.photo || it.from === me) return err("bad_request");
      it.photo.openedAt ??= t;
      break;
    }
    case "REACT_POST": {
      const c = (s.cards ?? []).find((x) => x.id === intent.postcard);
      if (!c || c.from === me) return err("bad_request");
      c.reactions = { ...c.reactions, [me]: intent.reaction };
      break;
    }
    case "HUNT_ANSWER": {
      if (!blobs.has(intent.blobId)) return err("bad_request");
      const n = answer(huntOf(s), me, { blobId: intent.blobId }, t);
      if (!n) return err("bad_request");
      s.hunt = n;
      break;
    }
    case "TRIVIA_ANSWER": {
      const n = answerTrivia(triviaOf(s), me, { self: intent.self, guess: intent.guess }, t);
      if (!n) return err("bad_request");
      s.trivia = n;
      break;
    }
    case "ARCADE_NEXT": {
      const n = intent.game === "hunt" ? nextRound(huntOf(s), intent.round, s.road.seed, "hunt", huntIds) : nextRound(triviaOf(s), intent.round, s.road.seed, "trivia", triviaIds);
      if (!n) return err("bad_request");
      if (n !== "same") {
        if (intent.game === "hunt") s.hunt = n as HuntRound;
        else s.trivia = n as TriviaRound;
      }
      break;
    }
    case "GAME_START":
    case "GAME_MOVE":
    case "GAME_PUT_AWAY": {
      // The Worker validates with Zod first; the mock trusts its own UI and only applies the engine rules.
      s.games ??= [];
      let r: GameResult;
      if (intent.type === "GAME_START") {
        if (s.games.filter((g) => g.status === "active").length >= MAX_ACTIVE_GAMES) return err("bad_request");
        const other: PartnerIndex = me === 0 ? 1 : 0;
        r = startGame(intent.game, me, { id: hex(8), now: t, receiverTz: s.road.partners[other].tz, isPrompt: (id) => swapIds.includes(id) });
      } else {
        const g = s.games.find((x) => x.id === intent.game);
        if (!g) return err("bad_request");
        r = intent.type === "GAME_MOVE" ? moveGame(g, me, intent.move, t) : putAwayGame(g, me, t);
      }
      if (!r.ok) return err(r.error);
      const next = r.game;
      s.games = [next, ...s.games.filter((g) => g.id !== next.id)];
      break;
    }
    case "SET_WEEK": {
      const edit = checkWeekEdit(intent, t);
      if (!edit) return err("bad_request");
      s.week ??= [[], []];
      s.week[me] = replaceRange(s.week[me], edit.from, edit.to, edit.blocks);
      break;
    }
    case "SET_VISIT": {
      s.visit = intent.at === null ? null : { at: intent.at, setBy: me };
      break;
    }
    case "REACT": {
      const day = dayOf(s);
      const a = s.daily[day] ?? {};
      if (!a[0] || !a[1]) return err("bad_request");
      s.reactions ??= {};
      s.reactions[day] = { ...s.reactions[day], [me]: intent.reaction };
      break;
    }
    case "DAILY_ANSWER": {
      const day = dayOf(s);
      s.daily[day] = { ...s.daily[day], [me]: intent.answer };
      break;
    }
    case "THINKING_OF_YOU": {
      if (t - s.lastThink[me] < 10 * 60_000) return err("rate_limited");
      s.lastThink[me] = t;
      const other = me === 0 ? 1 : 0;
      for (const l of listeners) {
        const idx = l.c.token === s.slots[other]?.token ? other : null;
        if (l.c.spaceId === s.id && idx !== null) l.h.onMessage({ type: "thinking-of-you" });
      }
      break;
    }
    case "SET_PROFILE": {
      const p = s.slots[me]!;
      if (intent.name !== undefined) p.name = intent.name.trim().slice(0, 24) || p.name;
      if (intent.tz) {
        const e = run({ type: "SET_TIMEZONE", partner: me, tz: intent.tz });
        if (e) return e;
        p.tz = intent.tz;
      }
      if (intent.city !== undefined) p.city = intent.city;
      if (intent.lat !== undefined) p.lat = intent.lat;
      if (intent.lon !== undefined) p.lon = intent.lon;
      break;
    }
    case "KEEP_GOING": {
      if (s.expiresAt === null) return err("bad_request");
      if (!s.keepGoing.includes(me)) s.keepGoing.push(me);
      if (s.keepGoing.length === 2) {
        s.expiresAt = Math.max(s.expiresAt, t) + (s.duration ?? 30) * DAY;
        s.keepGoing = [];
      }
      break;
    }
    case "REINVITE": {
      const code = makeCode();
      if (s.invite) delete db.codes[s.invite.code];
      s.invite = { code, expiresAt: t + 10 * 60_000, inviter: me, rebind: true };
      db.codes[code] = s.id;
      break;
    }
  }
  s.done.push(intent.id);
  if (s.done.length > 200) s.done.shift();
  save();
  broadcast(s);
  return roll === undefined ? { ok: true, view: viewFor(s, me) } : { ok: true, view: viewFor(s, me), roll };
}

export const mockApi: Api = {
  async createSpace(req: CreateSpaceRequest) {
    const id = `sp_${hex(6)}`;
    const token = hex(32);
    const createdAt = now();
    const code = makeCode();
    const s: Space = {
      id,
      createdAt,
      tone: req.tone,
      companionKind: req.companion,
      duration: req.duration,
      expiresAt: req.duration ? createdAt + req.duration * DAY : null,
      slots: [{ name: req.displayName.trim(), tz: req.tz, city: null, lat: null, lon: null, token }, null],
      road: createRoad({ pack: packRef, seed: Math.floor(Math.random() * 2 ** 31), relationship: "couple", tone: req.tone, companionKind: req.companion, timezones: [req.tz, req.tz] }),
      story: [],
      daily: {},
      keepGoing: [],
      invite: { code, expiresAt: createdAt + 10 * 60_000, inviter: 0, rebind: false },
      names: {},
      done: [],
      lastThink: [0, 0],
    };
    db.spaces[id] = s;
    db.codes[code] = id;
    save();
    return { spaceId: id, token, partner: 0, code, expiresAt: s.invite!.expiresAt };
  },

  async join(req) {
    const code = req.code.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^(.{4})(.{4})$/, "$1-$2");
    const id = db.codes[code];
    const s = id ? db.spaces[id] : undefined;
    if (!s || !s.invite || s.invite.code !== code || now() > s.invite.expiresAt) throw new ApiFailure("code_invalid");
    const token = hex(32);
    const slotIndex: PartnerIndex = s.invite.rebind ? (s.invite.inviter === 0 ? 1 : 0) : 1;
    const prev = s.slots[slotIndex];
    s.slots[slotIndex] = { name: req.displayName.trim(), tz: req.tz, city: prev?.city ?? null, lat: prev?.lat ?? null, lon: prev?.lon ?? null, token };
    if (slotIndex === 1) {
      const r = apply(s.road, { type: "SET_TIMEZONE", partner: 1, tz: req.tz }, roadContent);
      if (r.ok) s.road = r.state;
    }
    delete db.codes[code];
    s.invite = null;
    save();
    broadcast(s);
    return { spaceId: s.id, token, partner: slotIndex };
  },

  async getSpace(c) {
    const { s, me } = spaceFor(c);
    if (pruneExpired(s)) {
      delete db.spaces[s.id];
      save();
      throw new ApiFailure("unauthorized");
    }
    return viewFor(s, me);
  },

  async intent(c, intent) {
    const { s, me } = spaceFor(c);
    return intentFor(s, me, intent);
  },

  async uploadBlob(c, blob) {
    spaceFor(c);
    const blobId = `b_${hex(8)}`;
    blobs.set(blobId, blob);
    return { blobId };
  },

  async blobUrl(c, blobId) {
    spaceFor(c);
    const b = blobs.get(blobId);
    if (!b) throw new ApiFailure("bad_request");
    return URL.createObjectURL(b);
  },

  async vapidKey() {
    throw new ApiFailure("bad_request");
  },
  async pushSubscribe() {},
  async pushUnsubscribe() {},

  async endSpace(c) {
    const { s } = spaceFor(c);
    for (const l of listeners) if (l.c.spaceId === s.id) l.h.onMessage({ type: "ended" });
    delete db.spaces[s.id];
    save();
  },

  connect(c, h) {
    const l = { c, h };
    listeners.add(l);
    queueMicrotask(() => h.onOpen());
    return () => listeners.delete(l);
  },
};

// ---- Dev helpers used by the dev bar (mock only) ----

/** Credentials for both Partners of a Space, so the dev bar can switch Devices. */
export function mockCredentials(spaceId: string): [Credentials, Credentials | null] | null {
  const s = db.spaces[spaceId];
  if (!s) return null;
  return [
    { spaceId, token: s.slots[0].token, partner: 0 },
    s.slots[1] ? { spaceId, token: s.slots[1].token, partner: 1 } : null,
  ];
}

/** Fill the second slot so a lone browser can try the whole app. */
export async function mockPartnerJoins(spaceId: string, name = "Sam", tz = "Asia/Kolkata"): Promise<void> {
  const s = db.spaces[spaceId];
  if (!s || !s.invite) return;
  await mockApi.join({ code: s.invite.code, displayName: name, tz, adult: true });
}

export function mockSkipDay(spaceId: string): void {
  db.offset += DAY;
  save();
  const s = db.spaces[spaceId];
  if (s) broadcast(s);
}

/** What the other Partner would do: answer today's Daily Moment, so lock and reveal can be tried. */
export function mockPartnerAnswersDaily(spaceId: string, who: PartnerIndex): void {
  const s = db.spaces[spaceId];
  if (!s) return;
  const day = dayOf(s);
  s.daily[day] = { ...s.daily[day], [who]: { kind: "text", text: "Rain on the window and cold tea." } };
  save();
  broadcast(s);
}

export function mockPartnerRolls(spaceId: string, who: PartnerIndex): void {
  const s = db.spaces[spaceId];
  if (!s?.slots[1]) return;
  intentFor(s, who, { id: `dev-${hex(4)}`, type: "ROLL" });
  const p = s.road.partners[who].pending;
  const id = () => `dev-${hex(4)}`;
  if (p?.type === "tile") intentFor(s, who, p.kind === "choice" ? { id: id(), type: "CHOOSE", option: 0 } : { id: id(), type: "CONTINUE", ...(p.kind === "moment" ? { answer: { kind: "text" as const, text: "Sunday markets." } } : {}) });
  else if (p?.type === "companion") intentFor(s, who, p.stage > 0 ? { id: id(), type: "CONTINUE" } : { id: id(), type: "NAME_COMPANION", name: "Pebble" });
}

export function mockPartnerThinks(spaceId: string, toWho: PartnerIndex): void {
  const s = db.spaces[spaceId];
  const token = s?.slots[toWho]?.token;
  for (const l of listeners) if (l.c.spaceId === spaceId && l.c.token === token) l.h.onMessage({ type: "thinking-of-you" });
}
