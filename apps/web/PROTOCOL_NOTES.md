# Protocol notes from the web client

Requests for `packages/protocol` / `apps/worker`. Nothing here was changed outside `apps/web`.

1. **Create and join routes are not named in the contract.** The client calls `POST /api/space` (body `CreateSpaceRequest`, returns `CreateSpaceResponse`), `POST /api/space/join` (body `JoinRequest`, returns `JoinResponse`) and `GET /api/space` (the `SpaceView`). Please confirm or tell us the real paths; they live in `src/api/client.ts` only.
2. **Error shape.** The client expects `{ ok: false, error }` with a 4xx for failures, 401 for `unauthorized`, and answers to `POST /api/space/intent` as `IntentResponse` (200 or 4xx both fine). 429 is read as `rate_limited` even without a body.
3. **"Get a new code" while waiting.** When the first code expires the client sends `REINVITE`. The contract says REINVITE "rebinds the OTHER slot"; while the second Partner has not joined, it should simply issue a fresh code for the empty slot (and invalidate the old one). Please confirm.
4. **Photo type.** Photos and doodles are encoded with `canvas.toBlob("image/webp")`. Safari before 17 ignores the type and returns PNG. The client sends whatever it gets under `Content-Type: image/webp`; the Worker should sniff the bytes (or accept PNG/JPEG up to 200 KB and say so).
5. **Blob GET needs the Authorization header**, so photos cannot be plain `<img src>`; the client fetches them and uses object URLs. A short-lived signed URL in the view would let the browser cache them. Optional.
6. **`@amorly/content` entry pulls in zod.** `content/index.ts` re-exports `schema.ts`, so importing `render()` ships ~50 KB gzip of zod to the browser. The web app mirrors `render()` and `COMPANION_NOUN` in `src/content.ts` (a test keeps them identical to the package). Suggest moving `render`, `COMPANION_NOUN` and `roadContent` to a zod-free entry such as `@amorly/content/render`.
7. **`SpaceView.canRoll` in grace.** The client treats `status: "grace"` as read-only regardless of `canRoll`. In grace the Worker should still answer intents other than `KEEP_GOING`, `REINVITE`, `SET_PROFILE` with `read_only`.
8. **Push.** `GET /api/vapid` returns `{ publicKey }` (base64url). The service worker ignores any push payload and always shows "Something new is waiting".
