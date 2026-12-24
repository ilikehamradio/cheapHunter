/**
 * PAD-US agency codes -> display names and map colors. Colors follow the
 * conventions hunters know from BLM/USFS paper maps.
 */

export const LAND_COLORS: Record<string, string> = {
  blm: '#F4D35E',
  usfs: '#6FB35A',
  nps: '#A07CC5',
  fws: '#F29E4C',
  fed: '#D4A373',
  dod: '#E07A7A',
  state: '#4EA5E0',
  trust: '#8FD3F2',
  local: '#C9A0DC',
  ngo: '#9CC59C',
  tribal: '#B08968',
  other: '#B8B8B8',
  private: '#E4572E',
};

export const LAND_LABELS: Record<string, string> = {
  blm: 'Bureau of Land Management',
  usfs: 'U.S. Forest Service',
  nps: 'National Park Service',
  fws: 'U.S. Fish & Wildlife Service',
  fed: 'Other Federal',
  dod: 'Department of Defense',
  state: 'State Land',
  trust: 'State Trust Land',
  local: 'County / City / District',
  ngo: 'Non-profit / Conservancy',
  tribal: 'Tribal',
  other: 'Other / Unknown',
  private: 'Tax parcel (property lines)',
};

export const MANAGER_NAMES: Record<string, string> = {
  BLM: 'Bureau of Land Management',
  USFS: 'U.S. Forest Service',
  NPS: 'National Park Service',
  FWS: 'U.S. Fish & Wildlife Service',
  USACE: 'U.S. Army Corps of Engineers',
  USBR: 'Bureau of Reclamation',
  BOR: 'Bureau of Reclamation',
  DOD: 'Department of Defense',
  DOE: 'Department of Energy',
  TVA: 'Tennessee Valley Authority',
  NRCS: 'Natural Resources Conservation Service',
  ARS: 'Agricultural Research Service',
  BIA: 'Bureau of Indian Affairs',
  NOAA: 'NOAA',
  OTHF: 'Other Federal',
  SDC: 'State Dept. of Conservation',
  SDNR: 'State Dept. of Natural Resources',
  SDOL: 'State Dept. of Land',
  SFW: 'State Fish & Wildlife',
  SLB: 'State Land Board',
  SPR: 'State Parks & Recreation',
  OTHS: 'Other State',
  SDA: 'State Dept. of Agriculture',
  CITY: 'City',
  CNTY: 'County',
  REG: 'Regional Agency',
  RWD: 'Regional Water District',
  NGO: 'Non-governmental Organization',
  PVT: 'Private',
  TRIB: 'Tribal',
  UNK: 'Unknown',
  UNKL: 'Unknown Local',
  JNT: 'Joint',
};

export const ACCESS_LABELS: Record<string, string> = {
  OA: 'Open Access',
  RA: 'Restricted Access',
  XA: 'Closed',
  UK: 'Unknown Access',
};

/** PAD-US designation codes (Des_Tp) in plain words. Codes not listed are shown as the source wrote them. */
export const DESIGNATION_NAMES: Record<string, string> = {
  NF: 'National Forest',
  NG: 'National Grassland',
  NP: 'National Park',
  NM: 'National Monument',
  NWR: 'National Wildlife Refuge',
  NRA: 'National Recreation Area',
  NCA: 'National Conservation Area',
  WA: 'Wilderness Area',
  WSA: 'Wilderness Study Area',
  ACEC: 'Area of Critical Environmental Concern',
  MIL: 'Military land',
  PUB: 'Public land (BLM)',
  SP: 'State Park',
  SCA: 'State Conservation Area',
  SREC: 'State Recreation Area',
  SW: 'State Wilderness',
  LP: 'Local Park',
  LCA: 'Local Conservation Area',
  LREC: 'Local Recreation Area',
};

/** "National Forest" for "NF"; anything else as it came. */
export const designationName = (code: string) => DESIGNATION_NAMES[code.trim().toUpperCase()] ?? code;

export function publicLandClass(managerName?: string | null, managerType?: string | null): string {
  const m = (managerName ?? '').toUpperCase();
  const t = (managerType ?? '').toUpperCase();
  if (m === 'BLM') return 'blm';
  if (m === 'USFS') return 'usfs';
  if (m === 'NPS') return 'nps';
  if (m === 'FWS') return 'fws';
  if (m === 'DOD') return 'dod';
  if (t === 'FED') return 'fed';
  if (m === 'SLB' || m === 'SDOL') return 'trust';
  if (t === 'STAT') return 'state';
  if (t === 'LOC' || t === 'DIST') return 'local';
  if (t === 'NGO') return 'ngo';
  if (t === 'TRIB') return 'tribal';
  return 'other';
}
