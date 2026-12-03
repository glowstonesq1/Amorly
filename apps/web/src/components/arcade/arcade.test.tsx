import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { gameView, moveGame, startGame, type Game } from "@amorly/engine";
import type { GameView } from "@amorly/protocol";
import { makeView } from "@/test-fixtures";
import { swapIds } from "@/content";
import { shelfGames } from "./GameShelf";
import { statusLine } from "./shared";
import { QuestionSwapGame } from "./QuestionSwapGame";
import { PredictionEnvelopeGame } from "./PredictionEnvelopeGame";

const NOW = Date.UTC(2026, 11, 4, 12);
const ctx = { id: "a1b2c3d4e5f60718", now: NOW, receiverTz: "Europe/Berlin", isPrompt: (id: string) => swapIds.includes(id) };
const must = (r: ReturnType<typeof startGame>): Game => {
  if (!r.ok) throw new Error(r.error);
  return r.game;
};
const base = { busy: false, readOnly: false, fresh: false };

describe("Arcade Games UI", () => {
  it("status lines: my turn, their turn with their local time, sealed date, never a countdown", () => {
    const view = makeView();
    const swap = must(startGame({ type: "question_swap", promptId: swapIds[0]!, answer: "x" }, 0, ctx));
    expect(statusLine(view, gameView(swap, 1, NOW), NOW).text).toBe("Your turn");
    const waiting = statusLine(view, gameView(swap, 0, NOW), NOW);
    expect(waiting.text).toBe("Waiting for Ben");
    expect(waiting.sub).toMatch(/^It's .+ there$/);
    const env = must(startGame({ type: "envelope", prediction: "p", targetDate: "2026-12-06" }, 0, ctx));
    expect(statusLine(view, gameView(env, 1, NOW), NOW)).toMatchObject({ text: "Sealed envelope", sub: expect.stringMatching(/^Opens .*6/) });
  });

  it("Question Swap screen never shows their answer before mine", () => {
    const view = makeView({ me: 1 });
    const g = must(startGame({ type: "question_swap", promptId: swapIds[0]!, answer: "Asha's secret" }, 0, ctx));
    render(<QuestionSwapGame view={view} game={gameView(g, 1, NOW) as Extract<GameView, { type: "question_swap" }>} {...base} onAnswer={async () => true} />);
    expect(screen.queryByText("Asha's secret")).toBeNull();
    expect(screen.getByText(/has answered\. Write yours/)).toBeTruthy();
    expect(screen.getByLabelText("Your answer")).toBeTruthy();
  });

  it("Envelope stays sealed for the receiver, readable for the writer", () => {
    const g = must(startGame({ type: "envelope", prediction: "You will dance", targetDate: "2026-12-06" }, 0, ctx));
    const asReceiver = gameView(g, 1, NOW) as Extract<GameView, { type: "envelope" }>;
    const { unmount } = render(<PredictionEnvelopeGame view={makeView({ me: 1 })} game={asReceiver} {...base} onJudge={async () => true} />);
    expect(screen.queryByText("You will dance")).toBeNull();
    expect(screen.getByText(/sealed a prediction about you/)).toBeTruthy();
    expect(screen.queryByText("It came true")).toBeNull();
    unmount();
    render(<PredictionEnvelopeGame view={makeView()} game={gameView(g, 0, NOW) as Extract<GameView, { type: "envelope" }>} {...base} onJudge={async () => true} />);
    expect(screen.getByText("You will dance")).toBeTruthy();
  });

  it("the shelf puts my turns first, keeps unopened reveals, and caps at three", () => {
    const mk = (i: number, by: 0 | 1) => must(startGame({ type: "story", sentence: `s${i}` }, by, { ...ctx, id: `000000000000000${i}`, now: NOW + i }));
    const theirs = mk(1, 0); // I am 0: waiting on them
    const mine = mk(2, 1); // they started: my turn
    const r = moveGame(mk(3, 1), 0, { move: "add", sentence: "x" }, NOW + 9);
    if (!r.ok) throw new Error();
    const games = [theirs, mine, r.game, mk(4, 0)].map((g) => gameView(g, 0, NOW));
    const view = makeView({ games: { active: games, past: [] } });
    const { list, more } = shelfGames(view);
    expect(list[0]!.id).toBe(mine.id);
    expect(list).toHaveLength(3);
    expect(more).toBe(true);
  });
});
