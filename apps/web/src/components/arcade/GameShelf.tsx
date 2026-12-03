import { Link } from "@tanstack/react-router";
import type { GameView, SpaceView } from "@amorly/protocol";
import { t } from "@/i18n";
import { useNow } from "@/lib/hooks";
import { GAME_GLYPH, GAME_TITLE, myMove, seenGames, statusLine } from "./shared";

const SHOWN = 3;

/** Active Games first where it's my move, then finished-but-unopened ones, then the rest by last move. */
export function shelfGames(view: SpaceView): { list: GameView[]; more: boolean } {
  const seen = seenGames(view.spaceId);
  const unopened = view.games.past.filter((g) => !seen.has(g.id) && g.updatedAt > Date.now() - 7 * 86_400_000);
  const rank = (g: GameView) => (g.status === "completed" ? 1 : myMove(g) ? 0 : 2);
  const all = [...view.games.active, ...unopened].sort((a, b) => rank(a) - rank(b) || b.updatedAt - a.updatedAt);
  return { list: all.slice(0, SHOWN), more: all.length > SHOWN };
}

export function GameTile({ view, game, now }: { view: SpaceView; game: GameView; now: number }) {
  const s = statusLine(view, game, now);
  const done = game.status === "completed";
  const reveal = done && !seenGames(view.spaceId).has(game.id);
  const mine = myMove(game);
  const sealed = game.type === "envelope" && game.sealed;
  return (
    <Link
      to="/games/$gameId"
      params={{ gameId: game.id }}
      className="game-card game-tile"
      data-type={game.type}
      data-turn={reveal ? "reveal" : done ? "done" : sealed ? "sealed" : mine ? "me" : "them"}
    >
      <span className="game-head">
        <span className="game-glyph" aria-hidden="true">
          {GAME_GLYPH[game.type]}
        </span>
        <span className="game-title">{t(GAME_TITLE[game.type])}</span>
        <span className="game-pill" data-status={done ? "done" : mine ? "your_turn" : "waiting"}>
          {reveal ? t(game.type === "question_swap" ? "games.status.reveal" : "games.status.finished") : s.text}
        </span>
        {s.sub && !done && <span className="game-summary">{s.sub}</span>}
      </span>
    </Link>
  );
}

/** The Games section on Today: up to three Games, "+ Start a game", and the way to everything else. */
export function GameShelf({ view, readOnly }: { view: SpaceView; readOnly: boolean }) {
  const now = useNow(60_000);
  const { list, more } = shelfGames(view);
  const empty = list.length === 0;
  return (
    <section className="arcade games-shelf" aria-labelledby="games-title">
      <div className="row games-head">
        <h2 className="eyebrow" id="games-title">
          {t("games.shelf")}
        </h2>
        <Link to="/games" hash="past" className="btn btn-quiet small">
          {t("games.past")}
        </Link>
      </div>
      <div className="arcade-grid">
        {list.map((g) => (
          <GameTile key={g.id} view={view} game={g} now={now} />
        ))}
        {!readOnly && (
          <Link
            to="/games/new"
            search={empty ? { type: "question_swap" } : {}}
            className="game-card game-tile game-new"
            data-wide={empty || undefined}
          >
            <span className="game-head">
              <span className="game-glyph" aria-hidden="true">
                {empty ? GAME_GLYPH.question_swap : "+"}
              </span>
              <span className="game-title">{empty ? t("games.emptyTitle") : t("games.start")}</span>
              <span className="game-summary">{empty ? t("games.emptyBody") : t("games.startHint")}</span>
            </span>
          </Link>
        )}
      </div>
      {more && (
        <Link to="/games" className="btn btn-quiet games-all">
          {t("games.viewAll")}
        </Link>
      )}
    </section>
  );
}
