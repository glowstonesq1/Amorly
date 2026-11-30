import { useEffect, useRef } from "react";
import type { PartnerIndex, TileKind } from "@amorly/engine";
import { t } from "@/i18n";
import { TILE_GLYPH } from "./Icons";
import { useTokenWalk } from "@/lib/walk";

export const COLS = 5;

/** Snake layout: even rows run left to right, odd rows right to left. */
export function cellOf(pos: number): { row: number; col: number } {
  const row = Math.floor(pos / COLS);
  const i = pos % COLS;
  return { row, col: row % 2 === 0 ? i : COLS - 1 - i };
}

const KIND_LABEL: Record<TileKind, "tile.choice" | "tile.moment" | "tile.milestone" | "tile.companion"> = {
  choice: "tile.choice",
  moment: "tile.moment",
  milestone: "tile.milestone",
  companion: "tile.companion",
};

export interface BoardProps {
  layout: readonly TileKind[];
  /** Target positions per Partner; tokens walk toward them. */
  positions: [number, number];
  names: [string, string];
  me: PartnerIndex;
  reduced: boolean;
  /** Walk of my own token finished or in progress, for the sheet and the "Moved N tiles" line. */
  onWalk?: (info: { walking: boolean; moved: number | null }) => void;
  companionAt?: number | null;
}

function Token({ who, pos, rows, name, mine, shared, reduced, walking }: { who: PartnerIndex; pos: number; rows: number; name: string; mine: boolean; shared: boolean; reduced: boolean; walking: boolean }) {
  const { row, col } = cellOf(pos);
  const dx = shared ? (who === 0 ? -11 : 11) : 0;
  const initial = [...name.trim()][0]?.toUpperCase() ?? (who === 0 ? "A" : "B");
  return (
    <span
      className="token"
      data-who={who}
      data-mine={mine || undefined}
      data-walking={walking || undefined}
      data-instant={reduced || undefined}
      style={{ left: `calc(${((col + 0.5) / COLS) * 100}% + ${dx}px)`, top: `${((row + 0.5) / rows) * 100}%` }}
      title={name}
    >
      <span aria-hidden="true">{initial}</span>
      <span className="sr-only">{t("board.tokenAt", { name, n: pos + 1 })}</span>
    </span>
  );
}

export function Board({ layout, positions, names, me, reduced, onWalk, companionAt }: BoardProps) {
  const rows = Math.ceil(layout.length / COLS);
  const w0 = useTokenWalk(positions[0], reduced);
  const w1 = useTokenWalk(positions[1], reduced);
  const mineWalk = me === 0 ? w0 : w1;
  const ref = useRef<HTMLDivElement>(null);
  const last = layout.length - 1;

  useEffect(() => {
    onWalk?.({ walking: mineWalk.walking, moved: mineWalk.moved });
  }, [mineWalk.walking, mineWalk.moved, onWalk]);

  // Keep my token in view as it walks. On first load only when it is well down the Road.
  const firstRun = useRef(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (firstRun.current) {
      firstRun.current = false;
      if (mineWalk.pos < COLS * 4) return;
    }
    const { row } = cellOf(mineWalk.pos);
    const y = el.getBoundingClientRect().top + window.scrollY + (row / rows) * el.offsetHeight - window.innerHeight * 0.45;
    window.scrollTo({ top: Math.max(0, y), behavior: reduced ? "auto" : "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Math.floor(mineWalk.pos / COLS)]);

  // The winding path behind the tiles, in cell units.
  const pts = layout.map((_, i) => {
    const { row, col } = cellOf(i);
    return [col + 0.5, row + 0.5] as const;
  });
  let d = "";
  pts.forEach(([x, y], i) => {
    if (i === 0) d += `M${x} ${y}`;
    else {
      const [px, py] = pts[i - 1]!;
      if (py === y) d += ` L${x} ${y}`;
      else {
        const bulge = x > 2.5 ? 0.55 : -0.55;
        d += ` C${px + bulge} ${py + 0.05} ${x + bulge} ${y - 0.05} ${x} ${y}`;
      }
    }
  });

  return (
    <div className="board" ref={ref} role="group" aria-label={t("board.label")} style={{ ["--rows" as string]: rows }}>
      <svg className="board-path" viewBox={`0 0 ${COLS} ${rows}`} preserveAspectRatio="none" aria-hidden="true">
        <path d={d} vectorEffect="non-scaling-stroke" />
      </svg>
      <ol className="board-grid">
        {layout.map((kind, i) => {
          const { row, col } = cellOf(i);
          const Glyph = TILE_GLYPH[i === 0 ? "start" : kind];
          const kindLabel = i === 0 ? t("tile.start") : i === last ? t("tile.finish") : t(KIND_LABEL[kind]);
          const passed = i < Math.min(w0.pos, w1.pos);
          return (
            <li
              key={i}
              className="tile"
              data-kind={i === 0 ? "start" : kind}
              data-last={i === last || undefined}
              data-passed={passed || undefined}
              data-companion={companionAt === i || undefined}
              style={{ gridRow: row + 1, gridColumn: col + 1 }}
            >
              <Glyph className="tile-glyph" />
              <span className="tile-num" aria-hidden="true">
                {i + 1}
              </span>
              <span className="sr-only">{t("board.tile", { n: i + 1, kind: kindLabel })}</span>
            </li>
          );
        })}
      </ol>
      <Token who={0} pos={w0.pos} rows={rows} name={names[0]} mine={me === 0} shared={w0.pos === w1.pos} reduced={reduced} walking={w0.walking} />
      <Token who={1} pos={w1.pos} rows={rows} name={names[1]} mine={me === 1} shared={w0.pos === w1.pos} reduced={reduced} walking={w1.walking} />
    </div>
  );
}
