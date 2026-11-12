import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native';

import { TEST_CATALOG } from '@astly/shared';

import { getHardwareFacts, type HardwareFacts } from '../../modules/astly-diagnostics';

// M0 smoke-test screen: proves that TypeScript reaches the Swift and Kotlin probes and that
// the shared workspace package resolves. The real Home screen replaces it in M2.

type ProbeState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'done'; facts: HardwareFacts }
  | { kind: 'error'; message: string };

const palettes = {
  light: { background: '#FFFFFF', text: '#111827', muted: '#6B7280', line: '#E5E7EB', accent: '#0F766E', error: '#B91C1C' },
  dark: { background: '#0B0F14', text: '#F3F4F6', muted: '#9CA3AF', line: '#1F2937', accent: '#2DD4BF', error: '#F87171' },
};

function formatBytes(bytes: number | null): string {
  if (bytes == null) {
    return 'ไม่มีข้อมูล';
  }
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

function toRows(facts: HardwareFacts): [label: string, value: string][] {
  return [
    ['รหัสรุ่น', facts.modelIdentifier],
    ['จำนวนคอร์', String(facts.processorCount)],
    ['หน่วยความจำ', formatBytes(facts.totalMemoryBytes)],
    ['ที่เก็บข้อมูล', formatBytes(facts.totalStorageBytes)],
    ['ชิป', [facts.socManufacturer, facts.socModel].filter(Boolean).join(' ') || 'ไม่มีข้อมูล'],
    ['Security patch', facts.securityPatch ?? 'ไม่มีข้อมูล'],
    ['เครื่องจำลอง', facts.isEmulator ? 'ใช่' : 'ไม่ใช่'],
  ];
}

export default function Index() {
  const colors = palettes[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const [state, setState] = useState<ProbeState>({ kind: 'idle' });

  async function readFacts() {
    setState({ kind: 'loading' });
    try {
      setState({ kind: 'done', facts: await getHardwareFacts() });
    } catch (error) {
      setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  }

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic">
      <Text style={[styles.heading, { color: colors.text }]}>ทดสอบการเชื่อมต่อ native module</Text>
      <Text style={[styles.body, { color: colors.muted }]}>
        รายการตรวจใน catalog: {TEST_CATALOG.length} รายการ
      </Text>

      <Pressable
        accessibilityRole="button"
        disabled={state.kind === 'loading'}
        onPress={readFacts}
        style={({ pressed }) => [
          styles.button,
          { backgroundColor: colors.accent, opacity: pressed || state.kind === 'loading' ? 0.6 : 1 },
        ]}>
        <Text style={[styles.buttonLabel, { color: colors.background }]}>
          {state.kind === 'loading' ? 'กำลังอ่านค่า' : 'อ่านค่าจากเครื่อง'}
        </Text>
      </Pressable>

      {state.kind === 'error' ? (
        <Text style={[styles.body, { color: colors.error }]}>{state.message}</Text>
      ) : null}

      {state.kind === 'done'
        ? toRows(state.facts).map(([label, value]) => (
            <View key={label} style={[styles.row, { borderBottomColor: colors.line }]}>
              <Text style={[styles.body, { color: colors.muted }]}>{label}</Text>
              <Text style={[styles.value, { color: colors.text }]}>{value}</Text>
            </View>
          ))
        : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 12 },
  heading: { fontSize: 20, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 22 },
  value: { fontSize: 15, lineHeight: 22, fontVariant: ['tabular-nums'], flexShrink: 1, textAlign: 'right' },
  button: { marginTop: 8, paddingVertical: 14, borderRadius: 10, alignItems: 'center' },
  buttonLabel: { fontSize: 16, fontWeight: '600' },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
