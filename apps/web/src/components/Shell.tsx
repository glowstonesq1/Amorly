import { useState } from "react";
import { Link } from "@tanstack/react-router";
import type { SpaceView } from "@amorly/protocol";
import { t } from "@/i18n";
import { acknowledgeClosed, send, useApp } from "@/state/store";
import { storage } from "@/state/storage";
import { useToasts, toast } from "@/state/toast";
import { hoursUntil } from "@/lib/time";
import { nameOf, other } from "@/lib/view";
import { localDate } from "@/lib/time";
import { useNow } from "@/lib/hooks";
import { BookGlyph, CalendarGlyph, GearGlyph, RoadGlyph } from "./Icons";

export function Nav() {
  return (
    <nav className="nav" aria-label={t("nav.label")}>
      <Link to="/" className="nav-link" activeOptions={{ exact: true }}>
        <RoadGlyph width={22} height={22} />
        <span>{t("nav.road")}</span>
      </Link>
      <Link to="/week" className="nav-link">
        <CalendarGlyph width={22} height={22} />
        <span>{t("nav.week")}</span>
      </Link>
      <Link to="/story" className="nav-link">
        <BookGlyph width={22} height={22} />
        <span>{t("nav.story")}</span>
      </Link>
      <Link to="/settings" className="nav-link">
        <GearGlyph width={22} height={22} />
        <span>{t("nav.settings")}</span>
      </Link>
    </nav>
  );
}

export function Toasts() {
  const items = useToasts();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((x) => (
        <p key={x.id} className="toast">
          {x.text}
        </p>
      ))}
    </div>
  );
}

export function OfflineNote() {
  const online = useApp((s) => s.online);
  const queued = useApp((s) => s.queued);
  if (online && queued === 0) return null;
  return (
    <p className="offline" role="status">
      {online ? t("offline.sending", { n: queued }) : queued > 0 ? t("offline.queued", { n: queued }) : t("offline.plain")}
    </p>
  );
}

/** 48h and 24h before Expiry, and throughout the Grace Period. Never a countdown to panic about. */
export function ExpiryBanner({ view }: { view: SpaceView }) {
  const now = useNow(60_000);
  const [busy, setBusy] = useState(false);
  const mine = view.keepGoing.includes(view.me);
  const theirName = nameOf(view, other(view.me), t("who.partner"));
  let text: string | null = null;
  const grace = view.status === "grace";

  if (grace && view.graceEndsAt) {
    text = t("expiry.grace", { date: localDate(view.graceEndsAt) });
  } else if (view.expiresAt !== null) {
    const h = hoursUntil(view.expiresAt, now);
    if (h <= 24 && h > 0) text = t("expiry.day");
    else if (h <= 48 && h > 24) text = t("expiry.twoDays");
  }
  if (!text) return null;

  return (
    <section className="banner" aria-label={t("expiry.label")}>
      <p>{text}</p>
      {mine ? (
        <p className="small muted">{t("expiry.waiting", { name: theirName })}</p>
      ) : (
        <div className="row-wrap">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const r = await send({ type: "KEEP_GOING" });
              setBusy(false);
              toast(r.ok ? t("expiry.asked", { name: theirName }) : t("error.generic"));
            }}
          >
            {t("expiry.keepGoing")}
          </button>
          <Link to="/keepsake" className="btn">
            {t("expiry.keepsake")}
          </Link>
        </div>
      )}
    </section>
  );
}

/** Shown to the Partner whose place an open re-invite would take over, so a takeover is never silent. */
export function RebindBanner({ view }: { view: SpaceView }) {
  const [busy, setBusy] = useState(false);
  if (!view.pendingRebind) return null;
  return (
    <section className="banner" aria-label={t("rebind.label")}>
      <p>{t("rebind.body", { name: nameOf(view, other(view.me), t("who.partner")) })}</p>
      <div className="row-wrap">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const r = await send({ type: "CANCEL_REINVITE" });
            setBusy(false);
            toast(r.ok ? t("rebind.cancelled") : t("error.generic"));
          }}
        >
          {t("rebind.cancel")}
        </button>
      </div>
    </section>
  );
}

export function ClosedScreen() {
  return (
    <main className="onboarding center-screen">
      <div className="stack-lg">
        <h1 className="display">{t("closed.title")}</h1>
        <p className="lede">{t("closed.body")}</p>
        <button type="button" className="btn btn-primary" onClick={() => void acknowledgeClosed()}>
          {t("closed.again")}
        </button>
      </div>
    </main>
  );
}

export function LockScreen({ onUnlock }: { onUnlock: (pin: string) => Promise<boolean> }) {
  const [pin, setPin] = useState("");
  const [bad, setBad] = useState(false);
  const [reset, setReset] = useState(false);
  return (
    <main className="onboarding center-screen">
      <form
        className="stack-lg"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await onUnlock(pin);
          if (!ok) {
            setBad(true);
            setPin("");
          }
        }}
      >
        <h1 className="display">{t("lock.title")}</h1>
        <div className="field">
          <label className="label" htmlFor="pin">
            {t("lock.label")}
          </label>
          <input
            id="pin"
            className="input pin-input"
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            maxLength={4}
            value={pin}
            autoFocus
            aria-invalid={bad}
            onChange={async (e) => {
              const v = e.target.value.replace(/\D/g, "").slice(0, 4);
              setPin(v);
              setBad(false);
              if (v.length === 4) {
                const ok = await onUnlock(v);
                if (!ok) {
                  setBad(true);
                  setPin("");
                }
              }
            }}
          />
          {bad && (
            <p className="error" role="alert">
              {t("lock.wrong")}
            </p>
          )}
        </div>
        <button type="submit" className="btn btn-primary" disabled={pin.length !== 4}>
          {t("lock.open")}
        </button>
        {!reset ? (
          <button type="button" className="btn btn-quiet" onClick={() => setReset(true)}>
            {t("lock.forgot")}
          </button>
        ) : (
          <div className="stack">
            <p className="small muted">{t("lock.resetBody")}</p>
            <button
              type="button"
              className="btn"
              onClick={async () => {
                await storage.wipeAll();
                location.reload();
              }}
            >
              {t("lock.reset")}
            </button>
          </div>
        )}
      </form>
    </main>
  );
}
