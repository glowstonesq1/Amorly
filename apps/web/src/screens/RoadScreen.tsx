import { useCallback, useState } from "react";
import { Link } from "@tanstack/react-router";
import type { ContentBlob } from "@amorly/protocol";
import { endingById, render } from "@/content";
import { t } from "@/i18n";
import { send, useApp } from "@/state/store";
import { toast } from "@/state/toast";
import { useReducedMotion, buzz } from "@/lib/motion";
import { useNow } from "@/lib/hooks";
import { ctxFor, isReadOnly, nameOf, other } from "@/lib/view";
import { detectTimezone, nextRollLabel } from "@/lib/time";
import { Board } from "@/components/Board";
import { Die } from "@/components/Die";
import { PresenceStrip } from "@/components/PresenceStrip";
import { BondMeter } from "@/components/BondMeter";
import { DailyCard } from "@/components/DailyCard";
import { TileSheet, type TileSheetProps } from "@/components/TileSheet";
import { PairingCard } from "@/components/PairingCard";
import { CompanionArt } from "@/components/Icons";
import { TogetherCard } from "@/components/TogetherCard";
import { PostcardsSection } from "@/components/Postcards";

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function Waiting() {
  const view = useApp((s) => s.view)!;
  const invite = useApp((s) => s.invite);
  return (
    <main className="page narrow stack-lg">
      <h1 className="display">{t("waiting.title")}</h1>
      <p className="lede">{t("waiting.body")}</p>
      <PairingCard
        invite={view.pendingInvite ?? invite}
        onNew={async () => {
          const r = await send({ type: "REINVITE" });
          if (!r.ok) toast(t("error.generic"));
        }}
      />
      <p className="small muted">{t("waiting.live")}</p>
    </main>
  );
}

