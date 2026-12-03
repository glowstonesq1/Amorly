export const MAX_BYTES = 200 * 1024;
export const MAX_EDGE = 1280;

/** Why a photo could not be prepared. The UI turns each into its own sentence. */
export class PhotoError extends Error {
  constructor(readonly reason: "decode" | "encode" | "too_big") {
    super(reason);
  }
}

export function fitWithin(w: number, h: number, edge = MAX_EDGE): { w: number; h: number } {
  const long = Math.max(w, h);
  if (long <= edge) return { w, h };
  const k = edge / long;
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

type Format = "image/webp" | "image/jpeg";

function toBlob(canvas: HTMLCanvasElement, type: Format, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality));
}

/**
 * Safari (every iPhone) cannot encode WebP: toBlob("image/webp") quietly hands back a PNG, which is
 * both the wrong format and far too large. So try WebP once, and if the browser returns anything else,
 * use JPEG, which every browser encodes. Both go through the same size loop.
 */
async function pickFormat(canvas: HTMLCanvasElement): Promise<Format> {
  const probe = await toBlob(canvas, "image/webp", 0.8);
  return probe?.type === "image/webp" ? "image/webp" : "image/jpeg";
}

/** Encode a canvas, lowering quality (then size) until it is at most 200 KB. */
export async function encodeCanvas(source: HTMLCanvasElement): Promise<Blob> {
  const format = await pickFormat(source);
  let canvas = source;
  for (let shrink = 0; shrink < 5; shrink++) {
    for (let q = 0.86; q >= 0.3; q -= 0.12) {
      const blob = await toBlob(canvas, format, q);
      if (!blob) throw new PhotoError("encode");
      if (blob.size <= MAX_BYTES) return blob;
    }
    const smaller = document.createElement("canvas");
    smaller.width = Math.max(1, Math.round(canvas.width * 0.8));
    smaller.height = Math.max(1, Math.round(canvas.height * 0.8));
    smaller.getContext("2d")?.drawImage(canvas, 0, 0, smaller.width, smaller.height);
    canvas = smaller;
  }
  // Never upload something the server will refuse; say so instead.
  throw new PhotoError("too_big");
}

/** Decode a picked file. createImageBitmap first; an <img> as the fallback (older iOS, odd formats). */
async function decode(file: Blob): Promise<{ src: CanvasImageSource; w: number; h: number; done: () => void }> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { src: bmp, w: bmp.width, h: bmp.height, done: () => bmp.close?.() };
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      await img.decode(); // <img> applies EXIF orientation by default (image-orientation: from-image)
      return { src: img, w: img.naturalWidth, h: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
      throw new PhotoError("decode");
    }
  }
}

/**
 * Photo from a file input: decode (orientation applied), scale to a 1280px long edge, re-encode under
 * 200 KB. Runs on the device. Re-encoding through a canvas also drops EXIF, so no GPS ever leaves the phone.
 */
export async function compressPhoto(file: Blob): Promise<Blob> {
  const d = await decode(file);
  try {
    const { w, h } = fitWithin(d.w, d.h);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new PhotoError("encode");
    ctx.drawImage(d.src, 0, 0, w, h);
    return await encodeCanvas(canvas);
  } finally {
    d.done();
  }
}

/** Sentence key for a failed photo, by cause. */
export function photoErrorKey(e: unknown): "photo.errDecode" | "photo.errTooBig" | "photo.errGeneric" {
  if (e instanceof PhotoError) return e.reason === "decode" ? "photo.errDecode" : e.reason === "too_big" ? "photo.errTooBig" : "photo.errGeneric";
  return "photo.errGeneric";
}
