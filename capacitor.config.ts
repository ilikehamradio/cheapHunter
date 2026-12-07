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
    // The app's screens are light, so the status bar and the 2/3-button nav bar always get
    // dark icons. ('DEFAULT' follows the phone's dark mode: white buttons on the light screens.)
    // Android draws a translucent scrim behind the button nav bar, keeping it readable over dark maps.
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
