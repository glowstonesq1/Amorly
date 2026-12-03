import type { GameView, SpaceView } from "@amorly/protocol";
import { t } from "@/i18n";
import { other } from "@/lib/view";
import { Burst } from "../Arcade";
import { Composer, theirName } from "./shared";

type G = Extract<GameView, { type: "story" }>;

function saveAsText(view: SpaceView, game: G) {
  const name = theirName(view);
  const lines = game.sentences.map((s) => `${s.by === "me" ? t("who.you") : name}: ${s.text}`);
  const url = URL.createObjectURL(new Blob([`${t("games.story.title")}\n\n${lines.join("\n")}\n`], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `amorly-story-${new Date(game.updatedAt).toISOString().slice(0, 10)}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Twelve sentences, one at a time, taking turns. */
export function StoryGame({ view, game, busy, readOnly, fresh, onAdd }: { view: SpaceView; game: G; busy: boolean; readOnly: boolean; fresh: boolean; onAdd: (sentence: string) => Promise<boolean> }) {
  const name = theirName(view);
  const done = game.status === "completed";
  return (
    <div className="stack">
      <div className="story-page" data-done={done || undefined}>
        {game.sentences.map((s, i) => (
          <span key={i} className="story-line" data-p={s.by === "me" ? view.me : other(view.me)}>
            {s.text}{" "}
          </span>
        ))}
      </div>
      <p className="small muted">{t("games.story.count", { n: game.sentences.length, of: game.target })}</p>
      {!done && game.turn === "me" && !readOnly && (
        <Composer id={`story-${game.id}`} label={t("games.story.next")} max={200} busy={busy} submit={t("games.story.add")} onSubmit={onAdd} />
      )}
      {!done && game.turn === "them" && <p className="small muted">{t("games.story.theirLine", { name })}</p>}
      {done && (
        <>
          {fresh && <Burst bonus={view.rolls.bonuses.includes("arcade")} />}
          <button type="button" className="btn" onClick={() => saveAsText(view, game)}>
            {t("games.story.save")}
          </button>
        </>
      )}
    </div>
  );
}
