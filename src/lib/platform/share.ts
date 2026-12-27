/** Share sheet / clipboard / opening links, with browser fallbacks for dev. */
import { AppLauncher } from '@capacitor/app-launcher';
import { Clipboard } from '@capacitor/clipboard';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { deleteFile, fullUri, readBytes, writeBytes } from './files';
import { openElsewhere } from './incoming';
import { openSystemScreen } from './systemScreen';

/** The share sheet is one of the phone's slow screens: asked for once, shown as asked for, never stacked (systemScreen.ts). */
const sheet = <T>(open: () => Promise<T>) => openSystemScreen('share', open, { label: 'Opening Share…' });

/** Share a file from app storage (relative path). */
export async function shareFile(path: string, opts: { mime: string; title: string; filename?: string }) {
  if (Capacitor.isNativePlatform()) {
    try {
      const uri = await fullUri(path);
      await sheet(() => Share.share({ title: opts.title, dialogTitle: opts.title, files: [uri] }));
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

/**
 * Copy text, or throw when it couldn't be copied (the caller then shows it). A page on plain http (a server at its home
 * address) has no navigator.clipboard, so a hidden box and the browser's own copy command do it there.
 */
export async function copyText(text: string) {
  try {
    await Clipboard.write({ string: text });
  } catch (e) {
    if (Capacitor.isNativePlatform() || !copyByCommand(text)) throw e;
  }
}
function copyByCommand(text: string): boolean {
  const had = document.activeElement as HTMLElement | null;
  const box = document.createElement('textarea');
  box.value = text;
  box.readOnly = true;
  box.tabIndex = -1;
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none';
  document.body.appendChild(box);
  try {
    box.focus({ preventScroll: true });
    box.select();
    box.setSelectionRange(0, text.length);
    return document.execCommand?.('copy') === true;
  } catch {
    return false;
  } finally {
    box.remove();
    had?.focus?.({ preventScroll: true });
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
      await sheet(() => Share.share({ text, title, dialogTitle: title }));
      return 'shared';
    }
  } catch (e: any) {
    if (/cancel/i.test(String(e?.message ?? e))) return 'canceled';
  }
  await copyText(text);
  return 'copied';
}

/**
 * Share an image (with a message) to texting / any app. Returns 'canceled' if the share sheet was
 * backed out of, 'downloaded' in a browser that can't share files.
 */
export async function shareImage(img: Blob, opts: { text: string; title: string; filename: string }) {
  return shareImages([{ blob: img, filename: opts.filename }], opts);
}

/**
 * Share images with a message. In a browser that can't share files, the images are downloaded and
 * the message copied ('downloaded').
 */
export async function shareImages(imgs: { blob: Blob; filename: string }[], opts: { text: string; title: string }) {
  const canceled = (e: any) => /cancel|abort/i.test(String(e?.name ?? '') + String(e?.message ?? e));
  if (Capacitor.isNativePlatform()) {
    const paths = imgs.map((i) => `share/${i.filename}`);
    try {
      const uris: string[] = [];
      for (let k = 0; k < imgs.length; k++) uris.push(await writeBytes(paths[k], new Uint8Array(await imgs[k].blob.arrayBuffer())));
      await sheet(() => Share.share({ title: opts.title, dialogTitle: opts.title, text: opts.text, files: uris }));
      return 'shared';
    } catch (e: any) {
      if (canceled(e)) return 'canceled';
      throw e;
    } finally {
      // the receiving app has its copy by now; give slow ones a moment
      setTimeout(() => paths.forEach((p) => void deleteFile(p).catch(() => {})), 60e3);
    }
  }
  // browser / home-screen web app (iPhone Safari can share files)
  const files = imgs.map((i) => new File([i.blob], i.filename, { type: i.blob.type || 'image/jpeg' }));
  if (navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files, text: opts.text, title: opts.title });
      return 'shared';
    } catch (e: any) {
      if (canceled(e)) return 'canceled';
      throw e;
    }
  }
  for (const file of files) {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  await copyText(opts.text);
  return 'downloaded';
}
