/**
 * Read a QR code from a photo: jsQR (Apache-2.0, plain JavaScript, loaded only when needed), or in a browser the
 * browser's own BarcodeDetector where there is one. Never BarcodeDetector inside the phone app: Android's WebView
 * hands it to Google Play services, and on a phone without them (or with a mismatched version) the WebView's
 * native code throws and the whole app crashes, which no JavaScript try/catch can stop. The photo comes from @capacitor/camera, which the
 * app already uses, so no native scanner plugin is needed. Nothing leaves the phone.
 */
import { Camera, MediaTypeSelection } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { chooseFromGallery } from './platform/gallery';

/** Largest side, in pixels, the photo is scaled to for decoding (phone photos are huge; QR codes aren't). */
const SIZES = [1200, 800, 1800];

async function loadImage(src: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(src);
    } catch {
      // fall back to <img>
    }
  }
  const url = URL.createObjectURL(src);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function pixels(img: ImageBitmap | HTMLImageElement, maxSide: number): ImageData | null {
  const w0 = img.width,
    h0 = img.height;
  if (!w0 || !h0) return null;
  const k = Math.min(1, maxSide / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * k)),
    h = Math.max(1, Math.round(h0 * k));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

async function nativeDetect(img: ImageBitmap | HTMLImageElement): Promise<string | null> {
  const BD = (globalThis as any).BarcodeDetector;
  if (!BD || Capacitor.isNativePlatform()) return null;
  try {
    if (typeof BD.getSupportedFormats === 'function' && !(await BD.getSupportedFormats()).includes('qr_code')) return null;
    const codes = await new BD({ formats: ['qr_code'] }).detect(img);
    return codes?.[0]?.rawValue ?? null;
  } catch {
    return null;
  }
}

/** The text in the first QR code found in an image, or null. */
export async function decodeQrImage(src: Blob): Promise<string | null> {
  const img = await loadImage(src);
  const found = await nativeDetect(img);
  if (found) return found;
  const { default: jsQR } = await import('jsqr');
  for (const side of SIZES) {
    const data = pixels(img, side);
    if (!data) return null;
    const code = jsQR(data.data, data.width, data.height, { inversionAttempts: 'attemptBoth' });
    if (code?.data) return code.data;
  }
  return null;
}

/** Take a photo of a QR code (or pick one from the gallery) and read it. null: canceled. Throws if no code is found. */
export async function scanQrWithCamera(from: 'camera' | 'gallery' = 'camera'): Promise<string | null> {
  let r;
  try {
    r =
      from === 'camera'
        ? await Camera.takePhoto({ quality: 90, correctOrientation: true })
        : (await chooseFromGallery({ mediaType: MediaTypeSelection.Photo, quality: 90, limit: 1 })).results[0];
  } catch (e: any) {
    if (/cancel/i.test(String(e?.message ?? e))) return null;
    throw e;
  }
  if (!r) return null;
  const blob = await (await fetch(r.webPath ?? r.uri!)).blob();
  const text = await decodeQrImage(blob);
  if (!text) throw new Error('No QR code found in that photo. Fill the frame with the code and hold steady, or go back to Other ways to connect and type the address.');
  return text;
}
