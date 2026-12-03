import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { envelopeRange, GAME_TYPES } from "@amorly/engine";
import type { GameStart, GameType, SpaceView } from "@amorly/protocol";
import { clueIdeas, render, swapPrompts } from "@/content";
import { t } from "@/i18n";
import { send, getState, useApp } from "@/state/store";
import { toast } from "@/state/toast";
import { ctxFor, isReadOnly, other } from "@/lib/view";
import { GAME_BLURB, GAME_GLYPH, GAME_TITLE, reportSend, theirName } from "./shared";

/** Question Swap first: it is the default way into the Arcade. */
const ORDER: readonly GameType[] = ["question_swap", ...GAME_TYPES.filter((g) => g !== "question_swap")];

function useStart() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const start = async (game: GameStart) => {
    setBusy(true);
    const before = new Set(getState().view?.games.active.map((g) => g.id));
    const r = await send({ type: "GAME_START", game });
    setBusy(false);
    // The picker uses this device's clock; the server's may already be past midnight for them.
    if (!r.ok && r.error === "bad_request" && game.type === "envelope") return void toast(t("games.envelope.badDate"));
    if (!reportSend(r, getState().view)) return;
    const made = getState().view?.games.active.find((g) => !before.has(g.id) && g.startedBy === "me");
    void navigate(made ? { to: "/games/$gameId", params: { gameId: made.id } } : { to: "/games" });
  };
  return { busy, start };
}

const shuffleFrom = <T,>(list: readonly T[], seed: number) => (list.length ? list[seed % list.length] : undefined);

function SwapStart({ view, busy, start }: { view: SpaceView; busy: boolean; start: (g: GameStart) => Promise<void> }) {
  const [i, setI] = useState(() => Math.floor(Math.random() * Math.max(1, swapPrompts.length)));
  const [answer, setAnswer] = useState("");
  const prompt = shuffleFrom(swapPrompts, i);
  if (!prompt) return <p className="muted">{t("games.noContent")}</p>;
  return (
    <form
      className="stack-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (answer.trim()) void start({ type: "question_swap", promptId: prompt.id, answer: answer.trim() });
      }}
    >
      <p className="prompt">{render(prompt, ctxFor(view, null, t("who.you"), t("who.partner")))}</p>
      <button type="button" className="btn btn-quiet start-shuffle" onClick={() => setI((n) => n + 1)}>
        {t("games.swap.another")}
      </button>
      <label className="label" htmlFor="swap-first">
        {t("games.swap.yoursFirst", { name: theirName(view) })}
      </label>
      <textarea id="swap-first" className="input hand-input" rows={2} maxLength={280} value={answer} onChange={(e) => setAnswer(e.target.value)} />
      <button type="submit" className="btn btn-primary" disabled={!answer.trim() || busy}>
        {t("games.swap.send")}
      </button>
    </form>
  );
}

function ClueStart({ busy, start }: { busy: boolean; start: (g: GameStart) => Promise<void> }) {
  const [clues, setClues] = useState(["", "", ""]);
  const [idea, setIdea] = useState<number | null>(null);
  const ready = clues.every((c) => c.trim());
  const suggestion = idea === null ? undefined : shuffleFrom(clueIdeas, idea);
  return (
    <form
      className="stack-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void start({ type: "three_clue", clues: [clues[0]!.trim(), clues[1]!.trim(), clues[2]!.trim()] });
      }}
    >
      <p className="small">{t("games.clue.how")}</p>
      <button type="button" className="btn btn-quiet start-shuffle" onClick={() => setIdea((n) => (n === null ? Math.floor(Math.random() * Math.max(1, clueIdeas.length)) : n + 1))}>
        {suggestion ? t("games.clue.idea", { idea: suggestion.text }) : t("games.clue.needIdea")}
      </button>
      {clues.map((c, i) => (
        <div key={i} className="field">
          <label className="label" htmlFor={`clue-${i}`}>
            {t("games.clue.n", { n: i + 1 })}
          </label>
          <input id={`clue-${i}`} className="input" maxLength={80} value={c} onChange={(e) => setClues((cs) => cs.map((x, j) => (j === i ? e.target.value : x)))} />
        </div>
      ))}
      <button type="submit" className="btn btn-primary" disabled={!ready || busy}>
        {t("games.clue.send")}
      </button>
    </form>
  );
}

