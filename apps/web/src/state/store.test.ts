import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Intent } from "@amorly/protocol";
import { makeView } from "@/test-fixtures";

const mem = vi.hoisted(() => ({ queue: [] as Intent[], online: false, sent: [] as string[] }));

vi.mock("@/state/storage", () => ({
  storage: {
    getCreds: async () => undefined,
    setCreds: async () => {},
    getView: async () => undefined,
    setView: async () => {},
    getQueue: async () => mem.queue,
    setQueue: async (q: Intent[]) => void (mem.queue = q),
    getPin: async () => undefined,
    wipeSpace: async () => {},
  },
}));

vi.mock("@/api", async () => {
  class NetworkError extends Error {}
  class ApiFailure extends Error {
    constructor(public code: string) {
      super(code);
    }
  }
  const { makeView } = await import("@/test-fixtures");
  return {
    NetworkError,
    ApiFailure,
    api: {
      intent: async (_c: unknown, i: Intent) => {
        if (!mem.online) throw new NetworkError();
        mem.sent.push(i.id);
        return { ok: true, view: makeView() };
      },
      connect: () => () => {},
    },
  };
});

import { __resetForTests, getState, send } from "./store";

describe("offline queue", () => {
  beforeEach(() => {
    mem.queue = [];
    mem.sent = [];
    mem.online = false;
    __resetForTests({ creds: { spaceId: "sp_test", token: "t", partner: 0 }, view: makeView() });
  });

  it("keeps an intent with its uuid when the network is down", async () => {
    const r = await send({ type: "DAILY_ANSWER", answer: { kind: "text", text: "hi" } });
    expect(r).toEqual({ ok: false, error: "queued" });
    expect(mem.queue).toHaveLength(1);
    expect(mem.queue[0]!.id).toMatch(/\S{8,}/);
    expect(getState().queued).toBe(1);
  });

  it("does not queue the thinking-of-you nudge", async () => {
    await send({ type: "THINKING_OF_YOU" });
    expect(mem.queue).toHaveLength(0);
  });
});
