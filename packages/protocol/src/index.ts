// The wire contract between the PWA and the Worker. Both sides import these types;
// nothing here runs. Change this file first, then both sides.
import type { AvailBlock, CompanionKind, PartnerIndex, RoadError, RoadState, StoryEntry, Tone } from "@amorly/engine";
export type { AvailBlock, Availability } from "@amorly/engine";

export type Duration = 7 | 30 | 90 | null; // days; null = open-ended

/** Authorization header value: `Bearer <spaceId>.<deviceToken>`. Token is 64 hex chars (256 bits). */
export type Credentials = { spaceId: string; token: string; partner: PartnerIndex };

// ---------- Pairing ----------

export interface CreateSpaceRequest {
  displayName: string; // 1..24 chars, trimmed
  tz: string; // IANA
  companion: CompanionKind;
  tone: Tone;
  duration: Duration;
  adult: true; // must be literally true
}
export interface PairingCode {
  code: string; // "ABCD-EFGH", alphabet without 0 O 1 I
  expiresAt: number; // epoch ms, 10 minutes after creation
}
export type CreateSpaceResponse = Credentials & PairingCode;

export interface JoinRequest {
  code: string; // case-insensitive, dash optional
  displayName: string;
  tz: string;
  adult: true;
}
export type JoinResponse = Credentials;

// ---------- Personal content ----------

/** Personal content. Phase 2 encrypts these on the Device; the server never reads inside them. */
export type ContentBlob =
  | { kind: "text"; text: string } // max 140 chars for answers
  | { kind: "choice"; index: 0 | 1 } // this-or-that
  | { kind: "song"; url: string } // https only, max 300 chars
  | { kind: "photo"; blobId: string } // fetch bytes from GET /api/space/blob/:blobId (image/webp, <= 200 KB)
  | { kind: "doodle"; blobId: string }; // image/webp from a canvas

// ---------- Space view (GET /api/space and every WebSocket push) ----------

export type SpaceStatus = "waiting" | "active" | "grace";

export interface PartnerView {
  joined: boolean;
  name: string | null;
  tz: string | null;
  city: string | null; // set by that Partner; never device GPS
  lat: number | null;
  lon: number | null;
}

/** A Story Entry with the personal content attached to it, if any. */
export type StoryItem = StoryEntry & {
  answers?: Partial<Record<PartnerIndex, ContentBlob>>; // Moment tiles: each Partner's answer
};

export interface DailyView {
  day: string; // YYYY-MM-DD, the Space Day (first Partner's timezone, 4am reset)
  promptId: string;
  mine: ContentBlob | null;
  /** null until I have answered, even if they have. */
  theirs: ContentBlob | null;
  theyAnswered: boolean;
  /** Reactions to the other Partner's answer; only possible once both have answered. */
  myReaction: Reaction | null;
  theirReaction: Reaction | null;
}

/** A one-tap response to a revealed answer. A nudge to talk, not a chat. */
export type Reaction = "heart" | "laugh" | "hug" | "tellme";

// ---------- Postcards ----------
// A note, a question or a photo, with replies going back and forth. Text stays while the Space lives.
// Photos fade: 5 minutes after the recipient opens one, or 10 days after it was sent if never opened.
// The sender never learns when a photo was opened (no read receipts): their own photos always read as "sent".

export const PHOTO_FADE_MS = 5 * 60_000;
export const PHOTO_EXPIRE_MS = 10 * 86_400_000;
export const POSTCARD_TEXT_MAX = 280;

export type PhotoView =
  | { state: "sent" } // my own photo
  | { state: "sealed" } // theirs, not opened yet: tap to open
  | { state: "open"; blobId: string; fadesAt: number } // theirs, opened, still here
  | { state: "gone" }; // theirs, faded or expired

export interface PostItem {
  id: string;
  from: PartnerIndex;
  at: number;
  text: string | null;
  photo: PhotoView | null;
}

export type PostcardKind = "note" | "question" | "photo";

export interface Postcard extends PostItem {
  kind: PostcardKind;
  replies: PostItem[]; // oldest first
  reactions: Partial<Record<PartnerIndex, Reaction>>;
}

/** How many Rolls I have today and why. Bonus Rolls come from connecting, never from grinding. */
export interface RollAllowance {
  used: number;
  allowed: number; // 1 + bonuses, at most MAX_ROLLS_PER_DAY
  bonuses: ("daily" | "postcard" | "arcade")[];
}

// ---------- Arcade ----------

export type ArcadeGameType = "hunt" | "trivia";
/** From my side: my move is due, I've played and wait for my Partner, or the round is revealed. */
export type ArcadeStatus = "your_turn" | "waiting" | "done";

/** Common shape of every Arcade game. */
export interface ArcadeGameBase {
  type: ArcadeGameType;
  round: number; // 1-based, both Partners always on the same round
  promptId: string; // hunt prompt or trivia question id from the pack
  status: ArcadeStatus;
  theyPlayed: boolean;
  lastPlayed: number | null; // when either Partner last moved
  doneAt: number | null; // when the second Partner finished this round
  /**
   * Rounds the two of them have completed, ever. Deliberately NOT a streak: it never resets and nothing is
   * lost by skipping a day (see docs/decisions.md, "Arcade").
   */
  together: number;
}

/** Moment Hunter: both answer a photo prompt; neither sees the other's photo until both have. */
export interface HuntGame extends ArcadeGameBase {
  type: "hunt";
  mine: string | null; // my photo blobId this round
  theirs: string | null; // only once status is "done"
}

/** My answer about myself and my guess about my Partner, as option indexes 0..3. */
export interface TriviaPick {
  self: number;
  guess: number;
}

