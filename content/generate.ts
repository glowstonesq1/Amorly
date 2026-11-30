// Usage: tsx generate.ts --model claude-sonnet-5-5 --count 20 --brief "..." --out drafts/<name>.json
// Drafts tiles with the Anthropic Messages API (plain fetch, no SDK), validates them against the
// Tile schema and lint rules, and writes the valid ones to drafts/. A person reads every draft
// before it moves into packs/ (see style-guide.md).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { lintPack } from "./lint-rules";
import { Pack, Tile } from "./schema";

export const MODELS = ["claude-sonnet-5-5", "claude-haiku-5-5"] as const;
export const DEFAULT_MODEL = "claude-sonnet-5-5";
const API_URL = "https://api.anthropic.com/v1/messages";
const here = dirname(fileURLToPath(import.meta.url));

export interface Args {
  model: string;
  count: number;
  brief: string;
  out: string;
  printPrompt: boolean;
}

export function parseArgs(argv: string[]): Args | { error: string } {
  const get = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const model = get("model") ?? DEFAULT_MODEL;
  if (!(MODELS as readonly string[]).includes(model)) return { error: `--model must be one of: ${MODELS.join(", ")}` };
  const count = Number(get("count") ?? 20);
  if (!Number.isInteger(count) || count < 1 || count > 60) return { error: "--count must be a whole number from 1 to 60" };
  const brief = get("brief");
  if (!brief?.trim()) return { error: '--brief "..." is required: what the tiles should be about' };
  const out = get("out") ?? `drafts/${model}-${new Date().toISOString().slice(0, 10)}.json`;
  return { model, count, brief, out, printPrompt: argv.includes("--print-prompt") };
}

const SCHEMA_DESCRIPTION = `
A Tile is a JSON object with exactly these keys:
- id: kebab-case string, unique.
- kind: "choice" | "moment" | "milestone" | "companion".
- tone: "sweet" | "playful".
- relationship: "couple".
- weight: positive number (use 1; 2 for a tile that should come up more).
- text: one or two sentences, under 200 characters. May use only the tokens {partner} {me} {companion} {companionName}.
- variants (optional): { "cat" | "dog" | "baby" | "plant": string } for lines that cannot fit every Companion.
- options: ONLY on "choice" tiles, 2 or 3 of { "label": string under 60 chars, "effects": { "bond": integer from -8 to 8 (mostly 1 to 4), "setFlags"?: string[], "clearFlags"?: string[] } }.
- requires (optional): { "all"?: string[], "any"?: string[], "none"?: string[] } of flags. Companion tiles must require {"all":["companion.arrived"]}.
Flags are lowercase, dash or dot separated.
Bond balance: about a third of options should be 0 or negative. No tile may have every option strongly positive. One option can be the less generous thing people really do.
Reply with a JSON array of tiles and nothing else. No commentary, no markdown prose.`.trim();

function exampleTiles(): unknown[] {
  const sample = JSON.parse(readFileSync(resolve(here, "packs/couple-sample.json"), "utf8")) as { tiles: { id: string }[] };
  const pick = ["overlap-ten-minutes", "phone-on-silent", "companion-and-the-letter"];
  return pick.map((id) => sample.tiles.find((t) => t.id === id)).filter(Boolean);
}

export function buildSystemPrompt(): string {
  const guide = readFileSync(resolve(here, "style-guide.md"), "utf8");
  return [
    "You write content tiles for Amorly, a private app for two people in a long-distance relationship.",
    "Follow this style guide exactly. It is binding.",
    "--- STYLE GUIDE ---",
    guide,
    "--- TILE SCHEMA ---",
    SCHEMA_DESCRIPTION,
    "--- THREE EXAMPLE TILES IN THE RIGHT VOICE ---",
    JSON.stringify(exampleTiles(), null, 2),
  ].join("\n\n");
}

export function buildUserPrompt(count: number, brief: string): string {
  return `Write ${count} new Tiles. Brief: ${brief}\n\nMix kinds sensibly (mostly choice tiles). Return only the JSON array.`;
}

