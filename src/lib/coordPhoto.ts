/**
 * "Share my spot" photos: the coordinates (and time) burned into the bottom of the picture, so
 * they travel with it even through apps that drop the message text (many texting apps do).
 */
import { formatCoord, type CoordFormat } from './geo';

export function coordLines(lon: number, lat: number, fmt: CoordFormat, when = new Date()) {
  const dd = formatCoord(lon, lat, 'dd');
  const main = formatCoord(lon, lat, fmt);
  return {
    stamp: [main, ...(fmt === 'dd' ? [] : [dd]), when.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })],
    text: `${main}${fmt === 'dd' ? '' : ` (${dd})`}\nhttps://maps.google.com/?q=${lat.toFixed(6)},${lon.toFixed(6)}`,
  };
}

/** The image with a dark band along the bottom holding `lines`, as a JPEG. */
export async function stampImage(img: Blob, lines: string[]): Promise<Blob> {
  const bmp = await createImageBitmap(img, { imageOrientation: 'from-image' });
  // keep shared photos a sensible size for texting
  const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();

  const size = Math.max(16, Math.round(Math.min(w, h) / 22));
  const pad = Math.round(size * 0.6);
  const lineH = Math.round(size * 1.3);
  const band = pad * 2 + lineH * lines.length;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.fillRect(0, h - band, w, band);
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'top';
  lines.forEach((t, i) => {
    ctx.font = `${i === 0 ? '700' : '400'} ${i === 0 ? size : Math.round(size * 0.8)}px system-ui, -apple-system, Roboto, sans-serif`;
    ctx.fillText(t, pad, h - band + pad + i * lineH, w - pad * 2);
  });
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not make the image'))), 'image/jpeg', 0.88));
}
