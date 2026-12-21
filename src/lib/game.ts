/**
 * Game type and subtype for Harvest and Sighting spots, plus the optional harvest details
 * (time taken, weapon, antler points, weight). One table: add a species or subtype here and the editor,
 * the spot list and sharing pick it up.
 *
 * Ids are stored in the database and in backups, so never rename or reuse one; labels can change.
 */

export type GameSubtype = {
  id: string;
  label: string;
  /** Antlered male: the harvest form offers antler points. */
  antlered?: boolean;
};

export type GameKind = {
  id: string;
  label: string;
  /** Optional: a spot may have the game without a subtype. */
  subtypes: GameSubtype[];
};

/** The "Other" game / weapon: the name is typed in (Waypoint.gameOther / weaponOther). */
export const OTHER_GAME = 'other';
export const OTHER_WEAPON = 'other';

export const GAME: GameKind[] = [
  {
    id: 'deer',
    label: 'Deer',
    subtypes: [
      { id: 'buck', label: 'Buck', antlered: true },
      { id: 'doe', label: 'Doe' },
      { id: 'fawn', label: 'Fawn' },
      { id: 'unknown', label: 'Unknown' },
    ],
  },
  {
    id: 'turkey',
    label: 'Turkey',
    subtypes: [
      { id: 'gobbler', label: 'Gobbler (tom)' },
      { id: 'jake', label: 'Jake' },
      { id: 'hen', label: 'Hen' },
    ],
  },
  {
    id: 'hog',
    label: 'Hog',
    subtypes: [
      { id: 'boar', label: 'Boar' },
      { id: 'sow', label: 'Sow' },
      { id: 'shoat', label: 'Shoat' },
    ],
  },
  {
    id: 'elk',
    label: 'Elk',
    subtypes: [
      { id: 'bull', label: 'Bull', antlered: true },
      { id: 'cow', label: 'Cow' },
      { id: 'calf', label: 'Calf' },
    ],
  },
  {
    id: 'moose',
    label: 'Moose',
    subtypes: [
      { id: 'bull', label: 'Bull', antlered: true },
      { id: 'cow', label: 'Cow' },
      { id: 'calf', label: 'Calf' },
    ],
  },
  {
    id: 'bear',
    label: 'Bear',
    subtypes: [
      { id: 'boar', label: 'Boar' },
      { id: 'sow', label: 'Sow' },
    ],
  },
  { id: 'coyote', label: 'Coyote', subtypes: [] },
  {
    id: 'waterfowl',
    label: 'Waterfowl',
    subtypes: [
      { id: 'duck', label: 'Duck' },
      { id: 'goose', label: 'Goose' },
    ],
  },
  {
    id: 'upland',
    label: 'Upland birds',
    subtypes: [
      { id: 'pheasant', label: 'Pheasant' },
      { id: 'quail', label: 'Quail' },
      { id: 'grouse', label: 'Grouse' },
    ],
  },
  {
    id: 'small',
    label: 'Small game',
    subtypes: [
      { id: 'squirrel', label: 'Squirrel' },
      { id: 'rabbit', label: 'Rabbit' },
    ],
  },
  { id: OTHER_GAME, label: 'Other', subtypes: [] },
];

export const WEAPONS = [
  { id: 'rifle', label: 'Rifle' },
  { id: 'bow', label: 'Bow' },
  { id: 'crossbow', label: 'Crossbow' },
  { id: 'muzzleloader', label: 'Muzzleloader' },
  { id: 'shotgun', label: 'Shotgun' },
  { id: 'handgun', label: 'Handgun' },
  { id: 'other', label: 'Other' },
] as const;

export type WeightUnit = 'lb' | 'kg';

/** Spot types that have a game; only Harvest has the harvest details. */
export const GAME_SPOT_TYPES = ['harvest', 'sighting'];
export const hasGame = (icon: string) => GAME_SPOT_TYPES.includes(icon);
export const hasHarvestDetails = (icon: string) => icon === 'harvest';

/** Game and harvest fields of a spot (all optional: null when not set). */
export type GameFields = {
  game: string | null;
  gameSubtype: string | null;
  /** The typed-in name when game is "Other". */
  gameOther: string | null;
  weapon: string | null;
  /** The typed-in weapon when weapon is "Other". */
  weaponOther: string | null;
  antlerPoints: number | null;
  weight: number | null;
  weightUnit: WeightUnit | null;
  /**
   * When the game was taken (epoch ms, like `created`). Harvest only. A new harvest starts at
   * "now"; harvests saved before this field existed stay empty until the user sets it.
   */
  takenAt: number | null;
};

export const NO_GAME: GameFields = {
  game: null, gameSubtype: null, gameOther: null, weapon: null, weaponOther: null, antlerPoints: null, weight: null, weightUnit: null, takenAt: null,
};

export const gameKind = (id: string | null | undefined) => GAME.find((g) => g.id === id) ?? null;
export const gameSubtype = (game: string | null | undefined, sub: string | null | undefined) =>
  gameKind(game)?.subtypes.find((s) => s.id === sub) ?? null;
