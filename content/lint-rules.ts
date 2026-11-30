import { COMPANION_ARRIVED_FLAG } from "@amorly/engine";
import { TOKENS, type Pack } from "./schema";

export interface Issue {
  where: string;
  message: string;
}

/** Flags the engine sets on its own; content may require them without setting them. */
const SYSTEM_FLAGS = new Set([COMPANION_ARRIVED_FLAG]);

export const LIMITS = { tile: 200, option: 60, ending: 400, endingTitle: 40, beat: 200, daily: 140, bond: 10 };

/**
 * Words that break the style guide in a shared, private, culturally neutral app.
 * Gendered words because Partners can be anyone; religious and money words because
 * they assume a life the couple may not have; the rest because they are explicit or cheesy.
 */
export const BANNED = [
  // explicit / TMI
  "sexy", "sex", "naked", "nude", "horny", "lingerie", "orgasm", "foreplay", "bedroom",
  // cheesy
  "soulmate", "soul mate", "my everything", "forever and always", "babe", "bae",
  // gendered
  "he", "she", "him", "her", "his", "hers", "boyfriend", "girlfriend", "husband", "wife", "bride", "groom",
  // religion and festivals
  "church", "temple", "mosque", "pray", "prayer", "christmas", "diwali", "eid", "valentine",
  // money and status
  "salary", "expensive", "rich", "luxury",
  // guilt mechanics
  "streak", "you missed", "don't forget",
];

function check(issues: Issue[], where: string, s: string, max: number) {
  if (s.length > max) issues.push({ where, message: `too long (${s.length} > ${max})` });
  for (const m of s.matchAll(/\{(\w+)\}/g)) {
    if (!(TOKENS as readonly string[]).includes(m[1]!)) issues.push({ where, message: `unknown token {${m[1]}}` });
  }
  if (/[{}]/.test(s.replace(/\{\w+\}/g, ""))) issues.push({ where, message: "unbalanced braces" });
  const lower = s.toLowerCase();
  for (const word of BANNED) {
    if (new RegExp(`(^|[^a-z'])${word.replace(/ /g, "\\s+")}([^a-z]|$)`).test(lower)) {
      issues.push({ where, message: `banned word "${word}"` });
    }
  }
}

/** Every rule the schema cannot express. Empty array means the pack can ship. */
export function lintPack(pack: Pack): Issue[] {
  const issues: Issue[] = [];
  const settable = new Set(SYSTEM_FLAGS);
  for (const t of pack.tiles) for (const o of t.options ?? []) for (const f of o.effects.setFlags ?? []) settable.add(f);

  const seen = new Set<string>();
  const unique = (where: string, id: string) => {
    if (seen.has(id)) issues.push({ where, message: `duplicate id ${id}` });
    seen.add(id);
  };

  const reachable = (where: string, req: { all?: string[]; any?: string[] } | undefined) => {
    for (const f of req?.all ?? []) if (!settable.has(f)) issues.push({ where, message: `requires flag "${f}" that nothing sets` });
    if (req?.any?.length && !req.any.some((f) => settable.has(f))) {
      issues.push({ where, message: `requires any of [${req.any.join(", ")}] but nothing sets them` });
    }
  };

  for (const t of pack.tiles) {
    const where = `tile ${t.id}`;
    unique(where, t.id);
    if (t.relationship !== pack.relationship) issues.push({ where, message: `relationship ${t.relationship} in a ${pack.relationship} pack` });
    check(issues, where, t.text, LIMITS.tile);
    for (const v of Object.values(t.variants ?? {})) check(issues, `${where} variant`, v, LIMITS.tile);
    reachable(where, t.requires);
    t.options?.forEach((o, i) => {
      check(issues, `${where} option ${i + 1}`, o.label, LIMITS.option);
      if (Math.abs(o.effects.bond) > LIMITS.bond) issues.push({ where, message: `option ${i + 1} moves Bond by ${o.effects.bond}, limit ±${LIMITS.bond}` });
    });
  }

  for (const e of pack.endings) {
    const where = `ending ${e.id}`;
    unique(where, e.id);
    check(issues, where, e.text, LIMITS.ending);
    check(issues, `${where} title`, e.title, LIMITS.endingTitle);
    reachable(where, e.requires);
  }
  const fallback = pack.endings.at(-1);
  if (fallback && (fallback.requires || fallback.bond)) {
    issues.push({ where: `ending ${fallback.id}`, message: "the last Ending is the fallback and must have no conditions" });
  }

  const stages = pack.companionBeats.map((b) => b.stage).sort((a, b) => a - b);
  if (stages.some((s, i) => s !== i)) issues.push({ where: "companionBeats", message: `stages must be 0..n with no gaps, got ${stages.join(",")}` });
  for (const b of pack.companionBeats) {
    check(issues, `beat ${b.stage}`, b.text, LIMITS.beat);
    for (const v of Object.values(b.variants ?? {})) check(issues, `beat ${b.stage} variant`, v, LIMITS.beat);
  }

  for (const d of pack.daily) {
    const where = `daily ${d.id}`;
    unique(where, d.id);
    check(issues, where, d.text, LIMITS.daily);
    for (const c of d.choices ?? []) check(issues, `${where} choice`, c, LIMITS.option);
  }

  for (const kind of ["choice", "moment", "milestone"] as const) {
    if (!pack.tiles.some((t) => t.kind === kind && !t.requires)) {
      issues.push({ where: "tiles", message: `no unconditional ${kind} tile; the Road could run dry` });
    }
  }
  return issues;
}
