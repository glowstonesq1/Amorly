import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import type { ArcadeGameType, ArcadeStatus, ContentBlob, HuntGame, SpaceView, TriviaGame } from "@amorly/protocol";
import { huntById, render, triviaById } from "@/content";
import { t, type Key } from "@/i18n";
import { send } from "@/state/store";
import { toast } from "@/state/toast";
import { buzz } from "@/lib/motion";
import { useNow } from "@/lib/hooks";
import { ctxFor, nameOf, other } from "@/lib/view";
import { detectTimezone, nextRollLabel } from "@/lib/time";
import { AnswerInput } from "./AnswerInput";
import { BlobImage } from "./BlobView";

/** Remember which revealed rounds this device has already celebrated, so the animation plays once. */
function useFirstReveal(spaceId: string, game: ArcadeGameType, round: number, done: boolean): boolean {
  const key = `amorly.seen.${spaceId}.${game}`;
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (!done) return;
    let seen = 0;
    try {
      seen = Number(localStorage.getItem(key) ?? 0);
    } catch {
      /* private mode: celebrate every time, harmless */
    }
    if (seen < round) {
      setFresh(true);
      buzz(18);
      try {
        localStorage.setItem(key, String(round));
      } catch {
        /* ignore */
      }
    }
  }, [key, round, done]);
  return fresh;
}

const PILL: Record<ArcadeStatus, Key> = { your_turn: "arcade.yourTurn", waiting: "arcade.waiting", done: "arcade.revealed" };

/** A tile in the Arcade grid. Collapsed: a summary you tap. Open: spans the row and holds the game. */
function GameCard(props: { game: ArcadeGameType; title: string; status: ArcadeStatus; theyPlayed: boolean; theirName: string; summary: ReactNode; open: boolean; onToggle: () => void; children: ReactNode }) {
  const { game, title, status, theyPlayed, theirName, summary, open, onToggle, children } = props;
  const pill = status === "your_turn" && theyPlayed ? t("arcade.theyPlayed", { name: theirName }) : t(PILL[status], { name: theirName });
  return (
    <section className="game-card" data-game={game} data-status={status} data-open={open || undefined} aria-labelledby={`g-${game}`}>
      <button type="button" className="game-head" aria-expanded={open} aria-controls={`g-${game}-body`} onClick={onToggle}>
        <span className="game-glyph" aria-hidden="true">
          {game === "hunt" ? "📸" : "💭"}
        </span>
        <span className="game-title" id={`g-${game}`}>
          {title}
        </span>
        <span className="game-pill" data-status={status} data-they={theyPlayed || undefined}>
          {pill}
        </span>
        {!open && <span className="game-summary">{summary}</span>}
      </button>
      {open && (
        <div className="game-body" id={`g-${game}-body`}>
          {children}
        </div>
      )}
    </section>
  );
}

/** "Connection complete": two dots meet, become one. Purely decorative; the status text says the same. */
export function Burst({ bonus }: { bonus: boolean }) {
  return (
    <div className="burst" role="status">
      <span className="burst-art" aria-hidden="true">
        <i data-p="0" />
        <i data-p="1" />
        <b>♥</b>
      </span>
      <span className="burst-text">
        <strong>{t("arcade.connected")}</strong>
        {bonus && <span className="small">{t("arcade.bonus")}</span>}
      </span>
    </div>
  );
}

async function act(body: Parameters<typeof send>[0], okToast?: string): Promise<boolean> {
  const r = await send(body);
  if (r.ok || r.error === "queued") {
    if (okToast) toast(okToast);
    return true;
  }
  toast(r.error === "read_only" ? t("error.read_only") : t("error.generic"));
  return false;
}

function NextButton({ game, round, label }: { game: ArcadeGameType; round: number; label: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await act({ type: "ARCADE_NEXT", game, round });
        setBusy(false);
      }}
    >
      {label}
    </button>
  );
}

// ---------- Moment Hunter ----------

