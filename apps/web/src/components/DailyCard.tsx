import { useEffect, useRef, useState } from "react";
import { m } from "motion/react";
import type { ContentBlob, Reaction, SpaceView } from "@amorly/protocol";
import { send as sendIntent } from "@/state/store";
import { promptById, render } from "@/content";
import { ctxFor, nameOf, other } from "@/lib/view";
import { t } from "@/i18n";
import { AnswerInput, type AnswerKind } from "./AnswerInput";
import { BlobView } from "./BlobView";
import { buzz } from "@/lib/motion";

const REACTIONS: { r: Reaction; emoji: string; key: "react.heart" | "react.laugh" | "react.hug" | "react.tellme" }[] = [
  { r: "heart", emoji: "\u2764\ufe0f", key: "react.heart" },
  { r: "laugh", emoji: "\ud83d\ude02", key: "react.laugh" },
  { r: "hug", emoji: "\ud83e\udd17", key: "react.hug" },
  { r: "tellme", emoji: "\ud83d\udcac", key: "react.tellme" },
];

const KIND: Record<string, AnswerKind> = { line: "line", "this-or-that": "choice", photo: "photo", song: "song", doodle: "doodle" };

export interface DailyCardProps {
  view: SpaceView;
  readOnly: boolean;
  reduced: boolean;
  onSend: (answer: ContentBlob) => Promise<boolean>;
}

export function DailyCard({ view, readOnly, reduced, onSend }: DailyCardProps) {
  const prompt = promptById(view.daily.promptId);
  const [draft, setDraft] = useState<ContentBlob | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [justRevealed, setJustRevealed] = useState(false);
  const prevTheirs = useRef(view.daily.theirs);
  const theirName = nameOf(view, other(view.me), t("who.partner"));
  const myName = nameOf(view, view.me, t("who.you"));

  useEffect(() => {
    if (!prevTheirs.current && view.daily.theirs) {
      setJustRevealed(true);
      buzz(18);
    }
    prevTheirs.current = view.daily.theirs;
  }, [view.daily.theirs]);

  if (!prompt) return null;
  const ctx = ctxFor(view, null, t("who.you"), t("who.partner"));
  const text = render(prompt, ctx);
  const kind = KIND[prompt.type] ?? "line";
  const mine = view.daily.mine;
  const theirs = view.daily.theirs;

  async function send(blob: ContentBlob) {
    setBusy(true);
    const ok = await onSend(blob);
    setBusy(false);
    if (ok) setDraft(null);
  }

  return (
    <section className="card daily" aria-labelledby="daily-title" data-state={mine ? (theirs ? "open" : "mine") : view.daily.theyAnswered ? "locked" : "empty"}>
      <p className="eyebrow" id="daily-title">
        {t("daily.title")}
      </p>
      <p className="prompt">{text}</p>

      {!mine && !readOnly && kind !== "choice" && !open && (
        <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
          {t("daily.answer")}
        </button>
      )}
      {!mine && !readOnly && (kind === "choice" || open) && (
        <div className="stack">
          <AnswerInput kind={kind} choices={prompt.choices} idPrefix="daily" disabled={busy} onChange={(b, auto) => (auto && b ? void send(b) : setDraft(b))} />
          {kind !== "choice" && (
            <button type="button" className="btn btn-primary" disabled={!draft || busy} onClick={() => draft && void send(draft)}>
              {busy ? t("daily.sending") : t("daily.send")}
            </button>
          )}
        </div>
      )}
      {!mine && readOnly && <p className="muted">{t("daily.readOnly")}</p>}

      {mine && (
        <div className="answers">
          <figure className="answer" data-who={view.me}>
            <figcaption>{myName}</figcaption>
            <BlobView blob={mine} choices={prompt.choices} who={myName} />
            {view.daily.theirReaction && <TheirReaction r={view.daily.theirReaction} name={theirName} />}
          </figure>
          <figure className="answer" data-who={other(view.me)} data-locked={!theirs || undefined}>
            <figcaption>{theirName}</figcaption>
            {theirs ? (
              <m.div
                initial={justRevealed && !reduced ? { opacity: 0, filter: "blur(14px)", scale: 0.96 } : false}
                animate={{ opacity: 1, filter: "blur(0px)", scale: 1 }}
                transition={{ duration: 0.7, ease: "easeOut" }}
                data-reveal={justRevealed || undefined}
              >
                <BlobView blob={theirs} choices={prompt.choices} who={theirName} />
                {justRevealed && (
                  <p className="small muted" role="status">
                    {t("daily.revealed", { name: theirName })}
                  </p>
                )}
              </m.div>
            ) : (
              <p className="muted">{t("daily.waitingThem", { name: theirName })}</p>
            )}
          </figure>
          {theirs && !readOnly && <Reactions mine={view.daily.myReaction} name={theirName} />}
        </div>
      )}

      {!mine && (
        <div className="locked" data-testid="daily-locked" data-answered={view.daily.theyAnswered || undefined}>
          {view.daily.theyAnswered && (
            <div className="locked-blur" aria-hidden="true">
              <span />
              <span />
            </div>
          )}
          <p className="small muted">{view.daily.theyAnswered ? t("daily.lockedAnswered", { name: theirName }) : t("daily.lockedWaiting")}</p>
        </div>
      )}
    </section>
  );
}

function TheirReaction({ r, name }: { r: Reaction; name: string }) {
  const def = REACTIONS.find((x) => x.r === r)!;
  return (
    <p className="their-reaction small" data-r={r}>
      <span aria-hidden="true">{def.emoji}</span> {r === "tellme" ? t("react.tellmeTheirs", { name }) : t("react.theirs", { name, reaction: t(def.key) })}
    </p>
  );
}

function Reactions({ mine, name }: { mine: Reaction | null; name: string }) {
  const [picked, setPicked] = useState<Reaction | null>(mine);
  useEffect(() => setPicked(mine), [mine]);
  return (
    <div className="reactions" role="group" aria-label={t("react.label", { name })}>
      {REACTIONS.map((x) => (
        <button
          key={x.r}
          type="button"
          className="react"
          aria-pressed={picked === x.r}
          onClick={() => {
            setPicked(x.r);
            buzz(8);
            void sendIntent({ type: "REACT", reaction: x.r });
          }}
        >
          <span aria-hidden="true">{x.emoji}</span>
          <span>{t(x.key)}</span>
        </button>
      ))}
    </div>
  );
}
