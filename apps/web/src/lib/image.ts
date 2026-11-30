export const MAX_BYTES = 200 * 1024;
export const MAX_EDGE = 1280;

export function fitWithin(w: number, h: number, edge = MAX_EDGE): { w: number; h: number } {
  const long = Math.max(w, h);
  if (long <= edge) return { w, h };
  const k = edge / long;
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/webp", quality));
}

/** Encode a canvas as WebP, lowering quality (then size) until it is at most 200 KB. */
export async function encodeCanvas(source: HTMLCanvasElement): Promise<Blob> {
  let canvas = source;
  for (let shrink = 0; shrink < 4; shrink++) {
    let q = 0.86;
    while (q >= 0.3) {
      const blob = await toBlob(canvas, q);
      if (!blob) throw new Error("encode_failed");
      if (blob.size <= MAX_BYTES) return blob;
      q -= 0.12;
    }
    const smaller = document.createElement("canvas");
    smaller.width = Math.max(1, Math.round(canvas.width * 0.8));
    smaller.height = Math.max(1, Math.round(canvas.height * 0.8));
    smaller.getContext("2d")?.drawImage(canvas, 0, 0, smaller.width, smaller.height);
    canvas = smaller;
  }
  const last = await toBlob(canvas, 0.3);
  if (!last) throw new Error("encode_failed");
  return last;
}

/** Photo from a file input: decode, scale to a 1280px long edge, encode under 200 KB. Runs on the device. */
export async function compressPhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const { w, h } = fitWithin(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  return encodeCanvas(canvas);
}
