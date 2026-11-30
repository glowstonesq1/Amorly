import { useCallback, useEffect, useReducer, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";

import { Board } from "@/components/game/Board";
import { BabyModal, DeltaBadge, EventModal, GameOverModal } from "@/components/game/modals";
import { LAST, initialState, reducer, winnerOf, type GameState } from "@/game/engine";
import { TILES } from "@/game/tiles";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "The Game of Us — a two-player love board game" },
      {
        name: "description",
        content:
          "Roll the dice, make relationship decisions, and race for love points. Land on the same tile and a baby arrives. Happily Ever After decides the winner.",
      },
      { property: "og:title", content: "The Game of Us" },
      {
        property: "og:description",
        content:
          "A two-player board game about your relationship — every tile is a choice, every choice is love points.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

const DIE_FACES: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

function Die({ value }: { value: number | null }) {
  return (
    <div className="grid grid-cols-3 gap-1.5 rounded-2xl border bg-card p-2.5 shadow-sm">
      {Array.from({ length: 9 }, (_, i) => (
        <span
          key={i}
          className={`h-2.5 w-2.5 rounded-full ${
            value != null && DIE_FACES[value]?.includes(i) ? "bg-foreground" : "bg-transparent"
          }`}
        />
      ))}
    </div>
  );
}

function PlayerCard({
  name,
  points,
  color,
  active,
  finished,
  position,
}: {
  name: string;
  points: number;
  color: "player-1" | "player-2";
  active: boolean;
  finished: boolean;
  position: number;
}) {
  const dot = color === "player-1" ? "bg-player-1" : "bg-player-2";
  return (
    <div
      className={`rounded-2xl border bg-card p-4 transition ${
        active && !finished ? "border-primary shadow-md" : ""
      }`}
    >
      <div className="flex items-center gap-2">
        <span className={`h-3 w-3 rounded-full ${dot}`} />
        <p className="truncate text-sm font-bold">{name}</p>
        {finished && <span className="ml-auto text-xs">💍</span>}
        {active && !finished && (
          <span className="ml-auto rounded-full bg-secondary px-2 py-0.5 text-[11px] font-bold text-secondary-foreground">
            Your turn
          </span>
        )}
      </div>
      <div className="mt-1 flex items-end justify-between">
        <p className="font-display text-3xl font-bold leading-none">{points}</p>
        <p className="text-xs text-muted-foreground">tile {position + 1}/{LAST + 1}</p>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">love points</p>
    </div>
  );
}

function Index() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [name1, setName1] = useState("");
  const [name2, setName2] = useState("");

  const start = useCallback(() => {
    dispatch({ type: "START", names: [name1, name2] });
  }, [name1, name2]);

  const roll = useCallback(() => {
    if (state.phase !== "idle") return;
    dispatch({ type: "ROLL", value: 1 + Math.floor(Math.random() * 6) });
  }, [state.phase]);

  // Move the token one tile at a time so the walk is visible.
  useEffect(() => {
    if (state.phase !== "moving") return;
    const t = setTimeout(() => dispatch({ type: "STEP" }), 280);
    return () => clearTimeout(t);
  }, [state.phase, state.stepsLeft]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (state.phase === "setup") {
        if (e.key === "Enter") start();
        return;
      }
      if (state.phase === "idle" && (e.key === " " || e.key === "Enter" || e.key === "r")) {
        e.preventDefault();
        roll();
        return;
      }
      if (state.phase === "event" && state.activeTile !== null) {
        const tile = TILES[state.activeTile];
        if (tile.kind === "choice") {
          if (e.key === "1") dispatch({ type: "CHOOSE", index: 0 });
          if (e.key === "2" && tile.options.length > 1) dispatch({ type: "CHOOSE", index: 1 });
        } else if (e.key === "Enter") {
          dispatch({ type: "CONFIRM" });
        }
        return;
      }
      if (state.phase === "gameover" && e.key === "Enter") {
        dispatch({ type: "RESTART" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.phase, state.activeTile, roll, start]);

  const setup = state.phase === "setup";
  const me = state.players[state.current];

  const statusText = () => {
    switch (state.phase) {
      case "setup":
        return "Enter your names to begin";
      case "idle":
        return `${me.name}, roll the dice`;
      case "moving":
        return `${me.name} is walking…`;
      case "event":
        return "A decision awaits — press 1 or 2";
      case "baby":
        return "A baby is on the way!";
      case "gameover":
        return "Happily ever after 💍";
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="mx-auto max-w-6xl px-4 pt-6 pb-2 text-center sm:text-left">
        <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
          The Game of Us
        </h1>
        <p className="mt-1 font-hand text-xl text-muted-foreground">
          like the game of life, but the only currency is love
        </p>
      </header>

      <main className="mx-auto grid max-w-6xl items-start gap-4 px-4 pb-10 lg:grid-cols-[1fr_320px]">
        <Board state={state} />

        <aside className="space-y-3">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
            <PlayerCard
              name={state.players[0].name}
              points={state.players[0].points}
              color="player-1"
              active={state.current === 0}
              finished={state.players[0].finished}
              position={state.players[0].pos}
            />
            <PlayerCard
              name={state.players[1].name}
              points={state.players[1].points}
              color="player-2"
              active={state.current === 1}
              finished={state.players[1].finished}
              position={state.players[1].pos}
            />
          </div>

          {setup ? (
            <div className="rounded-2xl border bg-card p-4">
              <h2 className="font-display text-lg font-semibold">Who's playing?</h2>
              <div className="mt-3 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 shrink-0 rounded-full bg-player-1" />
                  <input
                    value={name1}
                    onChange={(e) => setName1(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && start()}
                    placeholder="Player 1's name"
                    maxLength={16}
                    className="min-w-0 flex-1 rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 shrink-0 rounded-full bg-player-2" />
                  <input
                    value={name2}
                    onChange={(e) => setName2(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && start()}
                    placeholder="Player 2's name"
                    maxLength={16}
                    className="min-w-0 flex-1 rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                  />
                </div>
              </div>
              <button
                onClick={start}
                className="mt-3 w-full rounded-2xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground transition hover:opacity-90"
              >
                Start the game (Enter)
              </button>
              <ul className="mt-4 space-y-1.5 text-xs text-muted-foreground">
                <li>🎲 Press <span className="kbd">Space</span> to roll and walk the board.</li>
                <li>❤️ Every tile is a small decision — some win love, some lose it.</li>
                <li>👶 Land on the same tile as each other and a baby arrives: +25 love for you both.</li>
                <li>💍 When you've both reached Happily Ever After, the higher love score wins.</li>
              </ul>
            </div>
          ) : (
            <>
              <div className="rounded-2xl border bg-card p-4">
                <p className="text-sm font-bold">{statusText()}</p>
                <div className="mt-3 flex items-center gap-4">
                  <Die value={state.lastRoll} />
                  <button
                    onClick={roll}
                    disabled={state.phase !== "idle"}
                    className="flex-1 rounded-2xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Roll 🎲 <span className="kbd ml-1">Space</span>
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border bg-card p-4">
                <p className="text-sm font-bold">Our family</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {state.babies.length === 0
                    ? "No babies yet — land on the same tile to change that."
                    : state.babies.map((baby) => `👶 ${baby.name || "Baby"}`).join("  ·  ")}
                </p>
              </div>

              <div className="rounded-2xl border bg-card p-4">
                <p className="text-sm font-bold">Our story</p>
                <div className="mt-2 max-h-72 space-y-2 overflow-y-auto pr-1">
                  {state.log.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      Every choice will be written down here.
                    </p>
                  )}
                  {state.log.map((entry, i) => (
                    <div key={i} className="flex items-start gap-2 text-xs">
                      <span
                        className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${
                          state.players[0].name === entry.who ? "bg-player-1" : "bg-player-2"
                        }`}
                      />
                      <p className="flex-1">
                        <span className="font-bold">{entry.who}: </span>
                        <span className="text-muted-foreground">{entry.text}</span>
                      </p>
                      {entry.delta !== 0 && <DeltaBadge delta={entry.delta} />}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </aside>
      </main>

      {!setup && state.phase === "event" && state.activeTile !== null && (
        <EventModal
          tile={TILES[state.activeTile]}
          playerName={me.name}
          onChoose={(index) => dispatch({ type: "CHOOSE", index })}
          onConfirm={() => dispatch({ type: "CONFIRM" })}
        />
      )}
      {!setup && state.phase === "baby" && (
        <BabyModal onSubmit={(name) => dispatch({ type: "NAME_BABY", name })} />
      )}
      {state.phase === "gameover" && winnerOf(state) !== undefined && (
        <GameOverModal state={state} onRestart={() => dispatch({ type: "RESTART" })} />
      )}
    </div>
  );
}
