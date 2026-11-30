import { useState } from "react";
import type { CompanionKind, Tone } from "@amorly/engine";
import type { Duration } from "@amorly/protocol";
import { t } from "@/i18n";
import { ApiFailure, NetworkError } from "@/api";
import { createSpace, joinSpace } from "@/state/store";
import { detectTimezone, listTimezones } from "@/lib/time";
import { formatCode, isCompleteCode, normalizeCode } from "@/lib/code";
import { CompanionArt } from "./Icons";

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {children}
      {hint && <p className="small muted">{hint}</p>}
    </div>
  );
}

function TzSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const zones = listTimezones();
  const list = zones.includes(value) ? zones : [value, ...zones];
  return (
    <select id="tz" className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      {list.map((z) => (
        <option key={z} value={z}>
          {z.replace(/_/g, " ")}
        </option>
      ))}
    </select>
  );
}

function errorText(e: unknown): string {
  if (e instanceof NetworkError) return t("error.offline");
  if (e instanceof ApiFailure) {
    if (e.code === "code_invalid") return t("join.badCode");
    if (e.code === "rate_limited") return t("error.rate_limited");
  }
  return t("error.generic");
}

const COMPANIONS: CompanionKind[] = ["cat", "dog", "baby", "plant"];
const COMPANION_KEY = { cat: "companion.cat", dog: "companion.dog", baby: "companion.baby", plant: "companion.plant" } as const;
const DURATIONS: { v: Duration; key: "dur.7" | "dur.30" | "dur.90" | "dur.open" }[] = [
  { v: 7, key: "dur.7" },
  { v: 30, key: "dur.30" },
  { v: 90, key: "dur.90" },
  { v: null, key: "dur.open" },
];

function Create({ onBack }: { onBack: () => void }) {
  const [name, setName] = useState("");
  const [companion, setCompanion] = useState<CompanionKind>("cat");
  const [tone, setTone] = useState<Tone>("sweet");
  const [duration, setDuration] = useState<Duration>(30);
  const [tz, setTz] = useState(detectTimezone());
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="stack-lg"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!adult || !name.trim()) return;
        setBusy(true);
        setError(null);
        try {
          await createSpace({ displayName: name.trim(), tz, companion, tone, duration, adult: true });
        } catch (err) {
          setError(errorText(err));
          setBusy(false);
        }
      }}
    >
      <h1 className="display">{t("create.title")}</h1>
      <Field id="name" label={t("field.name")} hint={t("field.nameHint")}>
        <input id="name" className="input" value={name} maxLength={24} autoComplete="given-name" required onChange={(e) => setName(e.target.value)} />
      </Field>

      <fieldset className="field">
        <legend className="label">{t("create.companion")}</legend>
        <div className="choice-grid" role="radiogroup" aria-label={t("create.companion")}>
          {COMPANIONS.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={companion === c} className="pick" onClick={() => setCompanion(c)}>
              <CompanionArt kind={c} size={44} />
              <span>{t(COMPANION_KEY[c])}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="field">
        <legend className="label">{t("create.tone")}</legend>
        <div className="seg" role="radiogroup" aria-label={t("create.tone")}>
          {(["sweet", "playful"] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={tone === v} onClick={() => setTone(v)}>
              {t(v === "sweet" ? "tone.sweet" : "tone.playful")}
            </button>
          ))}
        </div>
        <p className="small muted">{t(tone === "sweet" ? "tone.sweetHint" : "tone.playfulHint")}</p>
      </fieldset>

      <fieldset className="field">
        <legend className="label">{t("create.duration")}</legend>
        <div className="seg" role="radiogroup" aria-label={t("create.duration")}>
          {DURATIONS.map((d) => (
            <button key={d.key} type="button" role="radio" aria-checked={duration === d.v} onClick={() => setDuration(d.v)}>
              {t(d.key)}
            </button>
          ))}
        </div>
        <p className="small muted">{t("create.durationHint")}</p>
      </fieldset>

      <Field id="tz" label={t("field.tz")} hint={t("field.tzHint")}>
        <TzSelect value={tz} onChange={setTz} />
      </Field>

      <label className="check">
        <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} required />
        <span>{t("field.adult")}</span>
      </label>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="row-wrap">
        <button type="submit" className="btn btn-primary" disabled={busy || !adult || !name.trim()}>
          {busy ? t("create.busy") : t("create.submit")}
        </button>
        <button type="button" className="btn btn-quiet" onClick={onBack}>
          {t("nav.back")}
        </button>
      </div>
    </form>
  );
}

export function CodeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      id="code"
      className="input code-input"
      value={value}
      inputMode="text"
      autoCapitalize="characters"
      autoCorrect="off"
      autoComplete="off"
      spellCheck={false}
      maxLength={9}
      placeholder="ABCD-EFGH"
      aria-describedby="code-hint"
      onChange={(e) => onChange(formatCode(e.target.value))}
    />
  );
}

function Join({ onBack }: { onBack: () => void }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [tz, setTz] = useState(detectTimezone());
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = isCompleteCode(code) && name.trim() && adult;

  return (
    <form
      className="stack-lg"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready) return;
        setBusy(true);
        setError(null);
        try {
          await joinSpace({ code: formatCode(normalizeCode(code)), displayName: name.trim(), tz, adult: true });
        } catch (err) {
          setError(errorText(err));
          setBusy(false);
        }
      }}
    >
      <h1 className="display">{t("join.title")}</h1>
      <Field id="code" label={t("join.codeLabel")}>
        <CodeField value={code} onChange={setCode} />
        <p className="small muted" id="code-hint">
          {t("join.codeHint")}
        </p>
      </Field>
      <Field id="name" label={t("field.name")} hint={t("field.nameHint")}>
        <input id="name" className="input" value={name} maxLength={24} autoComplete="given-name" required onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field id="tz" label={t("field.tz")} hint={t("field.tzHint")}>
        <TzSelect value={tz} onChange={setTz} />
      </Field>
      <label className="check">
        <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} required />
        <span>{t("field.adult")}</span>
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="row-wrap">
        <button type="submit" className="btn btn-primary" disabled={busy || !ready}>
          {busy ? t("join.busy") : t("join.submit")}
        </button>
        <button type="button" className="btn btn-quiet" onClick={onBack}>
          {t("nav.back")}
        </button>
      </div>
    </form>
  );
}

export function Onboarding() {
  const [step, setStep] = useState<"landing" | "create" | "join">("landing");
  return (
    <main className="onboarding">
      {step === "landing" && (
        <div className="landing stack-lg">
          <p className="eyebrow">{t("brand.name")}</p>
          <h1 className="display big">{t("landing.title")}</h1>
          <p className="lede">{t("landing.body")}</p>
          <div className="stack">
            <button type="button" className="btn btn-primary" onClick={() => setStep("create")}>
              {t("landing.start")}
            </button>
            <button type="button" className="btn" onClick={() => setStep("join")}>
              {t("landing.join")}
            </button>
          </div>
          <p className="small muted">{t("landing.privacy")}</p>
        </div>
      )}
      {step === "create" && <Create onBack={() => setStep("landing")} />}
      {step === "join" && <Join onBack={() => setStep("landing")} />}
    </main>
  );
}