function StoryStart({ busy, start }: { busy: boolean; start: (g: GameStart) => Promise<void> }) {
  const [s, setS] = useState("");
  return (
    <form
      className="stack-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (s.trim()) void start({ type: "story", sentence: s.trim() });
      }}
    >
      <label className="label" htmlFor="story-first">
        {t("games.story.first")}
      </label>
      <textarea id="story-first" className="input hand-input" rows={2} maxLength={200} placeholder={t("games.story.placeholder")} value={s} onChange={(e) => setS(e.target.value)} />
      <button type="submit" className="btn btn-primary" disabled={!s.trim() || busy}>
        {t("games.story.begin")}
      </button>
    </form>
  );
}

function EnvelopeStart({ view, busy, start }: { view: SpaceView; busy: boolean; start: (g: GameStart) => Promise<void> }) {
  const tz = view.partners[other(view.me)].tz ?? "UTC";
  const range = useMemo(() => envelopeRange(Date.now(), tz), [tz]);
  const [date, setDate] = useState(range.min);
  const [text, setText] = useState("");
  const name = theirName(view);
  const ok = text.trim() && date >= range.min && date <= range.max;
  return (
    <form
      className="stack-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) void start({ type: "envelope", prediction: text.trim(), targetDate: date });
      }}
    >
      <label className="label" htmlFor="env-text">
        {t("games.envelope.predict", { name })}
      </label>
      <textarea id="env-text" className="input hand-input" rows={3} maxLength={280} placeholder={t("games.envelope.placeholder")} value={text} onChange={(e) => setText(e.target.value)} />
      <label className="label" htmlFor="env-date">
        {t("games.envelope.date")}
      </label>
      <input id="env-date" type="date" className="input" min={range.min} max={range.max} value={date} onChange={(e) => setDate(e.target.value)} />
      <p className="small muted">{t("games.envelope.opensAt", { name })}</p>
      <button type="submit" className="btn btn-primary" disabled={!ok || busy}>
        {t("games.envelope.seal")}
      </button>
    </form>
  );
}

/** "+ Start a game": pick a game, then write the first move. */
export function StartGame({ initial }: { initial: GameType | undefined }) {
  const view = useApp((s) => s.view);
  const [type, setType] = useState<GameType | undefined>(initial);
  const { busy, start } = useStart();
  if (!view) return null;
  const blocked = isReadOnly(view) || view.status !== "active";
  const atCap = view.games.active.length >= 12;
  return (
    <main className="page narrow stack">
      <Link to="/games" className="btn btn-quiet board-back">
        {t("games.back")}
      </Link>
      <h1 className="small-display">{t("games.start")}</h1>
      {blocked || atCap ? (
        <p className="muted">{t(atCap ? "games.full" : "error.read_only")}</p>
      ) : (
        <>
          <div className="arcade-grid start-grid" role="radiogroup" aria-label={t("games.pick")}>
            {ORDER.map((g) => (
              <button key={g} type="button" role="radio" aria-checked={type === g} className="game-card game-tile start-pick" data-on={type === g || undefined} onClick={() => setType(g)}>
                <span className="game-head">
                  <span className="game-glyph" aria-hidden="true">
                    {GAME_GLYPH[g]}
                  </span>
                  <span className="game-title">{t(GAME_TITLE[g])}</span>
                  <span className="game-summary">{t(GAME_BLURB[g])}</span>
                </span>
              </button>
            ))}
          </div>
          {type && (
            <section className="card game-sheet" aria-label={t(GAME_TITLE[type])}>
              {type === "question_swap" && <SwapStart view={view} busy={busy} start={start} />}
              {type === "three_clue" && <ClueStart busy={busy} start={start} />}
              {type === "story" && <StoryStart busy={busy} start={start} />}
              {type === "envelope" && <EnvelopeStart view={view} busy={busy} start={start} />}
            </section>
          )}
        </>
      )}
    </main>
  );
}
