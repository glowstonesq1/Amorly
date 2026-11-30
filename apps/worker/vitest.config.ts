import { generateKeyPairSync } from "node:crypto";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Hermetic VAPID keys for tests: nothing from .dev.vars is needed.
const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = privateKey.export({ format: "jwk" });
const pub = publicKey.export({ format: "jwk" });
const b64u = (s: string) => s;
const raw = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x!, "base64url"), Buffer.from(pub.y!, "base64url")]);

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "../../wrangler.jsonc" },
      miniflare: {
        bindings: {
          TEST_CLOCK: "1",
          VAPID_PUBLIC_KEY: raw.toString("base64url"),
          VAPID_PRIVATE_KEY: b64u(jwk.d!),
          VAPID_SUBJECT: "mailto:test@example.invalid",
        },
      },
    }),
  ],
  test: { include: ["test/**/*.test.ts"] },
});
