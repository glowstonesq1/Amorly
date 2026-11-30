import { useEffect, useRef, useState } from "react";
import { m } from "motion/react";
import type { ContentBlob, SpaceView } from "@amorly/protocol";
import { beatForStage, render, tileById } from "@/content";
import { COMPANION_NOUN } from "@/content";
import { ctxFor } from "@/lib/view";
import { t } from "@/i18n";
import { AnswerInput } from "./AnswerInput";
import { CompanionArt } from "./Icons";
import type { SendResult } from "@/state/store";

export interface TileSheetProps {
  view: SpaceView;
  open: boolean;
  reduced: boolean;
  onDismiss: () => void;
  send: (body: { type: "CHOOSE"; option: number } | { type: "CONTINUE"; answer?: ContentBlob } | { type: "NAME_COMPANION"; name: string }) => Promise<SendResult>;
}

function Failure({ code }: { code: string | null }) {
  if (!code) return null;
  const msg = code === "queued" ? t("sheet.queued") : code === "read_only" ? t("error.read_only") : t("error.generic");
  return (
    <p className="small error" role="alert">
      {msg}
    </p>
  );
}

function ChoiceBody({ view, tileId, send, busy }: { view: SpaceView; tileId: string; send: TileSheetProps["send"]; busy: boolean }) {
  const tile = tileById(tileId);
  const ctx = ctxFor(view, null, t("who.you"), t("who.partner"));
  if (!tile) return <ContinueOnly send={send} busy={busy} text={t("sheet.vanished")} />;
  return (
    <>
      <p className="tile-text">{render(tile, ctx)}</p>
      <div className="stack" role="group" aria-label={t("sheet.options")}>
        {tile.options?.map((o, i) => (
          <button key={o.label} type="button" className="btn btn-choice" disabled={busy} onClick={() => void send({ type: "CHOOSE", option: i })}>
            {render({ text: o.label }, ctx)}
          </button>
        ))}
      </div>
    </>
  );
}

function ContinueOnly({ send, busy, text }: { send: TileSheetProps["send"]; busy: boolean; text: string }) {
  return (
    <>
      <p className="tile-text">{text}</p>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void send({ type: "CONTINUE" })}>
        {t("sheet.continue")}
      </button>
    </>
  );
}

function MomentBody({ view, tileId, send, busy }: { view: SpaceView; tileId: string; send: TileSheetProps["send"]; busy: boolean }) {
  const tile = tileById(tileId);
  const ctx = ctxFor(view, null, t("who.you"), t("who.partner"));
  const [mode, setMode] = useState<"line" | "photo">("line");
  const [answer, setAnswer] = useState<ContentBlob | null>(null);
  return (
    <>
      <p className="tile-text">{tile ? render(tile, ctx) : t("sheet.vanished")}</p>
      <div className="seg" role="radiogroup" aria-label={t("sheet.answerHow")}>
        {(["line", "photo"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={mode === k}
            onClick={() => {
              setMode(k);
              setAnswer(null);
            }}
          >
            {k === "line" ? t("sheet.writeIt") : t("sheet.photoIt")}
          </button>
        ))}
      </div>
      <AnswerInput key={mode} kind={mode} idPrefix="moment" disabled={busy} onChange={(b) => setAnswer(b)} />
      <button type="button" className="btn btn-primary" disabled={busy || !answer} onClick={() => answer && void send({ type: "CONTINUE", answer })}>
        {t("sheet.continue")}
      </button>
      {!answer && <p className="small muted">{t("sheet.needAnswer")}</p>}
    </>
  );
}

function NameBody({ view, send, busy, reduced }: { view: SpaceView; send: TileSheetProps["send"]; busy: boolean; reduced: boolean }) {
  const [name, setName] = useState("");
  const noun = COMPANION_NOUN[view.companionKind];
  return (
    <>
      <m.div className="companion-art" initial={reduced ? false : { scale: 0.3, rotate: -12, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 180, damping: 12 }}>
        <CompanionArt kind={view.companionKind} size={96} />
      </m.div>
      <p className="tile-text">{t("companion.arrivedText", { noun })}</p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) void send({ type: "NAME_COMPANION", name: name.trim() });
        }}
      >
        <label className="label" htmlFor="companion-name">
          {t("companion.nameLabel", { noun })}
        </label>
        <input id="companion-name" className="input hand-input" maxLength={24} value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
          {t("companion.nameSubmit")}
        </button>
      </form>
    </>
  );
}

function BeatBody({ view, stage, send, busy, reduced }: { view: SpaceView; stage: number; send: TileSheetProps["send"]; busy: boolean; reduced: boolean }) {
  const beat = beatForStage(stage);
  const ctx = ctxFor(view, null, t("who.you"), t("who.partner"));
  return (
    <>
      <m.div className="companion-art" initial={reduced ? false : { y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
        <CompanionArt kind={view.companionKind} size={80} />
      </m.div>
      <ContinueOnly send={send} busy={busy} text={beat ? render(beat, ctx) : t("companion.beatFallback", { name: ctx.companionName ?? "" })} />
    </>
  );
}

export function TileSheet({ view, open, reduced, onDismiss, send: rawSend }: TileSheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const pending = view.road.partners[view.me].pending;
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const key = pending ? (pending.type === "tile" ? `tile:${pending.tileId}` : `companion:${pending.stage}`) : "none";
  const visible = open && pending !== null;

  useEffect(() => {
    setFailure(null);
  }, [key]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (visible && !d.open) d.showModal();
    if (!visible && d.open) d.close();
  }, [visible]);

  const send: TileSheetProps["send"] = async (body) => {
    setBusy(true);
    setFailure(null);
    const r = await rawSend(body);
    setBusy(false);
    if (!r.ok) setFailure(r.error);
    return r;
  };

  const eyebrow = !pending
    ? ""
    : pending.type === "companion"
      ? t("tile.companion")
      : pending.kind === "choice"
        ? t("tile.choice")
        : pending.kind === "moment"
          ? t("tile.moment")
          : pending.kind === "milestone"
            ? t("tile.milestone")
            : t("tile.companion");

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby="sheet-title"
      onCancel={(e) => {
        e.preventDefault();
        onDismiss();
      }}
    >
      {pending && (
        <div className="sheet-body" key={key}>
          <p className="eyebrow" id="sheet-title">
            {eyebrow}
          </p>
          {pending.type === "tile" && pending.kind === "choice" && <ChoiceBody view={view} tileId={pending.tileId} send={send} busy={busy} />}
          {pending.type === "tile" && pending.kind === "moment" && <MomentBody view={view} tileId={pending.tileId} send={send} busy={busy} />}
          {pending.type === "tile" && (pending.kind === "milestone" || pending.kind === "companion") && (
            <ContinueOnly send={send} busy={busy} text={tileById(pending.tileId) ? render(tileById(pending.tileId)!, ctxFor(view, null, t("who.you"), t("who.partner"))) : t("sheet.vanished")} />
          )}
          {pending.type === "companion" && pending.stage === 0 && <NameBody view={view} send={send} busy={busy} reduced={reduced} />}
          {pending.type === "companion" && pending.stage > 0 && <BeatBody view={view} stage={pending.stage} send={send} busy={busy} reduced={reduced} />}
          <Failure code={failure} />
          <button type="button" className="btn btn-quiet sheet-later" onClick={onDismiss}>
            {t("sheet.later")}
          </button>
        </div>
      )}
    </dialog>
  );
}
