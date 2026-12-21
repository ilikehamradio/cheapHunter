/** Native-feeling alerts / confirms / prompts / toasts (Ionic overlays). */
import { actionSheetController, alertController, toastController } from '@ionic/vue';

export async function showAlert(header: string, message?: string) {
  const a = await alertController.create({ header, message, buttons: ['OK'] });
  await a.present();
  await a.onDidDismiss();
}

export async function confirmDialog(header: string, message: string, okText = 'OK', destructive = false): Promise<boolean> {
  const a = await alertController.create({
    header,
    message,
    buttons: [
      { text: 'Cancel', role: 'cancel' },
      { text: okText, role: destructive ? 'destructive' : 'confirm', cssClass: destructive ? 'alert-danger' : undefined },
    ],
  });
  await a.present();
  const { role } = await a.onDidDismiss();
  return role === 'confirm' || role === 'destructive';
}

export async function promptDialog(header: string, opts: { value?: string; placeholder?: string; okText?: string } = {}): Promise<string | null> {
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
}

/** Ask for a password (hidden input). Returns '' when left blank, null when cancelled. */
export async function passwordDialog(header: string, opts: { message?: string; placeholder?: string; okText?: string } = {}): Promise<string | null> {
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
}

/**
 * A checklist: returns the values left checked, or null when cancelled.
 * `message` is plain text (shown above the boxes).
 */
export async function checklistDialog<T extends string>(
  header: string,
  items: { label: string; value: T; checked?: boolean }[],
  opts: { message?: string; okText?: string } = {},
): Promise<T[] | null> {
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
}

export async function choose<T extends string>(header: string, options: { text: string; value: T; destructive?: boolean }[]): Promise<T | null> {
  const s = await actionSheetController.create({
    header,
    buttons: [
      ...options.map((o) => ({ text: o.text, role: o.destructive ? 'destructive' : undefined, data: o.value })),
      { text: 'Cancel', role: 'cancel' },
    ],
  });
  await s.present();
  const { data, role } = await s.onDidDismiss();
  return role === 'cancel' || role === 'backdrop' ? null : ((data as T) ?? null);
}

export async function toast(message: string, ms = 2200) {
  const t = await toastController.create({ message, duration: ms, position: 'bottom' });
  await t.present();
}
