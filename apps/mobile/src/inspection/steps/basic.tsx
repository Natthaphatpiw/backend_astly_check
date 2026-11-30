import * as LocalAuthentication from 'expo-local-authentication';
import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, TextInput, View } from 'react-native';

import { evaluateBiometric } from '@astly/shared';

import { Camera, ClipboardCheck, Fingerprint, Lock, MapPin, Mic, Power, ShieldCheck, Volume2, WifiOff } from 'lucide-react-native';

import { diagnostics, type ButtonEvent } from '../../../modules/astly-diagnostics';
import { useT } from '../../i18n/language';
import { Bullet, Button, Card, Notice, StatusBadge, Text } from '../../ui/kit';
import { fonts, radius, useColors } from '../../ui/theme';
import { requestPermissions } from '../permissions';
import { readDeviceFacts, startPhase0 } from '../phase0';
import type { InspectionSession } from '../session';
import { StepLayout, type StepChrome } from '../StepLayout';

export type StepProps = { session: InspectionSession; chrome: StepChrome; onDone: () => void };

export function IntroStep({ session, chrome, onDone }: StepProps) {
  const t = useT();
  const colors = useColors();
  const [reference, setReference] = useState(session.referenceId ?? '');
  const [busy, setBusy] = useState(false);
  return (
    <StepLayout
      chrome={chrome}
      icon={ClipboardCheck}
      title={t('intro_title')}
      body={t('intro_body')}
      footer={
        <Button
          label={t('common_continue')}
          busy={busy}
          onPress={async () => {
            setBusy(true);
            session.patch({ referenceId: reference.trim() || null });
            await readDeviceFacts(session).catch(() => undefined);
            setBusy(false);
            onDone();
          }}
        />
      }>
      <Card>
        <Text variant="label" muted>
          {t('intro_prepare')}
        </Text>
        <Bullet>{t('intro_point_1')}</Bullet>
        <Bullet>{t('intro_point_2')}</Bullet>
        <Bullet>{t('intro_point_3')}</Bullet>
        <Bullet>{t('intro_point_4')}</Bullet>
      </Card>
      <Notice
        icon={ShieldCheck}
        tone="pass"
        title={t('intro_privacy_title')}
        points={[
          { icon: Volume2, text: t('intro_privacy_sound') },
          { icon: Camera, text: t('intro_privacy_camera') },
          { icon: WifiOff, text: t('intro_privacy_local') },
          { icon: Lock, text: t('intro_privacy_no_read') },
        ]}
      />
      <Text variant="label">{t('intro_reference_label')}</Text>
      <TextInput
        value={reference}
        onChangeText={setReference}
        placeholder={t('intro_reference_hint')}
        placeholderTextColor={colors.muted}
        maxLength={40}
        autoCapitalize="characters"
        style={[styles.input, fonts.regular, { color: colors.text, borderColor: colors.line, backgroundColor: colors.surface }]}
      />
    </StepLayout>
  );
}

export function PermissionsStep({ session, chrome, onDone }: StepProps) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const proceed = async (ask: boolean) => {
    setBusy(true);
    if (ask) await requestPermissions(['location', 'bluetooth', 'nearbyWifi']).catch(() => undefined);
    startPhase0(session);
    setBusy(false);
    onDone();
  };
  return (
    <StepLayout
      chrome={chrome}
      icon={MapPin}
      title={t('perm_title')}
      body={t('perm_body')}
      footer={
        <>
          <Button label={t('perm_allow')} busy={busy} onPress={() => proceed(true)} />
          <Button label={t('common_skip')} kind="ghost" disabled={busy} onPress={() => proceed(false)} />
        </>
      }>
      <Text variant="small" muted>
        {t('perm_denied_note')}
      </Text>
    </StepLayout>
  );
}

