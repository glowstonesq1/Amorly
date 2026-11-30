import { useEffect, useMemo, useRef, useState } from "react";
import { replaceRange, SLOT_MS, type AvailBlock, type Availability } from "@amorly/engine";
import type { SpaceView } from "@amorly/protocol";
import { t, type Key } from "@/i18n";
import { send, useApp } from "@/state/store";
import { toast } from "@/state/toast";
import { useNow } from "@/lib/hooks";
import { isReadOnly, nameOf, other } from "@/lib/view";
import { detectTimezone } from "@/lib/time";
import { blocksOf, dayWord, fmtDate, fmtDay, fmtHour, fmtRange, HOUR, isNight, localDayStart, overlapsIn, slotsOf } from "@/lib/together";
import { MoonGlyph } from "@/components/Icons";

type Brush = Availability | "clear";
const BRUSHES: Brush[] = ["free", "maybe", "busy", "clear"];
const BRUSH_LABEL: Record<Brush, Key> = { free: "week.free", maybe: "week.maybe", busy: "week.busy", clear: "week.clear" };
const SHORT: Record<Availability, Key> = { free: "week.freeShort", maybe: "week.maybeShort", busy: "week.busyShort" };
const SLOTS = 48; // half hours in a day

/** Quick fills, as [fromHour, toHour, kind] in the viewer's own day. */
const QUICK: { key: Key; spans: [number, number, Availability][] }[] = [
  { key: "week.qEvening", spans: [[18, 23, "free"]] },
  { key: "week.qWork", spans: [[9, 18, "busy"], [19, 22, "free"]] },
  { key: "week.qOut", spans: [[18, 24, "maybe"]] },
];

export function WeekScreen() {
  const view = useApp((s) => s.view);
  if (!view) return <main className="page"><p className="muted">{t("loading")}</p></main>;
  return <Week view={view} />;
}

