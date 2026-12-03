import { describe, expect, it, vi } from "vitest";
import { encodeCanvas, MAX_BYTES, PhotoError } from "./image";

/** A canvas whose encoder behaves like Safari's: asked for WebP, it returns a big PNG. */
function fakeCanvas(opts: { webp: boolean; bytesAt: (q: number, w: number) => number }) {
  const make = (w: number, h: number) => ({
    width: w,
    height: h,
    getContext: () => ({ drawImage: () => {} }),
    toBlob(cb: (b: Blob | null) => void, type: string, q: number) {
      const out = type === "image/webp" && !opts.webp ? "image/png" : type;
      const size = out === "image/png" ? 3_000_000 : opts.bytesAt(q, this.width);
      cb(new Blob([new Uint8Array(size)], { type: out }));
    },
  });
  vi.spyOn(document, "createElement").mockImplementation(() => make(0, 0) as unknown as HTMLElement);
  return make(1280, 960) as unknown as HTMLCanvasElement;
}

describe("encodeCanvas", () => {
  it("falls back to JPEG when the browser cannot encode WebP (iPhone Safari)", async () => {
    const c = fakeCanvas({ webp: false, bytesAt: (q) => (q > 0.7 ? 400_000 : 150_000) });
    const b = await encodeCanvas(c);
    expect(b.type).toBe("image/jpeg");
    expect(b.size).toBeLessThanOrEqual(MAX_BYTES);
  });

  it("keeps WebP where it is supported", async () => {
    const c = fakeCanvas({ webp: true, bytesAt: () => 120_000 });
    expect((await encodeCanvas(c)).type).toBe("image/webp");
  });

  it("refuses rather than uploading something the server will reject", async () => {
    const c = fakeCanvas({ webp: true, bytesAt: () => 900_000 });
    await expect(encodeCanvas(c)).rejects.toBeInstanceOf(PhotoError);
  });
});