/** Volume up to the maximum: tests the button and makes the speaker test loud enough. */
export function VolumeStep({
  session,
  chrome,
  onDone,
  onPermissions,
}: StepProps & { onPermissions: (granted: { microphone: boolean; camera: boolean }) => void }) {
  const t = useT();
  const colors = useColors();
  const [volume, setVolume] = useState<{ v: number | null; max: number | null }>({ v: null, max: null });
  const [external, setExternal] = useState(false);
  const [detected, setDetected] = useState(session.volumeUp.detected);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = diagnostics();
    let alive = true;
    void d.startButtonMonitor();
    const sub = d.addListener('onButtonEvent', (event: ButtonEvent) => {
      if (event.type === 'volume_up') {
        session.patch({ volumeUp: { ...session.volumeUp, detected: true } });
        setDetected(true);
      }
    });
    const poll = async () => {
      const routing = await d.getAudioRouting().catch(() => null);
      if (!alive || routing == null) return;
      if (session.previousMediaVolume == null) session.patch({ previousMediaVolume: routing.mediaVolume ?? null });
      setVolume({ v: routing.mediaVolume ?? null, max: routing.mediaVolumeMax ?? null });
      setExternal(routing.externalAudioConnected);
    };
    void poll();
    const timer = setInterval(poll, 700);
    return () => {
      alive = false;
      clearInterval(timer);
      sub.remove();
    };
  }, [session]);

  const finish = async (attempted: boolean) => {
    setBusy(true);
    session.patch({ volumeUp: { ...session.volumeUp, attempted: attempted || session.volumeUp.detected } });
    const d = diagnostics();
    const routing = await d.getAudioRouting().catch(() => null);
    if (routing?.mediaVolumeMax != null && routing.mediaVolume !== routing.mediaVolumeMax) {
      await d.setMediaVolume(routing.mediaVolumeMax).catch(() => undefined);
    }
    const granted = await requestPermissions(['microphone', 'camera']).catch(() => ({ microphone: false, camera: false }));
    onPermissions({ microphone: granted.microphone, camera: granted.camera });
    setBusy(false);
    onDone();
  };

  return (
    <StepLayout
      chrome={chrome}
      icon={Volume2}
      title={t('vol_title')}
      body={t('vol_body')}
      footer={
        <>
          <Button label={t('common_continue')} busy={busy} disabled={!detected} onPress={() => finish(true)} />
          <View style={styles.pair}>
            <Button label={t('btn_not_working')} kind="secondary" style={styles.flex} disabled={busy || detected} onPress={() => finish(true)} />
            <Button label={t('common_skip')} kind="ghost" style={styles.flex} disabled={busy} onPress={() => finish(false)} />
          </View>
        </>
      }>
      <Card>
        <StatusBadge status={detected ? 'PASS' : 'NOT_TESTED'} />
        <Text>{detected ? t('vol_detected') : t('common_waiting')}</Text>
        {volume.v != null && volume.max != null ? (
          <Text variant="mono" muted>
            {t('vol_level', { v: volume.v, max: volume.max })}
          </Text>
        ) : null}
      </Card>
      {external ? (
        <Card tone="warning">
          <Text color={colors.warning}>{t('vol_external')}</Text>
        </Card>
      ) : null}
      <Notice
        icon={Mic}
        tone="brand"
        title={t('vol_permissions_title')}
        points={[
          { icon: Mic, text: t('vol_permissions_mic') },
          { icon: Camera, text: t('vol_permissions_camera') },
        ]}
      />
    </StepLayout>
  );
}

