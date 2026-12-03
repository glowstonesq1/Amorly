import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { POSTCARD_TEXT_MAX, type Postcard, type PostcardKind, type PostItem, type Reaction, type SpaceView } from "@amorly/protocol";
import { api } from "@/api";
import { t, type Key } from "@/i18n";
import { getState, send } from "@/state/store";
import { toast } from "@/state/toast";
import { compressPhoto, photoErrorKey } from "@/lib/image";
import { useNow } from "@/lib/hooks";
import { buzz } from "@/lib/motion";
import { nameOf, other } from "@/lib/view";
import { useBlobUrl } from "./BlobView";
import { CameraGlyph } from "./Icons";

const KINDS: { kind: PostcardKind; label: Key; hint: Key }[] = [
  { kind: "question", label: "post.ask", hint: "post.askHint" },
  { kind: "note", label: "post.tell", hint: "post.tellHint" },
  { kind: "photo", label: "post.show", hint: "post.showHint" },
];
const REACTIONS: { r: Reaction; emoji: string; key: Key }[] = [
  { r: "heart", emoji: "❤️", key: "react.heart" },
  { r: "laugh", emoji: "😂", key: "react.laugh" },
  { r: "hug", emoji: "🤗", key: "react.hug" },
  { r: "tellme", emoji: "💬", key: "react.tellme" },
];

async function uploadPhoto(file: File): Promise<string> {
  const creds = getState().creds;
  if (!creds) throw new Error("no creds");
  const webp = await compressPhoto(file);
  return (await api.uploadBlob(creds, webp)).blobId;
}

/** Postcards on Today: a composer and the newest few. */
export function PostcardsSection({ view, readOnly, limit }: { view: SpaceView; readOnly: boolean; limit?: number }) {
  const cards = limit ? view.postcards.slice(0, limit) : view.postcards;
  const theirName = nameOf(view, other(view.me), t("who.partner"));
  return (
    <section className="postcards" aria-labelledby="post-title">
      <div className="post-head">
        <h2 className="eyebrow" id="post-title">
          {t("post.title")}
        </h2>
        {limit && view.postcards.length > limit && (
          <Link to="/postcards" className="small link-inline">
            {t("post.all", { n: view.postcards.length })}
          </Link>
        )}
      </div>
      {!readOnly && <Composer theirName={theirName} />}
      {cards.length === 0 && <p className="small muted post-empty">{t("post.empty", { name: theirName })}</p>}
      <ol className="post-list">
        {cards.map((c) => (
          <li key={c.id}>
            <PostcardView card={c} view={view} readOnly={readOnly} />
          </li>
        ))}
      </ol>
    </section>
  );
}

