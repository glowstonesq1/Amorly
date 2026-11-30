import { useState } from "react";
import type { PairingCode } from "@amorly/protocol";
import { formatCountdown } from "@/lib/code";
import { useNow } from "@/lib/hooks";
import { toast } from "@/state/toast";
import { t } from "@/i18n";

/** The Pairing Code, big, grouped 4-4, with a ten minute countdown and a share sheet. */
export function PairingCard({ invite, onNew }: { invite: PairingCode | null; onNew: () => Promise<void> }) {
  const now = useNow(1000);
  const [busy, setBusy] = useState(false);
  const left = invite ? invite.expiresAt - now : 0;
  const expired = !invite || left <= 0;
  const message = invite ? t("pair.shareText", { code: invite.code }) : "";

  async function share() {
    if (!invite) return;
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ text: message });
        return;
      }
    } catch (e) {
      if ((e as DOMException).name === "AbortError") return;
    }
    await copy();
  }
  async function copy() {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(message);
      toast(t("pair.copied"));
    } catch {
      toast(t("pair.copyFailed"));
    }
  }

  return (
    <section className="card pairing" aria-labelledby="pair-title">
      <p className="eyebrow" id="pair-title">
        {t("pair.title")}
      </p>
      {expired ? (
        <div className="stack">
          <p className="muted">{t("pair.expired")}</p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await onNew();
              setBusy(false);
            }}
          >
            {t("pair.new")}
          </button>
        </div>
      ) : (
        <>
          <p className="code" aria-label={t("pair.codeLabel", { code: invite.code.split("").join(" ") })}>
            {invite.code}
          </p>
          <p className="small muted" role="timer" aria-live="off">
            {t("pair.countdown", { time: formatCountdown(left) })}
          </p>
          <div className="row-wrap center">
            <button type="button" className="btn btn-primary" onClick={() => void share()}>
              {t("pair.share")}
            </button>
            <button type="button" className="btn" onClick={() => void copy()}>
              {t("pair.copy")}
            </button>
          </div>
          <p className="small muted">{t("pair.once")}</p>
        </>
      )}
    </section>
  );
}
