/**
 * The disclaimer users must accept before using the app (and can re-read in Settings).
 * Bump DISCLAIMER_VERSION when the wording changes materially — everyone is asked again.
 */
export const DISCLAIMER_VERSION = 1;

export const DISCLAIMER_TITLE = 'Read before using Cheap Hunter';

export const DISCLAIMER_SECTIONS: { heading: string; body: string }[] = [
  {
    heading: 'Provided as-is, with no warranty',
    body:
      'Cheap Hunter is free software provided "AS IS", without warranty of any kind, express or implied, including any warranty of accuracy, completeness, timeliness, merchantability or fitness for a particular purpose. You use it entirely at your own risk.',
  },
  {
    heading: 'Land and ownership information may be wrong',
    body:
      'Property lines, owner names, mailing addresses, acreage, values and public-land boundaries come from third-party government and public sources. They may be out of date, incomplete, inaccurate or missing, and may be years behind current ownership. Property lines are approximate and are NOT a legal survey; they can be off by many feet or more. Public-land boundaries and access status do not tell you whether hunting, entry or vehicles are allowed.',
  },
  {
    heading: 'You are responsible for permission and the law',
    body:
      'Nothing in this app gives you permission to enter or hunt any land. Always get permission from the actual landowner, confirm boundaries on the ground, and follow all trespass, hunting, fishing, firearm and vehicle laws and regulations, including seasons, licenses, legal shooting hours and any rules of the managing agency. Verify anything important with the county, state agency or landowner.',
  },
  {
    heading: 'Contact and lookup information',
    body:
      'Owner contact details come from public records and from third-party websites the app links to. They may be outdated or belong to someone else. Contact landowners respectfully, and follow any laws on solicitation and privacy.',
  },
  {
    heading: 'Location, navigation, weather and times',
    body:
      'GPS positions, distances, directions, navigation, offline maps, wind, scent cones, weather, sunrise/sunset, legal-light and solunar times may be inaccurate or unavailable. Do not rely on this app for safety, emergencies or to find your way. Carry a map, compass and the means to call for help, and tell someone where you are going.',
  },
  {
    heading: 'No liability',
    body:
      'To the fullest extent permitted by law, the authors and contributors of Cheap Hunter are not liable for any claim, damages, injury, loss, trespass, citation, fine, legal action or other liability of any kind arising from or related to the app or any information in it, whether in contract, tort or otherwise.',
  },
];

export const DISCLAIMER_ACCEPT = 'I understand and agree';
