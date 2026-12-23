// Types for howtoSearch.js (plain JavaScript, shared with the forecast web app and the docs websites).
export interface HowtoSearchEntry {
  slug: string;
  title: string;
  summary: string;
  keywords?: string[];
  synonyms?: string[];
  section?: string;
  text?: string;
}
export interface HowtoIndexDoc<T extends HowtoSearchEntry> {
  entry: T;
  fields: Record<string, string[]>;
  phrases: string[];
}
export function words(text: unknown): string[];
export function stem(w: string): string;
export function distance(a: string, b: string, max?: number): number;
export function makeIndex<T extends HowtoSearchEntry>(entries: T[]): HowtoIndexDoc<T>[];
export function search<T extends HowtoSearchEntry>(index: HowtoIndexDoc<T>[], query: string, limit?: number): { entry: T; score: number }[];
