import type { GameView, SpaceView } from "@amorly/protocol";
import { t } from "@/i18n";
import { Burst } from "../Arcade";
import { openLabel, theirName } from "./shared";

type G = Extract<GameView, { type: "envelope" }>;

/** A prediction sealed until 08:00 on a chosen day in the receiver's time; then they say if it came true. */
export function PredictionEnvelopeGame({ view, game, busy, readOnly, fresh, onJudge }: { view: SpaceView; game: G; busy: boolean; readOnly: boolean; fresh: boolean; onJudge: (cameTrue: boolean) => Promise<boolean> }) {
  const name = theirName(view);
  const writer = game.startedBy === "me";
  const opens = openLabel(game.revealAt, game.receiverTz, view.partners[view.me].tz);
  return (
    <div className="stack">
      <div className="envelope" data-sealed={game.sealed || undefined}>
        {game.prediction !== null ? (
          <p className="envelope-text">{game.prediction}</p>
        ) : (
          <p className="envelope-seal" aria-label={t("games.envelope.sealedFor", { when: opens })}>
            <span aria-hidden="true">♥</span>
          </p>
        )}
      </div>
      {game.sealed && <p className="small">{t(writer ? "games.envelope.writerSealed" : "games.envelope.readerSealed", { when: opens, name })}</p>}
      {!game.sealed && game.cameTrue === null && writer && <p className="small muted">{t("games.envelope.waitJudge", { name })}</p>}
      {!game.sealed && game.cameTrue === null && !writer && !readOnly && (
        <div className="stack-sm">
          <p className="label">{t("games.envelope.ask", { name })}</p>
          <div className="row">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void onJudge(true)}>
              {t("games.envelope.yes")}
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => void onJudge(false)}>
              {t("games.envelope.no")}
            </button>
          </div>
        </div>
      )}
      {game.cameTrue !== null && (
        <>
          <p className="trivia-verdict">{t(game.cameTrue ? "games.envelope.cameTrue" : "games.envelope.notThisTime")}</p>
          {fresh && <Burst bonus={view.rolls.bonuses.includes("arcade")} />}
        </>
      )}
    </div>
  );
}
