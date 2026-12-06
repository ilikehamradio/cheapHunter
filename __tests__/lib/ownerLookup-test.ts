import { buildLookups, parseMailing, parseOwner, type NameOrder } from '../../src/lib/ownerLookup';

const names = (owner: string, owner2?: string | null, order?: NameOrder) =>
  parseOwner(owner, owner2, order).people.map((p) => `${p.first} ${p.last}`);

describe('parseOwner — people', () => {
  // Real owner strings from the state parcel layers.
  test.each<[string, string | null, NameOrder | undefined, string[]]>([
    ['CRAVEN, JASON W (CRAVEN, MARTICA D)', null, undefined, ['Jason Craven', 'Martica Craven']], // NC
    ['KRAMER, CLINTON A', null, undefined, ['Clinton Kramer']], // TX
    ['ADLER MICHAEL C & MICHELLE L', null, undefined, ['Michael Adler', 'Michelle Adler']], // FL
    ['GOLDMAN ALAN B', null, undefined, ['Alan Goldman']], // VT
    ['PEACOCK JOSEPH & VICKIE', null, undefined, ['Joseph Peacock', 'Vickie Peacock']], // AR
    ['JAMES H JACKSON', null, 'first-last', ['James Jackson']], // WI
    ['BONNIE J KRAMER', null, 'first-last', ['Bonnie Kramer']], // WI
    ['HARDIE PAMELA ANN', null, undefined, ['Pamela Hardie']], // TN
    ['KIRBY JAMES T & LILLIAN L & TOMMY KIRBY', null, undefined, ['James Kirby', 'Lillian Kirby', 'Tommy Kirby']], // TN
    ['UPCHURCH, SHERRY B', null, undefined, ['Sherry Upchurch']], // NC
    ['REYES ROBERT/REYES NAOMI', null, undefined, ['Robert Reyes', 'Naomi Reyes']], // CO
    ['LEWIS, WILLIAM A & DIANNA L', null, undefined, ['William Lewis', 'Dianna Lewis']], // MA
    ['PITTS BENJAMIN F JR & SANDRA B', null, undefined, ['Benjamin Pitts', 'Sandra Pitts']], // CT
    ['STEVENS DWAYNE C &/OR SIEGLINDE J', null, undefined, ['Dwayne Stevens', 'Sieglinde Stevens']], // WV
  ])('%s', (owner, owner2, order, expected) => {
    expect(names(owner, owner2, order)).toEqual(expected);
  });

  test('strips ownership-form noise', () => {
    expect(names('SMITH JOHN R ETAL')).toEqual(['John Smith']);
    expect(names('SMITH JOHN ET UX')).toEqual(['John Smith']);
    expect(names('MCDONALD MARY LIFE ESTATE')).toEqual(['Mary McDonald']);
    expect(names('DOE JANE TRUSTEE')).toEqual(['Jane Doe']);
    expect(names('BROWN, ALICE L/E')).toEqual(['Alice Brown']);
  });

  test('suffixes are not mistaken for names', () => {
    expect(names('WILLIAMS ROBERT JR')).toEqual(['Robert Williams']);
    expect(names('WILLIAMS ROBERT III & SUSAN')).toEqual(['Robert Williams', 'Susan Williams']);
  });

  test('owner2 is merged in and duplicates are removed', () => {
    expect(names('SMITH JOHN', 'SMITH JOHN')).toEqual(['John Smith']);
    expect(names('SMITH JOHN', 'JONES MARY')).toEqual(['John Smith', 'Mary Jones']);
  });

  test('slashes inside C/O, L/E, H/W are not co-owner separators', () => {
    expect(names('SMITH JOHN H/W')).toEqual(['John Smith']);
    expect(names('MILLER JASON RAY', 'C/O HARVEY M TEMPLETON')).toHaveLength(2);
  });

  test('c/o lines on owner2 are ignored as names', () => {
    expect(names('MILLER JASON RAY', 'C/O HARVEY M TEMPLETON')).toEqual(['Jason Miller', 'Harvey Templeton']);
  });

  test('caps at three people', () => {
    expect(names('A BOB & C DAN & E FRED & G HAL')).toHaveLength(3);
  });

  test('keeps middle names and title-cases Mc/Mac names', () => {
    const [p] = parseOwner('MCALLISTER, JOHN PAUL').people;
    expect(p).toEqual({ first: 'John', middle: 'Paul', last: 'McAllister', full: 'John Paul McAllister' });
  });

  test('empty or missing owners', () => {
    expect(parseOwner(null)).toEqual({ people: [], entity: null });
    expect(parseOwner('   ', '  ')).toEqual({ people: [], entity: null });
  });
});

describe('parseOwner — businesses, trusts, government', () => {
  test.each([
    ['2B HOLDINGS LLC', '2B Holdings LLC'],
    ['SALT BRANCH HOLDINGS LTD', 'Salt Branch Holdings Ltd'],
    ['JONES FAMILY REVOCABLE TRUST', 'Jones Family Revocable Trust'],
    ['HIWASSEE LAND CO & ETAL', 'Hiwassee Land Co'],
    ['AVIAGEN INC', 'Aviagen Inc'],
    ['SMITH FARMS', 'Smith Farms'],
    ['FIRST BAPTIST CHURCH', 'First Baptist Church'],
    ['STATE OF TENNESSEE', 'State Of Tennessee'],
    ['WHITE COUNTY BOARD OF EDUCATION', 'White County Board Of Education'],
  ])('%s → entity %s', (owner, entity) => {
    const r = parseOwner(owner);
    expect(r.entity).toBe(entity);
    expect(r.people).toEqual([]);
  });

  test('a person whose name merely contains an entity word inside another word is still a person', () => {
    // "INCE" / "COLE" contain INC / CO but not as whole words
    expect(parseOwner('INCE ROBERT').entity).toBeNull();
    expect(parseOwner('COLE, NANCY').people[0].last).toBe('Cole');
  });
});

