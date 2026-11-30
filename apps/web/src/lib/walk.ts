import { useEffect, useRef, useState } from "react";

export const STEP_MS = 250;

export interface Walk {
  /** The tile the token is drawn on right now. */
  pos: number;
  walking: boolean;
  /** How many tiles the last move covered; shown as text so the move is never motion-only. */
  moved: number | null;
}

/**
 * Walks a token tile by tile toward `target`. The first render and any backwards jump are instant.
 * With `reduced` the token moves in one step and `moved` carries the "Moved N tiles" feedback.
 */
export function useTokenWalk(target: number, reduced: boolean, stepMs = STEP_MS): Walk {
  const [pos, setPos] = useState(target);
  const [moved, setMoved] = useState<number | null>(null);
  const posRef = useRef(target);
  posRef.current = pos;

  useEffect(() => {
    const from = posRef.current;
    if (target === from) return;
    if (target < from) {
      setPos(target);
      return;
    }
    setMoved(target - from);
    if (reduced) {
      setPos(target);
      return;
    }
    const id = setInterval(() => {
      setPos((p) => {
        const nextPos = p + 1;
        if (nextPos >= target) clearInterval(id);
        return Math.min(nextPos, target);
      });
    }, stepMs);
    return () => clearInterval(id);
  }, [target, reduced, stepMs]);

  return { pos, walking: pos !== target, moved };
}
