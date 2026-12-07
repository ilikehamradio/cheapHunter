/** Share sheet / clipboard / opening links, with browser fallbacks for dev. */
import { AppLauncher } from '@capacitor/app-launcher';
import { Clipboard } from '@capacitor/clipboard';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { fullUri, readBytes } from './files';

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
  if (Capacitor.isNativePlatform()) {
    try {
      const { completed } = await AppLauncher.openUrl({ url });
      if (completed) return true;
    } catch {
      // fall through
    }
  }
  window.location.href = url;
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
