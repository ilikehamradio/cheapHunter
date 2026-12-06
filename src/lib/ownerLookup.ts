/**
 * Turns an assessor owner string (e.g. "CRAVEN, JASON W (CRAVEN, MARTICA D)") into
 * people / business names, and builds lookups on public sites for phone & email.
 *
 * Government parcel data only carries the owner name and mailing address (both
 * stored offline). Phone numbers and emails aren't public land records, so we
 * hand off to public people-search / business-registry sites with the name and
 * mailing city pre-filled, rather than scraping them.
 */

export type OwnerPerson = { first: string; middle: string; last: string; full: string };

export type ParsedOwner = {
  people: OwnerPerson[];
  /** Set when the owner is a company, trust, church, government, etc. */
  entity: string | null;
};

export type MailingPlace = { city: string; state: string; zip: string };

export type LookupLink = { label: string; sub: string; url: string; icon: string };
export type LookupGroup = { title: string; links: LookupLink[] };

const ENTITY_RE =
  /\b(L\.?L\.?C|INC|INCORPORATED|CORP|CORPORATION|COMPANY|CO|LP|LLP|LTD|TRUST|TRUSTS|FARMS?|RANCH(ES)?|PARTNERS(HIP)?|HOLDINGS?|PROPERTIES|PROPERTY|INVESTMENTS?|ENTERPRISES?|ASSOC(IATION)?|CHURCH|MINISTRIES|BANK|CLUB|LAND|TIMBER|DEVELOPMENT|CITY OF|COUNTY OF|STATE OF|UNITED STATES|USA|BOARD|DEPT|DEPARTMENT|AUTHORITY|DISTRICT|SCHOOL|CEMETERY|HEIRS|ESTATE OF)\b/i;

/** Ownership-form noise that isn't part of anyone's name. */
const NOISE_RE =
  /\b(ET\s*AL|ET\s*UX|ET\s*VIR|ETAL|ETUX|JTWROS|JT\s*TEN|TEN\s*COM|TIC|H\/?W|W\/?H|L\/?E|LIFE\s*EST(ATE)?|TRUSTEES?|TRSTE?E?S?|TR|C\/O|ATTN|REV(OCABLE)?|LIV(ING)?|FAM(ILY)?)\b\.?/gi;

