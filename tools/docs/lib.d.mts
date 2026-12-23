// Types for lib.mjs (plain JavaScript, so the build runs on Node.js alone): only what the tests use.
export interface Docs {
  root: string;
  howtos: { slug: string; file: string; meta: Record<string, unknown>; body: string; hasMeta: boolean }[];
  sections: string[];
  intro: string;
  end: string;
  disclaimers: { intro: string; list: { id: string | null; title: string; short: string | null; md: string }[] };
}
export function loadDocs(root: string): Docs;
export function check(docs: Docs, opts?: { root?: string }): string[];
export function markdown(md: string, opts?: { link?: (href: string) => string | { href: string; attrs?: string }; img?: (src: string) => string; headingIds?: boolean; shift?: number }): string;
