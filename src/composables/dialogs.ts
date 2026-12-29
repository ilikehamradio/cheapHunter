/** Native-feeling alerts / confirms / prompts / toasts (Ionic overlays). */
import { actionSheetController, alertController, toastController, type ToastOptions } from '@ionic/vue';
import { iconDataUrl } from '../components/icons';

/** The dialogs open (or coming up) right now, by what they ask. */
const open = new Set<string>();

/**
 * One of each dialog at a time. A fast second tap on a button asks for its dialog again while the first is still
 * coming up, and two identical boxes would stack. The second ask is dropped and answers as Cancel does
 * (`canceled`), so nothing is asked twice and nothing is done twice. A different dialog (other words) still
 * opens over this one. Every dialog in this file goes through here; no button needs its own guard.
 */
async function single<T>(key: string, canceled: T, show: () => Promise<T>): Promise<T> {
  if (open.has(key)) return canceled;
  open.add(key);
  try {
    return await show();
  } finally {
    open.delete(key);
  }
}

/** Tests only: forget the dialogs a test left open. */
export function resetDialogsForTests() {
  open.clear();
}

/**
 * A one-shot action (disconnect, delete, send): taps while it's still running are dropped (they answer undefined),
 * so it never runs twice at once. Wrap the handler once: `const forget = once(async () => { ... })`.
 */
export function once<A extends unknown[], R>(fn: (...args: A) => Promise<R>): (...args: A) => Promise<R | undefined> {
  let running = false;
  return async (...args: A) => {
    if (running) return undefined;
    running = true;
    try {
      return await fn(...args);
    } finally {
      running = false;
    }
  };
}

export async function showAlert(header: string, message?: string) {
  return single<void>(`alert|${header}|${message ?? ''}`, undefined, async () => {
    const a = await alertController.create({ header, message, buttons: ['OK'] });
    await a.present();
    await a.onDidDismiss();
  });
}

export async function confirmDialog(header: string, message: string, okText = 'OK', destructive = false, cancelText = 'Cancel'): Promise<boolean> {
  return single<boolean>(`confirm|${header}|${message}`, false, async () => {
    const a = await alertController.create({
      header,
      message,
      buttons: [
        { text: cancelText, role: 'cancel' },
        { text: okText, role: destructive ? 'destructive' : 'confirm', cssClass: destructive ? 'alert-danger' : undefined },
      ],
    });
    await a.present();
    const { role } = await a.onDidDismiss();
    return role === 'confirm' || role === 'destructive';
  });
}

export async function promptDialog(header: string, opts: { value?: string; placeholder?: string; okText?: string } = {}): Promise<string | null> {
  return single(`prompt|${header}`, null, async () => {
    const a = await alertController.create({
      header,
      inputs: [{ name: 'v', value: opts.value ?? '', placeholder: opts.placeholder }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: opts.okText ?? 'Save', role: 'confirm' },
      ],
    });
    await a.present();
    const { role, data } = await a.onDidDismiss();
    return role === 'confirm' ? String(data?.values?.v ?? '') : null;
  });
}

/** Ask for a password (hidden input). Returns '' when left blank, null when canceled. */
export async function passwordDialog(header: string, opts: { message?: string; placeholder?: string; okText?: string } = {}): Promise<string | null> {
  return single(`password|${header}`, null, async () => {
    const a = await alertController.create({
      header,
      message: opts.message,
      inputs: [{ name: 'v', type: 'password', placeholder: opts.placeholder, attributes: { autocomplete: 'new-password' } }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: opts.okText ?? 'OK', role: 'confirm' },
      ],
    });
    await a.present();
    const { role, data } = await a.onDidDismiss();
    return role === 'confirm' ? String(data?.values?.v ?? '') : null;
  });
}

/**
 * A checklist: returns the values left checked, or null when canceled.
 * `message` is plain text (shown above the boxes).
 */
export async function checklistDialog<T extends string>(
  header: string,
  items: { label: string; value: T; checked?: boolean }[],
  opts: { message?: string; okText?: string } = {},
): Promise<T[] | null> {
  return single(`checklist|${header}`, null, async () => {
    const a = await alertController.create({
      header,
      message: opts.message,
      inputs: items.map((i) => ({ type: 'checkbox' as const, label: i.label, value: i.value, checked: i.checked ?? true })),
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: opts.okText ?? 'OK', role: 'confirm' },
      ],
    });
    await a.present();
    const { role, data } = await a.onDidDismiss();
    return role === 'confirm' ? ((data?.values as T[] | undefined) ?? []) : null;
  });
}

