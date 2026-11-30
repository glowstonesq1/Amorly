// Usage: tsx lint.ts <dir-or-file>...   Exits 1 if any pack fails schema or lint rules.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Pack } from "./schema";
import { lintPack } from "./lint-rules";

const files = process.argv.slice(2).flatMap((p) =>
  statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith(".json")).map((f) => join(p, f)) : [p],
);
if (files.length === 0) {
  console.error("no packs found");
  process.exit(1);
}

let failed = false;
for (const file of files) {
  const parsed = Pack.safeParse(JSON.parse(readFileSync(file, "utf8")));
  const issues = parsed.success
    ? lintPack(parsed.data)
    : parsed.error.issues.map((i) => ({ where: i.path.join("."), message: i.message }));
  if (issues.length) {
    failed = true;
    console.error(`✗ ${file}`);
    for (const i of issues) console.error(`  ${i.where}: ${i.message}`);
  } else {
    console.log(`✓ ${file}`);
  }
}
process.exit(failed ? 1 : 0);
