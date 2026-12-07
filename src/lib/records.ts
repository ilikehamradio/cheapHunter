import type { FeatureRow } from './db';
import type { DataSource } from './sources';

/** Link to the parcel's official online record, when its source provides one. */
export function recordLink(f: FeatureRow, src: DataSource | null): { label: string; url: string } | null {
  if (!src?.recordLinkField || !f.attrs) return null;
  const url = JSON.parse(f.attrs)[src.recordLinkField];
  return typeof url === 'string' && /^https:\/\//.test(url) ? { label: src.recordLinkLabel ?? 'Official parcel record', url } : null;
}

const money = (v: number | null) => (v ? `$${Math.round(v).toLocaleString()}` : null);
export { money };

/** A polite, pre-addressed hunting permission request. */
export function permissionLetter(f: FeatureRow, from: string) {
  const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  return `${date}

${f.owner ?? 'Landowner'}
${(f.mail ?? '').split(', ').join('\n')}

Dear ${f.owner ?? 'Landowner'},

My name is ${from || '[your name]'}, and I'm a local hunter. I'm writing to respectfully ask for permission to hunt on your property${f.site ? ` at ${f.site}` : ''}${f.parcel_no ? ` (parcel ${f.parcel_no})` : ''}${f.acres ? `, about ${f.acres.toFixed(0)} acres` : ''}.

I am a licensed, safety-certified hunter. I follow all game laws, respect property and livestock, close every gate I open, pack out everything I bring in, and will only park and access where you say. I'm happy to sign a liability release, provide references, and share any game or help with work around the property.

If you're open to it, I'd welcome the chance to meet and talk about any rules or limits you'd like. Even if the answer is no, thank you for your time.

Phone: [your phone]
Email: [your email]

Sincerely,
${from || '[your name]'}
`;
}
