// Keeps this computer's folders out of the guide pictures (guide-screenshots.mjs). The forecast demo server reads
// its made-up photos from a throwaway folder (under the temporary folder, which can sit in the home folder), and
// its pages show that folder. In a picture it reads as a Docker install's folders do: /photos and /data.

/** The demo server's folders as a picture shows them, longest first: [the real folder, what is shown]. */
export function shownPaths(work) {
  return [
    [`${work}/fc-drive/CheapHunter/photos`, '/photos'],
    [`${work}/fc-models`, '/data/models'],
    [`${work}/fc-drive/CheapHunter`, '/data'],
    [`${work}/fc-drive`, '/drive'],
    [work, '/data'],
  ];
}

/** Text with the demo server's folders swapped for the shown ones. */
export function scrubText(text, work) {
  return shownPaths(work).reduce((t, [real, shown]) => t.split(real).join(shown), text);
}

/** The first of this computer's folders that the text still shows (the work, temporary or home folder), or null. */
export function leakedPath(text, folders) {
  return folders.filter((f) => f && f !== '/').find((f) => text.includes(f)) ?? null;
}