export function HuntCard({ view, game, readOnly, open, onToggle }: { view: SpaceView; game: HuntGame; readOnly: boolean; open: boolean; onToggle: () => void }) {
  const prompt = huntById(game.promptId);
  const theirName = nameOf(view, other(view.me), t("who.partner"));
  const myName = nameOf(view, view.me, t("who.you"));
  const [draft, setDraft] = useState<ContentBlob | null>(null);
  const [busy, setBusy] = useState(false);
  const fresh = useFirstReveal(view.spaceId, "hunt", game.round, game.status === "done");
  if (!prompt) return null;
  const text = render(prompt, ctxFor(view, null, t("who.you"), t("who.partner")));

  return (
    <GameCard game="hunt" title={t("hunt.title")} status={game.status} theyPlayed={game.theyPlayed} theirName={theirName} summary={text} open={open} onToggle={onToggle}>
      <p className="prompt">{text}</p>

      {game.status === "your_turn" && !readOnly && (
        <div className="stack">
          <AnswerInput kind="photo" idPrefix={`hunt-${game.round}`} disabled={busy} onChange={(b) => setDraft(b)} />
          <button
            type="button"
            className="btn btn-primary"
            disabled={!draft || draft.kind !== "photo" || busy}
            onClick={async () => {
              if (draft?.kind !== "photo") return;
              setBusy(true);
              if (await act({ type: "HUNT_ANSWER", blobId: draft.blobId }, t("hunt.sent", { name: theirName }))) setDraft(null);
              setBusy(false);
            }}
          >
            {busy ? t("daily.sending") : t("hunt.send")}
          </button>
          <p className="small muted">{game.theyPlayed ? t("hunt.theyFound", { name: theirName }) : t("hunt.hint", { name: theirName })}</p>
        </div>
      )}

      {game.mine && (
        <div className="hunt-pair" data-done={game.status === "done" || undefined}>
          <figure>
            <BlobImage blobId={game.mine} alt={t("hunt.alt", { name: myName })} className="hunt-img" />
            <figcaption className="small">{myName}</figcaption>
          </figure>
          <figure data-locked={!game.theirs || undefined}>
            {game.theirs ? (
              <BlobImage blobId={game.theirs} alt={t("hunt.alt", { name: theirName })} className="hunt-img" />
            ) : (
              <span className="hunt-sealed" aria-hidden="true">
                ?
              </span>
            )}
            <figcaption className="small">{game.theirs ? theirName : t("hunt.waiting", { name: theirName })}</figcaption>
          </figure>
        </div>
      )}

      {game.status === "done" && (
        <>
          {fresh && <Burst bonus={view.rolls.bonuses.includes("arcade")} />}
          <p className="small muted">{t("arcade.together", { n: game.together })}</p>
          {!readOnly && <NextButton game="hunt" round={game.round} label={t("hunt.next")} />}
        </>
      )}
    </GameCard>
  );
}

// ---------- Couple's Trivia ----------

