import { m } from "motion/react";
import { t } from "@/i18n";

const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

/** The die. Tumbles while the server decides, then shows the value. Under reduced motion it just changes face. */
export function Die({ value, tumbling, reduced }: { value: number | null; tumbling: boolean; reduced: boolean }) {
  const label = tumbling ? t("die.rolling") : value ? t("die.shows", { n: value }) : t("die.idle");
  return (
    <m.div
      className="die"
      role="img"
      aria-label={label}
      data-tumbling={tumbling || undefined}
      data-idle={(!tumbling && value == null) || undefined}
      animate={tumbling && !reduced ? { rotate: [0, 160, 330, 540, 720], scale: [1, 1.18, 0.92, 1.1, 1], y: [0, -14, 0, -6, 0] } : { rotate: 0, scale: 1, y: 0 }}
      transition={tumbling && !reduced ? { duration: 0.8, ease: "easeInOut", repeat: Infinity } : { duration: 0.2 }}
    >
      {Array.from({ length: 9 }, (_, i) => (
        <span key={i} className="pip" data-on={!tumbling && PIPS[value ?? 5]?.includes(i) ? "" : undefined} />
      ))}
    </m.div>
  );
}
