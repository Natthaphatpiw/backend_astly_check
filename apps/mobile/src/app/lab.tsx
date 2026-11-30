import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { LOCK_APP_PACKAGES } from '@astly/shared';

import { diagnostics, isDiagnosticsAvailable } from '../../modules/astly-diagnostics';
import { useT } from '../i18n/language';
import { Button, Card, Screen, Text } from '../ui/kit';

/**
 * Raw probe output, one probe at a time. Used to see what a particular model reports (docs/plan.md,
 * section 11). Binary payloads are shown by size only.
 */
const PROBES: { name: string; run: () => Promise<unknown> }[] = [
  { name: 'getDeviceInfo', run: () => diagnostics().getDeviceInfo() },
  { name: 'getDisplayInfo', run: () => diagnostics().getDisplayInfo() },
  { name: 'getBatteryInfo', run: () => diagnostics().getBatteryInfo() },
  { name: 'getNetworkState', run: () => diagnostics().getNetworkState() },
  { name: 'getAudioRouting', run: () => diagnostics().getAudioRouting() },
  { name: 'getSensorList', run: () => diagnostics().getSensorList() },
  { name: 'getCameraList', run: () => diagnostics().getCameraList() },
  { name: 'getIntegritySignals', run: () => diagnostics().getIntegritySignals() },
  { name: 'getLockSignals', run: () => diagnostics().getLockSignals([...LOCK_APP_PACKAGES]) },
  { name: 'getFoldState', run: () => diagnostics().getFoldState() },
  { name: 'getNfcState', run: () => diagnostics().getNfcState() },
  { name: 'getVibratorInfo', run: () => diagnostics().getVibratorInfo() },
  { name: 'scanBluetooth 5s', run: () => diagnostics().scanBluetooth({ durationMs: 5000 }) },
  { name: 'scanWifi', run: () => diagnostics().scanWifi({ timeoutMs: 5000 }) },
  { name: 'sampleGnss 15s', run: () => diagnostics().sampleGnss({ durationMs: 15000 }) },
  { name: 'recordSensors 1s', run: () => diagnostics().recordSensors({ kinds: ['accelerometer', 'gyroscope', 'magnetometer', 'barometer', 'light', 'proximity'], durationMs: 1000, rateHz: 50 }) },
];

function printable(value: unknown): string {
  return JSON.stringify(
    value,
    (_key, v) => (v instanceof Uint8Array ? `<${v.byteLength} bytes>` : typeof v === 'number' ? Math.round(v * 1000) / 1000 : v),
    2
  );
}

export default function LabScreen() {
  const t = useT();
  const [output, setOutput] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  if (!isDiagnosticsAvailable()) {
    return (
      <Screen>
        <Text>{t('home_no_module')}</Text>
      </Screen>
    );
  }
  return (
    <Screen>
      <Text muted>{t('lab_body')}</Text>
      {PROBES.map((probe) => (
        <Card key={probe.name}>
          <View style={styles.header}>
            <Text variant="mono" style={{ flex: 1 }}>
              {probe.name}
            </Text>
            <Button
              label={t('lab_run')}
              kind="secondary"
              busy={busy === probe.name}
              disabled={busy != null && busy !== probe.name}
              onPress={async () => {
                setBusy(probe.name);
                try {
                  const value = await probe.run();
                  setOutput((o) => ({ ...o, [probe.name]: printable(value) }));
                } catch (error) {
                  setOutput((o) => ({ ...o, [probe.name]: String(error) }));
                } finally {
                  setBusy(null);
                }
              }}
            />
          </View>
          {output[probe.name] ? (
            <Text variant="mono" selectable style={styles.output}>
              {output[probe.name]}
            </Text>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  output: { fontSize: 11, lineHeight: 16 },
});
