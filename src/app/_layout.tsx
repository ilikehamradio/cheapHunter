import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DisclaimerGate } from '../components/Disclaimer';
import { C } from '../components/ui';
import { ensureGlyphs } from '../lib/basemaps';
import { getDb } from '../lib/db';
import { useDownloads } from '../lib/regions';
import { useTracking } from '../lib/tracking';

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        ensureGlyphs();
        await getDb();
        await useDownloads.getState().refresh();
        await useTracking.getState().init();
        setReady(true);
      } catch (e: any) {
        setError(String(e?.message ?? e));
      }
    })();
  }, []);

  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.brand, gap: 12 }}>
        {error ? <Text style={{ color: '#fff', padding: 24 }}>Startup failed: {error}</Text> : <ActivityIndicator color="#fff" />}
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <DisclaimerGate>
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: C.bg },
            headerTintColor: C.ink,
            headerTitleStyle: { fontWeight: '700' },
            contentStyle: { backgroundColor: C.bg },
          }}
        >
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="layers" options={{ title: 'Map Layers', presentation: 'modal' }} />
          <Stack.Screen name="search" options={{ title: 'Search', presentation: 'modal' }} />
          <Stack.Screen name="downloads" options={{ title: 'Offline Areas' }} />
          <Stack.Screen name="parcel/[key]" options={{ title: 'Property' }} />
          <Stack.Screen name="waypoints" options={{ title: 'Waypoints' }} />
          <Stack.Screen name="waypoint/[id]" options={{ title: 'Waypoint' }} />
          <Stack.Screen name="tracks" options={{ title: 'Tracks' }} />
          <Stack.Screen name="conditions" options={{ title: 'Hunt Conditions' }} />
          <Stack.Screen name="contacts" options={{ title: 'Landowner Contacts' }} />
          <Stack.Screen name="sources" options={{ title: 'Data Sources' }} />
          <Stack.Screen name="more" options={{ title: 'Settings & Tools' }} />
          <Stack.Screen name="disclaimer" options={{ title: 'Disclaimer & terms' }} />
        </Stack>
        </DisclaimerGate>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
