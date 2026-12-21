/** Android: links and text other apps hand to Cheap Hunter (android/.../IncomingLocationPlugin.java). */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

type Incoming = { text: string; action: string };
const IncomingLocation = registerPlugin<{
  pending(): Promise<{ data?: Incoming }>;
  openElsewhere(o: { url: string }): Promise<void>;
  addListener(event: 'incoming', cb: (d: Incoming) => void): Promise<PluginListenerHandle>;
}>('IncomingLocation');

const android = () => Capacitor.getPlatform() === 'android';

/** Calls `cb` with the link / text that opened the app, and with every one after that. */
export async function listenForIncoming(cb: (text: string) => void) {
  if (!android()) return;
  await IncomingLocation.addListener('incoming', (d) => cb(d.text));
  const { data } = await IncomingLocation.pending();
  if (data) cb(data.text);
}

/** Open a link in another app (never Cheap Hunter itself). False when this platform can't. */
export async function openElsewhere(url: string): Promise<boolean> {
  if (!android()) return false;
  await IncomingLocation.openElsewhere({ url });
  return true;
}
