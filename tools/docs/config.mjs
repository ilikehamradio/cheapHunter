// What tools/docs/build.mjs needs to know about this repo (the rest of tools/docs/ is the same in both projects).
export default {
  name: 'Cheap Hunter',
  repo: 'ilikehamradio/cheapHunter',
  branch: 'master',
  /** The docs website (GitHub Pages, .github/workflows/web.yml puts it under the web app). */
  siteUrl: 'https://ilikehamradio.github.io/cheapHunter/guide/',
  /** The user guide on GitHub: the fallback when the website can't be reached. */
  guideUrl: 'https://github.com/ilikehamradio/cheapHunter/blob/master/docs/user-guide.md',
  /** The search code, also copied into the website. */
  searchModule: 'src/lib/howtoSearch.js',
  /** The How-to bundle inside the app (works offline): its data, and copies of its pictures (720 px: sharp when zoomed). */
  bundle: { json: 'src/generated/howto.json', images: 'public/howto', width: 720, quality: 55 },
  site: {
    exclude: ['docs/STATE_COVERAGE.md'],
    /** The screenshots are phone screens: shown at about phone size. */
    shots: 'phone',
    nav: [],
    lead: 'Type what you want to do, and the matching how-to opens with its steps and a picture of the screen. Works for the Android app and the web app.',
    example: 'share a spot, gps is wrong, property lines',
    footer:
      'Cheap Hunter is free, open-source software (GPL-3.0-or-later), provided as-is with no warranty. Property lines are approximate and not a survey; nothing here gives permission to enter or hunt any land. Always check your state’s regulations.',
  },
};
