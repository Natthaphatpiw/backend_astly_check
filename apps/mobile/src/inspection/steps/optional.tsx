import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, TextInput, View } from 'react-native';

import {
  evaluateChargingPort,
  evaluateNfc,
  evaluateSilentSwitch,
  evaluateWirelessCharging,
  luhnValid,
  testName,
} from '@astly/shared';

import { diagnostics, type NfcTagEvent } from '../../../modules/astly-diagnostics';
import { useLanguage, useT } from '../../i18n/language';
import { Button, Card, StatusBadge, Text } from '../../ui/kit';
import { fonts, useColors } from '../../ui/theme';
import { openSystemSettings } from '../permissions';
import { endSession, resultFrom, useSessionSnapshot, type SessionSnapshot } from '../session';
import { StepLayout } from '../StepLayout';
import type { StepProps } from './basic';

const WAIT_MS = 30_000;

/** Polls the battery until `match` sees the plug it waits for, or the time runs out. */
async function waitForPlug(match: (plugged: string) => boolean): Promise<{ plugged: string; currentUa: number | null; voltageMv: number | null } | null> {
  const d = diagnostics();
  const until = Date.now() + WAIT_MS;
  while (Date.now() < until) {
    const b = await d.getBatteryInfo();
    if (match(b.plugged)) {
      // Give the charger a moment to negotiate before reading the current.
      await new Promise((r) => setTimeout(r, 2500));
      const settled = await d.getBatteryInfo();
      return { plugged: settled.plugged, currentUa: settled.currentNowUa ?? null, voltageMv: settled.voltageMv ?? null };
    }
    await new Promise((r) => setTimeout(r, 700));
  }
  return null;
}

function OptionCard({
  testId,
  hint,
  children,
  snapshot,
}: {
  testId: string;
  hint: string;
  children: React.ReactNode;
  snapshot: SessionSnapshot;
}) {
  const { language } = useLanguage();
  const result = resultFrom(snapshot, testId);
  return (
    <Card>
      <View style={styles.cardHeader}>
        <Text variant="heading" style={{ flex: 1 }}>
          {testName(testId, language)}
        </Text>
        {result ? <StatusBadge result={result} compact /> : null}
      </View>
      <Text variant="small" muted>
        {hint}
      </Text>
      {children}
    </Card>
  );
}

