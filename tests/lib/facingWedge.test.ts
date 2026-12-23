/** The facing wedge on a spot's map marker. */
import { draftWaypoint } from '../../src/lib/markups';
import { turnWedge, waypointElement } from '../../src/map/markers';

test('a spot with a facing gets a wedge turned for the map; one without has none', () => {
  const el = waypointElement({ ...draftWaypoint(-108.45, 33.3, 'camera', 'Test cam'), facing: 90 }, () => {}, 30);
  const wedge = el.querySelector<HTMLElement>('.wp-facing')!;
  expect(wedge).not.toBeNull();
  expect(wedge.style.transform).toBe('translate(-50%, -50%) rotate(60deg)');
  expect(el.getAttribute('aria-label')).toContain('facing E · 90°');
  turnWedge(el, 0);
  expect(wedge.style.transform).toBe('translate(-50%, -50%) rotate(90deg)');
  const plain = waypointElement(draftWaypoint(-108.45, 33.3, 'stand', 'Stand'), () => {});
  expect(plain.querySelector('.wp-facing')).toBeNull();
  turnWedge(plain, 45); // nothing to turn
});
