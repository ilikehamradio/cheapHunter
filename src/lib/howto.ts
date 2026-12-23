/**
 * The How-to bundle (src/generated/howto.json, made by tools/docs/build.mjs from docs/howto/*.md): every how-to's
 * steps and pictures, inside the app so the How-to screen works with no signal.
 */
import data from '../generated/howto.json';
import { makeIndex, search } from './howtoSearch.js';

export interface Howto {
  slug: string;
  title: string;
  summary: string;
  keywords: string[];
  synonyms: string[];
  section: string;
  image: string;
  disclaimers: string[];
  text: string;
  html: string;
}
export interface HowtoNote {
  title: string;
  short: string;
  html: string;
}

export const HOWTOS = data.howtos as Howto[];
export const HOWTO_SECTIONS = data.sections as string[];
export const HOWTO_NOTES = data.disclaimers as Record<string, HowtoNote>;
/** The docs website (searchable How-tos and the user guide), and the user guide on GitHub (its fallback). */
export const GUIDE_SITE = data.site as string;
export const GUIDE_GITHUB = data.guide as string;

const index = makeIndex(HOWTOS);

/** The how-tos for what someone typed, best first (typos are fine). */
export function findHowtos(query: string, limit = 25): Howto[] {
  return search(index, query, limit).map((h) => h.entry);
}

export function howto(slug: string): Howto | undefined {
  return HOWTOS.find((h) => h.slug === slug);
}

/** A how-to's HTML with its pictures pointed at the app's own copies (public/howto/). */
export function howtoHtml(h: Howto, base = import.meta.env.BASE_URL): string {
  return h.html.replace(/\{\{IMG\}\}([\w.-]+?)\.(webp|png|jpe?g)/g, (_, name) => `${base}howto/${name}.webp`);
}
export function noteHtml(html: string, base = import.meta.env.BASE_URL): string {
  return html.replace(/\{\{IMG\}\}([\w.-]+?)\.(webp|png|jpe?g)/g, (_, name) => `${base}howto/${name}.webp`);
}
