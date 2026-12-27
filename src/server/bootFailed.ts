/** The page shown when the shell can't start: plain words, the reason escaped, and a way back to the old pages. */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function bootFailedHtml(reason: string): string {
  return (
    '<div style="padding:24px;font-family:sans-serif;max-width:560px">' +
    '<h1 style="font-size:20px">This page couldn’t start</h1>' +
    `<p>${esc(reason.slice(0, 300))}</p>` +
    '<p>Reload the page. If it keeps happening, <a href="/old">open the server’s older pages</a>.</p></div>'
  );
}
