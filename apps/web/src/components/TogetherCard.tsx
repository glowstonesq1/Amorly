import { useState } from "react";
import { Link } from "@tanstack/react-router";
import type { SpaceView } from "@amorly/protocol";
import { t } from "@/i18n";
import { send } from "@/state/store";
import { toast } from "@/state/toast";
import { useNow } from "@/lib/hooks";
import { nameOf, other } from "@/lib/view";
import { detectTimezone } from "@/lib/time";
import { dayWord, daysUntil, fmtRange, localDayStart, nextOverlap, untilLabel } from "@/lib/together";

/** The two questions every long-distance couple keeps asking: when do we see each other, and when can we talk. */
export function TogetherCard({ view, readOnly }: { view: SpaceView; readOnly: boolean }) {
  return (
    <section className="together" aria-label={t("together.region")}>
      <VisitTile view={view} readOnly={readOnly} />
      <OverlapTile view={view} />
    </section>
  );
}

function toInput(at: number, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
}

function VisitTile({ view, readOnly }: { view: SpaceView; readOnly: boolean }) {
  const now = useNow(60_000);
  const tz = view.partners[view.me].tz ?? detectTimezone();
  const theirName = nameOf(view, other(view.me), t("who.partner"));
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(() => (view.visit ? toInput(view.visit.at, tz) : ""));
  const [busy, setBusy] = useState(false);
  const visit = view.visit && view.visit.at > now - 86_400_000 * 2 ? view.visit : null;
  const today = toInput(now, tz);

  async function save(at: number | null) {
    setBusy(true);
    const r = await send({ type: "SET_VISIT", at });
    setBusy(false);
    if (r.ok || r.error === "queued") {
      setEditing(false);
      if (at !== null) toast(t("visit.saved", { name: theirName }));
    } else toast(t("error.generic"));
  }

  if (editing || (!visit && !readOnly && value)) {
    return (
      <form
        className="tile-card visit"
        data-editing
        onSubmit={(e) => {
          e.preventDefault();
          const [y, m, d] = value.split("-").map(Number);
          if (!y || !m || !d) return;
          // Noon UTC of the picked date, then that local day's start: stable across timezones.
          void save(localDayStart(Date.UTC(y, m - 1, d, 12), tz));
        }}
      >
        <p className="eyebrow">{t("visit.eyebrow")}</p>
        <label className="label" htmlFor="visit-date">
          {t("visit.dateLabel")}
        </label>
        <input id="visit-date" className="input" type="date" min={today} value={value} onChange={(e) => setValue(e.target.value)} required />
        <div className="row-wrap">
          <button type="submit" className="btn btn-primary" disabled={busy || !value}>
            {t("visit.save")}
          </button>
          {visit && (
            <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => void save(null)}>
              {t("visit.clear")}
            </button>
          )}
          <button type="button" className="btn btn-quiet" onClick={() => (setEditing(false), setValue(visit ? toInput(visit.at, tz) : ""))}>
            {t("common.cancel")}
          </button>
        </div>
      </form>
    );
  }

  if (!visit) {
    return (
      <div className="tile-card visit" data-empty>
        <p className="eyebrow">{t("visit.eyebrow")}</p>
        <p className="tile-big-q">{t("visit.empty")}</p>
        <p className="small muted">{t("visit.emptyHint")}</p>
        {!readOnly && (
          <button type="button" className="btn" onClick={() => setEditing(true)}>
            {t("visit.set")}
          </button>
        )}
      </div>
    );
  }

  const n = Math.max(0, daysUntil(visit.at, now, tz));
  return (
    <div className="tile-card visit">
      <p className="eyebrow">{t("visit.eyebrow")}</p>
      <p className="countdown" aria-live="polite">
        <span className="countdown-n">{n === 0 ? t("visit.today") : n}</span>
        {n > 0 && <span className="countdown-unit">{n === 1 ? t("visit.unitDay") : t("visit.unitDays")}</span>}
      </p>
      <p className="small">{n === 0 ? t("visit.untilToday") : t("visit.until")}</p>
      <p className="small muted">{new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: tz }).format(new Date(visit.at))}</p>
      {!readOnly && (
        <button type="button" className="link-btn" onClick={() => (setValue(toInput(visit.at, tz)), setEditing(true))}>
          {t("visit.change")}
        </button>
      )}
    </div>
  );
}

function OverlapTile({ view }: { view: SpaceView }) {
  const now = useNow(60_000);
  const me = view.me;
  const them = other(me);
  const myTz = view.partners[me].tz ?? detectTimezone();
  const theirTz = view.partners[them].tz ?? myTz;
  const theirName = nameOf(view, them, t("who.partner"));
  const next = nextOverlap(view.week[me], view.week[them], now);

  if (!next) {
    return (
      <div className="tile-card overlap" data-empty>
        <p className="eyebrow">{t("overlap.eyebrow")}</p>
        <p className="tile-big-q">{t("overlap.none")}</p>
        <p className="small muted">{t("overlap.noneHint")}</p>
        <Link to="/week" className="btn">
          {t("overlap.open")}
        </Link>
      </div>
    );
  }
  const from = Math.max(next.start, now);
  const live = next.start <= now;
  const until = untilLabel(next.start, now);
  return (
    <Link to="/week" className="tile-card overlap" data-live={live || undefined}>
      <p className="eyebrow">{t("overlap.eyebrow")}</p>
      {live ? (
        <p className="tile-big">{t("overlap.now")}</p>
      ) : (
        <p className="tile-big">
          {t("overlap.when", { day: dayWord(from, now, myTz, t("day.today"), t("day.tomorrow")), range: fmtRange(from, next.end, myTz) })}
        </p>
      )}
      {!live && until && <p className="small">{until.h > 0 ? t("overlap.in", { h: until.h, m: until.m }) : t("overlap.inMin", { m: until.m })}</p>}
      {theirTz !== myTz && <p className="small muted">{t("overlap.theirs", { range: fmtRange(from, next.end, theirTz), name: theirName })}</p>}
    </Link>
  );
}
