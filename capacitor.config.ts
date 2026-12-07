import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.cheaphunter.app',
  appName: 'Cheap Hunter',
  webDir: 'dist',
  android: {
    // live-reload dev server is plain http on the LAN
    allowMixedContent: true,
  },
  plugins: {
    // Icons for a light app until lib/theme.ts sets them from Settings → Appearance.
    // (Not 'DEFAULT': that follows the phone's dark mode even when the app is light, which
    // made the 2/3-button nav buttons white on light screens.)
    SystemBars: {
      style: 'LIGHT',
    },
    CapacitorSQLite: {
      androidIsEncryption: false,
      iosIsEncryption: false,
    },
  },
};

// `CAP_SERVER_URL=http://<lan-ip>:5173 npx cap run android` loads the Vite dev server (live reload).
if (process.env.CAP_SERVER_URL) config.server = { url: process.env.CAP_SERVER_URL, cleartext: true };

export default config;
