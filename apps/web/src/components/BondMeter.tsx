import { t } from "@/i18n";

/** One shared meter. No number is shown: a ribbon and a word. */
export function BondMeter({ bond }: { bond: number }) {
  const word = bond < 30 ? t("bond.low") : bond < 55 ? t("bond.steady") : bond < 80 ? t("bond.warm") : t("bond.glowing");
  return (
    <div className="bond" role="meter" aria-label={t("bond.label")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(bond)} aria-valuetext={word}>
      <div className="bond-head">
        <span className="eyebrow">{t("bond.label")}</span>
        <span className="hand bond-word">{word}</span>
      </div>
      <div className="bond-track" aria-hidden="true">
        <div className="bond-fill" style={{ width: `${Math.max(4, Math.min(100, bond))}%` }} />
      </div>
    </div>
  );
}
