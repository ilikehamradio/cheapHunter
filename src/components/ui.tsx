import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';

export const C = {
  bg: '#f4f3ef',
  card: '#ffffff',
  ink: '#1d211c',
  sub: '#5d655b',
  line: '#dedbd2',
  brand: '#2f5d3a',
  brandInk: '#ffffff',
  accent: '#e4572e',
  blaze: '#ff6f00',
  danger: '#c62828',
  dark: 'rgba(20,24,20,0.86)',
};

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export function Icon({ name, size = 22, color = C.ink }: { name: IconName; size?: number; color?: string }) {
  return <MaterialCommunityIcons name={name} size={size} color={color} />;
}

export function Button({
  title, onPress, icon, kind = 'primary', disabled, loading, style,
}: {
  title: string; onPress?: () => void; icon?: IconName; kind?: 'primary' | 'secondary' | 'danger' | 'ghost';
  disabled?: boolean; loading?: boolean; style?: ViewStyle;
}) {
  const bg = kind === 'primary' ? C.brand : kind === 'danger' ? C.danger : kind === 'secondary' ? '#e7e5dd' : 'transparent';
  const fg = kind === 'primary' || kind === 'danger' ? '#fff' : C.ink;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [s.btn, { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }, style]}
    >
      {loading ? <ActivityIndicator color={fg} size="small" /> : icon ? <Icon name={icon} size={18} color={fg} /> : null}
      <Text style={[s.btnText, { color: fg }]}>{title}</Text>
    </Pressable>
  );
}

export function Section({ title, children, right }: { title?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <View style={s.section}>
      {title ? (
        <View style={s.sectionHead}>
          <Text style={s.sectionTitle}>{title}</Text>
          {right}
        </View>
      ) : null}
      <View style={s.card}>{children}</View>
    </View>
  );
}

export function Row({
  label, value, icon, onPress, right, sub, selectable,
}: {
  label: string; value?: string | number | null; icon?: IconName; onPress?: () => void; right?: ReactNode; sub?: string; selectable?: boolean;
}) {
  const body = (
    <View style={s.row}>
      {icon ? <Icon name={icon} size={20} color={C.sub} /> : null}
      <View style={{ flex: 1 }}>
        <Text style={s.rowLabel}>{label}</Text>
        {sub ? <Text style={s.rowSub}>{sub}</Text> : null}
      </View>
      {value !== undefined && value !== null && value !== '' ? (
        <Text style={s.rowValue} selectable={selectable} numberOfLines={3}>{String(value)}</Text>
      ) : null}
      {right}
      {onPress && !right ? <Icon name="chevron-right" size={20} color={C.sub} /> : null}
    </View>
  );
  return onPress ? <Pressable onPress={onPress} style={({ pressed }) => pressed && { backgroundColor: '#f0eee8' }}>{body}</Pressable> : body;
}

export function Chip({ label, active, onPress, color }: { label: string; active?: boolean; onPress?: () => void; color?: string }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && { backgroundColor: color ?? C.brand, borderColor: color ?? C.brand }]}>
      <Text style={[s.chipText, active && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

export function Empty({ icon, title, body }: { icon: IconName; title: string; body?: string }) {
  return (
    <View style={s.empty}>
      <Icon name={icon} size={44} color="#b5b2a6" />
      <Text style={s.emptyTitle}>{title}</Text>
      {body ? <Text style={s.emptyBody}>{body}</Text> : null}
    </View>
  );
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  btn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 12, borderRadius: 10 },
  btnText: { fontSize: 15, fontWeight: '600' },
  section: { marginHorizontal: 16, marginTop: 18 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, marginLeft: 4 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: C.sub, textTransform: 'uppercase', letterSpacing: 0.6 },
  card: { backgroundColor: C.card, borderRadius: 12, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  rowLabel: { fontSize: 15, color: C.ink },
  rowSub: { fontSize: 12, color: C.sub, marginTop: 2 },
  rowValue: { fontSize: 15, color: C.sub, maxWidth: '55%', textAlign: 'right' },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: '#fff' },
  chipText: { fontSize: 13, color: C.ink, fontWeight: '500' },
  empty: { alignItems: 'center', padding: 40, gap: 8 },
  emptyTitle: { fontSize: 17, fontWeight: '600', color: C.ink, textAlign: 'center' },
  emptyBody: { fontSize: 14, color: C.sub, textAlign: 'center', lineHeight: 20 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: C.ink },
  h1: { fontSize: 22, fontWeight: '700', color: C.ink },
  muted: { fontSize: 13, color: C.sub },
});