function Week({ view }: { view: SpaceView }) {
  const now = useNow(60_000);
  const me = view.me;
  const them = other(me);
  const myTz = view.partners[me].tz ?? detectTimezone();
  const theirTz = view.partners[them].tz ?? myTz;
  const theirName = nameOf(view, them, t("who.partner"));
  const readOnly = isReadOnly(view);

  const [day, setDay] = useState(0);
  const [brush, setBrush] = useState<Brush>("free");
  const [draft, setDraft] = useState<AvailBlock[] | null>(null);
  const serverMine = view.week[me];
  useEffect(() => setDraft(null), [serverMine]);
  const mine = draft ?? serverMine;
  const theirs = view.week[them];

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => localDayStart(now, myTz, i)), [now, myTz]);
  const start = days[day]!;
  const end = localDayStart(start + 26 * HOUR, myTz); // next local midnight, DST-safe
  const n = Math.min(SLOTS + 2, Math.round((end - start) / SLOT_MS));
  const mySlots = slotsOf(mine, start, n);
  const theirSlots = slotsOf(theirs, start, n);
  const weekOverlaps = overlapsIn(mine, theirs, days[0]!, localDayStart(now, myTz, 7)).filter((r) => r.end > now);

  async function commit(nextSlots: (Availability | null)[]) {
    const blocks = blocksOf(nextSlots, start);
    setDraft(replaceRange(mine, start, start + n * SLOT_MS, blocks));
    const r = await send({ type: "SET_WEEK", from: start, to: start + n * SLOT_MS, blocks });
    if (!r.ok && r.error !== "queued") {
      setDraft(null);
      toast(t("week.saveFailed"));
    }
  }

  function quick(spans: [number, number, Availability][]) {
    const next = mySlots.slice();
    for (const [a, b, k] of spans) for (let i = a * 2; i < Math.min(b * 2, n); i++) next[i] = k;
    void commit(next);
  }
  function copyYesterday() {
    const prevStart = localDayStart(start - 2 * HOUR, myTz);
    void commit(slotsOf(mine, prevStart, n));
  }

  return (
    <main className="page week" aria-labelledby="week-title">
      <header className="week-head stack-sm">
        <h1 className="display" id="week-title">
          {t("week.title")}
        </h1>
        <p className="lede">{t("week.lede", { name: theirName })}</p>
      </header>

      <section className="week-best card" aria-labelledby="best-title">
        <p className="eyebrow" id="best-title">
          {t("week.overlaps")}
        </p>
        {weekOverlaps.length === 0 ? (
          <p className="muted">{t("week.noOverlap")}</p>
        ) : (
          <ul className="best-list">
            {weekOverlaps.slice(0, 4).map((r) => {
              const from = Math.max(r.start, now);
              return (
                <li key={r.start}>
                  <span className="best-day">{dayWord(from, now, myTz, t("day.today"), t("day.tomorrow"))}</span>
                  <span className="best-range">{fmtRange(from, r.end, myTz)}</span>
                  {theirTz !== myTz && <span className="small muted">{t("overlap.theirs", { range: fmtRange(from, r.end, theirTz), name: theirName })}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="day-rail" role="tablist" aria-label={t("week.days")}>
        {days.map((d, i) => (
          <button
            key={d}
            type="button"
            role="tab"
            aria-selected={i === day}
            className="day-pill"
            onClick={() => setDay(i)}
          >
            <span className="day-pill-name">{i === 0 ? t("day.today") : fmtDay(d, myTz)}</span>
            <span className="day-pill-date">{fmtDate(d, myTz)}</span>
            <span className="mini" aria-hidden="true">
              <MiniBar slots={slotsOf(mine, d, SLOTS)} who={me} />
              <MiniBar slots={slotsOf(theirs, d, SLOTS)} who={them} />
            </span>
          </button>
        ))}
      </div>

      <section className="day-detail card" aria-label={fmtDay(start, myTz, "long")}>
        {!readOnly && (
          <div className="week-tools stack-sm">
            <div className="brushes" role="radiogroup" aria-label={t("week.brush")}>
              {BRUSHES.map((b) => (
                <button key={b} type="button" role="radio" aria-checked={brush === b} className="brush" data-kind={b} data-who={me} onClick={() => setBrush(b)}>
                  <span className="swatch-dot" aria-hidden="true" />
                  {t(BRUSH_LABEL[b])}
                </button>
              ))}
            </div>
            <div className="quick" aria-label={t("week.quick")}>
              {QUICK.map((q) => (
                <button key={q.key} type="button" className="chip" onClick={() => quick(q.spans)}>
                  {t(q.key)}
                </button>
              ))}
              {day > 0 && (
                <button type="button" className="chip" onClick={copyYesterday}>
                  {t("week.copy")}
                </button>
              )}
              <button type="button" className="chip chip-quiet" onClick={() => void commit(new Array(n).fill(null))}>
                {t("week.clearDay")}
              </button>
            </div>
            <p className="small muted">{t("week.hint")}</p>
          </div>
        )}

        <div className="lanes-head" aria-hidden="true">
          <span data-who={me}>{t("week.you")}</span>
          <span className="lanes-mid">{t("week.yourTime")}</span>
          <span data-who={them}>{theirName}</span>
        </div>
        <Lanes
          start={start}
          n={n}
          me={me}
          mySlots={mySlots}
          theirSlots={theirSlots}
          myTz={myTz}
          theirTz={theirTz}
          theirName={theirName}
          brush={brush}
          readOnly={readOnly}
          onPaint={(next) => void commit(next)}
          scrollKey={day}
        />
        <p className="small muted week-private">{t("week.private")}</p>
      </section>
    </main>
  );
}

function MiniBar({ slots, who }: { slots: (Availability | null)[]; who: 0 | 1 }) {
  return (
    <span className="mini-bar" data-who={who}>
      {Array.from({ length: 24 }, (_, h) => (
        <span key={h} data-kind={slots[h * 2] ?? slots[h * 2 + 1] ?? undefined} />
      ))}
    </span>
  );
}

interface LanesProps {
  start: number;
  n: number;
  me: 0 | 1;
  mySlots: (Availability | null)[];
  theirSlots: (Availability | null)[];
  myTz: string;
  theirTz: string;
  theirName: string;
  brush: Brush;
  readOnly: boolean;
  onPaint: (next: (Availability | null)[]) => void;
  scrollKey: number;
}

function Lanes({ start, n, me, mySlots, theirSlots, myTz, theirTz, theirName, brush, readOnly, onPaint, scrollKey }: LanesProps) {
  const rows = Math.ceil(n / 2);
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ from: number; to: number } | null>(null);
  const [preview, setPreview] = useState<{ from: number; to: number } | null>(null);
  const kindOf = (b: Brush): Availability | null => (b === "clear" ? null : b);

  // Open each day around morning, not midnight.
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[data-row="7"]');
    if (el && ref.current) ref.current.scrollTop = el.offsetTop - 8;
  }, [scrollKey]);

  const rowAt = (clientY: number) => {
    const el = ref.current;
    if (!el) return 0;
    const first = el.querySelector<HTMLElement>("[data-row]");
    const h = first?.offsetHeight ?? 48;
    const top = el.getBoundingClientRect().top + (first?.offsetTop ?? 0) - el.scrollTop;
    return Math.max(0, Math.min(rows - 1, Math.floor((clientY - top) / h)));
  };

  function apply(range: { from: number; to: number }) {
    const [a, b] = range.from <= range.to ? [range.from, range.to] : [range.to, range.from];
    const next = mySlots.slice();
    for (let r = a; r <= b; r++) for (const i of [r * 2, r * 2 + 1]) if (i < n) next[i] = kindOf(brush);
    onPaint(next);
  }

  const inPreview = (r: number) => preview && r >= Math.min(preview.from, preview.to) && r <= Math.max(preview.from, preview.to);
  const half = (slots: (Availability | null)[], r: number) => [slots[r * 2] ?? null, slots[r * 2 + 1] ?? null] as const;
  const cellLabel = (k: readonly [Availability | null, Availability | null]) => {
    const v = k[0] ?? k[1];
    return v ? t(SHORT[v]) : t("week.unmarked");
  };

  return (
    <div className="lanes" ref={ref}>
      {Array.from({ length: rows }, (_, r) => {
        const at = start + r * HOUR;
        const mine = half(mySlots, r);
        const theirs = half(theirSlots, r);
        const both = [0, 1].map((i) => mine[i] === "free" && theirs[i] === "free");
        const night = isNight(at, theirTz);
        const shown = inPreview(r) ? ([kindOf(brush), kindOf(brush)] as const) : mine;
        return (
          <div key={r} className="lane-row" data-row={r} data-overlap={both[0] || both[1] || undefined}>
            <button
              type="button"
              className="cell mine"
              data-who={me}
              data-top={shown[0] ?? undefined}
              data-bottom={shown[1] ?? undefined}
              data-preview={inPreview(r) || undefined}
              disabled={readOnly}
              aria-label={t("week.cell", { time: fmtHour(at, myTz), mine: cellLabel(mine), name: theirName, theirs: cellLabel(theirs) })}
              onPointerDown={(e) => {
                if (readOnly || e.button !== 0) return;
                e.currentTarget.releasePointerCapture?.(e.pointerId);
                ref.current?.setPointerCapture?.(e.pointerId);
                drag.current = { from: r, to: r };
                setPreview({ from: r, to: r });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  apply({ from: r, to: r });
                }
              }}
            >
              <span className="half" />
              <span className="half" />
            </button>
            <span className="lane-time">
              <b>{fmtHour(at, myTz)}</b>
              {theirTz !== myTz && (
                <span className="their-time">
                  {night && <MoonGlyph width={11} height={11} aria-label={t("week.asleep")} />}
                  {fmtHour(at, theirTz)}
                </span>
              )}
            </span>
            <span className="cell theirs" data-who={other(me)} data-top={theirs[0] ?? undefined} data-bottom={theirs[1] ?? undefined} data-night={night || undefined}>
              <span className="half" />
              <span className="half" />
            </span>
          </div>
        );
      })}
      <PointerEnd
        target={ref}
        onEnd={() => {
          if (drag.current) apply(drag.current);
          drag.current = null;
          setPreview(null);
        }}
        onMove={(y) => {
          if (!drag.current) return;
          const r = rowAt(y);
          if (r !== drag.current.to) {
            drag.current = { ...drag.current, to: r };
            setPreview({ ...drag.current });
          }
        }}
      />
    </div>
  );
}

/** Pointer move/up on the lanes container, which holds capture while painting. */
function PointerEnd({ target, onEnd, onMove }: { target: React.RefObject<HTMLDivElement | null>; onEnd: () => void; onMove: (y: number) => void }) {
  const end = useRef(onEnd);
  const move = useRef(onMove);
  end.current = onEnd;
  move.current = onMove;
  useEffect(() => {
    const el = target.current;
    if (!el) return;
    const up = () => end.current();
    const mv = (e: PointerEvent) => move.current(e.clientY);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("pointermove", mv);
    return () => {
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("pointermove", mv);
    };
  }, [target]);
  return null;
}
