// Shared pieces of the Arcade Games module: titles, the one-line status every card shows, the hook each
// game uses, and the small parts several games reuse. Nothing here polls: the Space's WebSocket pushes a
// new view after every move, and the store refetches on focus/visibility/online.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { GameMove, GameType, GameView, SpaceView } from "@amorly/protocol";
import { t, type Key } from "@/i18n";
import { send, useApp, type SendResult } from "@/state/store";
import { toast } from "@/state/toast";
import { localTime } from "@/lib/time";
import { nameOf, other } from "@/lib/view";
import { buzz } from "@/lib/motion";

export const GAME_TITLE: Record<GameType, Key> = {
  question_swap: "games.swap.title",
  three_clue: "games.clue.title",
  story: "games.story.title",
  envelope: "games.envelope.title",
};
export const GAME_BLURB: Record<GameType, Key> = {
  question_swap: "games.swap.blurb",
  three_clue: "games.clue.blurb",
  story: "games.story.blurb",
  envelope: "games.envelope.blurb",
};
export const GAME_GLYPH: Record<GameType, string> = { question_swap: "💬", three_clue: "🔍", story: "📖", envelope: "✉️" };

export const theirName = (view: SpaceView) => nameOf(view, other(view.me), t("who.partner"));

/** "Opens Sun 6 Dec, 08:00 (New York time)": always the receiver's own clock, as the Envelope was sealed. */
export function openLabel(at: number, tz: string, viewerTz: string | null): string {
  let when: string;
  try {
    when = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: tz }).format(new Date(at));
  } catch {
    when = new Date(at).toLocaleString();
  }
  if (viewerTz === tz) return when;
  const place = tz.split("/").pop()?.replace(/_/g, " ") ?? tz;
  return t("games.envelope.theirClock", { when, place });
}

/** Whether the viewer can act on it now (a sealed Envelope is the receiver's, but nothing to do yet). */
export const myMove = (g: GameView) => g.status === "active" && (g.turn === "me" || g.turn === "either") && !(g.type === "envelope" && g.sealed);

/** The one line a card shows: whose move it is, in words. Never a countdown, never "overdue". */
export function statusLine(view: SpaceView, g: GameView, now: number): { text: string; sub: string | null } {
  const name = theirName(view);
  if (g.status === "completed") return { text: t("games.status.completed"), sub: null };
  if (g.type === "envelope" && g.sealed) return { text: t("games.status.sealed"), sub: t("games.status.opens", { when: openLabel(g.revealAt, g.receiverTz, view.partners[view.me].tz) }) };
  if (g.turn === "either") return { text: t("games.status.either"), sub: null };
  if (g.turn === "me") return { text: t("games.status.yourTurn"), sub: null };
  const tz = view.partners[other(view.me)].tz;
  return { text: t("games.status.waiting", { name }), sub: tz ? t("games.status.theirTime", { time: localTime(now, tz) }) : null };
}

/** Finished Games this device hasn't opened since they finished: they stay on Today as "tap to reveal". */
const seenKey = (spaceId: string) => `amorly.gseen.${spaceId}`;
export function seenGames(spaceId: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(seenKey(spaceId)) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
function markSeen(spaceId: string, id: string): boolean {
  const s = seenGames(spaceId);
  if (s.has(id)) return false;
  try {
    localStorage.setItem(seenKey(spaceId), JSON.stringify([...s, id].slice(-60)));
  } catch {
    /* private mode: the reveal plays again next time, harmless */
  }
  return true;
}

/**
 * True once, the first time this device shows a Game that finished within the last day: that is when the
 * reveal animation plays. Older Games (a new device, Past games) are marked seen without a celebration.
 */
export function useFirstReveal(spaceId: string, g: GameView | null): boolean {
  const [fresh, setFresh] = useState(false);
  const done = g?.status === "completed";
  const id = g?.id;
  const recent = !!g && Date.now() - g.updatedAt < 86_400_000;
  useEffect(() => {
    if (done && id && markSeen(spaceId, id) && recent) {
      setFresh(true);
      buzz(18);
    }
  }, [spaceId, id, done, recent]);
  return fresh;
}

/**
 * One Game, live from the store, plus its moves. The view arrives over the WebSocket after every move by
 * either Partner, so a reveal shows the moment the second answer lands. Offline moves are queued by the
 * store with their intent id and replayed exactly once.
 */
export function useArcadeGame(id: string) {
  const view = useApp((s) => s.view);
  const game = view ? (view.games.active.find((g) => g.id === id) ?? view.games.past.find((g) => g.id === id) ?? null) : null;
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true; // StrictMode mounts twice; the first cleanup must not stick
    return () => {
      alive.current = false;
    };
  }, []);
  const run = useCallback(
    async (body: Parameters<typeof send>[0]): Promise<boolean> => {
      setBusy(true);
      const r = await send(body);
      if (alive.current) setBusy(false);
      return reportSend(r, view);
    },
    [view],
  );
  return {
    view,
    game,
    busy,
    move: (move: GameMove) => run({ type: "GAME_MOVE", game: id, move }),
    putAway: () => run({ type: "GAME_PUT_AWAY", game: id }),
  };
}