describe('parseMailing', () => {
  test.each([
    ['4999 JOEL JESSUP RD, SEAGROVE, NC, 27341', { city: 'Seagrove', state: 'NC', zip: '27341' }],
    ['3129 NORTH SHORE DR, STEVENS POINT WI 54481', { city: 'Stevens Point', state: 'WI', zip: '54481' }],
    ['PO BOX 158, PLAINFIELD, VT, 05667-0158', { city: 'Plainfield', state: 'VT', zip: '05667' }],
    ['7555 COTTONWOOD RD, BOZEMAN, MT, 59718-9572', { city: 'Bozeman', state: 'MT', zip: '59718' }],
    ['347 SWEETSPIRE LN, SPARTA TN 38583', { city: 'Sparta', state: 'TN', zip: '38583' }],
    ['2146 MARKET ST , FRIENDSHIP, WI 53934', { city: 'Friendship', state: 'WI', zip: '53934' }],
  ])('%s', (mail, expected) => {
    expect(parseMailing(mail)).toEqual(expected);
  });

  test('a street with no city keeps the state and zip but not a house number as city', () => {
    expect(parseMailing('123 MAIN ST, TN 38583')).toEqual({ city: '', state: 'TN', zip: '38583' });
  });

  test.each([null, undefined, '', 'NO ADDRESS ON FILE', '123 MAIN ST, SPARTA'])('unparseable %p → null', (mail) => {
    expect(parseMailing(mail as string | null | undefined)).toBeNull();
  });
});

describe('buildLookups', () => {
  const person = parseOwner('UPCHURCH, SHERRY B');
  const place = parseMailing('6012 CLINT CAVINESS RD, RAMSEUR, NC, 27316');

  test('people get four lookups each, pre-filled with name and mailing city', () => {
    const groups = buildLookups({ owner: person, place, county: 'Randolph', parcelNo: '7660' });
    const g = groups.find((x) => x.title === 'Sherry B Upchurch')!;
    expect(g.links.map((l) => l.label)).toEqual(['TruePeopleSearch', 'FastPeopleSearch', 'Whitepages', 'Web search']);
    expect(g.links[0].url).toBe('https://www.truepeoplesearch.com/results?name=Sherry%20Upchurch&citystatezip=Ramseur%2C%20NC');
    expect(g.links[1].url).toBe('https://www.fastpeoplesearch.com/name/sherry-upchurch_ramseur-nc');
    expect(g.links[2].url).toBe('https://www.whitepages.com/name/Sherry-Upchurch/Ramseur-NC');
    expect(decodeURIComponent(g.links[3].url)).toContain('"Sherry Upchurch" Ramseur, NC phone');
  });

  test('county records search includes county, state and parcel id', () => {
    const groups = buildLookups({ owner: person, place, county: 'Randolph', parcelNo: '7660' });
    const county = groups[groups.length - 1];
    expect(county.title).toBe('County records');
    expect(decodeURIComponent(county.links[0].url)).toContain('Randolph County NC property records 7660');
  });

  test('without a mailing address, links fall back to the property state and omit the city', () => {
    const groups = buildLookups({ owner: parseOwner('HARDIE PAMELA ANN'), place: null, propertyState: 'TN' });
    const g = groups[0];
    expect(g.links[0].url).toBe('https://www.truepeoplesearch.com/results?name=Pamela%20Hardie&citystatezip=TN');
    expect(g.links[1].url).toBe('https://www.fastpeoplesearch.com/name/pamela-hardie');
    expect(g.links[2].url).toBe('https://www.whitepages.com/name/Pamela-Hardie');
  });

  test('an official record (e.g. Tennessee TPAD) is listed first', () => {
    const groups = buildLookups({
      owner: parseOwner('HARDIE PAMELA ANN'),
      place: null,
      propertyState: 'TN',
      record: { label: 'State tax record (TPAD)', url: 'https://assessment.cot.tn.gov/TPAD/Parcel/GIS?gislink=x' },
    });
    expect(groups[0].title).toBe('Official record');
    expect(groups[0].links[0].url).toContain('assessment.cot.tn.gov');
  });

  test('businesses get registry lookups scoped to the state, not people search', () => {
    const groups = buildLookups({ owner: parseOwner('2B HOLDINGS LLC'), place: parseMailing('7555 COTTONWOOD RD, BOZEMAN, MT, 59718') });
    expect(groups.some((g) => g.links.some((l) => l.label === 'TruePeopleSearch'))).toBe(false);
    const biz = groups.find((g) => g.title === '2B Holdings LLC')!;
    expect(biz.links[0].url).toBe('https://opencorporates.com/companies/us_mt?q=2B%20Holdings%20LLC');
  });

  test('names with special characters are URL-encoded', () => {
    const groups = buildLookups({ owner: parseOwner("O'BRIEN, SEAN"), place: null, propertyState: 'TN' });
    expect(groups[0].links[0].url).toContain("name=Sean%20O'brien");
    expect(groups[0].links[1].url).toBe('https://www.fastpeoplesearch.com/name/sean-o-brien');
  });

  test('every link is https', () => {
    const groups = buildLookups({ owner: person, place, county: 'Randolph', record: { label: 'r', url: 'https://x.gov' } });
    for (const g of groups) for (const l of g.links) expect(l.url).toMatch(/^https:\/\//);
  });
});