export function OptionalStep({ session, chrome, onDone }: StepProps) {
  const t = useT();
  const colors = useColors();
  const snapshot = useSessionSnapshot(session);
  const [busy, setBusy] = useState<string | null>(null);
  const [imei, setImei] = useState(session.imei ?? '');
  const [imeiError, setImeiError] = useState(false);
  const nfcSub = useRef<{ remove: () => void } | null>(null);
  const battery = session.batteryAtStart;

  useEffect(() => {
    return () => {
      nfcSub.current?.remove();
      void diagnostics().stopNfcReader();
    };
  }, []);

  const testCharging = async () => {
    setBusy('charging');
    const found = await waitForPlug((p) => p === 'ac' || p === 'usb' || p === 'dock');
    session.setResult(
      'charging_port',
      evaluateChargingPort({
        pluggedAtStart: battery?.plugged ?? 'unknown',
        detectedPlug: found?.plugged ?? null,
        currentUa: found?.currentUa ?? null,
        voltageMv: found?.voltageMv ?? null,
        attempted: true,
      })
    );
    setBusy(null);
  };

  const testWireless = async () => {
    setBusy('wireless');
    const found = await waitForPlug((p) => p === 'wireless');
    session.setResult('wireless_charging', evaluateWirelessCharging({ detected: found != null, attempted: true, userSaysUnsupported: false }));
    setBusy(null);
  };

  const testNfc = async () => {
    const d = diagnostics();
    const state = await d.getNfcState();
    session.patch({ nfc: state });
    if (state.enabled === false) {
      openSystemSettings('nfc');
      return;
    }
    setBusy('nfc');
    session.patch({ nfcAttempted: true });
    const tag = await new Promise<NfcTagEvent | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), WAIT_MS);
      nfcSub.current = d.addListener('onNfcTag', (event: NfcTagEvent) => {
        clearTimeout(timer);
        resolve(event);
      });
      void d.startNfcReader().then((r) => {
        if (!r.started) {
          clearTimeout(timer);
          resolve(null);
        }
      });
    });
    nfcSub.current?.remove();
    await d.stopNfcReader();
    const tagRead = tag ? { techList: tag.techList, idLength: tag.idLength } : session.nfcTag;
    session.patch({ nfcTag: tagRead });
    session.setResult('nfc', evaluateNfc({ feature: state.feature, enabled: state.enabled ?? null, tagRead, attempted: true }));
    setBusy(null);
  };

  const saveImei = () => {
    const digits = imei.replace(/\D/g, '');
    if (digits.length === 15 && luhnValid(digits)) {
      session.patch({ imei: digits });
      setImeiError(false);
    } else {
      setImeiError(true);
    }
  };

  const features = session.device?.features;
  return (
    <StepLayout
      chrome={chrome}
      title={t('opt_title')}
      body={t('opt_body')}
      footer={<Button label={t('opt_finish')} disabled={busy != null} onPress={onDone} />}>
      <OptionCard testId="charging_port" hint={t('opt_charging_hint')} snapshot={snapshot}>
        <Button label={busy === 'charging' ? t('common_waiting') : t('opt_try')} kind="secondary" busy={busy === 'charging'} disabled={busy != null && busy !== 'charging'} onPress={testCharging} />
      </OptionCard>

      <OptionCard testId="wireless_charging" hint={t('opt_wireless_hint')} snapshot={snapshot}>
        <View style={styles.pair}>
          <Button label={t('opt_try')} kind="secondary" style={styles.flex} busy={busy === 'wireless'} disabled={busy != null && busy !== 'wireless'} onPress={testWireless} />
          <Button
            label={t('opt_unsupported')}
            kind="ghost"
            style={styles.flex}
            disabled={busy != null}
            onPress={() => session.setResult('wireless_charging', evaluateWirelessCharging({ detected: false, attempted: false, userSaysUnsupported: true }))}
          />
        </View>
      </OptionCard>

      {features?.nfc ? (
        <OptionCard testId="nfc" hint={snapshot.nfcEnabled === false ? t('opt_nfc_off') : t('opt_nfc_hint')} snapshot={snapshot}>
          <Button
            label={snapshot.nfcEnabled === false ? t('opt_open_settings') : t('opt_try')}
            kind="secondary"
            busy={busy === 'nfc'}
            disabled={busy != null && busy !== 'nfc'}
            onPress={testNfc}
          />
        </OptionCard>
      ) : null}

      {session.platform === 'ios' ? (
        <OptionCard testId="silent_switch" hint={t('opt_silent_question')} snapshot={snapshot}>
          <View style={styles.pair}>
            <Button label={t('common_yes')} kind="secondary" style={styles.flex} onPress={() => session.setResult('silent_switch', evaluateSilentSwitch({ answered: true, works: true }))} />
            <Button label={t('common_no')} kind="ghost" style={styles.flex} onPress={() => session.setResult('silent_switch', evaluateSilentSwitch({ answered: true, works: false }))} />
          </View>
        </OptionCard>
      ) : null}

      <Card>
        <Text variant="heading">{t('opt_imei')}</Text>
        <Text variant="small" muted>
          {t('opt_imei_hint')}
        </Text>
        {session.platform === 'android' ? <Button label={t('opt_imei_dial')} kind="ghost" onPress={() => void Linking.openURL('tel:*%2306%23')} /> : null}
        <TextInput
          value={imei}
          onChangeText={(value) => {
            setImei(value.replace(/\D/g, '').slice(0, 15));
            setImeiError(false);
          }}
          onBlur={saveImei}
          onSubmitEditing={saveImei}
          keyboardType="number-pad"
          maxLength={15}
          placeholder="35xxxxxxxxxxxxx"
          placeholderTextColor={colors.muted}
          style={[styles.input, fonts.mono, { color: colors.text, borderColor: imeiError ? colors.fail : colors.line, backgroundColor: colors.background }]}
        />
        {imeiError ? <Text color={colors.fail}>{t('opt_imei_invalid')}</Text> : null}
        {snapshot.imei && !imeiError ? <Text color={colors.pass}>{t('opt_imei_saved')}</Text> : null}
      </Card>
    </StepLayout>
  );
}

/** Waits for background measurements, saves the report and opens it. */
export function FinishStep({ session, chrome }: StepProps) {
  const t = useT();
  const colors = useColors();
  const router = useRouter();
  const snapshot = useSessionSnapshot(session);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void session.finish().then((report) => {
      endSession();
      router.replace({ pathname: '/report/[id]', params: { id: report.id, fresh: '1' } });
    });
  }, [session, router]);

  const { language } = useLanguage();
  // Background task labels from phase0.ts, shown as the test they are measuring.
  const taskTest: Record<string, string> = { gnss: 'location', network: 'wifi', bluetooth: 'bluetooth', performance: 'cpu_benchmark', system: 'device_identity' };
  const pending = snapshot.pending.map((label) => testName(taskTest[label] ?? label, language));
  return (
    <StepLayout chrome={chrome} title={t('finish_title')}>
      <ActivityIndicator color={colors.accent} size="large" />
      {pending.length ? (
        <Text muted>
          {t('finish_waiting')}: {pending.join(', ')}
        </Text>
      ) : null}
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pair: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, fontSize: 18, letterSpacing: 1 },
});
