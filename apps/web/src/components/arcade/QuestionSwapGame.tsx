import type { GameView, SpaceView } from "@amorly/protocol";
import { render, swapById } from "@/content";
import { t } from "@/i18n";
import { ctxFor } from "@/lib/view";
import { Burst } from "../Arcade";
import { AnswerPair, Composer, theirName } from "./shared";

type G = Extract<GameView, { type: "question_swap" }>;

/** Same prompt, two answers; neither sees the other's until both have answered. */
export function QuestionSwapGame({ view, game, busy, readOnly, fresh, onAnswer }: { view: SpaceView; game: G; busy: boolean; readOnly: boolean; fresh: boolean; onAnswer: (text: string) => Promise<boolean> }) {
  const prompt = swapById(game.promptId);
  const name = theirName(view);
  const text = prompt ? render(prompt, ctxFor(view, null, t("who.you"), t("who.partner"))) : "";
  return (
    <div className="stack">
      <p className="prompt">{text}</p>
      {game.mine === null && !readOnly && (
        <>
          {game.theyAnswered && <p className="small">{t("games.swap.theyAnswered", { name })}</p>}
          <Composer id={`swap-${game.id}`} label={t("games.swap.yours")} max={280} busy={busy} submit={t("games.swap.send")} onSubmit={onAnswer} />
        </>
      )}
      {game.mine !== null && (
        <>
          <AnswerPair view={view} mine={game.mine} theirs={game.theirs} waiting={t("games.swap.waiting", { name })} />
          {game.status === "completed" && fresh && <Burst bonus={view.rolls.bonuses.includes("arcade")} />}
        </>
      )}
    </div>
  );
}
