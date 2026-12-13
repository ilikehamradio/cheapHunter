/** Share sheet / clipboard / opening links, with browser fallbacks for dev. */
import { AppLauncher } from '@capacitor/app-launcher';
import { Clipboard } from '@capacitor/clipboard';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { deleteFile, fullUri, readBytes, writeBytes } from './files';
import { openElsewhere } from './incoming';

/** Share a file from app storage (relative path). */
export async function shareFile(path: string, opts: { mime: string; title: string; filename?: string }) {
  if (Capacitor.isNativePlatform()) {
    try {
      await Share.share({ title: opts.title, dialogTitle: opts.title, files: [await fullUri(path)] });
    } catch (e: any) {
      // backing out of the share sheet is not an error
      if (!/cancel/i.test(String(e?.message ?? e))) throw e;
    }
    return;
  }
  // browser: just download it
  const bytes = await readBytes(path);
  if (!bytes) throw new Error('File not found');
  const url = URL.createObjectURL(new Blob([bytes], { type: opts.mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = opts.filename ?? path.split('/').pop()!;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function copyText(text: string) {
  try {
    await Clipboard.write({ string: text });
  } catch {
    await navigator.clipboard?.writeText(text);
  }
}

/** Open a web page in the system browser. */
export function openUrl(url: string) {
  window.open(url, '_blank');
}

/** Open a non-web link (geo:, tel:, mailto:) in whatever app handles it. */
export async function openExternal(url: string) {
  // Android: Cheap Hunter itself opens geo: links now, so hand them to the OTHER apps
  if (/^geo:/i.test(url) && (await openElsewhere(url))) return true;
  if (Capacitor.isNativePlatform()) {
    try {
      const { completed } = await AppLauncher.openUrl({ url });
      if (completed) return true;
    } catch {
      // fall through
    }
  }
  // the web app: web links in a new tab (assigning location would navigate the app itself away)
  if (/^https?:/i.test(url)) window.open(url, '_blank');
  else window.location.href = url;
  return true;
}

/** Share plain text (letters, parcel summaries). Copies it when there is no share sheet. */
export async function shareText(text: string, title?: string) {
  try {
    if (Capacitor.isNativePlatform() || (await Share.canShare()).value) {
      await Share.share({ text, title, dialogTitle: title });
      return 'shared';
    }
  } catch (e: any) {
    if (/cancel/i.test(String(e?.message ?? e))) return 'cancelled';
  }
  await copyText(text);
  return 'copied';
}

/**
 * Share an image (with a message) to texting / any app. Returns 'cancelled' if the share sheet was
 * backed out of, 'downloaded' in a browser that can't share files.
 */
export async function shareImage(img: Blob, opts: { text: string; title: string; filename: string }) {
  const cancelled = (e: any) => /cancel|abort/i.test(String(e?.name ?? '') + String(e?.message ?? e));
  if (Capacitor.isNativePlatform()) {
    const path = `share/${opts.filename}`;
    try {
      const uri = await writeBytes(path, new Uint8Array(await img.arrayBuffer()));
      await Share.share({ title: opts.title, dialogTitle: opts.title, text: opts.text, files: [uri] });
      return 'shared';
    } catch (e: any) {
      if (cancelled(e)) return 'cancelled';
      throw e;
    } finally {
      // the receiving app has its copy by now; give slow ones a moment
      setTimeout(() => void deleteFile(path).catch(() => {}), 60e3);
    }
  }
  // browser / home-screen web app (iPhone Safari can share files)
  const file = new File([img], opts.filename, { type: img.type || 'image/jpeg' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: opts.text, title: opts.title });
      return 'shared';
    } catch (e: any) {
      if (cancelled(e)) return 'cancelled';
      throw e;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = opts.filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'downloaded';
}
