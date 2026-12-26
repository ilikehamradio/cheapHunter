// The guide pictures never show a folder of this computer (scripts/dev/guideShotPaths.mjs): the forecast demo
// server's throwaway folders read as a Docker install's, and anything left over is caught.
import { leakedPath, scrubText, shownPaths } from '../../scripts/dev/guideShotPaths.mjs';

const HOME = '/home/someone';
const cases = [
  ['/tmp/ch-guide-shots-slQe8M', '/tmp'], // the default temporary folder
  [`${HOME}/.cache/work/ch-guide-shots-Ab12Cd`, `${HOME}/.cache/work`], // TMPDIR inside the home folder
];

describe.each(cases)('guide shot folders (%s)', (work, tmp) => {
  const folders = [work, tmp, HOME];

  test("the demo server's photo folder reads as /photos, as the server's Status card writes it", () => {
    const card = `Photo source Folder on this server: ${work}/fc-drive/CheapHunter/photos Last check Wed Dec 23`;
    expect(leakedPath(card, folders)).not.toBeNull(); // what the old picture showed
    const shown = scrubText(card, work);
    expect(shown).toBe('Photo source Folder on this server: /photos Last check Wed Dec 23');
    expect(leakedPath(shown, folders)).toBeNull();
  });

  test('every folder under the work folder is swapped, the longest first', () => {
    const text = [`${work}/fc-drive/CheapHunter/photos/creek`, `${work}/fc-models/embedder.onnx`, `${work}/fc-drive/CheapHunter/forecast.db`, `${work}/fc-drive`, `${work}/none.conf`].join(' | ');
    expect(scrubText(text, work)).toBe('/photos/creek | /data/models/embedder.onnx | /data/forecast.db | /drive | /data/none.conf');
    // a folder is never swapped before one inside it
    const reals = shownPaths(work).map(([real]) => real);
    reals.forEach((r, n) => expect(reals.slice(n + 1).some((later) => later.startsWith(`${r}/`))).toBe(false));
  });

  test('a folder the swap does not know still stops the shot: another temporary folder, the home folder', () => {
    expect(leakedPath(scrubText(`saved to ${tmp}/other-run/x.zip`, work), folders)).toBe(tmp);
    expect(leakedPath(scrubText(`${HOME}/Pictures/trailcam`, work), folders)).toBe(HOME);
  });

  test('ordinary text and the shown paths are fine', () => {
    expect(leakedPath('Folder on this server: /photos · /data/models · http://192.168.50.50', folders)).toBeNull();
    expect(leakedPath('', folders)).toBeNull();
    expect(leakedPath('anything', ['', '/'])).toBeNull(); // an unset folder never matches everything
  });
});
