import { Link } from "@tanstack/react-router";
import { t } from "@/i18n";
import { isReadOnly } from "@/lib/view";
import { useNow } from "@/lib/hooks";
import { GAME_GLYPH, GAME_TITLE, myMove, PutAway, statusLine, theirName, useArcadeGame, useFirstReveal } from "./shared";
import { QuestionSwapGame } from "./QuestionSwapGame";
import { ThreeClueGame } from "./ThreeClueGame";
import { StoryGame } from "./StoryGame";
import { PredictionEnvelopeGame } from "./PredictionEnvelopeGame";

/** One Game, full screen. Loaded on demand (its own route chunk), so Today stays light. */
export function GameScreen({ id }: { id: string }) {
  const { view, game, busy, move, putAway } = useArcadeGame(id);
  const now = useNow(60_000);
  const fresh = useFirstReveal(view?.spaceId ?? "", game);
  if (!view) {
    return (
      <main className="page" aria-busy="true">
        <p className="muted">{t("loading")}</p>
      </main>
    );
  }
  const back = (
    <Link to="/games" className="btn btn-quiet board-back">
      {t("games.back")}
    </Link>
  );
  if (!game) {
    return (
      <main className="page narrow stack">
        {back}
        <p>{t("games.gone")}</p>
      </main>
    );
  }
  const readOnly = isReadOnly(view) || game.status !== "active";
  const status = statusLine(view, game, now);
  const common = { view, busy, readOnly, fresh };

  return (
    <main className="page narrow stack game-screen" data-game={game.type}>
      {back}
      <header className="game-screen-head">
        <span className="game-glyph" aria-hidden="true">
          {GAME_GLYPH[game.type]}
        </span>
        <h1 className="small-display">{t(GAME_TITLE[game.type])}</h1>
        <p className="game-pill" data-status={myMove(game) ? "your_turn" : game.status === "completed" ? "done" : "waiting"}>
          {status.text}
        </p>
        {status.sub && <p className="small muted">{status.sub}</p>}
      </header>

      <section className="card game-sheet">
        {game.type === "question_swap" && <QuestionSwapGame {...common} game={game} onAnswer={(text) => move({ move: "answer", text })} />}
        {game.type === "three_clue" && <ThreeClueGame {...common} game={game} onMove={move} />}
        {game.type === "story" && <StoryGame {...common} game={game} onAdd={(sentence) => move({ move: "add", sentence })} />}
        {game.type === "envelope" && <PredictionEnvelopeGame {...common} game={game} onJudge={(value) => move({ move: "came_true", value })} />}
      </section>

      {game.canPutAway && !isReadOnly(view) && <PutAway name={theirName(view)} busy={busy} onPutAway={putAway} />}
    </main>
  );
}
