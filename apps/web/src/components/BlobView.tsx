import { useEffect, useState } from "react";
import type { ContentBlob } from "@amorly/protocol";
import { api } from "@/api";
import { getState } from "@/state/store";
import { t } from "@/i18n";

/** Fetches a photo with the Authorization header and shows it from an object URL. */
export function useBlobUrl(blobId: string | null): { url: string | null; failed: boolean } {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setUrl(null);
    setFailed(false);
    const creds = getState().creds;
    if (!blobId || !creds) return;
    let live = true;
    api
      .blobUrl(creds, blobId)
      .then((u) => live && setUrl(u))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [blobId]);
  return { url, failed };
}

export function BlobImage({ blobId, alt, className }: { blobId: string; alt: string; className?: string }) {
  const { url, failed } = useBlobUrl(blobId);
  if (failed) return <p className="muted small">{t("blob.unavailable")}</p>;
  if (!url) return <div className={`blob-skeleton ${className ?? ""}`} aria-label={t("blob.loading")} role="img" />;
  return <img src={url} alt={alt} className={className} loading="lazy" decoding="async" />;
}

export function safeSongHost(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? u.hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

/** One Partner's answer, whatever its type. */
export function BlobView({ blob, choices, who }: { blob: ContentBlob; choices?: readonly [string, string] | undefined; who: string }) {
  switch (blob.kind) {
    case "text":
      return <p className="hand answer-text">{blob.text}</p>;
    case "choice":
      return <p className="hand answer-text">{choices?.[blob.index] ?? t("answer.choice", { n: blob.index + 1 })}</p>;
    case "song": {
      const host = safeSongHost(blob.url);
      return host ? (
        <a className="song-link" href={blob.url} target="_blank" rel="noopener noreferrer">
          <span className="hand">{t("answer.song", { host })}</span>
        </a>
      ) : (
        <p className="muted small">{t("answer.songBad")}</p>
      );
    }
    case "photo":
      return <BlobImage blobId={blob.blobId} alt={t("answer.photoAlt", { name: who })} className="answer-img" />;
    case "doodle":
      return <BlobImage blobId={blob.blobId} alt={t("answer.doodleAlt", { name: who })} className="answer-img doodle" />;
  }
}
