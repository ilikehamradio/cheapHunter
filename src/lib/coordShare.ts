/**
 * The map's coordinate pill and its share menu: whose coordinates they are must never be in doubt.
 *
 * - Following you (with a GPS fix): the pill shows YOUR position, captioned "You".
 * - Otherwise: it shows the MAP CENTER, captioned "Map center", and a small + marks the center on the map.
 * - The menu shares or copies your position whenever there is a fix (the map center is offered separately, and named),
 *   and with no fix says plainly that it uses the map center.
 */
export type CoordSource = 'me' | 'center';
export type CoordAction =
  | 'photo-me' | 'gallery-me' | 'share-me' | 'copy-me'
  | 'photo-center' | 'gallery-center' | 'share-center' | 'copy-center'
  | 'format';

/** What the pill shows: you when the map follows you and there's a fix, else the map center. */
export function coordSource(following: boolean, haveFix: boolean): CoordSource {
  return following && haveFix ? 'me' : 'center';
}

/** The pill's caption, above the numbers: "(+)" ties the map center to the + drawn on it. */
export const SOURCE_CAPTION: Record<CoordSource, string> = { me: 'You', center: 'Map center (+)' };

/** The share menu: header and options, your position first when there is a fix. */
export function coordMenu(o: { source: CoordSource; haveFix: boolean; meText: string | null; centerText: string; nextFormat: string }) {
  const options: { text: string; value: CoordAction }[] = [];
  if (o.haveFix) {
    options.push(
      { text: 'Take a photo with my position', value: 'photo-me' },
      { text: 'Add my position to a saved photo', value: 'gallery-me' },
      { text: 'Share my position', value: 'share-me' },
      { text: 'Copy my position', value: 'copy-me' },
    );
    // following: the map center is you, nothing more to offer
    if (o.source === 'center') options.push({ text: 'Share the map center (+)', value: 'share-center' }, { text: 'Copy the map center (+)', value: 'copy-center' });
  } else {
    options.push(
      { text: 'Take a photo with the map center', value: 'photo-center' },
      { text: 'Add the map center to a saved photo', value: 'gallery-center' },
      { text: 'Share the map center', value: 'share-center' },
      { text: 'Copy the map center', value: 'copy-center' },
    );
  }
  options.push({ text: `Show as ${o.nextFormat}`, value: 'format' });
  const header = o.haveFix && o.meText
    ? `You: ${o.meText}${o.source === 'center' ? `\nMap center (+): ${o.centerText}` : ''}`
    : `No GPS fix yet. Map center (+): ${o.centerText}`;
  return { header, options };
}
