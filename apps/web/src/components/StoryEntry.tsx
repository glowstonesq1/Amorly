import { useState } from "react";
import type { SpaceView } from "@amorly/protocol";
import type { ContentBlob } from "@amorly/protocol";
import { t } from "@/i18n";
import { nameOf, other } from "@/lib/view";
import type { StoryLine } from "@/lib/story";
import { BlobView } from "./BlobView";
import { AnswerInput } from "./AnswerInput";
import { send } from "@/state/store";
import { toast } from "@/state/toast";

const TYPE_LABEL = {
  choice: "tile.choice",
  moment: "tile.moment",
  milestone: "tile.milestone",
  companion: "tile.companion",
  rest: "story.restLabel",
  finish: "story.finishLabel",
  ending: "story.endingLabel",
} as const;

function AddYours({ seq }: { seq: number }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"line" | "photo">("line");
  const [answer, setAnswer] = useState<ContentBlob | null>(null);
  const [busy, setBusy] = useState(false);
  if (!open)
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        {t("story.addYours")}
      </button>
    );
  return (
    <div className="stack-sm add-yours">
      <div className="seg" role="radiogroup" aria-label={t("sheet.answerHow")}>
        {(["line", "photo"] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => (setMode(k), setAnswer(null))}>
            {k === "line" ? t("sheet.writeIt") : t("sheet.photoIt")}
          </button>
        ))}
      </div>
      <AnswerInput key={mode} kind={mode} idPrefix={`story-${seq}`} disabled={busy} onChange={(b) => setAnswer(b)} />
      <button
        type="button"
        className="btn btn-primary"
        disabled={!answer || busy}
        onClick={async () => {
          if (!answer) return;
          setBusy(true);
          const r = await send({ type: "MOMENT_ANSWER", seq, answer });
          setBusy(false);
          toast(r.ok ? t("story.added") : r.error === "queued" ? t("sheet.queued") : t("error.generic"));
        }}
      >
        {t("story.addSend")}
      </button>
    </div>
  );
}

export function StoryEntryView({ line, view, interactive }: { line: StoryLine; view: SpaceView; interactive: boolean }) {
  const me = view.me;
  const lander = line.who;
  const answers = line.answers ?? {};
  const names = [nameOf(view, 0, t("who.partner")), nameOf(view, 1, t("who.partner"))] as const;
  const iAnswered = Boolean(answers[me]);
  const theyAnswered = Boolean(answers[other(me)]);
  return (
    <li className="entry" data-type={line.type} data-who={lander ?? undefined}>
      <p className="eyebrow">{t(TYPE_LABEL[line.type])}</p>
      {line.title && <h3 className="entry-title">{line.title}</h3>}
      <p className="entry-text">{line.text}</p>
      {line.picked && <p className="hand picked">{line.picked}</p>}
      {line.type === "moment" && (
        <div className="answers">
          {([0, 1] as const).map((p) => {
            const a = answers[p];
            return (
              <figure key={p} className="answer" data-who={p}>
                <figcaption>{names[p]}</figcaption>
                {a ? <BlobView blob={a} who={names[p]} /> : <p className="muted small">{p === me ? t("story.youNot") : t("story.theyNot", { name: names[p] })}</p>}
              </figure>
            );
          })}
        </div>
      )}
      {line.type === "moment" && interactive && !iAnswered && theyAnswered && <AddYours seq={line.seq} />}
    </li>
  );
}
