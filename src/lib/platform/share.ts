/** Share sheet / clipboard / opening links, with browser fallbacks for dev. */
import { AppLauncher } from '@capacitor/app-launcher';
import { Clipboard } from '@capacitor/clipboard';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { fullUri, readBytes } from './files';

/** Share a file from app storage (relative path). */
export async function shareFile(path: string, opts: { mime: string; title: string; filename?: string }) {
  if (Capacitor.isNativePlatform()) {
    await Share.share({ title: opts.title, dialogTitle: opts.title, files: [await fullUri(path)] });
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
