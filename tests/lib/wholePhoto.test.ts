// A small picture's whole photo (src/server/wholePhoto.ts): the new pages' Things that aren't animals and What changed.
import { openWholePhoto } from '../../src/server/wholePhoto';

const viewer = () => document.querySelector('.hz-viewer');
const pic = () => viewer()!.querySelector('img')!.getAttribute('src');
const says = () => viewer()!.querySelector('.hz-hint')!.textContent;

describe('the whole photo', () => {
  let made: { onload?: () => void; onerror?: () => void; src: string }[];
  beforeEach(() => {
    made = [];
    vi.stubGlobal('Image', class { src = ''; constructor() { made.push(this as never); } });
    document.body.innerHTML = '<button id="b">b</button>';
    document.getElementById('b')!.focus();
  });
  afterEach(() => {
    (viewer()?.querySelector('.hz-x') as HTMLElement | null)?.click();
    vi.unstubAllGlobals();
  });
  test('opens on the small picture, says it is loading, then shows the whole one; the focus goes back', () => {
    openWholePhoto('/small', '/whole');
    expect(pic()).toBe('/small');
    expect(says()).toBe('Loading the whole photo…');
    expect(made[0].src).toBe('/whole');
    made[0].onload!();
    expect(pic()).toBe('/whole');
    expect(says()).toMatch(/zoom/);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(viewer()).toBeNull();
    expect(document.activeElement!.id).toBe('b');
  });
  test('a photo that can’t be opened is said there, and the small picture stays', () => {
    openWholePhoto('/small', '/whole');
    made[0].onerror!();
    expect(pic()).toBe('/small');
    expect(says()).toMatch(/can’t be opened right now/);
  });
  test('closed before it comes, or another one opened: the late answer changes nothing', () => {
    openWholePhoto('/a', '/a-whole');
    openWholePhoto('/b', '/b-whole');
    expect(document.querySelectorAll('.hz-viewer')).toHaveLength(1);
    made[0].onload!();
    made[0].onerror!();
    expect(pic()).toBe('/b');
    expect(says()).toBe('Loading the whole photo…');
  });
});
