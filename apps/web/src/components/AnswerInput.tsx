import { useEffect, useRef, useState } from "react";
import type { ContentBlob } from "@amorly/protocol";
import { api, NetworkError } from "@/api";
import { getState } from "@/state/store";
import { compressPhoto, encodeCanvas, photoErrorKey } from "@/lib/image";
import { t } from "@/i18n";
import { CameraGlyph, PenGlyph } from "./Icons";

export type AnswerKind = "line" | "photo" | "song" | "doodle" | "choice";
export const LINE_MAX = 140;

interface Props {
  kind: AnswerKind;
  choices?: readonly [string, string] | undefined;
  disabled?: boolean;
  /** Draft changed. `auto` is true for a this-or-that tap, which is the answer. */
  onChange: (blob: ContentBlob | null, auto?: boolean) => void;
  idPrefix: string;
}

async function upload(blob: Blob): Promise<string> {
  const creds = getState().creds;
  if (!creds) throw new Error("no creds");
  return (await api.uploadBlob(creds, blob)).blobId;
}

function PhotoInput({ onChange, disabled, idPrefix }: Pick<Props, "onChange" | "disabled" | "idPrefix">) {
  const [preview, setPreview] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "working" | "error" | "offline">("idle");
  const [errKey, setErrKey] = useState<ReturnType<typeof photoErrorKey>>("photo.errGeneric");
  const cam = useRef<HTMLInputElement>(null);
  const lib = useRef<HTMLInputElement>(null);

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  async function pick(file: File | undefined) {
    if (!file) return;
    setState("working");
    onChange(null);
    try {
      const webp = await compressPhoto(file);
      setPreview(URL.createObjectURL(webp));
      const blobId = await upload(webp);
      onChange({ kind: "photo", blobId });
      setState("idle");
    } catch (e) {
      setErrKey(photoErrorKey(e));
      setState(e instanceof NetworkError ? "offline" : "error");
    }
  }

  return (
    <div className="stack-sm">
      {preview && <img className="answer-img" src={preview} alt={t("answer.preview")} />}
      <div className="row-wrap">
        <button type="button" className="btn" disabled={disabled || state === "working"} onClick={() => cam.current?.click()}>
          <CameraGlyph width={20} height={20} /> {t("answer.takePhoto")}
        </button>
        <button type="button" className="btn btn-quiet" disabled={disabled || state === "working"} onClick={() => lib.current?.click()}>
          {t("answer.choosePhoto")}
        </button>
      </div>
      <input ref={cam} id={`${idPrefix}-cam`} className="sr-only" type="file" accept="image/*" capture="environment" tabIndex={-1} aria-label={t("answer.takePhoto")} onChange={(e) => void pick(e.target.files?.[0])} />
      <input ref={lib} id={`${idPrefix}-lib`} className="sr-only" type="file" accept="image/*" tabIndex={-1} aria-label={t("answer.choosePhoto")} onChange={(e) => void pick(e.target.files?.[0])} />
      <p className="small muted" role="status">
        {state === "working" ? t("answer.photoWorking") : state === "error" ? t(errKey) : state === "offline" ? t("answer.photoOffline") : t("answer.photoHint")}
      </p>
    </div>
  );
}

const INKS = ["var(--ink)", "var(--p0)", "var(--p1)"] as const;