/**
 * A yes/no question with one "Don't ask again"-style box under it. Returns null when canceled, otherwise
 * whether the box was checked.
 */
export async function confirmWithBox(header: string, message: string, okText: string, boxLabel: string): Promise<{ checked: boolean } | null> {
  return single(`box|${header}|${message}`, null, async () => {
    const a = await alertController.create({
      header,
      message,
      // Start or Cancel only: a stray tap beside the box neither starts nor silently cancels
      backdropDismiss: false,
      inputs: [{ type: 'checkbox', label: boxLabel, value: 'checked', checked: false }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: okText, role: 'confirm' },
      ],
    });
    await a.present();
    const { role, data } = await a.onDidDismiss();
    if (role !== 'confirm') return null;
    const values = (data?.values as string[] | undefined) ?? [];
    return { checked: values.includes('checked') };
  });
}

/**
 * A list to pick one from (an action sheet). `icon`: an icon name (components/icons.ts) shown before the row's words;
 * `sub`: a second line under them. `subHeader`: a gray line under the header (a tip).
 */
export async function choose<T extends string>(
  header: string,
  options: { text: string; value: T; destructive?: boolean; icon?: string; sub?: string }[],
  opts: { subHeader?: string } = {},
): Promise<T | null> {
  return single(`choose|${header}`, null, async () => {
    const twoLine = options.some((o) => o.sub);
    const s = await actionSheetController.create({
      header,
      subHeader: opts.subHeader,
      // rows with a second line keep it (see .ch-sheet-2line in app.css)
      cssClass: twoLine ? 'ch-sheet-2line' : undefined,
      buttons: [
        ...options.map((o) => ({
          text: o.sub ? `${o.text}\n${o.sub}` : o.text,
          role: o.destructive ? 'destructive' : undefined,
          data: o.value,
          ...(o.icon ? { icon: iconDataUrl(o.icon) } : {}),
        })),
        { text: 'Cancel', role: 'cancel' },
      ],
    });
    await s.present();
    const { data, role } = await s.onDidDismiss();
    return role === 'cancel' || role === 'backdrop' ? null : ((data as T) ?? null);
  });
}

/**
 * What a toast must sit above on the page showing now: the highest of its bottom bars and panels (the map's toolbar
 * with any card or measure panel over it, and the map credits' ⓘ above that, marked data-toast-anchor; a page's footer
 * buttons). A full-screen view over the page marks its own bar data-toast-over: that one. None: undefined, and
 * the toast keeps clear of the system's navigation bar on its own (the .ch-toast safe area in app.css).
 */
export function toastAnchor(doc: Document = document): HTMLElement | undefined {
  const over = doc.querySelector<HTMLElement>('[data-toast-over]');
  if (over) return over;
  const pages = [...doc.querySelectorAll<HTMLElement>('.ion-page:not(.ion-page-hidden)')].filter((p) => !p.closest('.ion-page-hidden'));
  const scope: ParentNode = pages[pages.length - 1] ?? doc;
  const h = doc.defaultView?.innerHeight ?? 0;
  let best: HTMLElement | undefined;
  let bestTop = Infinity;
  for (const el of scope.querySelectorAll<HTMLElement>('[data-toast-anchor], ion-footer')) {
    const r = el.getBoundingClientRect();
    // shown, and along the bottom of the screen (not a bar higher up)
    if (!r.width || !r.height || (h && r.bottom < h * 0.6)) continue;
    if (doc.defaultView?.getComputedStyle(el).visibility === 'hidden') continue;
    if (r.top < bestTop) [best, bestTop] = [el, r.top];
  }
  return best;
}

/**
 * Every toast in the app goes through here, so none ever covers the toolbar, a card, a panel or a footer's buttons:
 * it shows just above them (see toastAnchor), on a dark backing with a readable action color (app.css .ch-toast).
 */
export async function presentToast(opts: ToastOptions) {
  const t = await toastController.create({
    position: 'bottom',
    ...opts,
    positionAnchor: toastAnchor(),
    cssClass: ['ch-toast', ...(Array.isArray(opts.cssClass) ? opts.cssClass : opts.cssClass ? [opts.cssClass] : [])],
  });
  await t.present();
  return t;
}

export async function toast(message: string, ms = 2200) {
  await presentToast({ message, duration: ms });
}
