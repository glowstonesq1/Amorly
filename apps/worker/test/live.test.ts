import { evictDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { getView, intent, openSocket, pair, spaceStub } from "./helpers";

const waitFor = async (fn: () => boolean, ms = 2000) => {
  const t = Date.now();
  while (!fn()) {
    if (Date.now() - t > ms) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe("WebSocket", () => {
  it("each connected Partner gets their own view after an intent, and ping gets pong", async () => {
    const { a, b } = await pair();
    const sa = await openSocket(a);
    const sb = await openSocket(b);
    await waitFor(() => sa.msgs.length === 1 && sb.msgs.length === 1);
    expect(sa.msgs[0].view.me).toBe(0);
    expect(sb.msgs[0].view.me).toBe(1);

    sa.ws!.send("ping");
    await waitFor(() => sa.msgs.includes("pong"));

    await intent(a, { type: "ROLL" });
    await waitFor(() => sa.msgs.length >= 3 && sb.msgs.length >= 2);
    const last = (m: typeof sa.msgs) => m.filter((x) => x.type === "view").at(-1).view;
    expect(last(sb.msgs).me).toBe(1);
    expect(last(sa.msgs).road).toEqual(last(sb.msgs).road);
    expect(last(sb.msgs).road.partners[0].lastRollAt).not.toBeNull();
  });

  it("survives Durable Object eviction (hibernation)", async () => {
    const { a, b } = await pair();
    const sb = await openSocket(b);
    await waitFor(() => sb.msgs.length === 1);
    await evictDurableObject(spaceStub(a.spaceId));
    await intent(a, { type: "THINKING_OF_YOU" });
    await waitFor(() => sb.msgs.some((m) => m.type === "thinking-of-you"));
    await intent(a, { type: "ROLL" });
    await waitFor(() => sb.msgs.filter((m) => m.type === "view").length >= 2);
    sb.ws!.send("ping");
    await waitFor(() => sb.msgs.includes("pong"));
    expect((await getView(b)).road.partners[0].lastRollAt).not.toBeNull();
  });

  it("rejects an upgrade with a bad token", async () => {
    const { a } = await pair();
    const s = await openSocket({ ...a, token: "0".repeat(64) });
    expect(s.ws).toBeNull();
    expect(s.res.status).toBe(401);
  });
});