export function RoadScreen() {
  const view = useApp((s) => s.view);
  const pulse = useApp((s) => s.pulse);
  const reduced = useReducedMotion();
  const now = useNow(30_000);

  const [held, setHeld] = useState<[number, number] | null>(null);
  const [tumbling, setTumbling] = useState(false);
  const [dieValue, setDieValue] = useState<number | null>(null);
  const [walk, setWalk] = useState<{ walking: boolean; moved: number | null }>({ walking: false, moved: null });
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const onWalk = useCallback((w: { walking: boolean; moved: number | null }) => setWalk((p) => (p.walking === w.walking && p.moved === w.moved ? p : w)), []);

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
  const myName = nameOf(view, me, t("who.you"));
  const theirName = nameOf(view, partner, t("who.partner"));
  const parts = view.road.partners;
  const positions: [number, number] = held ?? [parts[0].pos, parts[1].pos];
  const pending = parts[me].pending;
  const pendingKey = pending ? (pending.type === "tile" ? `tile:${pending.tileId}` : `companion:${pending.stage}`) : null;
  const sheetOpen = pendingKey !== null && dismissed !== pendingKey && !held && !tumbling && !walk.walking && !readOnly;
  const myTz = view.partners[me].tz ?? detectTimezone();

  async function roll() {
    if (tumbling) return;
    setNote(null);
    setTumbling(true);
    setHeld([parts[0].pos, parts[1].pos]);
    buzz(16);
    const [res] = await Promise.all([send({ type: "ROLL" }), wait(reduced ? 0 : 900)]);
    setTumbling(false);
    setHeld(null);
    if (res.ok) {
      setDieValue(res.roll ?? null);
      setDismissed(null);
    } else {
      setNote(res.error === "queued" ? t("roll.queued") : res.error === "already_rolled_today" ? t("roll.already") : t("error.generic"));
    }
  }

  const sheetSend: TileSheetProps["send"] = async (body) => {
    const r = await send(body);
    if (r.ok) toast(body.type === "NAME_COMPANION" ? t("sheet.named") : t("sheet.added"));
    return r;
  };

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

  const ending = view.road.ending ? endingById(view.road.ending) : null;
  const err = view.canRoll;
  const mineFinished = parts[me].finished;

  let rollUi: React.ReactNode;
  if (readOnly) rollUi = <p className="roll-status">{t("roll.readOnly")}</p>;
  else if (view.road.ending) rollUi = <p className="roll-status">{t("roll.seasonOver")}</p>;
  else if (mineFinished) rollUi = <p className="roll-status">{t("roll.finished", { name: theirName })}</p>;
  else if (pending) {
    rollUi = (
      <button type="button" className="btn btn-primary roll-btn" onClick={() => setDismissed(null)}>
        {t("roll.openTile")}
      </button>
    );
  } else if (err === "already_rolled_today") {
    const earn = !view.rolls.bonuses.includes("daily") ? t("roll.earnDaily") : !view.rolls.bonuses.includes("postcard") ? t("roll.earnPostcard", { name: theirName }) : null;
    rollUi = (
      <>
        <p className="roll-status">{t("roll.next", { time: nextRollLabel(now, myTz) })}</p>
        {earn && <p className="small roll-earn">{earn}</p>}
      </>
    );
  } else {
    const bonus = view.rolls.used > 0 ? view.rolls.bonuses[view.rolls.used - 1] : undefined;
    rollUi = (
      <>
        <button type="button" className="btn btn-primary roll-btn" onClick={() => void roll()} disabled={tumbling || err !== null}>
          {tumbling ? t("roll.rolling") : t("roll.button")}
        </button>
        {bonus && <p className="small roll-earn" data-bonus>{bonus === "daily" ? t("roll.bonusDaily") : t("roll.bonusPostcard", { name: theirName })}</p>}
      </>
    );
  }

  return (
    <main className="page road-layout">
      <div className="hud">
        <PresenceStrip who={partner} partner={view.partners[partner]} self={view.partners[me]} pulse={pulse} readOnly={readOnly} onThink={async () => {
          const r = await send({ type: "THINKING_OF_YOU" });
          return r.ok ? "sent" : r.error === "rate_limited" ? "rate_limited" : r.error === "queued" ? "queued" : "failed";
        }} />

        <TogetherCard view={view} readOnly={readOnly} />

        <DailyCard view={view} readOnly={readOnly} reduced={reduced} onSend={sendDaily} />

        <PostcardsSection view={view} readOnly={readOnly} limit={3} />

        <section className="card roll" aria-label={t("roll.region")}>
          <Die value={dieValue} tumbling={tumbling} reduced={reduced} />
          <div className="roll-main">
            {rollUi}
            <p className="small muted" role="status" aria-live="polite">
              {note ?? (walk.moved && !tumbling ? t(walk.moved === 1 ? "roll.moved1" : "roll.moved", { n: walk.moved }) : "")}
            </p>
          </div>
        </section>

        <BondMeter bond={view.road.bond} />

        {view.road.companion && (
          <section className="companion-line" aria-label={t("companion.region")}>
            <CompanionArt kind={view.companionKind} size={44} />
            <p className="hand">{view.companionName ?? t("companion.unnamed")}</p>
          </section>
        )}

        {ending && (
          <section className="card ending" aria-label={t("ending.label")}>
            <p className="eyebrow">{t("ending.label")}</p>
            <h2 className="display small-display">{ending.title}</h2>
            <p>{render(ending, ctxFor(view, null, t("who.you"), t("who.partner")))}</p>
            <Link to="/keepsake" className="btn">
              {t("ending.keepsake")}
            </Link>
          </section>
        )}
      </div>

      <div className="board-col">
        <h1 className="sr-only">{t("road.title", { me: myName })}</h1>
        <Board layout={view.road.layout} positions={positions} names={[nameOf(view, 0, t("who.partner")), nameOf(view, 1, t("who.partner"))]} me={me} reduced={reduced} onWalk={onWalk} />
      </div>

      <TileSheet view={view} open={sheetOpen} reduced={reduced} onDismiss={() => setDismissed(pendingKey)} send={sheetSend} />
    </main>
  );
}
