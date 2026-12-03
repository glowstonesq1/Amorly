/**
 * The image formats a photo may arrive in, by magic bytes. WebP from most browsers; JPEG from Safari,
 * which cannot encode WebP. The blobs table still calls the kind 'webp' (it means "image"); renaming it
 * would need a migration for no behaviour change.
 */
export function imageType(b: Uint8Array): "image/webp" | "image/jpeg" | null {
  if (b.length >= 12) {
    const tag = (o: number) => String.fromCharCode(b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!);
    if (tag(0) === "RIFF" && tag(8) === "WEBP") return "image/webp";
  }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  return null;
}
