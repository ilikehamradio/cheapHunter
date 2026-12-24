/**
 * The disclaimer users must accept before using the app (and can re-read on the More page).
 * Bump DISCLAIMER_VERSION when the wording changes materially — everyone is asked again.
 */
export const DISCLAIMER_VERSION = 4;

export const DISCLAIMER_TITLE = 'Read before using Cheap Hunter';

export const DISCLAIMER_SECTIONS: { heading: string; body: string }[] = [
  {
    heading: 'Provided as-is, with no warranty or guarantee of any kind',
    body:
      'Cheap Hunter is free software provided "AS IS" and "AS AVAILABLE", with all faults, without warranty or guarantee of any kind, express, implied or statutory, including any warranty of accuracy, correctness, completeness, reliability, timeliness, availability, title, non-infringement, merchantability or fitness for a particular purpose. No information shown by the app, and nothing anyone says about it, creates any warranty. Every piece of information in the app may be wrong. You use it entirely at your own risk, and you alone are responsible for any decision or action you take based on it.',
  },
  {
    heading: 'Land information may be wrong',
    body:
      'Property lines, parcel numbers, acreage and public-land boundaries come from third-party government and public sources that Cheap Hunter does not control, check or correct. They may be out of date, incomplete, inaccurate, mismatched or missing. Data saved on your phone for offline use can be older still. Property lines are approximate and are NOT a legal survey; they can be off by many feet, or by a whole parcel, and may be drawn on the wrong side of a road, fence or creek. Public-land boundaries and access status do not tell you whether hunting, entry, camping or vehicles are allowed. Only a licensed surveyor, the official county records and the managing agency can tell you where a line actually is.',
  },
  {
    heading: 'You are responsible for permission and the law',
    body:
      'Nothing in this app gives you permission to enter, cross or hunt any land, and nothing in it is legal advice. Always get permission from the actual landowner (in writing where your state requires it), confirm boundaries on the ground, obey posted signs and paint, and follow all trespass, hunting, fishing, firearm, vehicle and privacy laws and regulations, including seasons, bag limits, licenses, legal shooting hours, safety zones and the rules of any managing agency. "The app showed it" is not a defense. Verify anything important with the county, the state agency or the landowner before you rely on it.',
  },
  {
    heading: 'Who owns the land',
    body:
      'Cheap Hunter never keeps or shows who owns private land from land records; anything you type or attach in the permission tracker is saved on your phone and in backups you make. The official record button opens the official county or state record site (some are run by the office\'s vendor) in your browser; Cheap Hunter is not affiliated with or endorsed by those offices or their vendors, does not control what they show, and their records may be out of date. Always confirm ownership with the county (the assessor, recorder or register of deeds) before you ask for permission or rely on it. Ask for permission respectfully and lawfully: do not harass, stalk or threaten anyone.',
  },
  {
    heading: 'Location, navigation, weather and times',
    body:
      'GPS positions, compass headings, map rotation, distances, directions, navigation, tracks, spots, offline maps, wind, scent cones, weather, sunrise/sunset, legal-light and solunar times may be inaccurate, late or unavailable, especially with poor signal, under tree cover, near metal or when the phone is low on battery. Do not rely on this app for safety, emergencies, shooting decisions or to find your way. Carry a paper map, a compass and the means to call for help, tell someone where you are going, and check official sources for weather and legal hours.',
  },
  {
    heading: 'Shared coordinates, photos and the web app',
    body:
      'Coordinates, photos and links you share are stamped with whatever the app shows at the time, which may be wrong; double-check before anyone relies on them. Anything you share leaves the app and is out of Cheap Hunter\'s control: think before sharing locations or photos of private land or people. The web-app version runs in your browser, which may clear its saved data, block location or behave differently from the phone apps.',
  },
  {
    heading: 'No liability',
    body:
      'To the fullest extent permitted by law, the authors, contributors and distributors of Cheap Hunter are not liable for any claim, damages (direct, indirect, incidental, special, consequential, exemplary or punitive), injury, death, property damage, loss of data, trespass, citation, fine, arrest, lawsuit or other liability of any kind arising from or related to the app, any information in it, any linked third-party site, or your use of any of them, whether in contract, tort (including negligence), strict liability or otherwise, even if told such harm was possible. Where the law does not allow a full exclusion, total liability is limited to the amount you paid for the app, which is zero.',
  },
  {
    heading: 'Independent project',
    body:
      'Cheap Hunter is an independent project, not affiliated with or endorsed by USGS, the National Weather Service, OpenStreetMap, any state wildlife or GIS agency, county, or the sites it links to. Their names appear only to say where data comes from or where a link goes.',
  },
  {
    heading: 'Your responsibility',
    body:
      'You agree that you use Cheap Hunter voluntarily and assume all risks of doing so, including the risk that any information in it is wrong. To the fullest extent permitted by law, you agree to indemnify and hold harmless its authors, contributors and distributors from any claim, loss or expense (including legal fees) arising from your use of the app or your violation of any law or anyone\'s rights. If any part of this disclaimer is unenforceable, the rest still applies. These terms may change in later versions; you will be asked to accept them again.',
  },
];

export const DISCLAIMER_ACCEPT = 'I understand and agree';
