import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  addPermissionDoc, deletePermissionDoc, listPermissionDocs, sharePermissionDoc, type PermissionDoc,
} from '../lib/markups';
import { Button, C, Icon, s } from './ui';

const isPdf = (d: PermissionDoc) => d.mime === 'application/pdf';

/**
 * Written-permission attachments for a parcel: photo of a signed slip, a screenshot
 * of an email/text, or a PDF. Stored in app storage, so they're available offline.
 */
export function PermissionDocs({ featureKey, owner, onChange }: { featureKey: string; owner: string | null; onChange?: () => void }) {
  const [docs, setDocs] = useState<PermissionDoc[]>([]);
  const [viewing, setViewing] = useState<PermissionDoc | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    listPermissionDocs(featureKey).then(setDocs);
  }, [featureKey]);
  useEffect(load, [load]);

  const attach = async (items: { uri: string; mime?: string | null; name?: string | null }[]) => {
    if (!items.length) return;
    setBusy(true);
    try {
      for (const it of items) await addPermissionDoc(featureKey, owner, it);
      load();
      onChange?.();
    } catch (e: any) {
      Alert.alert('Could not attach', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const takePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return Alert.alert('Camera permission needed', 'Allow camera access to photograph a permission slip.');
    const res = await ImagePicker.launchCameraAsync({ quality: 0.85 });
    if (!res.canceled) await attach(res.assets.map((a) => ({ uri: a.uri, mime: a.mimeType, name: a.fileName })));
  };

  const pickImages = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert('Photo access needed', 'Allow photo access to attach a screenshot of an email or text.');
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9, allowsMultipleSelection: true, selectionLimit: 10 });
    if (!res.canceled) await attach(res.assets.map((a) => ({ uri: a.uri, mime: a.mimeType, name: a.fileName })));
  };

  const pickPdf = async () => {
    try {
      const res = await File.pickFileAsync({ mimeTypes: ['application/pdf'] });
      if (!res.canceled) await attach([{ uri: res.result.uri, mime: 'application/pdf', name: res.result.name }]);
    } catch (e: any) {
      Alert.alert('Could not open file', e?.message ?? String(e));
    }
  };

  const remove = (d: PermissionDoc) =>
    Alert.alert('Delete this document?', 'It will be removed from this phone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deletePermissionDoc(d);
          setViewing(null);
          load();
          onChange?.();
        },
      },
    ]);

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>Written permission</Text>
      {docs.length ? (
        <View style={styles.grid}>
          {docs.map((d) => (
            <Pressable
              key={d.id}
              style={styles.tile}
              onPress={() => (isPdf(d) ? sharePermissionDoc(d) : setViewing(d))}
              onLongPress={() => remove(d)}
              accessibilityLabel={isPdf(d) ? `PDF ${d.name ?? ''}` : 'Permission photo'}
            >
              {isPdf(d) ? (
                <View style={styles.pdf}>
                  <Icon name="file-pdf-box" size={34} color="#c62828" />
                  <Text style={styles.pdfName} numberOfLines={2}>{d.name ?? 'PDF'}</Text>
                </View>
              ) : (
                <Image source={{ uri: d.uri }} style={styles.thumb} contentFit="cover" />
              )}
              <Text style={styles.date}>{new Date(d.created).toLocaleDateString()}</Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={s.muted}>Keep proof with you: photograph a signed permission slip, or attach a screenshot of the email or text. Saved on this phone, works offline.</Text>
      )}
      <View style={styles.buttons}>
        <Button title="Camera" kind="secondary" icon="camera-outline" onPress={takePhoto} loading={busy} style={styles.btn} />
        <Button title="Photos" kind="secondary" icon="image-multiple-outline" onPress={pickImages} disabled={busy} style={styles.btn} />
        <Button title="PDF" kind="secondary" icon="file-pdf-box" onPress={pickPdf} disabled={busy} style={styles.btn} />
      </View>
      {docs.length ? <Text style={[s.muted, { fontSize: 12 }]}>Tap to view · long-press to delete</Text> : null}
      <DocViewer doc={viewing} onClose={() => setViewing(null)} onDelete={remove} />
    </View>
  );
}

function DocViewer({ doc, onClose, onDelete }: { doc: PermissionDoc | null; onClose: () => void; onDelete: (d: PermissionDoc) => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={!!doc} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.viewer}>
        <View style={[styles.viewerBar, { paddingTop: insets.top + 8 }]}>
          <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
            <Icon name="close" size={28} color="#fff" />
          </Pressable>
          <Text style={styles.viewerTitle}>{doc ? new Date(doc.created).toLocaleString() : ''}</Text>
          <View style={{ flexDirection: 'row', gap: 22 }}>
            <Pressable onPress={() => doc && sharePermissionDoc(doc)} hitSlop={12} accessibilityLabel="Share">
              <Icon name="share-variant" size={24} color="#fff" />
            </Pressable>
            <Pressable onPress={() => doc && onDelete(doc)} hitSlop={12} accessibilityLabel="Delete">
              <Icon name="trash-can-outline" size={24} color="#fff" />
            </Pressable>
          </View>
        </View>
        {/* Below the bar, not under it, so the top of the document (heading, sender) isn't covered. */}
        {doc ? <Image source={{ uri: doc.uri }} style={{ flex: 1, marginBottom: insets.bottom }} contentFit="contain" /> : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8, marginTop: 4 },
  label: { fontSize: 12, fontWeight: '700', color: C.sub, textTransform: 'uppercase' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { width: 96, gap: 3 },
  thumb: { width: 96, height: 96, borderRadius: 8, backgroundColor: '#e6e3da' },
  pdf: { width: 96, height: 96, borderRadius: 8, backgroundColor: '#fbeaea', alignItems: 'center', justifyContent: 'center', padding: 6 },
  pdfName: { fontSize: 10, color: C.ink, textAlign: 'center' },
  date: { fontSize: 10, color: C.sub, textAlign: 'center' },
  buttons: { flexDirection: 'row', gap: 8 },
  btn: { flex: 1, paddingHorizontal: 8 },
  viewer: { flex: 1, backgroundColor: '#000' },
  viewerBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12, backgroundColor: '#000' },
  viewerTitle: { color: '#fff', fontSize: 13 },
});
