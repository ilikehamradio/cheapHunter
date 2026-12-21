/** The question before using plain http: one step on a home network, two deliberate steps anywhere else. */
import { insecureWarning, type InsecurePrompt } from '../lib/forecastServer';
import { confirmDialog } from './dialogs';

export async function confirmInsecure(p: InsecurePrompt): Promise<boolean> {
  const w = insecureWarning(p);
  if (w.steps === 1) return confirmDialog(w.header, w.message, 'Use http');
  if (!(await confirmDialog(w.header, w.message, 'Continue', true))) return false;
  return confirmDialog(
    'Send your key unencrypted?',
    `Every time Cheap Hunter connects to ${p.host}, your access key travels unencrypted and can be copied. You can switch to https later: the app checks for it on its own.`,
    'Use http anyway',
    true,
  );
}