function Options({ name, legend, options, value, onPick, disabled }: { name: string; legend: string; options: readonly string[]; value: number | null; onPick: (i: number) => void; disabled: boolean }) {
  return (
    <fieldset className="trivia-set">
      <legend className="small">{legend}</legend>
      <div className="trivia-opts" role="radiogroup">
        {options.map((o, i) => (
          <label key={o} className="trivia-opt" data-on={value === i || undefined}>
            <input type="radio" name={name} className="sr-only" checked={value === i} disabled={disabled} onChange={() => onPick(i)} />
            {o}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function TriviaCard({ view, game, readOnly, open, onToggle }: { view: SpaceView; game: TriviaGame; readOnly: boolean; open: boolean; onToggle: () => void }) {
  const q = triviaById(game.promptId);
  const theirName = nameOf(view, other(view.me), t("who.partner"));
  const [self, setSelf] = useState<number | null>(null);
  const [guess, setGuess] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const fresh = useFirstReveal(view.spaceId, "trivia", game.round, game.status === "done");
  const round = useRef(game.round);
  useEffect(() => {
    if (round.current !== game.round) {
      round.current = game.round;
      setSelf(null);
      setGuess(null);
    }
  }, [game.round]);
  if (!q) return null;

  const { mine, theirs } = game;
  return (
    <GameCard game="trivia" title={t("trivia.title")} status={game.status} theyPlayed={game.theyPlayed} theirName={theirName} summary={q.text} open={open} onToggle={onToggle}>
      <p className="prompt">{q.text}</p>

      {game.status === "your_turn" && !readOnly && (
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            if (self === null || guess === null) return;
            setBusy(true);
            await act({ type: "TRIVIA_ANSWER", self, guess }, t("trivia.sent", { name: theirName }));
            setBusy(false);
          }}
        >
          <Options name={`t-self-${game.round}`} legend={t("trivia.you")} options={q.options} value={self} onPick={setSelf} disabled={busy} />
          <Options name={`t-guess-${game.round}`} legend={t("trivia.guess", { name: theirName })} options={q.options} value={guess} onPick={setGuess} disabled={busy} />
          <button type="submit" className="btn btn-primary" disabled={self === null || guess === null || busy}>
            {busy ? t("daily.sending") : t("trivia.lock")}
          </button>
        </form>
      )}

      {game.status === "waiting" && mine && (
        <p className="small">{t("trivia.locked", { self: q.options[mine.self]!, guess: q.options[mine.guess]!, name: theirName })}</p>
      )}

      {game.status === "done" && mine && theirs && (
        <>
          <ul className="trivia-reveal">
            {q.options.map((o, i) => (
              <li key={o} data-me={mine.self === i || undefined} data-them={theirs.self === i || undefined}>
                <span>{o}</span>
                <span className="trivia-tags">
                  {mine.self === i && <span className="tag" data-p={view.me}>{t("who.you")}</span>}
                  {theirs.self === i && <span className="tag" data-p={other(view.me)}>{theirName}</span>}
                </span>
              </li>
            ))}
          </ul>
          <p className="trivia-verdict">{mine.guess === theirs.self ? t("trivia.iRight", { name: theirName }) : t("trivia.iWrong", { name: theirName, answer: q.options[theirs.self]! })}</p>
          <p className="small">{theirs.guess === mine.self ? t("trivia.theyRight", { name: theirName }) : t("trivia.theyWrong", { name: theirName, answer: q.options[theirs.guess]! })}</p>
          {fresh && <Burst bonus={view.rolls.bonuses.includes("arcade")} />}
          <p className="small muted">{t("trivia.tally", { n: game.iGotRight, m: game.theyGotRight, name: theirName })}</p>
          {!readOnly && <NextButton game="trivia" round={game.round} label={t("trivia.next")} />}
        </>
      )}
    </GameCard>
  );
}

// ---------- Dice: the Road lives one tap away ----------

export function DiceCard({ view, readOnly }: { view: SpaceView; readOnly: boolean }) {
  const now = useNow(30_000);
  const me = view.me;
  const theirName = nameOf(view, other(me), t("who.partner"));
  const p = view.road.partners[me];
  const left = Math.max(0, view.rolls.allowed - view.rolls.used);
  const tz = view.partners[me].tz ?? detectTimezone();
  let line: string;
  let hint: string | null = null;
  if (readOnly || view.road.ending) line = t("dice.over");
  else if (p.finished) line = t("roll.finished", { name: theirName });
  else if (p.pending) line = t("dice.tile");
  else if (view.canRoll === null) line = left > 1 ? t("dice.ready", { n: left }) : t("dice.ready1");
  else {
    line = t("roll.next", { time: nextRollLabel(now, tz) });
    const b = view.rolls.bonuses;
    hint = !b.includes("daily") ? t("roll.earnDaily") : !b.includes("arcade") ? t("dice.earnArcade") : !b.includes("postcard") ? t("roll.earnPostcard", { name: theirName }) : null;
  }
  const ready = view.canRoll === null || !!p.pending;
  return (
    <Link to="/board" className="game-card dice-card" data-ready={ready || undefined}>
      <span className="game-head">
        <span className="game-glyph" aria-hidden="true">
          🎲
        </span>
        <span className="game-title">{t("dice.title")}</span>
        <span className="game-pill" data-status={ready ? "your_turn" : "waiting"}>
          {t("dice.square", { n: p.pos + 1, of: view.road.layout.length })}
        </span>
        <span className="game-summary">{line}</span>
      </span>
      {hint && <span className="small roll-earn">{hint}</span>}
    </Link>
  );
}
