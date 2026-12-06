import { ScrollView } from 'react-native';
import { DisclaimerContent } from '../components/Disclaimer';
import { s } from '../components/ui';

/** Read-only copy of the disclaimer the user accepted at first launch. */
export default function DisclaimerScreen() {
  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 40 }}>
      <DisclaimerContent />
    </ScrollView>
  );
}
