/** HTML markers: waypoints, the search pin and the "you are here" dot. */
import { iconPath } from '../components/icons';
import { facingLabel, normalizeFacing } from '../lib/facing';
import { iconFor, spotSummary, type Waypoint } from '../lib/markups';

const svg = (name: string, size: number, color: string) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${iconPath(name)}" fill="${color}"/></svg>`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * The facing wedge behind a spot's pin: a 60° cone of the spot's color pointing the way it faces. Drawn pointing up
 * and turned by the facing minus the map's rotation (see turnWedge), so it keeps pointing the same way on the ground.
 */
const wedge = (color: string) =>
  `<span class="wp-facing" aria-hidden="true"><svg viewBox="-50 -50 100 100" width="84" height="84"><path d="M0 0 L-23 -40 A46 46 0 0 1 23 -40 Z" fill="${color}" fill-opacity="0.35" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg></span>`;

/** Turn a spot marker's facing wedge for the map's rotation (degrees clockwise). No wedge: nothing to do. */
export function turnWedge(el: HTMLElement, mapBearing: number) {
  const f = el.dataset.facing;
  const w = el.querySelector<HTMLElement>('.wp-facing');
  if (f === undefined || !w) return;
  w.style.transform = `translate(-50%, -50%) rotate(${Number(f) - mapBearing}deg)`;
}

export function waypointElement(w: Waypoint, onClick: () => void, mapBearing = 0) {
  const ic = iconFor(w.icon);
  const el = document.createElement('button');
  el.className = 'wp-marker';
  const color = esc(w.color || ic.color);
  const facing = normalizeFacing(w.facing);
  el.setAttribute('aria-label', `${w.name}, ${spotSummary(w)}${facing === null ? '' : `, facing ${facingLabel(facing)}`}`);
  el.innerHTML = `<span class="wp-pin" style="background:${color}">${facing === null ? '' : wedge(color)}${svg(ic.icon, 16, '#fff')}</span><span class="wp-label">${esc(w.name)}</span>`;
  if (facing !== null) {
    el.dataset.facing = String(facing);
    turnWedge(el, mapBearing);
  }
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return el;
}

export function searchPinElement(onClick: () => void) {
  const el = document.createElement('button');
  el.className = 'search-pin';
  el.setAttribute('aria-label', 'Search pin');
  el.innerHTML = svg('map-marker', 46, '#d32f2f');
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return el;
}

export function myLocationElement(onClick: () => void) {
  const el = document.createElement('button');
  el.className = 'my-loc';
  el.setAttribute('aria-label', 'Your location');
  el.innerHTML = '<span class="my-loc-arrow"></span><span class="my-loc-dot"></span>';
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return el;
}
