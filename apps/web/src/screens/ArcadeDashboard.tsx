import { useState } from "react";
import type { ArcadeGameType, ContentBlob } from "@amorly/protocol";
import { t } from "@/i18n";
import { send, useApp } from "@/state/store";
import { toast } from "@/state/toast";
import { useReducedMotion } from "@/lib/motion";
import { isReadOnly, other } from "@/lib/view";
import { PresenceStrip } from "@/components/PresenceStrip";
import { TogetherCard } from "@/components/TogetherCard";
import { DailyCard } from "@/components/DailyCard";
import { PostcardsSection } from "@/components/Postcards";
import { DiceCard, HuntCard, TriviaCard } from "@/components/Arcade";
import { GameShelf } from "@/components/arcade/GameShelf";
import { Waiting } from "./RoadScreen";

/**
 * Today, as an Arcade: small games two people play at their own pace. Each one reveals only when both
 * have played, and finishing one together earns a Roll for the Road (one tap away on its own screen).
 */
export function ArcadeDashboard() {
  const view = useApp((s) => s.view);
  const pulse = useApp((s) => s.pulse);
  const reduced = useReducedMotion();
  const [open, setOpen] = useState<ArcadeGameType | null>(null);

  if (!view) {
    return (
      <main className="page" aria-busy="true">
        <p className="muted">{t("loading")}</p>
      </main>
    );
  }
  if (view.status === "waiting") return <Waiting />;

  const readOnly = isReadOnly(view);
  const me = view.me;
  const partner = other(me);
  const toggle = (g: ArcadeGameType) => setOpen((o) => (o === g ? null : g));

  async function sendDaily(answer: ContentBlob): Promise<boolean> {
    const r = await send({ type: "DAILY_ANSWER", answer });
    if (r.ok) return true;
    if (r.error === "queued") {
      toast(t("sheet.queued"));
      return true;
    }
    toast(r.error === "read_only" ? t("error.read_only") : t("error.generic"));
    return false;
  }

  return (
    <main className="page arcade-page">
      <PresenceStrip
        who={partner}
        partner={view.partners[partner]}
        self={view.partners[me]}
        pulse={pulse}
        readOnly={readOnly}
        onThink={async () => {
          const r = await send({ type: "THINKING_OF_YOU" });
          return r.ok ? "sent" : r.error === "rate_limited" ? "rate_limited" : r.error === "queued" ? "queued" : "failed";
        }}
      />

      <TogetherCard view={view} readOnly={readOnly} />

      <section className="arcade" aria-labelledby="arcade-title">
        <h1 className="eyebrow" id="arcade-title">
          {t("arcade.title")}
        </h1>
        <div className="arcade-grid">
          <div className="arcade-wide">
            <DailyCard view={view} readOnly={readOnly} reduced={reduced} onSend={sendDaily} />
          </div>
          <HuntCard view={view} game={view.arcade.hunt} readOnly={readOnly} open={open === "hunt"} onToggle={() => toggle("hunt")} />
          <TriviaCard view={view} game={view.arcade.trivia} readOnly={readOnly} open={open === "trivia"} onToggle={() => toggle("trivia")} />
          <DiceCard view={view} readOnly={readOnly} />
        </div>
      </section>

      <GameShelf view={view} readOnly={readOnly} />

      <PostcardsSection view={view} readOnly={readOnly} limit={3} />
    </main>
  );
}
