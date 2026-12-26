/**
 * Start-up of the server shell: who is this browser to the server whose page it is?
 *
 * - Not set up yet: the server's own setup page (/setup) takes over.
 * - The owner: signed in by the server's httpOnly cookie (COOKIE_SESSION). No key is kept in this page's storage.
 * - A guest: a share key someone sent them, kept in this browser under its own slot (GUEST_SLOT, apart from the
 *   owner's cookie) and sent as a header with no cookies. The server's share-route allowlist decides what it may read.
 * - Neither: the sign-in screen.
 *
 * Plain http: the browser loaded this page over it already, so the shell's own requests to the same origin are
 * allowed; the server warns about http on its own pages. Requests to any other origin are still refused.
 */
import { createChfClient, type ChfClient, type SignIn } from '../lib/chf/client';
import { COOKIE_SESSION } from '../lib/chf/transport';
import { forecastServer, useHostSession, type ServerPairing } from '../lib/forecastServer';
import { sectionRoute } from './nav';
import { HttpError, setInsecureOriginCheck } from '../lib/platform/http';

export const GUEST_SLOT = 'chf-next-guest';

export type HostState =
  | { kind: 'setup' }
  | { kind: 'signin'; message?: string }
  | { kind: 'ready'; role: 'admin' | 'share'; unfinished: boolean };

const store = {
  get: () => {
    try {
      return localStorage.getItem(GUEST_SLOT) || '';
    } catch {
      return '';
    }
  },
  set: (v: string) => {
    try {
      localStorage.setItem(GUEST_SLOT, v);
    } catch {
      // private mode: the guest signs in again next time
    }
  },
  drop: () => {
    try {
      localStorage.removeItem(GUEST_SLOT);
    } catch {
      // nothing kept
    }
  },
};

export const origin = () => location.origin;

export const ownerClient = (): ChfClient => createChfClient({ base: origin(), token: COOKIE_SESSION });

/** A key's session as the forecast screens use it (lib/forecastServer), in memory only. */
function session(token: string, who: Awaited<ReturnType<ChfClient['whoami']>>): ServerPairing {
  return {
    url: origin(),
    token,
    role: who.role,
    label: who.label,
    scopes: who.scopes,
    properties: who.properties,
    cameras: who.cameras,
    pairedAt: Date.now(),
    checkedAt: Date.now(),
  };
}

/** A screen asking for a Settings section ("location"): the new page when it has moved here, else the usual one. */
function openSettings(section: string) {
  const to = sectionRoute(`settings/${section}`);
  location.assign(to ? import.meta.env.BASE_URL.replace(/\/$/, '') + to : /^[a-z]+$/.test(section) ? `/#settings/${section}` : '/#settings');
}

async function signedOut() {
  if (forecastServer.pairing?.token === COOKIE_SESSION) await ownerClient().signOut();
  store.drop();
}

/** Who this browser is, and the forecast screens set up for it. Never throws: a failure is the sign-in screen. */
export async function startHost(): Promise<HostState> {
  setInsecureOriginCheck((o) => o === origin());
  const owner = ownerClient();
  let unfinished = false;
  try {
    const st = await owner.setupStatus();
    if (!st.claimed) return { kind: 'setup' };
    unfinished = st.unfinished === true;
  } catch (e) {
    if (e instanceof HttpError && (e.body as any)?.setup_required) return { kind: 'setup' };
    // an older server without the setup page: go on
  }
  const guest = store.get();
  if (guest) {
    try {
      const who = await createChfClient({ base: origin(), token: guest }).whoami();
      useHostSession(session(guest, who), signedOut, openSettings);
      return { kind: 'ready', role: who.role, unfinished: false };
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) {
        store.drop();
        return { kind: 'signin', message: 'The key you used here was turned off by the server’s owner. Ask them for a new one.' };
      }
      return { kind: 'signin', message: "Couldn't reach the server. Check it's running, then reload this page." };
    }
  }
  try {
    const who = await owner.whoami();
    useHostSession(session(COOKIE_SESSION, who), signedOut, openSettings);
    return { kind: 'ready', role: who.role, unfinished };
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) return { kind: 'signin' };
    return { kind: 'signin', message: "Couldn't reach the server. Check it's running, then reload this page." };
  }
}

/** Sign in with what was pasted, then start the session. A share key is kept for next time; the admin key never is. */
export async function signIn(pasted: string): Promise<SignIn | { kind: 'ready'; state: HostState }> {
  const r = await ownerClient().signIn(pasted);
  if (r.kind === 'error') return r;
  if (r.kind === 'share') store.set(r.token);
  const state = await startHost();
  if (state.kind !== 'ready') {
    store.drop();
    return { kind: 'error', message: state.kind === 'signin' && state.message ? state.message : "That key didn't open this server. Try again." };
  }
  return { kind: 'ready', state };
}

/** Sign out: the owner's cookie is ended on the server, a guest's key is forgotten in this browser. */
export async function signOut() {
  await signedOut();
  forecastServer.pairing = null;
}
