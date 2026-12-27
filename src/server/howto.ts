/**
 * How to, in the server's pages: the server's own how-tos (the file its usual How-to page reads, static/howto.json,
 * with its pictures in static/howto/), searched and shown here so nothing leaves the new pages. It works without
 * internet. The file is the server's, but its HTML is still cleaned before it is shown: only plain text tags, links
 * to other how-tos or https pages, and pictures from the server's own how-to folder get through.
 */
import { getJson } from '../lib/platform/http';
import { makeIndex, search, type HowtoIndexDoc } from '../lib/howtoSearch.js';

export const HOWTO_ROUTES = ['GET /static/{name}', 'GET /static/howto/{name}'] as const;

export type Howto = { slug: string; title: string; summary: string; keywords: string[]; synonyms: string[]; section: string; text: string; html: string; notes: string[] };
export type HowtoNote = { title: string; short: string; html: string };
export type Howtos = { list: Howto[]; sections: string[]; notes: Record<string, HowtoNote>; site: string; index: HowtoIndexDoc<Howto>[] };

const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {});
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const text = (v: unknown, max = 300): string => (typeof v === 'string' ? v.slice(0, max) : '');
const SLUG = /^[a-z0-9][a-z0-9-]{0,99}$/;
const words = (v: unknown) => arr(v).map((x) => text(x, 80)).filter(Boolean).slice(0, 60);

export function normalizeHowtos(raw: unknown): Howtos {
  const r = obj(raw), seen = new Set<string>();
  const list: Howto[] = arr(r.howtos)
    .map(obj)
    .filter((h) => SLUG.test(text(h.slug)) && text(h.title).trim() && !seen.has(h.slug) && seen.add(h.slug))
    .slice(0, 1000)
    .map((h) => ({ slug: h.slug, title: text(h.title, 200), summary: text(h.summary, 600), keywords: words(h.keywords), synonyms: words(h.synonyms), section: text(h.section, 80) || 'More', text: text(h.text, 60000), html: text(h.html, 200000), notes: arr(h.disclaimers).map((x) => text(x, 60)).filter((x) => SLUG.test(x)).slice(0, 20) }));
  const notes: Record<string, HowtoNote> = {};
  for (const [k, v] of Object.entries(obj(r.disclaimers)).slice(0, 200)) {
    const n = obj(v);
    if (SLUG.test(k) && text(n.title).trim()) notes[k] = { title: text(n.title, 200), short: text(n.short, 1000), html: text(n.html, 20000) };
  }
  const named = arr(r.sections).map((s) => text(s, 80)).filter(Boolean);
  const sections = [...new Set([...named, ...list.map((h) => h.section)])].filter((s) => list.some((h) => h.section === s));
  return { list, sections, notes, site: /^https:\/\/[^\s"'<>]+$/.test(text(r.site, 300)) ? text(r.site, 300) : '', index: makeIndex(list) };
}

export const findHowtos = (h: Howtos, query: string, limit = 25): Howto[] => search(h.index, query, limit).map((x) => x.entry);

const KEEP = new Set(['P', 'STRONG', 'EM', 'B', 'I', 'CODE', 'PRE', 'OL', 'UL', 'LI', 'DETAILS', 'SUMMARY', 'BR', 'BLOCKQUOTE', 'H2', 'H3', 'H4', 'KBD', 'SPAN', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'LINK', 'META', 'SVG', 'MATH', 'TEMPLATE', 'NOSCRIPT', 'VIDEO', 'AUDIO']);
const PICTURE = /^(?:\{\{IMG\}\}|static\/howto\/)([\w-][\w.-]{0,119}?)\.(?:webp|png|jpe?g)$/;

/**
 * A how-to's HTML, cleaned: a short list of text tags without their attributes; a link only to another how-to (it
 * opens here) or to an https page (a new tab, with no referrer); a picture only from the server's how-to folder.
 * Anything else is dropped (scripts, styles, forms, frames) or kept as its plain text.
 */
export function cleanHtml(html: string, base: string): string {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html');
  const out = document.implementation.createHTMLDocument('');
  const copy = (from: Node, to: Element, depth: number) => {
    for (const n of Array.from(from.childNodes)) {
      if (n.nodeType === 3) to.appendChild(out.createTextNode(n.textContent ?? ''));
      if (n.nodeType !== 1 || depth > 40) continue;
      const e = n as Element, tag = e.tagName.toUpperCase();
      if (DROP.has(tag)) continue;
      if (tag === 'IMG') {
        const m = PICTURE.exec(e.getAttribute('src') ?? '');
        if (!m) continue;
        const img = out.createElement('img');
        img.setAttribute('src', `/static/howto/${m[1]}.webp`);
        img.setAttribute('alt', (e.getAttribute('alt') ?? '').slice(0, 400));
        img.setAttribute('loading', 'lazy');
        to.appendChild(img);
        continue;
      }
      let el: Element;
      if (tag === 'A') {
        const slug = e.getAttribute('data-howto') ?? '', href = e.getAttribute('href') ?? '';
        el = out.createElement(SLUG.test(slug) || /^https:\/\/[^\s"'<>]+$/.test(href) ? 'a' : 'span');
        if (SLUG.test(slug)) {
          el.setAttribute('href', `${base.replace(/\/+$/, '')}/howto/${slug}`);
          el.setAttribute('data-howto', slug);
        } else if (el.tagName === 'A') {
          el.setAttribute('href', href);
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener noreferrer');
        }
      } else if (KEEP.has(tag)) {
        el = out.createElement(tag.toLowerCase());
        if (tag === 'OL' && /^\d{1,3}$/.test(e.getAttribute('start') ?? '')) el.setAttribute('start', e.getAttribute('start') as string);
        if (tag === 'P' && e.getAttribute('class') === 'shot') el.setAttribute('class', 'shot');
      } else {
        copy(e, to, depth + 1); // a tag that isn't in the list: its words stay
        continue;
      }
      copy(e, el, depth + 1);
      to.appendChild(el);
    }
  };
  const box = out.createElement('div');
  copy(doc.body, box, 0);
  return box.innerHTML;
}

export const loadHowtos = async (base: string): Promise<Howtos> => normalizeHowtos(await getJson(`${base.replace(/\/+$/, '')}/static/howto.json`, { timeoutMs: 30000 }));
