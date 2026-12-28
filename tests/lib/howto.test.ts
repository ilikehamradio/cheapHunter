// The How-to search and its bundle: typo-tolerant matching, the bundle up to date with docs/howto/, and the help
// links matching tools/docs/config.mjs.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import config from '../../tools/docs/config.mjs';
import { check, loadDocs, markdown } from '../../tools/docs/lib.mjs';
import { findHowtos, HOWTO_NOTES, HOWTOS, howtoHtml } from '../../src/lib/howto';
import { GUIDE_GITHUB_URL, GUIDE_SITE_URL } from '../../src/lib/guideLinks';
import { distance, makeIndex, search, stem } from '../../src/lib/howtoSearch.js';

const ROOT = join(__dirname, '../..');
const top = (q: string, n = 3) => findHowtos(q).slice(0, n).map((h) => h.slug);

describe('How-to search', () => {
  test('finds what a hunter would type, typos and all', () => {
    expect(top('share a spot')).toContain('share-a-spot');
    expect(top('camra direction')).toContain('set-spot-facing');
    expect(top('gps is wrong', 5)).toEqual(expect.arrayContaining(['check-gps-accuracy']));
    expect(top('property lines')).toContain('show-property-lines');
    expect(top('back up my data')).toContain('back-up-your-data');
    expect(top('upload photos to server')).toContain('upload-photos-to-your-server');
    expect(top('season log')).toContain('view-the-season-log');
    expect(top('selected spot card')).toContain('select-a-spot-on-the-map');
    expect(top('gallery')).toContain('look-through-your-photos-in-the-gallery');
    expect(top('save photos to my phone')).toContain('look-through-your-photos-in-the-gallery');
    expect(top('property owner')).toEqual(expect.arrayContaining(['share-with-the-property-owner', 'look-at-your-property-with-a-key']));
    expect(top('landowner', 5)).toContain('look-at-your-property-with-a-key');
    expect(top('share from my trail camera app')).toContain('upload-photos-to-your-server');
    expect(top('open coordinates')).toContain('open-a-location-someone-sent');
  });
  test('nonsense finds nothing, an empty query finds nothing', () => {
    expect(findHowtos('zzqx wwvy')).toEqual([]);
    expect(findHowtos('   ')).toEqual([]);
  });
  test('words: stems, edit distance with swaps', () => {
    expect(stem('cameras')).toBe(stem('camera'));
    expect(stem('sharing')).toBe(stem('share'));
    expect(stem('faces')).toBe(stem('facing'));
    expect(distance('camra', 'camera')).toBe(1);
    expect(distance('pohto', 'photo')).toBe(1);
    expect(distance('abc', 'xyz', 1)).toBe(2);
  });
  test('the title counts more than the body', () => {
    const idx = makeIndex([
      { slug: 'a', title: 'Something else', summary: '', text: 'about tracks here' },
      { slug: 'b', title: 'Record a track', summary: '', text: '' },
    ]);
    expect(search(idx, 'track')[0].entry.slug).toBe('b');
  });
  test('a title with every word of the query ranks first, above keyword and phrase matches', () => {
    expect(top('move spot', 1)).toEqual(['move-a-spot']);
    const idx = makeIndex([
      { slug: 'kw', title: "Change a spot's coordinates", summary: '', keywords: ['move spot'], synonyms: ['move a spot'], text: '' },
      { slug: 'title', title: 'Move a spot on the map', summary: '', text: '' },
    ]);
    expect(search(idx, 'move spot').map((h) => h.entry.slug)).toEqual(['title', 'kw']);
  });
});

describe('the How-to bundle', () => {
  test('docs/howto/ is valid, and the bundle and the user guide are up to date', () => {
    expect(check(loadDocs(ROOT))).toEqual([]);
    execFileSync(process.execPath, [join(ROOT, 'tools/docs/build.mjs'), '--check'], { cwd: ROOT, stdio: 'pipe' });
  });
  // regression: the build wrote the new bundle before reading the old picture hashes from it, so a re-shot picture
  // never looked changed and the app kept showing the old small copy (32 of them were stale)
  const hasMagick = (() => {
    try {
      execFileSync('magick', ['-version'], { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  })();
  test.skipIf(!hasMagick)('a re-shot picture gets a new small copy in the bundle', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'ch-bundle-'));
    try {
      for (const p of ['tools/docs', 'docs', 'README.md', 'src/generated', 'src/lib/howtoSearch.js', config.bundle.images]) {
        cpSync(join(ROOT, p), join(tmp, p), { recursive: true });
      }
      const pic = 'spot-facing.webp';
      const small = join(tmp, config.bundle.images, pic);
      const before = readFileSync(small);
      // re-shoot it: another screen in its place
      cpSync(join(ROOT, 'docs/images/settings.webp'), join(tmp, 'docs/images', pic));
      execFileSync(process.execPath, [join(tmp, 'tools/docs/build.mjs')], { cwd: tmp, stdio: 'pipe' });
      expect(readFileSync(small).equals(before)).toBe(false);
      expect(readFileSync(small).equals(readFileSync(join(ROOT, config.bundle.images, 'settings.webp')))).toBe(true);
      // and the next build has nothing left to do
      execFileSync(process.execPath, [join(tmp, 'tools/docs/build.mjs'), '--check'], { cwd: tmp, stdio: 'pipe' });
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
  test('every how-to has steps and its picture, and every note it names exists', () => {
    for (const h of HOWTOS) {
      expect(h.html, h.slug).toContain('<img');
      expect(howtoHtml(h, '/b/'), h.slug).not.toContain('{{IMG}}');
      for (const id of h.disclaimers) expect(HOWTO_NOTES[id], `${h.slug}: ${id}`).toBeTruthy();
    }
  });
  test('the help links are the ones in tools/docs/config.mjs', () => {
    expect(GUIDE_SITE_URL).toBe(config.siteUrl);
    expect(GUIDE_GITHUB_URL).toBe(config.guideUrl);
  });
  test('Markdown: lists, links, details, images', () => {
    const html = markdown('1. One **two**\n2. [x](y.md)\n\n<details>\n<summary>More</summary>\n\n- a\n- b\n</details>\n\n![alt](p.webp)', {
      link: (h: string) => `L:${h}`,
    });
    expect(html).toContain('<ol><li>One <strong>two</strong></li><li><a href="L:y.md">x</a></li></ol>');
    expect(html).toContain('<summary>More</summary>');
    expect(html).toContain('<ul><li>a</li><li>b</li></ul>');
    expect(html).toContain('<p class="shot"><img src="p.webp" alt="alt" loading="lazy"></p>');
  });
});