export function reportSend(r: SendResult, view: SpaceView | null): boolean {
  if (r.ok) return true;
  if (r.error === "queued") {
    toast(t("sheet.queued"));
    return true;
  }
  if (r.error === "not_your_turn") toast(t("games.notYourTurn", { name: view ? theirName(view) : t("who.partner") }));
  else toast(r.error === "read_only" ? t("error.read_only") : t("error.generic"));
  return false;
}

/** A labelled text box with a counter and one primary button. */
export function Composer(props: { id: string; label: string; placeholder?: string; max: number; rows?: number; busy: boolean; submit: string; onSubmit: (text: string) => Promise<boolean>; children?: ReactNode }) {
  const [text, setText] = useState("");
  const clean = text.trim();
  return (
    <form
      className="stack-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!clean || props.busy) return;
        if (await props.onSubmit(clean)) setText("");
      }}
    >
      <label className="label" htmlFor={props.id}>
        {props.label}
      </label>
      <textarea id={props.id} className="input hand-input" rows={props.rows ?? 2} maxLength={props.max} placeholder={props.placeholder} value={text} onChange={(e) => setText(e.target.value)} />
      {props.children}
      <div className="row composer-foot">
        <span className="small muted" aria-live="polite">
          {text.length}/{props.max}
        </span>
        <button type="submit" className="btn btn-primary" disabled={!clean || props.busy}>
          {props.busy ? t("daily.sending") : props.submit}
        </button>
      </div>
    </form>
  );
}

/** Two answers side by side, mine first. */
export function AnswerPair({ view, mine, theirs, waiting }: { view: SpaceView; mine: string | null; theirs: string | null; waiting?: string }) {
  return (
    <div className="answer-pair">
      <figure data-p={view.me}>
        <figcaption className="small">{t("who.you")}</figcaption>
        <blockquote>{mine ?? "…"}</blockquote>
      </figure>
      <figure data-p={other(view.me)} data-locked={theirs === null || undefined}>
        <figcaption className="small">{theirName(view)}</figcaption>
        <blockquote>{theirs ?? waiting ?? "?"}</blockquote>
      </figure>
    </div>
  );
}

/** Put a Game away: only offered to its starter before the other has played (the server checks too). */
export function PutAway({ name, busy, onPutAway }: { name: string; busy: boolean; onPutAway: () => Promise<boolean> }) {
  const [sure, setSure] = useState(false);
  if (!sure)
    return (
      <button type="button" className="btn btn-quiet" onClick={() => setSure(true)}>
        {t("games.putAway")}
      </button>
    );
  return (
    <div className="row">
      <span className="small">{t("games.putAwaySure", { name })}</span>
      <button type="button" className="btn" disabled={busy} onClick={() => void onPutAway()}>
        {t("games.putAwayYes")}
      </button>
      <button type="button" className="btn btn-quiet" onClick={() => setSure(false)}>
        {t("common.cancel")}
      </button>
    </div>
  );
}