function Composer({ theirName }: { theirName: string }) {
  const [kind, setKind] = useState<PostcardKind | null>(null);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!file) return setPreview(null);
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  function reset() {
    setKind(null);
    setText("");
    setFile(null);
  }

  async function submit() {
    if (!kind) return;
    setBusy(true);
    try {
      const blobId = kind === "photo" && file ? await uploadPhoto(file) : undefined;
      const r = await send({ type: "POST", kind, ...(text.trim() ? { text: text.trim() } : {}), ...(blobId ? { blobId } : {}) });
      if (r.ok || r.error === "queued") {
        toast(t("post.sent", { name: theirName }));
        buzz(12);
        reset();
      } else toast(t("error.generic"));
    } catch (e) {
      toast(t(photoErrorKey(e)));
    }
    setBusy(false);
  }

  const ready = kind === "photo" ? !!file : text.trim().length > 0;
  return (
    <div className="composer card" data-open={kind ? "" : undefined}>
      <div className="composer-kinds" role="radiogroup" aria-label={t("post.kind")}>
        {KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            role="radio"
            aria-checked={kind === k.kind}
            className="kind-btn"
            data-kind={k.kind}
            onClick={() => {
              setKind(kind === k.kind ? null : k.kind);
              if (k.kind === "photo" && !file) setTimeout(() => fileRef.current?.click(), 0);
            }}
          >
            <span className="kind-icon" aria-hidden="true">
              {k.kind === "question" ? "?" : k.kind === "note" ? "✎" : <CameraGlyph width={18} height={18} />}
            </span>
            {t(k.label)}
          </button>
        ))}
      </div>
      {kind && (
        <form
          className="stack-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready && !busy) void submit();
          }}
        >
          <p className="small muted">{t(KINDS.find((k) => k.kind === kind)!.hint, { name: theirName })}</p>
          {kind === "photo" && (
            <>
              <input ref={fileRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              {preview ? (
                <button type="button" className="photo-preview" onClick={() => fileRef.current?.click()} aria-label={t("post.change")}>
                  <img src={preview} alt="" />
                </button>
              ) : (
                <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
                  <CameraGlyph width={20} height={20} /> {t("post.pick")}
                </button>
              )}
            </>
          )}
          <label className="sr-only" htmlFor="post-text">
            {t(kind === "photo" ? "post.caption" : "post.text")}
          </label>
          <textarea
            id="post-text"
            className="input hand-input"
            rows={kind === "photo" ? 1 : 2}
            maxLength={POSTCARD_TEXT_MAX}
            placeholder={t(kind === "question" ? "post.askPlaceholder" : kind === "note" ? "post.tellPlaceholder" : "post.captionPlaceholder")}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="row composer-foot">
            <span className="small muted" aria-live="polite">
              {kind === "photo" ? t("post.fadeNote") : `${text.length}/${POSTCARD_TEXT_MAX}`}
            </span>
            <button type="button" className="btn btn-quiet" onClick={reset}>
              {t("common.cancel")}
            </button>
            <button type="submit" className="btn btn-primary" disabled={!ready || busy}>
              {busy ? t("daily.sending") : t("post.send")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function PostcardView({ card, view, readOnly }: { card: Postcard; view: SpaceView; readOnly: boolean }) {
  const me = view.me;
  const mine = card.from === me;
  const who = nameOf(view, card.from, t("who.partner"));
  const theirName = nameOf(view, other(me), t("who.partner"));
  const label: Key = card.kind === "question" ? "post.questionFrom" : card.kind === "photo" ? "post.photoFrom" : "post.noteFrom";
  const [replying, setReplying] = useState(false);
  const theirReaction = card.reactions[other(me)];

  return (
    <article className="postcard" data-who={card.from} data-kind={card.kind} aria-label={t(label, { name: mine ? t("who.you") : who })}>
      <header className="postcard-head">
        <span className="stamp" aria-hidden="true">
          {card.kind === "question" ? "?" : card.kind === "photo" ? "▣" : "✎"}
        </span>
        <span className="small">
          <b>{t(label, { name: mine ? t("who.you") : who })}</b> · <When at={card.at} />
        </span>
      </header>
      <Item item={card} view={view} lead />
      {mine && theirReaction && (
        <p className="their-reaction small">
          {REACTIONS.find((x) => x.r === theirReaction)?.emoji} {theirReaction === "tellme" ? t("react.tellmeTheirs", { name: theirName }) : t("react.theirs", { name: theirName, reaction: t(REACTIONS.find((x) => x.r === theirReaction)!.key) })}
        </p>
      )}
      {card.replies.length > 0 && (
        <ol className="replies">
          {card.replies.map((r) => (
            <li key={r.id} className="reply" data-who={r.from}>
              <span className="reply-who small">{r.from === me ? t("who.you") : nameOf(view, r.from, t("who.partner"))}</span>
              <Item item={r} view={view} />
            </li>
          ))}
        </ol>
      )}
      {!readOnly && (
        <div className="postcard-actions">
          {!mine && <Reactions card={card} />}
          {replying ? (
            <ReplyBox card={card} onDone={() => setReplying(false)} />
          ) : (
            <button type="button" className="chip" onClick={() => setReplying(true)}>
              {card.kind === "question" && !mine && !card.replies.some((r) => r.from === me) ? t("post.answer") : t("post.reply")}
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function When({ at }: { at: number }) {
  const now = useNow(60_000);
  const mins = Math.max(0, Math.round((now - at) / 60_000));
  const text =
    mins < 1 ? t("post.justNow") : mins < 60 ? t("post.minsAgo", { n: mins }) : mins < 60 * 24 ? t("post.hoursAgo", { n: Math.round(mins / 60) }) : new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" }).format(new Date(at));
  return <time dateTime={new Date(at).toISOString()}>{text}</time>;
}

function Item({ item, view, lead }: { item: PostItem; view: SpaceView; lead?: boolean }) {
  return (
    <div className="post-item">
      {item.photo && <PhotoSlot item={item} view={view} />}
      {item.text && <p className={lead ? "post-text hand" : "reply-text"}>{item.text}</p>}
    </div>
  );
}

function PhotoSlot({ item, view }: { item: PostItem; view: SpaceView }) {
  const p = item.photo!;
  const theirName = nameOf(view, other(view.me), t("who.partner"));
  const [opening, setOpening] = useState(false);
  const now = useNow(1000);

  if (p.state === "sent") {
    return (
      <div className="photo-slot" data-state="sent">
        <CameraGlyph width={22} height={22} />
        <span className="small">{t("post.photoSent", { name: theirName })}</span>
      </div>
    );
  }
  if (p.state === "gone" || (p.state === "open" && p.fadesAt <= now)) {
    return (
      <div className="photo-slot" data-state="gone">
        <span className="small muted">{t("post.photoGone")}</span>
      </div>
    );
  }
  if (p.state === "sealed") {
    return (
      <button
        type="button"
        className="photo-slot"
        data-state="sealed"
        disabled={opening}
        onClick={async () => {
          setOpening(true);
          buzz(10);
          const r = await send({ type: "OPEN_PHOTO", item: item.id });
          if (!r.ok) {
            setOpening(false);
            toast(r.error === "queued" ? t("post.needsConnection") : t("error.generic"));
          }
        }}
      >
        <span className="seal" aria-hidden="true" />
        <span className="photo-cta">{opening ? t("post.opening") : t("post.tapToOpen")}</span>
        <span className="small">{t("post.fadeNote")}</span>
      </button>
    );
  }
  return <OpenPhoto blobId={p.blobId} fadesAt={p.fadesAt} now={now} />;
}

function OpenPhoto({ blobId, fadesAt, now }: { blobId: string; fadesAt: number; now: number }) {
  const { url, failed } = useBlobUrl(blobId);
  const left = Math.max(0, fadesAt - now);
  const m = Math.floor(left / 60_000);
  const s = Math.floor((left % 60_000) / 1000);
  const total = 5 * 60_000;
  if (failed) return <div className="photo-slot" data-state="gone"><span className="small muted">{t("post.photoGone")}</span></div>;
  return (
    <figure className="photo-open" style={{ "--left": `${(left / total) * 100}%` } as React.CSSProperties}>
      {url ? <img src={url} alt={t("post.photoAlt")} /> : <div className="blob-skeleton" />}
      <figcaption className="photo-bar">
        <span className="fade-meter" aria-hidden="true" />
        <span className="small" role="timer" aria-live="off">
          {t("post.fadesIn", { time: `${m}:${String(s).padStart(2, "0")}` })}
        </span>
        {url && (
          <a className="chip" href={url} download={`amorly-${new Date().toISOString().slice(0, 10)}.webp`}>
            {t("post.save")}
          </a>
        )}
      </figcaption>
    </figure>
  );
}

function Reactions({ card }: { card: Postcard }) {
  const mine = card.reactions[getState().view?.me ?? 0] ?? null;
  const [picked, setPicked] = useState<Reaction | null>(mine);
  useEffect(() => setPicked(mine), [mine]);
  return (
    <div className="reactions compact" role="group" aria-label={t("post.reactLabel")}>
      {REACTIONS.map((x) => (
        <button
          key={x.r}
          type="button"
          className="react"
          aria-pressed={picked === x.r}
          aria-label={t(x.key)}
          title={t(x.key)}
          onClick={() => {
            setPicked(x.r);
            buzz(8);
            void send({ type: "REACT_POST", postcard: card.id, reaction: x.r });
          }}
        >
          <span aria-hidden="true">{x.emoji}</span>
        </button>
      ))}
    </div>
  );
}

function ReplyBox({ card, onDone }: { card: Postcard; onDone: () => void }) {
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const ready = text.trim().length > 0 || !!file;
  return (
    <form
      className="reply-box"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready || busy) return;
        setBusy(true);
        try {
          const blobId = file ? await uploadPhoto(file) : undefined;
          const r = await send({ type: "REPLY", postcard: card.id, ...(text.trim() ? { text: text.trim() } : {}), ...(blobId ? { blobId } : {}) });
          if (r.ok || r.error === "queued") {
            buzz(10);
            onDone();
          } else toast(t("error.generic"));
        } catch (e) {
          toast(t(photoErrorKey(e)));
        }
        setBusy(false);
      }}
    >
      <label className="sr-only" htmlFor={`reply-${card.id}`}>
        {t("post.reply")}
      </label>
      <input id={`reply-${card.id}`} className="input" maxLength={POSTCARD_TEXT_MAX} value={text} onChange={(e) => setText(e.target.value)} placeholder={file ? t("post.captionPlaceholder") : t("post.replyPlaceholder")} autoFocus />
      <input ref={fileRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      <button type="button" className="icon-btn" data-on={file ? "" : undefined} onClick={() => fileRef.current?.click()} aria-label={file ? t("post.photoAttached") : t("post.addPhoto")}>
        <CameraGlyph width={20} height={20} />
      </button>
      <button type="submit" className="btn btn-primary" disabled={!ready || busy}>
        {t("post.send")}
      </button>
    </form>
  );
}
