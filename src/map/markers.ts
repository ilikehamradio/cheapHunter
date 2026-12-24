/** HTML markers: waypoints, the search pin and the "you are here" dot. */
import { iconPath } from '../components/icons';
import { facingLabel, normalizeFacing } from '../lib/facing';
import { iconFor, spotSummary, type Waypoint } from '../lib/markups';
import { groupLabel, type LabelSide } from './stacking';

const svg = (name: string, size: number, color: string) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${iconPath(name)}" fill="${color}"/></svg>`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function waypointElement(w: Waypoint, onClick: () => void) {
  const ic = iconFor(w.icon);
  const el = document.createElement('button');
  el.className = 'wp-marker';
  const color = esc(w.color || ic.color);
  // the field-of-view cone is drawn on the map itself (map/layers.ts facingLayers)
  const facing = normalizeFacing(w.facing);
  const rest = `${spotSummary(w)}${facing === null ? '' : `, facing ${facingLabel(facing)}`}`;
  el.dataset.ariaRest = rest;
  el.setAttribute('aria-label', `${w.name}, ${rest}`);
  el.innerHTML = `<span class="wp-pin" style="background:${color}">${svg(ic.icon, 16, '#fff')}</span><span class="wp-label">${esc(w.name)}</span>`;
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return el;
}

/**
 * Highlight the selected spot's marker: a larger pin in a white and dark double ring with a slow pulse, and its label on
 * a dark chip, so it reads over satellite imagery and over pale topo maps alike. Drawn above the other markers.
 */
export function setMarkerSelected(el: HTMLElement, on: boolean) {
  el.classList.toggle('selected', on);
  el.setAttribute('aria-pressed', String(on));
  el.style.zIndex = on ? '2' : '';
}


/**
 * A group badge for spots stacked on screen (see map/stacking.ts): a dark pin with the count and a "3 spots" label.
 * A tap opens "Which spot?" (it doesn't reach the map below).
 */
export function groupElement(names: string[], onClick: () => void) {
  const el = document.createElement('button');
  el.className = 'wp-marker wp-group';
  el.setAttribute('aria-label', `${groupLabel(names.length)}: ${names.join(', ')}`);
  el.innerHTML = `<span class="wp-pin wp-group-pin">${names.length}</span><span class="wp-label">${groupLabel(names.length)}</span>`;
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return el;
}

/** A spot's label and screen-reader name follow its name (the quick edit's rename, live). */
export function setMarkerName(el: HTMLElement, name: string) {
  const label = el.querySelector('.wp-label');
  if (label && label.textContent !== name) {
    label.textContent = name;
    el.setAttribute('aria-label', `${name}, ${el.dataset.ariaRest ?? ''}`);
  }
}

/** Hide a marker that's inside a group badge, or show it again. */
export function setMarkerStacked(el: HTMLElement, on: boolean) {
  el.classList.toggle('stacked', on);
}

/**
 * Show a marker's label on a side of its pin (see placeLabels: under it, or beside or above it where that's taken),
 * or hide it where it collides on every side (`false`; the pin stays). `true` is under the pin. `short`: in its short
 * form, smaller and cut with "…" (the full name stays in the marker's screen-reader name and shows on tap).
 */
export function setLabelShown(el: HTMLElement, on: boolean | LabelSide, short = false) {
  const side = on === true ? 'below' : on;
  el.classList.toggle('label-off', !side);
  el.classList.toggle('lbl-short', !!side && short);
  for (const s of ['right', 'left', 'above'] as const) el.classList.toggle(`lbl-${s}`, side === s);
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