function Doodle({ onChange, disabled }: Pick<Props, "onChange" | "disabled">) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [ink, setInk] = useState<string>(INKS[0]);
  const [dirty, setDirty] = useState(false);
  const [state, setState] = useState<"idle" | "working" | "done" | "error">("idle");

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.fillStyle = getComputedStyle(c).getPropertyValue("--card").trim() || "#fffaf0";
    ctx.fillRect(0, 0, c.width, c.height);
  }, []);

  const at = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvas.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  };
  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx || disabled) return;
    c.setPointerCapture(e.pointerId);
    drawing.current = true;
    const { x, y } = at(e);
    ctx.strokeStyle = getComputedStyle(c).getPropertyValue("--stroke").trim() || "#2a2018";
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y);
    ctx.stroke();
    setDirty(true);
    setState("idle");
    onChange(null);
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const { x, y } = at(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  }
  const up = () => (drawing.current = false);

  function clear() {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.fillStyle = getComputedStyle(c).getPropertyValue("--card").trim() || "#fffaf0";
    ctx.fillRect(0, 0, c.width, c.height);
    setDirty(false);
    setState("idle");
    onChange(null);
  }
  async function finish() {
    const c = canvas.current;
    if (!c) return;
    setState("working");
    try {
      const webp = await encodeCanvas(c);
      onChange({ kind: "doodle", blobId: await upload(webp) });
      setState("done");
    } catch {
      setState("error");
    }
  }

  return (
    <div className="stack-sm">
      <canvas
        ref={canvas}
        className="doodle-pad"
        style={{ ["--stroke" as string]: ink }}
        width={560}
        height={560}
        role="img"
        aria-label={t("answer.doodlePad")}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      />
      <div className="row-wrap">
        <div className="swatches" role="radiogroup" aria-label={t("answer.ink")}>
          {INKS.map((c, i) => (
            <button key={c} type="button" role="radio" aria-checked={ink === c} aria-label={t(i === 0 ? "answer.inkDark" : i === 1 ? "answer.inkRose" : "answer.inkGold")} className="swatch" style={{ background: c }} onClick={() => setInk(c)} />
          ))}
        </div>
        <button type="button" className="btn btn-quiet" onClick={clear} disabled={!dirty || disabled}>
          {t("answer.clear")}
        </button>
        <button type="button" className="btn" onClick={() => void finish()} disabled={!dirty || disabled || state === "working" || state === "done"}>
          <PenGlyph width={20} height={20} /> {state === "done" ? t("answer.doodleReady") : t("answer.doodleDone")}
        </button>
      </div>
      <p className="small muted" role="status">
        {state === "working" ? t("answer.photoWorking") : state === "error" ? t("photo.errGeneric") : ""}
      </p>
    </div>
  );
}

export function AnswerInput(props: Props) {
  const { kind, choices, disabled, onChange, idPrefix } = props;
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [picked, setPicked] = useState<0 | 1 | null>(null);

  if (kind === "line") {
    return (
      <div className="stack-sm">
        <label className="label" htmlFor={`${idPrefix}-line`}>
          {t("answer.lineLabel")}
        </label>
        <textarea
          id={`${idPrefix}-line`}
          className="input hand-input"
          rows={3}
          maxLength={LINE_MAX}
          value={text}
          disabled={disabled}
          placeholder={t("answer.linePlaceholder")}
          onChange={(e) => {
            setText(e.target.value);
            const v = e.target.value.trim();
            onChange(v ? { kind: "text", text: v } : null);
          }}
        />
        <p className="small muted right" aria-live="off">
          {text.length}/{LINE_MAX}
        </p>
      </div>
    );
  }
  if (kind === "choice" && choices) {
    return (
      <div className="stack-sm" role="group" aria-label={t("answer.pickOne")}>
        {choices.map((label, i) => (
          <button
            key={label}
            type="button"
            className="btn btn-choice"
            aria-pressed={picked === i}
            disabled={disabled}
            onClick={() => {
              setPicked(i as 0 | 1);
              onChange({ kind: "choice", index: i as 0 | 1 }, true);
            }}
          >
            {label}
          </button>
        ))}
      </div>
    );
  }
  if (kind === "photo") return <PhotoInput onChange={onChange} disabled={disabled} idPrefix={idPrefix} />;
  if (kind === "doodle") return <Doodle onChange={onChange} disabled={disabled} />;
  if (kind === "song") {
    const ok = /^https:\/\/\S+$/.test(url.trim()) && url.trim().length <= 300;
    return (
      <div className="stack-sm">
        <label className="label" htmlFor={`${idPrefix}-song`}>
          {t("answer.songLabel")}
        </label>
        <input
          id={`${idPrefix}-song`}
          className="input"
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://"
          maxLength={300}
          value={url}
          disabled={disabled}
          aria-invalid={url.length > 8 && !ok}
          onChange={(e) => {
            setUrl(e.target.value);
            const v = e.target.value.trim();
            onChange(/^https:\/\/\S+$/.test(v) && v.length <= 300 ? { kind: "song", url: v } : null);
          }}
        />
        <p className="small muted">{url.length > 8 && !ok ? t("answer.songInvalid") : t("answer.songHint")}</p>
      </div>
    );
  }
  return null;
}
