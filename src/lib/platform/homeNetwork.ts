/**
 * Address checks for servers you pair with.
 *
 * isHomeHost / riskOf: is the host a home-network IP literal (or "localhost")? Plain http there gets a mild warning;
 * anywhere else a strong one. Home means only these IP literals:
 *   IPv4 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, loopback 127.0.0.0/8, link-local 169.254.0.0/16
 *   IPv6 loopback ::1, link-local fe80::/10, unique-local fc00::/7
 * Everything else is "public": public IPs, every other host name (192.168.50.1.example.com, nas.local mDNS names),
 * CGNAT / Tailscale 100.64.0.0/10, IPv4-mapped IPv6 ([::ffff:192.168.50.1]).
 *
 * Addresses are parsed as numbers, never matched as text prefixes. IPv4 must be plain dotted decimal exactly as
 * typed: hex, octal, decimal-integer and short forms (0xC0A83201, 3232248321, 0300.0250.062.1, 192.168.12801) are
 * refused, because the browser and the phone's native HTTP stack don't agree on what they mean. Addresses with a
 * user name or password (user@host) are refused outright.
 */

/** Dotted-decimal IPv4 → four octets, or null. No leading zeros, no other forms. */
export function parseIPv4(s: string): [number, number, number, number] | null {
  const m = /^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.exec(s);
  if (!m) return null;
  const o = m.slice(1).map(Number) as [number, number, number, number];
  return o.every((n) => n <= 255) ? o : null;
}

/** IPv6 text (no brackets, no zone) → eight 16-bit groups, or null. Accepts a trailing dotted IPv4. */
export function parseIPv6(s: string): number[] | null {
  if (!/^[0-9a-f:.]+$/i.test(s) || s.includes(':::')) return null;
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const groups = (part: string): number[] | null => {
    if (part === '') return [];
    const out: number[] = [];
    const items = part.split(':');
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (i === items.length - 1 && it.includes('.')) {
        const v4 = parseIPv4(it);
        if (!v4) return null;
        out.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
      } else if (/^[0-9a-f]{1,4}$/i.test(it)) out.push(parseInt(it, 16));
      else return null;
    }
    return out;
  };
  const head = groups(halves[0]);
  const tail = halves.length === 2 ? groups(halves[1]) : [];
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const fill = 8 - head.length - tail.length;
  return fill >= 1 ? [...head, ...Array(fill).fill(0), ...tail] : null;
}

function homeIPv4([a, b]: number[]): boolean {
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a === 127 || (a === 169 && b === 254);
}

function homeIPv6(g: number[]): boolean {
  const loopback = g.slice(0, 7).every((x) => x === 0) && g[7] === 1;
  return loopback || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xfe00) === 0xfc00;
}

/** A host name as the URL parser gives it (IPv6 in brackets): is it a home-network IP literal, or "localhost"? */
export function isHomeHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === 'localhost') return true;
  if (h.startsWith('[') && h.endsWith(']')) {
    const g = parseIPv6(h.slice(1, -1));
    return !!g && homeIPv6(g);
  }
  const v4 = parseIPv4(h);
  return !!v4 && homeIPv4(v4);
}

/** The host exactly as written in an absolute URL (no user info allowed), or null. */
function rawHost(url: string): string | null {
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#\\]*)/i.exec(url);
  if (!m || m[1].includes('@')) return null;
  const auth = m[1];
  if (auth.startsWith('[')) {
    const end = auth.indexOf(']');
    return end < 0 ? null : auth.slice(0, end + 1);
  }
  const colon = auth.lastIndexOf(':');
  return colon < 0 ? auth : auth.slice(0, colon);
}

export type UrlProblem = 'not-a-url' | 'scheme' | 'user-info' | 'backslash' | 'disguised-host';

/**
 * Parse an absolute http(s) URL, refusing the forms parsers disagree about: backslashes (WHATWG reads them as /),
 * user info (user@host hides the real host), and hosts not written the way the parser reads them (hex, octal,
 * integer or short IPv4 such as 0xC0A83201 or 192.168.12801). The browser and the phone's native HTTP stack could
 * otherwise connect to different places.
 */
export function inspectUrl(url: string): { ok: true; url: URL } | { ok: false; problem: UrlProblem } {
  if (url.includes('\\')) return { ok: false, problem: 'backslash' };
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, problem: 'not-a-url' };
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, problem: 'scheme' };
  if (u.username || u.password) return { ok: false, problem: 'user-info' };
  const raw = rawHost(url);
  if (raw === null) return { ok: false, problem: 'user-info' };
  if (raw.startsWith('[')) {
    // IPv6: any spelling of the same address (::1 or 0:0:0:0:0:0:0:1)
    const a = parseIPv6(raw.slice(1, -1)),
      b = parseIPv6(u.hostname.slice(1, -1));
    if (!a || !b || a.some((x, i) => x !== b[i])) return { ok: false, problem: 'disguised-host' };
  } else if (raw.toLowerCase() !== u.hostname.toLowerCase()) return { ok: false, problem: 'disguised-host' };
  return { ok: true, url: u };
}

/** How risky plain http to this host is: 'home' for home-network IP literals and localhost, 'public' for everything else. */
export function riskOf(hostname: string): 'home' | 'public' {
  return isHomeHost(hostname) ? 'home' : 'public';
}
