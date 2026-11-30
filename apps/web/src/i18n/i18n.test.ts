import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { en } from "./en";
import { t } from "./index";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) && !p.includes("routeTree.gen") ? [p] : [];
  });
}
const src = files(join(process.cwd(), "src"));
const keys = new Set(Object.keys(en));
const namespaces = new Set([...keys].map((k) => k.split(".")[0]).filter((n) => n && [...keys].some((k) => k.startsWith(`${n}.`))));

describe("i18n", () => {
  it("every t(\"key\") call uses a key that exists in en.ts", () => {
    const missing: string[] = [];
    let calls = 0;
    for (const f of src) {
      if (f.includes("/i18n/")) continue;
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(/(?<![\w.$])t\(\s*["']([^"']+)["']/g)) {
        calls++;
        if (!keys.has(m[1]!)) missing.push(`${f}: ${m[1]}`);
      }
    }
    expect(calls).toBeGreaterThan(100);
    expect(missing).toEqual([]);
  });

  it("every key-shaped literal in src (e.g. in ternaries and lookup maps) exists too", () => {
    const missing: string[] = [];
    for (const f of src) {
      if (f.includes("/i18n/")) continue;
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(/["']((?:[a-z0-9]+)\.(?:[A-Za-z0-9_]+))["']/g)) {
        const lit = m[1]!;
        if (namespaces.has(lit.split(".")[0]!) && !keys.has(lit) && /^[a-z]+\.[a-zA-Z0-9_]+$/.test(lit) && !/\.(ts|tsx|css|json|js|svg|png)$/.test(lit)) missing.push(`${f}: ${lit}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("has no unused keys (so copy does not rot)", () => {
    const all = src.filter((f) => !f.includes("/i18n/")).map((f) => readFileSync(f, "utf8")).join("\n");
    const unused = [...keys].filter((k) => !all.includes(`"${k}"`));
    expect(unused).toEqual([]);
  });

  it("fills {params}", () => {
    expect(t("pair.shareText", { code: "ABCD-EFGH" })).toBe("Here's our code for Amorly: ABCD-EFGH");
  });
});
