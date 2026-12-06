import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DISCLAIMER_ACCEPT, DISCLAIMER_SECTIONS, DISCLAIMER_TITLE, DISCLAIMER_VERSION } from '../lib/legal';
import { useSettings } from '../lib/settings';
import { Button, C, Icon } from './ui';

/** The disclaimer text (used by the first-launch gate and the Settings page). */
export function DisclaimerContent() {
  return (
    <View style={styles.content}>
      {DISCLAIMER_SECTIONS.map((s) => (
        <View key={s.heading} style={styles.section}>
          <Text style={styles.heading}>{s.heading}</Text>
          <Text style={styles.body}>{s.body}</Text>
        </View>
      ))}
      <Text style={styles.license}>Cheap Hunter is licensed under the GNU General Public License v3 or later.</Text>
    </View>
  );
}

/** True once persisted settings are loaded, so we don't flash the gate on every launch. */
function useSettingsHydrated() {
  return useSyncExternalStore(
    (onChange) => useSettings.persist.onFinishHydration(onChange),
    () => useSettings.persist.hasHydrated(),
    () => false,
  );
}

/**
 * Blocks the app until the current disclaimer version has been accepted.
 * The accept button unlocks after scrolling to the end.
 */
export function DisclaimerGate({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const hydrated = useSettingsHydrated();
  const accepted = useSettings((s) => s.acceptedDisclaimerVersion);
  const set = useSettings((s) => s.set);
  const [readToEnd, setReadToEnd] = useState(false);

  if (!hydrated) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={C.brand} />
      </View>
    );
  }
  if (accepted >= DISCLAIMER_VERSION) return <>{children}</>;

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 40) setReadToEnd(true);
  };

  return (
    <View style={[styles.gate, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}>
      <View style={styles.titleRow}>
        <Icon name="alert-outline" size={28} color={C.accent} />
        <Text style={styles.title}>{DISCLAIMER_TITLE}</Text>
      </View>
      <ScrollView
        style={styles.scroll}
        onScroll={onScroll}
        // flings don't always deliver a final onScroll; these always carry the resting position
        onScrollEndDrag={onScroll}
        onMomentumScrollEnd={onScroll}
        scrollEventThrottle={16}
        // a short screen may show everything without scrolling
        onContentSizeChange={(_w, h) => h < 600 && setReadToEnd(true)}
        testID="disclaimer-scroll"
      >
        <DisclaimerContent />
      </ScrollView>
      <Button
        title={readToEnd ? DISCLAIMER_ACCEPT : 'Scroll to the end to continue'}
        icon={readToEnd ? 'check' : 'chevron-double-down'}
        disabled={!readToEnd}
        onPress={() => set({ acceptedDisclaimerVersion: DISCLAIMER_VERSION })}
        style={{ marginHorizontal: 16, marginTop: 10 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg },
  gate: { flex: 1, backgroundColor: C.bg },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingBottom: 8 },
  title: { fontSize: 22, fontWeight: '800', color: C.ink, flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 16, gap: 16 },
  section: { gap: 4 },
  heading: { fontSize: 16, fontWeight: '800', color: C.ink },
  body: { fontSize: 15, lineHeight: 22, color: C.ink },
  license: { fontSize: 13, color: C.sub, marginTop: 4 },
});
