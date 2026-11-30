import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { t } from "@/i18n";
import { clearPin, endSpace, send, setPin, useApp } from "@/state/store";
import { toast } from "@/state/toast";
import { listTimezones, detectTimezone, hoursUntil } from "@/lib/time";
import { searchCities, type GeoResult } from "@/lib/weather";
import { isValidPin } from "@/lib/pin";
import { chooseManifest, isIos, isStandalone, loadManifestChoice } from "@/lib/install";
import { disablePush, enablePush, isPushOn, pushSupported } from "@/lib/push";
import type { ManifestChoice } from "@/state/storage";
import { PairingCard } from "@/components/PairingCard";
import { nameOf, other } from "@/lib/view";

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section className="card stack" aria-labelledby={id}>
      <h2 className="section-title" id={id}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Profile() {
  const view = useApp((s) => s.view)!;
  const mine = view.partners[view.me];
  const [name, setName] = useState(mine.name ?? "");
  const [tz, setTz] = useState(mine.tz ?? detectTimezone());
  const [q, setQ] = useState("");
  const [results, setResults] = useState<GeoResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const zones = listTimezones();
  const list = zones.includes(tz) ? zones : [tz, ...zones];

  async function save(body: Parameters<typeof send>[0]) {
    const r = await send(body);
    toast(r.ok ? t("settings.saved") : r.error === "queued" ? t("sheet.queued") : t("error.generic"));
  }

  return (
    <Section id="s-you" title={t("settings.you")}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) void save({ type: "SET_PROFILE", name: name.trim() });
        }}
      >
        <label className="label" htmlFor="s-name">
          {t("field.name")}
        </label>
        <input id="s-name" className="input" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn" disabled={!name.trim() || name.trim() === mine.name}>
          {t("settings.saveName")}
        </button>
      </form>

      <div className="stack">
        <label className="label" htmlFor="tz">
          {t("field.tz")}
        </label>
        <select
          id="tz"
          className="input"
          value={tz}
          onChange={(e) => {
            setTz(e.target.value);
            void save({ type: "SET_PROFILE", tz: e.target.value });
          }}
        >
          {list.map((z) => (
            <option key={z} value={z}>
              {z.replace(/_/g, " ")}
            </option>
          ))}
        </select>
        <p className="small muted">{t("field.tzHint")}</p>
      </div>

      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setResults(await searchCities(q));
          setBusy(false);
        }}
      >
        <label className="label" htmlFor="s-city">
          {t("settings.city")}
        </label>
        <p className="small muted">{mine.city ? t("settings.cityNow", { city: mine.city }) : t("settings.cityHelp")}</p>
        <div className="row">
          <input id="s-city" className="input" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
          <button type="submit" className="btn" disabled={busy || q.trim().length < 2}>
            {t("settings.citySearch")}
          </button>
        </div>
        {results && results.length === 0 && <p className="small muted">{t("settings.cityNone")}</p>}
        {results && results.length > 0 && (
          <ul className="list" aria-label={t("settings.cityResults")}>
            {results.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className="btn btn-quiet wide"
                  onClick={() => {
                    void save({ type: "SET_PROFILE", city: r.name, lat: Math.round(r.latitude * 100) / 100, lon: Math.round(r.longitude * 100) / 100 });
                    setResults(null);
                    setQ("");
                  }}
                >
                  {[r.name, r.admin1, r.country].filter(Boolean).join(", ")}
                </button>
              </li>
            ))}
          </ul>
        )}
        {mine.city && (
          <button type="button" className="btn btn-quiet" onClick={() => void save({ type: "SET_PROFILE", city: null, lat: null, lon: null })}>
            {t("settings.cityClear")}
          </button>
        )}
      </form>
    </Section>
  );
}

function Notifications() {
  const creds = useApp((s) => s.creds)!;
  const [on, setOn] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void isPushOn().then(setOn);
  }, []);
  const supported = pushSupported();
  return (
    <Section id="s-notify" title={t("settings.notify")}>
      <label className="check">
        <input
          type="checkbox"
          role="switch"
          checked={on}
          disabled={!supported || busy}
          onChange={async (e) => {
            setBusy(true);
            setNote(null);
            if (e.target.checked) {
              const r = await enablePush(creds);
              setOn(r === "on");
              setNote(r === "on" ? null : r === "denied" ? t("settings.notifyDenied") : r === "unsupported" ? t("settings.notifyUnsupported") : t("error.generic"));
            } else {
              await disablePush(creds);
              setOn(false);
            }
            setBusy(false);
          }}
        />
        <span>{t("settings.notifyToggle")}</span>
      </label>
      <p className="small muted">{t("settings.notifyPrivacy")}</p>
      {!supported && <p className="small muted">{t("settings.notifyUnsupported")}</p>}
      {note && (
        <p className="small error" role="alert">
          {note}
        </p>
      )}
    </Section>
  );
}

function Pin() {
  const hasPin = useApp((s) => s.hasPin);
  const [pin, setPinValue] = useState("");
  const [open, setOpen] = useState(false);
  return (
    <Section id="s-pin" title={t("settings.pin")}>
      <p className="small muted">{t("settings.pinHelp")}</p>
      {!open && (
        <div className="row-wrap">
          <button type="button" className="btn" onClick={() => setOpen(true)}>
            {hasPin ? t("settings.pinChange") : t("settings.pinSet")}
          </button>
          {hasPin && (
            <button type="button" className="btn btn-quiet" onClick={async () => (await clearPin(), toast(t("settings.pinOff")))}>
              {t("settings.pinRemove")}
            </button>
          )}
        </div>
      )}
      {open && (
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await setPin(pin)) {
              toast(t("settings.pinOn"));
              setOpen(false);
              setPinValue("");
            }
          }}
        >
          <label className="label" htmlFor="s-pin">
            {t("settings.pinLabel")}
          </label>
          <input id="s-pin" className="input pin-input" type="password" inputMode="numeric" pattern="[0-9]*" maxLength={4} autoComplete="off" value={pin} onChange={(e) => setPinValue(e.target.value.replace(/\D/g, "").slice(0, 4))} />
          <div className="row-wrap">
            <button type="submit" className="btn btn-primary" disabled={!isValidPin(pin)}>
              {t("settings.pinSave")}
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </button>
          </div>
        </form>
      )}
    </Section>
  );
}

