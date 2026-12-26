/**
 * Safety lint. No script, test, fixture or source file may name an address in the most common real home network
 * (192.168.1.x, the range many routers hand out): a headless run of a script that used one as its "example"
 * asked the real network for it. Examples use 192.168.50.x (answered by the test or the browser driver, never
 * requested for real), the documentation ranges (192.0.2.x, 203.0.113.x) or *.example.com.
 * The address is spelled in pieces here so this file passes its own check.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '../..');
const DIRS = ['scripts', 'tools', 'tests', 'src', 'android/app/src'];
const SKIP = /(^|\/)(node_modules|build|dist|generated|\.gradle)(\/|$)|\.(png|jpe?g|webp|gif|ico|ttf|woff2?|wasm|pbf|jar|zip|keystore)$/i;
const FIRST = 192 * 2 ** 24 + 168 * 2 ** 16 + 1 * 2 ** 8; // the range as one number: FIRST .. FIRST + 255

/** Every way the range can be written that a URL parser would take: dotted, hex, IPv6-mapped, one number, short. */
export function homeNetworkUses(text: string): string[] {
  const hits: string[] = [];
  const dotted = new RegExp(['192', '168', '1', ''].join('\\.') + '\\d', 'g');
  hits.push(...(text.match(dotted) ?? []));
  hits.push(...(text.match(/0x[cC]0[aA]801[0-9a-fA-F]{2}\b/g) ?? []));
  hits.push(...(text.match(/\b[cC]0[aA]8:0?1[0-9a-fA-F]{2}\b/g) ?? []));
  hits.push(...(text.match(/\b0300\.0250\.0*1\.\d+/g) ?? []));
  for (const m of text.match(/\b\d{10}\b/g) ?? []) if (Number(m) >= FIRST && Number(m) <= FIRST + 255) hits.push(m);
  for (const m of text.match(/\b192\.168\.(\d{3,5})\b(?!\.\d)/g) ?? []) {
    const n = Number(m.split('.')[2]);
    if (n >= 256 && n <= 511) hits.push(m);
  }
  return hits;
}

function files(dir: string, out: string[] = []): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return out; // a folder this checkout doesn't have
  }
  for (const n of names) {
    const p = join(dir, n);
    if (SKIP.test(relative(ROOT, p))) continue;
    if (statSync(p).isDirectory()) files(p, out);
    else out.push(p);
  }
  return out;
}

test('the check itself catches every spelling, and leaves other addresses alone (made-up data)', () => {
  const a = ['192', '168', '1'].join('.');
  const bad = [`http://${a}.50`, `${a}.1:8080`, `ws://${a}.255/x`, '0x' + 'C0A8' + '0101', '0x' + 'c0a8' + '01fe', '::ffff:' + 'c0a8' + ':101', '::ffff:' + 'c0a8' + ':0132',
    String(FIRST + 1), String(FIRST + 255), '0300.0250' + '.1.1', '192.168' + '.257', '192.168' + '.511'];
  for (const s of bad) expect(homeNetworkUses(`x ${s} y`), s).not.toEqual([]);
  const fine = ['192.168.50.20', '192.168.10.1', '192.168.100.1', '10.0.0.2', '172.16.5.4', '192.0.2.1', '203.0.113.5', '0xC0A83201', '::ffff:c0a8:3201', '3232248321', String(FIRST - 1), String(FIRST + 256),
    '192.168.12801', '192.168.255', '192.168.512', '1192.168.11', 'version 1.192.168', '', '0300.0250.062.1', '127.0.0.1', '2026-12-26'];
  for (const s of fine) expect(homeNetworkUses(`x ${s} y`), s).toEqual([]);
});

test('no script, test, fixture or source file names an address in 192.168.1.x', () => {
  const found: string[] = [];
  let seen = 0;
  for (const d of DIRS)
    for (const f of files(join(ROOT, d))) {
      seen++;
      const hits = homeNetworkUses(readFileSync(f, 'utf8'));
      if (hits.length) found.push(`${relative(ROOT, f)}: ${[...new Set(hits)].join(', ')}`);
    }
  expect(seen).toBeGreaterThan(200); // the folders were really read
  expect(found).toEqual([]);
});
