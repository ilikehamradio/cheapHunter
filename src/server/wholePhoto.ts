import { openImageZoom, type ImageZoom } from '../lib/imageZoom.js';

let viewer: ImageZoom | null = null;

/**
 * The whole photo a small picture was cut from, large, with the thing in it outlined. It opens at once on the small
 * picture, the whole photo takes its place when it's in, and a photo that can't be opened is said there. ✕, Esc and
 * Back close it, and the focus goes back to what was tapped.
 */
export function openWholePhoto(small: string, whole: string): void {
  viewer?.close();
  const v = openImageZoom(small, 'The whole photo', { history: true, onClose: () => (viewer = null) });
  viewer = v;
  v.say('Loading the whole photo…');
  const im = new Image();
  im.onload = () => {
    if (!v.isOpen()) return;
    v.show(im.src);
    v.say('');
  };
  im.onerror = () => v.isOpen() && v.say('The whole photo can’t be opened right now. This is just the part around it.');
  im.src = whole;
}
