// Generates a VAPID keypair (P-256, both base64url) and prints it.
//   pnpm --filter @amorly/worker vapid            print
//   pnpm --filter @amorly/worker vapid --write    write .dev.vars (gitignored) for `wrangler dev`
// Production: `wrangler secret put VAPID_PUBLIC_KEY` etc.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const kp = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as unknown as Record<"publicKey" | "privateKey", Parameters<typeof crypto.subtle.exportKey>[1]>;
const priv = await crypto.subtle.exportKey("jwk", kp.privateKey);
const rawPub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");

const out = [
  `VAPID_PUBLIC_KEY=${b64u(rawPub)}`,
  `VAPID_PRIVATE_KEY=${priv.d}`,
  `VAPID_SUBJECT=mailto:hello@example.invalid`,
].join("\n");

if (process.argv.includes("--write")) {
  writeFileSync(fileURLToPath(new URL("../.dev.vars", import.meta.url)), out + "\n");
  console.log("wrote .dev.vars");
} else {
  console.log(out);
}
