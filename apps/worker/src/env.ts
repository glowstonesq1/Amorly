import type { PairingCodeDO } from "./pairing";
import type { RateLimitDO } from "./ratelimit";
import type { SpaceDO } from "./space";

export interface AppEnv {
  SPACE: DurableObjectNamespace<SpaceDO>;
  PAIRING: DurableObjectNamespace<PairingCodeDO>;
  RATELIMIT: DurableObjectNamespace<RateLimitDO>;
  ASSETS: Fetcher;
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  VAPID_SUBJECT: string;
  /** Optional extra secret mixed into the daily IP hash. */
  RATE_SALT?: string;
  /** Only ever "1" in tests: lets SpaceDO move its own clock. */
  TEST_CLOCK?: string;
}

declare global {
  namespace Cloudflare {
    interface Env extends AppEnv {}
  }
}
