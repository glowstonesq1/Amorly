import type { Api } from "./types";
import { realApi } from "./client";

export * from "./types";
export const isMock = import.meta.env.VITE_MOCK === "1";

let mockLoaded: Promise<typeof import("./mock")> | null = null;
/** The in-memory server is its own chunk and only referenced when VITE_MOCK=1, so production builds never ship it. */
export const loadMock = () => (mockLoaded ??= import("./mock"));

const lazyMock: Api = {
  createSpace: (r) => loadMock().then((m) => m.mockApi.createSpace(r)),
  join: (r) => loadMock().then((m) => m.mockApi.join(r)),
  getSpace: (c) => loadMock().then((m) => m.mockApi.getSpace(c)),
  intent: (c, i) => loadMock().then((m) => m.mockApi.intent(c, i)),
  uploadBlob: (c, b) => loadMock().then((m) => m.mockApi.uploadBlob(c, b)),
  blobUrl: (c, id) => loadMock().then((m) => m.mockApi.blobUrl(c, id)),
  vapidKey: () => loadMock().then((m) => m.mockApi.vapidKey()),
  pushSubscribe: (c, s) => loadMock().then((m) => m.mockApi.pushSubscribe(c, s)),
  pushUnsubscribe: (c) => loadMock().then((m) => m.mockApi.pushUnsubscribe(c)),
  endSpace: (c) => loadMock().then((m) => m.mockApi.endSpace(c)),
  connect(c, h) {
    let close: (() => void) | null = null;
    let stopped = false;
    void loadMock().then((m) => {
      if (stopped) return;
      close = m.mockApi.connect(c, h);
    });
    return () => {
      stopped = true;
      close?.();
    };
  },
};

export const api: Api = isMock ? lazyMock : realApi;
