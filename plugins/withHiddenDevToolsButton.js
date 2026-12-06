// Hides the Expo dev client's floating "tools" (gear) button by default on Android.
// It only exists in development builds and sat on top of the map's search bar.
// The dev menu is still available: Ctrl+M in the emulator, or shake a real phone.
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

module.exports = function withHiddenDevToolsButton(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, 'EXDevMenuShowFloatingActionButton', 'false');
    return cfg;
  });
};
