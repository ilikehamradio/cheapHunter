import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DisclaimerContent, DisclaimerGate } from '../../src/components/Disclaimer';
import { DISCLAIMER_SECTIONS, DISCLAIMER_VERSION } from '../../src/lib/legal';
import { useSettings } from '../../src/lib/settings';

const metrics = { frame: { x: 0, y: 0, width: 400, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const gate = () => (
  <SafeAreaProvider initialMetrics={metrics}>
    <DisclaimerGate>
      <Text>THE APP</Text>
    </DisclaimerGate>
  </SafeAreaProvider>
);

const scrollToEnd = () =>
  fireEvent.scroll(screen.getByTestId('disclaimer-scroll'), {
    nativeEvent: { layoutMeasurement: { height: 800 }, contentOffset: { y: 2000 }, contentSize: { height: 2800 } },
  });

beforeEach(async () => {
  await act(async () => {
    await useSettings.persist.rehydrate();
    useSettings.getState().set({ acceptedDisclaimerVersion: 0 });
  });
});

test('the disclaimer says the essentials plainly', () => {
  const all = DISCLAIMER_SECTIONS.map((s) => `${s.heading} ${s.body}`).join(' ');
  for (const phrase of ['AS IS', 'without warranty', 'out of date', 'NOT a legal survey', 'permission', 'not liable', 'at your own risk']) {
    expect(all).toContain(phrase);
  }
});

test('blocks the app until accepted; accept unlocks only after scrolling to the end', async () => {
  await render(gate());
  await screen.findByText('Read before using Cheap Hunter');
  expect(screen.queryByText('THE APP')).toBeNull();

  // locked until read to the end
  fireEvent.press(screen.getByText('Scroll to the end to continue'));
  expect(useSettings.getState().acceptedDisclaimerVersion).toBe(0);
  expect(screen.queryByText('THE APP')).toBeNull();

  scrollToEnd();
  fireEvent.press(await screen.findByText('I understand and agree'));
  expect(useSettings.getState().acceptedDisclaimerVersion).toBe(DISCLAIMER_VERSION);
  await screen.findByText('THE APP');
});

test('once accepted, the app opens straight away', async () => {
  await act(async () => useSettings.getState().set({ acceptedDisclaimerVersion: DISCLAIMER_VERSION }));
  await render(gate());
  await screen.findByText('THE APP');
  expect(screen.queryByText('Read before using Cheap Hunter')).toBeNull();
});

test('accepting an older version asks again', async () => {
  await act(async () => useSettings.getState().set({ acceptedDisclaimerVersion: DISCLAIMER_VERSION - 1 }));
  await render(gate());
  await waitFor(() => expect(screen.getByText('Read before using Cheap Hunter')).toBeTruthy());
});

test('the Settings page shows every section', async () => {
  await render(<DisclaimerContent />);
  for (const s of DISCLAIMER_SECTIONS) expect(screen.getByText(s.heading)).toBeTruthy();
  expect(screen.getByText(/GNU General Public License v3/)).toBeTruthy();
});