interface BeforeInstall extends Event {
  prompt: () => Promise<void>;
}

function Install() {
  const [choice, setChoice] = useState<ManifestChoice>("neutral");
  const [prompt, setPrompt] = useState<BeforeInstall | null>(null);
  const standalone = isStandalone();
  useEffect(() => {
    void loadManifestChoice().then(setChoice);
    const on = (e: Event) => {
      e.preventDefault();
      setPrompt(e as BeforeInstall);
    };
    window.addEventListener("beforeinstallprompt", on);
    return () => window.removeEventListener("beforeinstallprompt", on);
  }, []);
  if (standalone)
    return (
      <Section id="s-install" title={t("settings.install")}>
        <p className="muted">{t("settings.installed")}</p>
      </Section>
    );
  return (
    <Section id="s-install" title={t("settings.install")}>
      <p className="small muted">{t("settings.installHelp")}</p>
      <div className="stack" role="radiogroup" aria-label={t("settings.installName")}>
        {(["neutral", "romantic"] as const).map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={choice === c}
            className="pick wide"
            onClick={() => {
              setChoice(c);
              void chooseManifest(c);
            }}
          >
            <img src={`/icons/${c}.svg`} alt="" width={44} height={44} />
            <span>
              <strong>{c === "neutral" ? t("settings.installNeutral") : t("settings.installRomantic")}</strong>
              <span className="small muted block">{c === "neutral" ? t("settings.installNeutralHint") : t("settings.installRomanticHint")}</span>
            </span>
          </button>
        ))}
      </div>
      <p className="small muted">{t("settings.installFinal")}</p>
      {prompt && (
        <button
          type="button"
          className="btn btn-primary"
          onClick={async () => {
            await prompt.prompt();
            setPrompt(null);
          }}
        >
          {t("settings.installButton")}
        </button>
      )}
      {isIos() && <p className="small">{t("settings.installIos")}</p>}
    </Section>
  );
}

function SpaceSection() {
  const view = useApp((s) => s.view)!;
  const [invite, setInvite] = useState(view.pendingInvite);
  const [confirming, setConfirming] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null);
  const theirName = nameOf(view, other(view.me), t("who.partner"));
  const near = view.status === "grace" || (view.expiresAt !== null && hoursUntil(view.expiresAt, Date.now()) <= 48);
  const mine = view.keepGoing.includes(view.me);

  useEffect(() => setInvite(view.pendingInvite), [view.pendingInvite]);
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (confirming && !d.open) d.showModal();
    if (!confirming && d.open) d.close();
  }, [confirming]);

  return (
    <Section id="s-space" title={t("settings.space")}>
      <div className="stack">
        <p className="small muted">{t("settings.reinviteHelp", { name: theirName })}</p>
        <button
          type="button"
          className="btn"
          onClick={async () => {
            const r = await send({ type: "REINVITE" });
            if (!r.ok) toast(t("error.generic"));
          }}
        >
          {t("settings.reinvite")}
        </button>
        {invite && <PairingCard invite={invite} onNew={async () => void (await send({ type: "REINVITE" }))} />}
      </div>

      {near && (
        <div className="stack">
          {mine ? (
            <p className="small muted">{t("expiry.waiting", { name: theirName })}</p>
          ) : (
            <button type="button" className="btn btn-primary" onClick={async () => toast((await send({ type: "KEEP_GOING" })).ok ? t("expiry.asked", { name: theirName }) : t("error.generic"))}>
              {t("expiry.keepGoing")}
            </button>
          )}
        </div>
      )}

      <Link to="/keepsake" className="btn">
        {t("expiry.keepsake")}
      </Link>

      <hr className="rule" />
      <button type="button" className="btn btn-quiet" onClick={() => setConfirming(true)}>
        {t("end.button")}
      </button>

      <dialog ref={dlg} className="sheet confirm" aria-labelledby="end-title" onClose={() => setConfirming(false)} onCancel={() => setConfirming(false)}>
        <div className="sheet-body">
          <h2 className="display small-display" id="end-title">
            {t("end.title")}
          </h2>
          <p>{t("end.body")}</p>
          <div className="row-wrap">
            <button type="button" className="btn btn-primary" onClick={() => setConfirming(false)}>
              {t("end.keep")}
            </button>
            <button
              type="button"
              className="btn"
              onClick={async () => {
                try {
                  await endSpace();
                } catch {
                  toast(t("error.offline"));
                  setConfirming(false);
                }
              }}
            >
              {t("end.confirm")}
            </button>
          </div>
        </div>
      </dialog>
    </Section>
  );
}

export function SettingsScreen() {
  const view = useApp((s) => s.view);
  if (!view) return <main className="page"><p className="muted">{t("loading")}</p></main>;
  return (
    <main className="page narrow stack-lg">
      <h1 className="display">{t("settings.title")}</h1>
      <Profile />
      <Notifications />
      <Pin />
      <Install />
      <SpaceSection />
    </main>
  );
}