/** Couple's Trivia: each picks their own answer and guesses the other's; revealed together. */
export interface TriviaGame extends ArcadeGameBase {
  type: "trivia";
  mine: TriviaPick | null;
  theirs: TriviaPick | null; // only once status is "done"
  iGotRight: number; // rounds where my guess matched their answer, ever
  theyGotRight: number;
}

export interface ArcadeView {
  hunt: HuntGame;
  trivia: TriviaGame;
}

/** The next time the two of them are together in person. Either Partner may set or clear it. */
export interface Visit {
  at: number; // epoch ms, the start of that day for whoever set it
  setBy: PartnerIndex;
}

export interface SpaceView {
  spaceId: string;
  me: PartnerIndex;
  status: SpaceStatus;
  relationship: "couple";
  tone: Tone;
  companionKind: CompanionKind;
  createdAt: number;
  expiresAt: number | null; // null = open-ended
  graceEndsAt: number | null; // set once status is "grace"
  keepGoing: PartnerIndex[]; // who has tapped "Keep going" for the current renewal
  duration: Duration;
  partners: [PartnerView, PartnerView];
  road: RoadState; // engine state, no personal content
  companionName: string | null;
  canRoll: RoadError | null; // engine canRoll for me, now
  story: StoryItem[]; // oldest first
  daily: DailyView;
  pendingInvite: PairingCode | null; // only while status is "waiting" or a re-invite is open, only shown to the inviter
  /** Set only for the TARGET of an open re-invite; they may cancel it with CANCEL_REINVITE. */
  pendingRebind: { expiresAt: number } | null;
  /** Our Week: each Partner's self-marked availability, absolute instants, roughly yesterday to two weeks out. */
  week: [AvailBlock[], AvailBlock[]];
  visit: Visit | null;
  postcards: Postcard[]; // newest first
  rolls: RollAllowance;
  arcade: ArcadeView;
}

// ---------- Intents (POST /api/space/intent) ----------

/** `id` is a client-generated UUID; the server applies each id at most once (offline replay safe). */
export type Intent = { id: string } & (
  | { type: "ROLL" } // die is rolled on the server
  | { type: "CHOOSE"; option: number }
  | { type: "CONTINUE"; answer?: ContentBlob } // answer required for Moment tiles
  | { type: "NAME_COMPANION"; name: string } // 1..24 chars
  | { type: "MOMENT_ANSWER"; seq: number; answer: ContentBlob } // the other Partner answers a Moment tile from Our Story
  | { type: "DAILY_ANSWER"; answer: ContentBlob }
  | { type: "THINKING_OF_YOU" } // rate-limited: 1 per 10 minutes
  | { type: "SET_PROFILE"; name?: string; tz?: string; city?: string | null; lat?: number | null; lon?: number | null }
  | { type: "KEEP_GOING" } // renewal needs both
  | { type: "REINVITE" } // creates a code that rebinds the OTHER slot; only redeemable after 12h of no activity from that slot
  | { type: "CANCEL_REINVITE" } // either Partner revokes an open re-invite code
  | { type: "SET_WEEK"; from: number; to: number; blocks: AvailBlock[] } // replace my blocks in [from, to); 30-minute aligned, at most 3 days wide
  | { type: "SET_VISIT"; at: number | null }
  | { type: "REACT"; reaction: Reaction } // to today's revealed Daily Moment answer; tapping again replaces it
  | { type: "POST"; kind: PostcardKind; text?: string; blobId?: string } // photo needs blobId; note/question need text
  | { type: "REPLY"; postcard: string; text?: string; blobId?: string }
  | { type: "OPEN_PHOTO"; item: string } // recipient opens a sealed photo; it fades PHOTO_FADE_MS later
  | { type: "REACT_POST"; postcard: string; reaction: Reaction }
  | { type: "HUNT_ANSWER"; blobId: string } // my photo for this round's Moment Hunter
  | { type: "TRIVIA_ANSWER"; self: number; guess: number } // 0..3 each
  | { type: "ARCADE_NEXT"; game: ArcadeGameType; round: number } // start round+1 once `round` is done; idempotent
);

export type IntentResponse = { ok: true; view: SpaceView; roll?: number } | ApiError;

// ---------- Other endpoints ----------
// POST /api/space/blob            body: image/webp bytes (<= 200 KB) -> { blobId }
// GET  /api/space/blob/:id        -> image/webp
// POST /api/space/push            body: PushSubscriptionJSON -> { ok: true }
// DELETE /api/space/push          -> { ok: true }
// POST /api/space/end             -> 204; Space hard-deleted for both
// POST /api/spaces               CreateSpaceRequest -> CreateSpaceResponse
// POST /api/pair                 JoinRequest -> JoinResponse
// POST /api/space/ws-ticket      -> WsTicketResponse (single use, 30 s)
// GET  /api/space/ws              WebSocket; `?ticket=<spaceId>.<ticket>` (browsers cannot set headers on a WebSocket)
// GET  /api/vapid                 -> { publicKey }

/** Server -> client WebSocket messages. Client sends nothing but pings ("ping" -> "pong"). */
export type ServerMessage =
  | { type: "view"; view: SpaceView }
  | { type: "thinking-of-you" } // play the pulse
  | { type: "ended" }; // the Space was ended or deleted; show the neutral screen

export type ApiErrorCode =
  | RoadError
  | "unauthorized" // missing/wrong/revoked token or unknown Space. Same response for all, on purpose.
  | "code_invalid" // wrong, used or expired Pairing Code. Same response for all.
  | "rate_limited"
  | "bad_request"
  | "read_only" // Space is in its Grace Period
  | "not_ready"; // second Partner has not joined yet

export interface ApiError {
  ok: false;
  error: ApiErrorCode;
}

export interface WsTicketResponse {
  ticket: string;
}
