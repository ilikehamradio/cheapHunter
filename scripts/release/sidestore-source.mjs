#!/usr/bin/env node
/**
 * Writes the SideStore / AltStore source (feed) for a release to stdout.
 * SideStore checks this file for updates; CI attaches it to every GitHub release, so
 * https://github.com/<repo>/releases/latest/download/sidestore-source.json always has the newest .ipa.
 *
 *   node scripts/release/sidestore-source.mjs 1.0.42 cheap-hunter-1.0.42.ipa > sidestore-source.json
 */
import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';

const [version, ipa] = process.argv.slice(2);
if (!version || !ipa) {
  console.error('usage: sidestore-source.mjs <version> <ipa>');
  process.exit(2);
}
const repo = process.env.GITHUB_REPOSITORY || 'ilikehamradio/cheapHunter';
const raw = `https://raw.githubusercontent.com/${repo}/master`;

// usage descriptions shown by SideStore before install, straight from Info.plist
const plist = readFileSync(new URL('../../ios/App/App/Info.plist', import.meta.url), 'utf8');
const privacy = {};
for (const m of plist.matchAll(/<key>(NS\w+UsageDescription)<\/key>\s*<string>([^<]*)<\/string>/g)) privacy[m[1]] = m[2];

const description =
  'Offline hunting map built on free public land records: property lines and owner names, public hunting land, ' +
  'waypoints, tracks, landowner permission slips and terrain-aware navigation — all on your phone, no subscription.';

const source = {
  name: 'Cheap Hunter',
  identifier: 'com.cheaphunter.source',
  subtitle: 'Offline hunting map',
  description,
  iconURL: `${raw}/assets/icon.png`,
  website: `https://github.com/${repo}`,
  tintColor: '#2f5d3a',
  apps: [
    {
      name: 'Cheap Hunter',
      bundleIdentifier: 'com.cheaphunter.app',
      developerName: 'Cheap Hunter',
      subtitle: 'Offline hunting map',
      localizedDescription: description,
      iconURL: `${raw}/assets/icon.png`,
      tintColor: '#2f5d3a',
      category: 'utilities',
      versions: [
        {
          version,
          buildVersion: version.split('.').pop(),
          date: new Date().toISOString(),
          localizedDescription: `Cheap Hunter ${version}. Release notes: https://github.com/${repo}/releases/tag/v${version}`,
          downloadURL: `https://github.com/${repo}/releases/download/v${version}/${basename(ipa)}`,
          size: statSync(ipa).size,
          minOSVersion: '15.0',
        },
      ],
      appPermissions: { entitlements: [], privacy },
    },
  ],
  news: [],
};

process.stdout.write(JSON.stringify(source, null, 2) + '\n');