/** Volume down and the power button. The button monitor started in VolumeStep keeps running. */
export function ButtonsStep({ session, chrome, onDone }: StepProps) {
  const t = useT();
  const [down, setDown] = useState(session.volumeDown.detected);
  const [off, setOff] = useState(session.power.off);
  const [on, setOn] = useState(session.power.on);
  const seen = useRef(new Set<string>());

  useEffect(() => {
    const d = diagnostics();
    // Restarting clears the log; volume up was already recorded in the session.
    void d.startButtonMonitor();
    const apply = (event: ButtonEvent) => {
      const key = `${event.type}:${event.tMs}`;
      if (seen.current.has(key)) return;
      seen.current.add(key);
      if (event.type === 'volume_down') {
        session.patch({ volumeDown: { ...session.volumeDown, detected: true } });
        setDown(true);
      } else if (event.type === 'screen_off') {
        session.patch({ power: { ...session.power, off: true } });
        setOff(true);
      } else if (event.type === 'screen_on' && session.power.off) {
        session.patch({ power: { ...session.power, on: true } });
        setOn(true);
      }
    };
    const sub = d.addListener('onButtonEvent', apply);
    // Events that happened while the screen was off arrive when the app is back in front.
    const appState = AppState.addEventListener('change', async (state) => {
      if (state !== 'active') return;
      const events = await d.getButtonEvents().catch(() => []);
      events.forEach(apply);
    });
    return () => {
      sub.remove();
      appState.remove();
    };
  }, [session]);

  const finish = async (attempted: boolean) => {
    session.patch({
      volumeDown: { ...session.volumeDown, attempted: attempted || session.volumeDown.detected },
      power: { ...session.power, attempted: attempted || session.power.off },
    });
    await diagnostics().stopButtonMonitor().catch(() => undefined);
    onDone();
  };

  const powerDone = off;
  return (
    <StepLayout
      chrome={chrome}
      icon={Power}
      title={t('btn_title')}
      footer={
        <>
          <Button label={t('common_continue')} disabled={!(down && powerDone)} onPress={() => finish(true)} />
          <View style={styles.pair}>
            <Button label={t('btn_not_working')} kind="secondary" style={styles.flex} disabled={down && powerDone} onPress={() => finish(true)} />
            <Button label={t('common_skip')} kind="ghost" style={styles.flex} onPress={() => finish(false)} />
          </View>
        </>
      }>
      <Card>
        <StatusBadge status={down ? 'PASS' : 'NOT_TESTED'} />
        <Text>{t('btn_down')}</Text>
      </Card>
      <Card>
        <StatusBadge status={powerDone ? 'PASS' : 'NOT_TESTED'} />
        <Text>{t('btn_power')}</Text>
        {off && !on ? (
          <Text variant="small" muted>
            {t('common_detected')}
          </Text>
        ) : null}
      </Card>
    </StepLayout>
  );
}

export function BiometricStep({ session, chrome, onDone }: StepProps) {
  const t = useT();
  const [state, setState] = useState<{ hardware: boolean; enrolled: boolean; types: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const [hardware, enrolled, types] = await Promise.all([
        LocalAuthentication.hasHardwareAsync(),
        LocalAuthentication.isEnrolledAsync(),
        LocalAuthentication.supportedAuthenticationTypesAsync(),
      ]);
      const names = types.map((type) =>
        type === LocalAuthentication.AuthenticationType.FINGERPRINT ? 'fingerprint' : type === LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION ? 'face' : 'iris'
      );
      setState({ hardware, enrolled, types: names });
    })();
  }, []);

  const record = (outcome: 'success' | 'cancelled' | 'lockout' | 'failed' | 'not_run', error: string | null) => {
    session.setResult(
      'biometric',
      evaluateBiometric({ hasHardware: state?.hardware ?? false, enrolled: state?.enrolled ?? false, types: state?.types ?? [], outcome, error })
    );
  };

  const scan = async () => {
    setBusy(true);
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: t('bio_prompt'),
      cancelLabel: t('common_cancel'),
      disableDeviceFallback: true,
      biometricsSecurityLevel: 'weak',
    });
    setBusy(false);
    if (result.success) {
      record('success', null);
      onDone();
      return;
    }
    const error = result.error;
    setLastError(error);
    if (error === 'lockout') record('lockout', error);
    else if (error === 'authentication_failed') record('failed', error);
  };

  const skip = () => {
    if (!session.getResult('biometric')) {
      record(lastError === 'lockout' ? 'lockout' : lastError === 'authentication_failed' ? 'failed' : lastError ? 'cancelled' : 'not_run', lastError);
    }
    onDone();
  };

  const unavailable = state != null && (!state.hardware || !state.enrolled);
  return (
    <StepLayout
      chrome={chrome}
      icon={Fingerprint}
      title={t('bio_title')}
      body={t('bio_body')}
      footer={
        <>
          {!unavailable ? <Button label={t('bio_scan')} busy={busy} disabled={state == null} onPress={scan} /> : null}
          <Button label={unavailable ? t('common_continue') : t('common_skip')} kind={unavailable ? 'primary' : 'ghost'} onPress={skip} />
        </>
      }>
      {state && !state.hardware ? <Text>{t('bio_none')}</Text> : null}
      {state && state.hardware && !state.enrolled ? <Text>{t('bio_not_enrolled')}</Text> : null}
      {lastError ? (
        <Text variant="mono" muted>
          {lastError}
        </Text>
      ) : null}
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, minHeight: 52 },
  pair: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
});