/** Antler points apply to this game + subtype (buck, bull). */
export const isAntlered = (game: string | null | undefined, sub: string | null | undefined) => !!gameSubtype(game, sub)?.antlered;
export const weaponLabel = (id: string | null | undefined) => WEAPONS.find((w) => w.id === id)?.label ?? null;

const MAX_OTHER = 60;
const freeText = (s: unknown) => (typeof s === 'string' ? s.trim().slice(0, MAX_OTHER) || null : null);
const MAX_POINTS = 60;
const MAX_WEIGHT = 5000;
/** Years 1900 to 2200: anything else is a damaged or crafted value. */
const MIN_TIME = Date.UTC(1900, 0, 1);
const MAX_TIME = Date.UTC(2200, 0, 1);
const cleanTime = (t: unknown) => (typeof t === 'number' && Number.isFinite(t) && t >= MIN_TIME && t < MAX_TIME ? Math.round(t) : null);

/**
 * A new spot that is (or has just become) a Harvest starts with "now" as the time taken. Never
 * replaces a time it already has, so switching the type away and back keeps what was entered.
 */
export function withDefaultTakenAt<T extends Partial<GameFields>>(icon: string, f: T, now = Date.now()): T {
  return hasHarvestDetails(icon) && f.takenAt == null ? { ...f, takenAt: now } : f;
}

/** Epoch ms -> the value of an <input type="datetime-local"> ("2026-11-14T06:42", local time); '' for none. */
export function toLocalInput(t: number | null | undefined): string {
  if (t == null || !Number.isFinite(t)) return '';
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** An <input type="datetime-local"> value (local time) -> epoch ms; null when empty or not a date. */
export function fromLocalInput(s: string): number | null {
  const m = s.trim().match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  const [y, mo, d, h, mi, sec] = m.slice(1).map((x) => Number(x ?? 0));
  const t = new Date(y, mo - 1, d, h, mi, sec).getTime();
  return Number.isFinite(t) ? t : null;
}

/** "Nov 14, 2026" (local date). */
export const takenDate = (t: number) => new Date(t).toLocaleDateString([], { dateStyle: 'medium' });
/** "Nov 14, 2026, 6:42 AM" (local date and time). */
export const takenDateTime = (t: number) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/**
 * The fields a spot of this type may keep: anything that doesn't apply is cleared (game on a
 * non-game type, harvest details on a sighting, points on a doe, a subtype of another species,
 * unknown ids from a damaged or crafted backup, out-of-range numbers).
 */
export function cleanGame(icon: string, f: Partial<GameFields>): GameFields {
  if (!hasGame(icon)) return { ...NO_GAME };
  // the harvest time doesn't depend on the game: a new harvest has it before a game is picked
  const takenAt = hasHarvestDetails(icon) ? cleanTime(f.takenAt) : null;
  const kind = gameKind(f.game);
  if (!kind) return { ...NO_GAME, takenAt };
  const sub = kind.subtypes.find((s) => s.id === f.gameSubtype) ?? null;
  const other = kind.id === OTHER_GAME ? freeText(f.gameOther) : null;
  const out: GameFields = { ...NO_GAME, game: kind.id, gameSubtype: sub?.id ?? null, gameOther: other, takenAt };
  if (!hasHarvestDetails(icon)) return out;
  out.weapon = WEAPONS.some((w) => w.id === f.weapon) ? f.weapon! : null;
  out.weaponOther = out.weapon === OTHER_WEAPON ? freeText(f.weaponOther) : null;
  const pts = f.antlerPoints;
  out.antlerPoints = sub?.antlered && typeof pts === 'number' && Number.isInteger(pts) && pts >= 0 && pts <= MAX_POINTS ? pts : null;
  const wt = f.weight;
  if (typeof wt === 'number' && Number.isFinite(wt) && wt > 0 && wt <= MAX_WEIGHT) {
    out.weight = Math.round(wt * 10) / 10;
    out.weightUnit = f.weightUnit === 'kg' ? 'kg' : 'lb';
  }
  return out;
}

/** "Deer · Buck", "Other: Bobcat", "Turkey"; '' when no game is set. */
export function gameSummary(f: Partial<GameFields>): string {
  const kind = gameKind(f.game);
  if (!kind) return '';
  if (kind.id === OTHER_GAME) return f.gameOther?.trim() ? `Other: ${f.gameOther.trim()}` : kind.label;
  const sub = gameSubtype(f.game, f.gameSubtype);
  return sub ? `${kind.label} · ${sub.label}` : kind.label;
}

/** "Taken Nov 14, 2026, 6:42 AM · Rifle · 8 points · 180 lb"; '' when none are set. */
export function harvestSummary(f: Partial<GameFields>): string {
  const parts: string[] = [];
  if (f.takenAt != null) parts.push(`Taken ${takenDateTime(f.takenAt)}`);
  const weapon = f.weapon === OTHER_WEAPON && f.weaponOther?.trim() ? `Other: ${f.weaponOther.trim()}` : weaponLabel(f.weapon);
  if (weapon) parts.push(weapon);
  if (f.antlerPoints != null) parts.push(`${f.antlerPoints} ${f.antlerPoints === 1 ? 'point' : 'points'}`);
  if (f.weight != null) parts.push(`${f.weight} ${f.weightUnit ?? 'lb'}`);
  return parts.join(' · ');
}
