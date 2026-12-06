// App version: CI sets APP_VERSION=1.0.<run number> on every push to master and publishes
// that build as a GitHub Release (what Obtainium follows). Local builds use package.json.
const pkg = require('./package.json');

/** 1.2.3 → 1002003, so every release has a higher Android versionCode (needed for updates). */
function versionCode(version) {
  const [major, minor, patch] = version.split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  if (minor > 999 || patch > 999) throw new Error(`Version ${version}: minor/patch must be < 1000`);
  return major * 1_000_000 + minor * 1_000 + patch;
}

// CI sets APP_VERSION per build (1.0.<run number>) so every push to master is a newer release.
const version = process.env.APP_VERSION || pkg.version;

module.exports = ({ config }) => ({
  ...config,
  version,
  android: { ...config.android, versionCode: versionCode(version) },
});
module.exports.versionCode = versionCode;
