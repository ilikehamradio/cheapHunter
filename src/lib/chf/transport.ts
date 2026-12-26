/**
 * How a request to a CheapHunter Forecast server carries who is asking. One place for both shells:
 *
 * - bearer: the phone app (native HTTP stack) and the web build on another site. The key goes in
 *   `Authorization: Bearer <key>`, never in an address.
 * - cookie: the app served by the forecast server from its own origin (the "server shell"), signed in as the owner.
 *   The browser holds the server's httpOnly, SameSite=Strict `chf_token` cookie; JavaScript never sees the key, so
 *   no key is kept in this page's storage. A session is marked by an empty token (COOKIE_SESSION).
 *
 * A guest (a share key) on the server shell is a bearer session too: its key is sent as a header with
 * `credentials: 'omit'` (platform/http.getImage), so the owner's cookie never rides along with a guest's request.
 */

/** The token value that means "signed in with the server's own cookie" (server shell, owner only). */
export const COOKIE_SESSION = '';

export const isCookieSession = (token: string | null | undefined) => token === COOKIE_SESSION;

/**
 * Sent on every cookie-session request: same-origin JSON only, so another site can't make the browser send a
 * request the server takes as the owner's (with SameSite=Strict and JSON bodies, an extra layer).
 */
export const SHELL_HEADER = 'X-CheapHunter-Shell';

/** The headers for a JSON request with this session's credentials. */
export function authHeaders(token: string): Record<string, string> {
  if (isCookieSession(token)) return { Accept: 'application/json', [SHELL_HEADER]: '1' };
  return { Authorization: `Bearer ${token}`, Accept: 'application/json' };
}

/** The same without Accept (photos and other non-JSON answers). */
export function keyHeaders(token: string): Record<string, string> {
  if (isCookieSession(token)) return { [SHELL_HEADER]: '1' };
  return { Authorization: `Bearer ${token}` };
}