/** Pull a JSON array out of a model reply, tolerating code fences and stray prose. */
export function extractJson(text: string): unknown[] {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = fenced?.[1] ?? text;
  const start = body.indexOf("[");
  const end = body.lastIndexOf("]");
  if (start < 0 || end <= start) throw new Error("no JSON array found in the reply");
  const parsed: unknown = JSON.parse(body.slice(start, end + 1));
  if (!Array.isArray(parsed)) throw new Error("reply was not a JSON array");
  return parsed;
}

export interface Rejected {
  id: string;
  reasons: string[];
}

/**
 * Validate against the Tile schema, then the lint rules. Lint runs inside the real pack so
 * that required Flags and duplicate ids are judged against what already exists.
 */
export function validateTiles(raw: unknown[], existing: Pack): { valid: Tile[]; rejected: Rejected[] } {
  const valid: Tile[] = [];
  const rejected: Rejected[] = [];
  const taken = new Set(existing.tiles.map((t) => t.id));
  raw.forEach((item, i) => {
    const label = typeof item === "object" && item && "id" in item ? String((item as { id: unknown }).id) : `#${i + 1}`;
    const parsed = Tile.safeParse(item);
    if (!parsed.success) {
      rejected.push({ id: label, reasons: parsed.error.issues.map((x) => `${x.path.join(".") || "tile"}: ${x.message}`) });
      return;
    }
    const tile = parsed.data;
    const reasons: string[] = [];
    if (taken.has(tile.id)) reasons.push(`id ${tile.id} already exists`);
    if (tile.kind === "companion" && !tile.requires?.all?.includes("companion.arrived")) {
      reasons.push('companion tiles must require "companion.arrived"');
    }
    const issues = lintPack({ ...existing, tiles: [...existing.tiles.filter((t) => t.id !== tile.id), tile] });
    for (const issue of issues) if (issue.where.startsWith(`tile ${tile.id}`)) reasons.push(`${issue.where}: ${issue.message}`);
    if (reasons.length) rejected.push({ id: tile.id, reasons });
    else {
      taken.add(tile.id);
      valid.push(tile);
    }
  });
  return { valid, rejected };
}

async function callModel(args: Args, apiKey: string): Promise<string> {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: args.model,
      max_tokens: 16000,
      thinking: { type: "enabled", budget_tokens: 4000 },
      system: buildSystemPrompt(),
      messages: [{ role: "user", content: buildUserPrompt(args.count, args.brief) }],
    }),
  });
  const body = (await res.json().catch(() => null)) as { content?: { type: string; text?: string }[]; error?: { message?: string } } | null;
  if (!res.ok || !body) throw new Error(`API error ${res.status}: ${body?.error?.message ?? res.statusText}`);
  return (body.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if ("error" in args) {
    console.error(`error: ${args.error}`);
    console.error('usage: tsx generate.ts --model claude-sonnet-5-5 --count 20 --brief "..." --out drafts/<name>.json');
    process.exit(2);
  }
  if (args.printPrompt) {
    console.log(buildSystemPrompt() + "\n\n" + buildUserPrompt(args.count, args.brief));
    return;
  }
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("error: ANTHROPIC_API_KEY is not set. Export it and run again; nothing was sent.");
    process.exit(1);
  }
  const existing = Pack.parse(JSON.parse(readFileSync(resolve(here, "packs/couple-v1.json"), "utf8")));
  console.log(`asking ${args.model} for ${args.count} tiles...`);
  const reply = await callModel(args, apiKey);
  const { valid, rejected } = validateTiles(extractJson(reply), existing);
  if (valid.length) {
    mkdirSync(dirname(resolve(args.out)), { recursive: true });
    writeFileSync(resolve(args.out), JSON.stringify(valid, null, 2) + "\n");
  }
  console.log(`${valid.length} valid${valid.length ? ` -> ${args.out}` : ""}, ${rejected.length} rejected`);
  for (const r of rejected) {
    console.log(`  rejected ${r.id}`);
    for (const reason of r.reasons) console.log(`    - ${reason}`);
  }
  process.exit(valid.length ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e: unknown) => {
    console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