const titleCase = (s: string) =>
  s.toLowerCase().replace(/\b([a-z])([a-z']*)/g, (_, a: string, b: string) => a.toUpperCase() + b).replace(/\bMc([a-z])/g, (_, c: string) => `Mc${c.toUpperCase()}`).replace(/(\d)([a-z])/g, (_, d: string, c: string) => d + c.toUpperCase());

export type NameOrder = 'last-first' | 'first-last';

function parsePerson(raw: string, order: NameOrder, sharedLast?: string): OwnerPerson | null {
  // "C/O HARVEY M TEMPLETON": care-of names are written first-last
  const firstLastHint = /^\s*C\/O\b/i.test(raw);
  const s = raw.replace(NOISE_RE, ' ').replace(/[.]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  let first = '', middle = '', last = '';
  if (s.includes(',')) {
    // LAST, FIRST M
    const [l, rest] = s.split(',', 2).map((x) => x.trim());
    const parts = (rest ?? '').split(' ').filter(Boolean);
    last = l;
    first = parts[0] ?? '';
    middle = parts.slice(1).join(' ');
  } else {
    const core = s.split(' ').filter((p) => p && !/^(JR|SR|II|III|IV)$/i.test(p));
    if (sharedLast && (core.length === 1 || (core.length === 2 && core[1].length === 1))) {
      // second owner listed by first name only: "SMITH JOHN & MARY", "ADLER MICHAEL C & MICHELLE L"
      first = core[0];
      middle = core[1] ?? '';
      last = sharedLast;
    } else if (core.length === 1) {
      last = core[0];
    } else if (sharedLast && core.length >= 2 && core[core.length - 1].toUpperCase() === sharedLast.toUpperCase()) {
      // co-owner written FIRST LAST with the shared surname at the end: "... & TOMMY KIRBY"
      first = core[0];
      middle = core.slice(1, -1).join(' ');
      last = core[core.length - 1];
    } else if (order === 'first-last' || firstLastHint || (core.length === 3 && core[1].length === 1 && core[2].length > 1)) {
      // FIRST M LAST — a lone middle initial in the middle means first-last order even in
      // LAST FIRST layers (there the initial comes last: "GOLDMAN ALAN B"); c/o lines too.
      // FIRST [M] LAST
      first = core[0];
      middle = core.length > 2 ? core.slice(1, -1).join(' ') : '';
      last = core[core.length - 1];
    } else {
      // LAST FIRST [M] — the usual assessor format when there's no comma
      last = core[0];
      first = core[1];
      middle = core.slice(2).join(' ');
    }
  }
  if (!first && !last) return null;
  first = titleCase(first);
  middle = titleCase(middle);
  last = titleCase(last);
  return { first, middle, last, full: [first, middle, last].filter(Boolean).join(' ') };
}

export function parseOwner(owner: string | null | undefined, owner2?: string | null, order: NameOrder = 'last-first'): ParsedOwner {
  const raw = [owner ?? '', owner2 ?? ''].join(' & ').trim();
  if (!raw.replace(/&/g, '').trim()) return { people: [], entity: null };
  if (ENTITY_RE.test(owner ?? '')) {
    const entity = titleCase((owner ?? '').replace(/\b(ET\s*AL|ETAL|ET\s*UX|ETUX|ET\s*VIR)\b\.?/gi, ' ').replace(/\s+/g, ' ').replace(/[\s&,]+$/, '').trim()).replace(/\bLlc\b/g, 'LLC').replace(/\bInc\b/g, 'Inc');
    return { people: [], entity };
  }
  // "CRAVEN, JASON W (CRAVEN, MARTICA D)" / "SMITH JOHN & MARY" / "A B & C D"
  // Co-owners are joined with "&", "AND", ";" or (Colorado) "/" between full words — but not
  // the slash in C/O, L/E or H/W, which has single letters on either side.
  const chunks = raw
    .replace(/[()]/g, ' & ')
    .replace(/\s*(?:&|\bAND)\s*\/\s*OR\b/gi, ' & ') // "&/OR", "AND/OR"
    .replace(/(?<=[A-Z]{2})\s*\/\s*(?=[A-Z]{2})/gi, ' & ')
    .split(/\s*(?:&|\bAND\b|;)\s*/i)
    .filter((c) => c.trim());
  const people: OwnerPerson[] = [];
  for (const c of chunks) {
    const p = parsePerson(c, order, people[0]?.last);
    if (p && !people.some((x) => x.full === p.full)) people.push(p);
  }
  return { people: people.slice(0, 3), entity: null };
}

const STATE_RE = /\b([A-Z]{2})[\s,]+(\d{5})(?:-?\d{4})?\s*$/i;

/** Pull city/state/zip from a joined mailing address. */
export function parseMailing(mail: string | null | undefined): MailingPlace | null {
  if (!mail) return null;
  const m = mail.trim().match(STATE_RE);
  if (!m) return null;
  const before = mail.slice(0, m.index).replace(/[\s,]+$/, '');
  const city = before.split(',').map((x) => x.trim()).filter(Boolean).pop() ?? '';
  // "3129 NORTH SHORE DR, STEVENS POINT" -> city is after the last comma; guard against a street-only segment
  const cityClean = /^\d/.test(city) ? '' : city;
  return { city: titleCase(cityClean), state: m[1].toUpperCase(), zip: m[2] };
}

const enc = encodeURIComponent;
const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function buildLookups(opts: {
  owner: ParsedOwner;
  place: MailingPlace | null;
  /** Two-letter state of the property itself (fallback when there's no mailing address). */
  propertyState?: string;
  county?: string | null;
  parcelNo?: string | null;
  /** The parcel's official online record (e.g. Tennessee TPAD), listed first. */
  record?: { label: string; url: string } | null;
}): LookupGroup[] {
  const groups: LookupGroup[] = [];
  const st = opts.place?.state || opts.propertyState || '';
  if (opts.record) {
    groups.push({
      title: 'Official record',
      links: [{ label: opts.record.label, sub: 'Owner mailing address, values, sales', url: opts.record.url, icon: 'bank-outline' }],
    });
  }
  const cityState = [opts.place?.city, st].filter(Boolean).join(', ');

  for (const p of opts.owner.people) {
    if (!p.first || !p.last) continue;
    const name = `${p.first} ${p.last}`;
    const links: LookupLink[] = [
      {
        label: 'TruePeopleSearch',
        sub: 'Free · phone, email, relatives',
        url: `https://www.truepeoplesearch.com/results?name=${enc(name)}${cityState ? `&citystatezip=${enc(cityState)}` : ''}`,
        icon: 'account-search-outline',
      },
      {
        label: 'FastPeopleSearch',
        sub: 'Free · phone, address history',
        url: `https://www.fastpeoplesearch.com/name/${slug(name)}${opts.place?.city && st ? `_${slug(opts.place.city)}-${st.toLowerCase()}` : ''}`,
        icon: 'account-search-outline',
      },
      {
        label: 'Whitepages',
        sub: 'Basic listing free',
        url: `https://www.whitepages.com/name/${enc(`${p.first}-${p.last}`)}${opts.place?.city && st ? `/${enc(`${opts.place.city.replace(/ /g, '-')}-${st}`)}` : ''}`,
        icon: 'book-open-outline',
      },
      {
        label: 'Web search',
        sub: `"${name}" ${cityState} phone`,
        url: `https://www.google.com/search?q=${enc(`"${name}" ${cityState} phone`)}`,
        icon: 'magnify',
      },
    ];
    groups.push({ title: p.full, links });
  }

  if (opts.owner.entity) {
    const e = opts.owner.entity;
    groups.push({
      title: e,
      links: [
        {
          label: 'Business registration',
          sub: 'OpenCorporates · registered agent & officers',
          url: `https://opencorporates.com/companies${st ? `/us_${st.toLowerCase()}` : ''}?q=${enc(e)}`,
          icon: 'domain',
        },
        {
          label: 'Secretary of State lookup',
          sub: `${st || 'State'} business search · agent contact`,
          url: `https://www.google.com/search?q=${enc(`${st} secretary of state business search "${e}"`)}`,
          icon: 'bank-outline',
        },
        {
          label: 'Web search',
          sub: `"${e}" phone contact`,
          url: `https://www.google.com/search?q=${enc(`"${e}" ${cityState} phone`)}`,
          icon: 'magnify',
        },
      ],
    });
  }

  const recordQ = [opts.county ? `${opts.county} County` : '', st, 'property records', opts.parcelNo ?? ''].filter(Boolean).join(' ');
  groups.push({
    title: 'County records',
    links: [
      {
        label: 'County assessor / recorder',
        sub: 'Deeds, tax bills, sometimes owner phone',
        url: `https://www.google.com/search?q=${enc(recordQ)}`,
        icon: 'file-document-outline',
      },
    ],
  });
  return groups;
}
