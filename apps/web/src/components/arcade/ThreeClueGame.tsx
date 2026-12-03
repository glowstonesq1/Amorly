import { useState } from "react";
import type { GameMove, GameView, SpaceView } from "@amorly/protocol";
import { t } from "@/i18n";
import { Burst } from "../Arcade";
import { Composer, theirName } from "./shared";

type G = Extract<GameView, { type: "three_clue" }>;

/** One Partner thinks of an object and gives three clues; the other guesses; the first says if it's right. */
export function ThreeClueGame({ view, game, busy, readOnly, fresh, onMove }: { view: SpaceView; game: G; busy: boolean; readOnly: boolean; fresh: boolean; onMove: (m: GameMove) => Promise<boolean> }) {
  const name = theirName(view);
  const giver = game.startedBy === "me";
  // The guesser uncovers clues one at a time; the clue giver and a finished Game show all three.
  const [shown, setShown] = useState(1);
  const visible = giver || game.guess !== null ? 3 : shown;
  const [note, setNote] = useState("");

  return (
    <div className="stack">
      <ol className="clues">
        {game.clues.map((c, i) =>
          i < visible ? (
            <li key={i} className="clue">
              {c}
            </li>
          ) : (
            <li key={i} className="clue" data-hidden>
              <span className="sr-only">{t("games.clue.hidden")}</span>
            </li>
          ),
        )}
      </ol>

      {!giver && game.guess === null && !readOnly && (
        <>
          {visible < 3 && (
            <button type="button" className="btn" onClick={() => setShown((n) => n + 1)}>
              {t("games.clue.next")}
            </button>
          )}
          <Composer id={`guess-${game.id}`} label={t("games.clue.guessLabel")} max={80} rows={1} busy={busy} submit={t("games.clue.guess")} onSubmit={(text) => onMove({ move: "guess", text })} />
        </>
      )}

      {giver && game.guess === null && <p className="small muted">{t("games.clue.theyGuess", { name })}</p>}

      {game.guess !== null && (
        <p className="clue-guess">
          {giver ? t("games.clue.theirGuess", { name, guess: game.guess }) : t("games.clue.yourGuess", { guess: game.guess })}
        </p>
      )}

      {giver && game.guess !== null && game.gotIt === null && !readOnly && (
        <div className="stack-sm">
          <label className="label" htmlFor={`note-${game.id}`}>
            {t("games.clue.noteLabel")}
          </label>
          <input id={`note-${game.id}`} className="input" maxLength={140} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="row">
            {[true, false].map((gotIt) => (
              <button key={String(gotIt)} type="button" className={gotIt ? "btn btn-primary" : "btn"} disabled={busy} onClick={() => void onMove({ move: "judge", gotIt, ...(note.trim() ? { note: note.trim() } : {}) })}>
                {t(gotIt ? "games.clue.gotIt" : "games.clue.notQuite")}
              </button>
            ))}
          </div>
        </div>
      )}
      {!giver && game.guess !== null && game.gotIt === null && <p className="small muted">{t("games.clue.waitJudge", { name })}</p>}

      {game.gotIt !== null && (
        <>
          <p className="trivia-verdict">{t(game.gotIt ? "games.clue.verdictYes" : "games.clue.verdictNo")}</p>
          {game.note && <p className="small">{t("games.clue.note", { name: giver ? t("who.you") : name, note: game.note })}</p>}
          {fresh && <Burst bonus={view.rolls.bonuses.includes("arcade")} />}
        </>
      )}
    </div>
  );
}
