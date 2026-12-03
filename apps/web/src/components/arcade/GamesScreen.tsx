import { useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { t } from "@/i18n";
import { useApp } from "@/state/store";
import { useNow } from "@/lib/hooks";
import { isReadOnly } from "@/lib/view";
import { GameTile } from "./GameShelf";

/** Every active Game, then Past games (the newest twenty finished ones). */
export function GamesScreen() {
  const view = useApp((s) => s.view);
  const now = useNow(60_000);
  useEffect(() => {
    if (location.hash === "#past") document.getElementById("past")?.scrollIntoView();
  }, [view !== null]);
  if (!view) {
    return (
      <main className="page" aria-busy="true">
        <p className="muted">{t("loading")}</p>
      </main>
    );
  }
  const { active, past } = view.games;
  return (
    <main className="page stack arcade-page">
      <Link to="/" className="btn btn-quiet board-back">
        {t("board.back")}
      </Link>
      <div className="row games-head">
        <h1 className="small-display">{t("games.shelf")}</h1>
        {!isReadOnly(view) && (
          <Link to="/games/new" search={{}} className="btn btn-primary">
            {t("games.start")}
          </Link>
        )}
      </div>
      <section className="arcade" aria-labelledby="active-title">
        <h2 className="eyebrow" id="active-title">
          {t("games.active", { n: active.length })}
        </h2>
        {active.length === 0 ? (
          <p className="muted">{t("games.noneActive")}</p>
        ) : (
          <div className="arcade-grid">
            {active.map((g) => (
              <GameTile key={g.id} view={view} game={g} now={now} />
            ))}
          </div>
        )}
      </section>
      <section className="arcade" id="past" aria-labelledby="past-title">
        <h2 className="eyebrow" id="past-title">
          {t("games.past")}
        </h2>
        {past.length === 0 ? (
          <p className="muted">{t("games.nonePast")}</p>
        ) : (
          <ul className="past-list">
            {past.map((g) => (
              <li key={g.id}>
                <GameTile view={view} game={g} now={now} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
