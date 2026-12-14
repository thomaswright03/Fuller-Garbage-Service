/** Shrinks a phone photo to a small JPEG data URL (longest side `max` px) before it's saved. Browser only. */
export async function shrinkImage(file: File, max = 900, quality = 0.72): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", quality);
}

/**
 * Same as shrinkImage, with the time and date printed along the bottom of the picture, so the photo a
 * customer gets shows when their cans were put there. Browser only.
 */
export async function stampImage(file: File, label: string, timeZone = "America/Phoenix", max = 1000, quality = 0.72): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  const g = c.getContext("2d")!;
  g.drawImage(img, 0, 0, c.width, c.height);
  const now = new Date();
  const when = `${now.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone })} · ${now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone })}`;
  const size = Math.max(14, Math.round(c.width * 0.036));
  const bar = Math.round(size * 2.9);
  const shade = g.createLinearGradient(0, c.height - bar * 1.5, 0, c.height);
  shade.addColorStop(0, "rgba(0,0,0,0)");
  shade.addColorStop(0.45, "rgba(0,0,0,.55)");
  shade.addColorStop(1, "rgba(0,0,0,.8)");
  g.fillStyle = shade;
  g.fillRect(0, c.height - bar * 1.5, c.width, bar * 1.5);
  g.fillStyle = "#fff";
  g.textBaseline = "alphabetic";
  const pad = Math.round(size * 0.8);
  g.font = `700 ${size}px -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
  g.fillText(when, pad, c.height - pad - Math.round(size * 1.05), c.width - pad * 2);
  g.font = `500 ${Math.round(size * 0.78)}px -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
  g.fillStyle = "rgba(255,255,255,.85)";
  g.fillText(label, pad, c.height - pad, c.width - pad * 2);
  return c.toDataURL("image/jpeg", quality);
}
