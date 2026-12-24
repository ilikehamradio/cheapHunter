// After a long-press opens the new spot screen, the finger's lift must not tap a button on it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GHOST_AFTER_LIFT_MS, GHOST_MAX_MS, swallowGhostTap } from '../../src/lib/ghostTap';

describe('swallowGhostTap', () => {
  let btn: HTMLButtonElement;
  let clicks = 0;
  beforeEach(() => {
    vi.useFakeTimers();
    clicks = 0;
    btn = document.createElement('button');
    btn.addEventListener('click', () => clicks++);
    document.body.appendChild(btn);
  });
  afterEach(() => {
    btn.remove();
    vi.useRealTimers();
  });

  it('drops the click that comes with the lift, then lets taps through again', () => {
    swallowGhostTap();
    document.dispatchEvent(new Event('touchend'));
    btn.click(); // the ghost tap
    expect(clicks).toBe(0);
    vi.advanceTimersByTime(GHOST_AFTER_LIFT_MS + 1);
    btn.click(); // a real tap afterwards
    expect(clicks).toBe(1);
  });

  it('never blocks taps for long, even if no lift is seen', () => {
    swallowGhostTap();
    vi.advanceTimersByTime(GHOST_MAX_MS + 1);
    btn.click();
    expect(clicks).toBe(1);
  });

  it('is used by the map long-press', async () => {
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('src/views/MapPage.vue', 'utf8')).toMatch(/swallowGhostTap\(\);\s*void dropAt\(at\);/);
  });
});
