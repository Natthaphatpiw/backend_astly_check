import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { Hand, RotateCw, Smartphone } from 'lucide-react-native';

import { analyzeMotion } from '@astly/analysis';
import { THRESHOLDS, evaluateLightSensor, evaluateProximity } from '@astly/shared';

import { diagnostics, toFloat32, type SensorStreamEvent } from '../../../modules/astly-diagnostics';
import { useT } from '../../i18n/language';
import { Button, Card, StatusBadge, Text } from '../../ui/kit';
import { useColors } from '../../ui/theme';
import { StepLayout } from '../StepLayout';
import type { StepProps } from './basic';

/** Cover the top of the screen: proximity must switch to near and back, light must drop. */
export function ProximityStep({ session, chrome, onDone }: StepProps) {
  const t = useT();
  const hasProximity = session.hasSensor('proximity');
  const hasLight = session.hasSensor('light');
  const maxRange = session.sensors.find((s) => s.kind === 'proximity')?.maxRange ?? 5;
  const [view, setView] = useState({ proximity: null as number | null, lux: null as number | null, proximityPass: false, lightPass: false });
  // Live values in a ref: the listener and the finish call read them without waiting for a render.
  const seen = useRef({ near: false, farAgain: false, start: null as number | null, min: null as number | null, finished: false });

  const lightOk = () => {
    const s = seen.current;
    if (!hasLight) return true;
    if (s.start == null || s.min == null) return false;
    return s.start < THRESHOLDS.light.minStartLux || s.min <= s.start * (1 - THRESHOLDS.light.dropFraction);
  };

  const finish = (userSaysCovered: boolean, skipped: boolean) => {
    const s = seen.current;
    if (s.finished) return;
    s.finished = true;
    session.setResult('proximity', evaluateProximity({ present: hasProximity, sawNear: s.near, sawFarAgain: s.farAgain, userSaysCovered, skipped }));
    if (session.platform === 'android') {
      session.setResult('light_sensor', evaluateLightSensor({ present: hasLight, startLux: s.start, minLux: s.min, userSaysCovered, skipped }));
    }
    onDone();
  };

  useEffect(() => {
    const d = diagnostics();
    const kinds = [hasProximity ? 'proximity' : null, hasLight ? 'light' : null].filter(Boolean) as ('proximity' | 'light')[];
    if (kinds.length === 0) return;
    let scheduled = false;
    const sub = d.addListener('onSensorData', (event: SensorStreamEvent) => {
      const s = seen.current;
      const value = event.values[0] ?? 0;
      if (event.kind === 'proximity') {
        // Binary sensors report 0 for near and maxRange for far; analog ones report centimetres.
        const isNear = value < Math.min(maxRange * 0.5, 3);
        if (isNear) s.near = true;
        else if (s.near) s.farAgain = true;
        setView((v) => ({ ...v, proximity: value, proximityPass: s.near && s.farAgain }));
      } else {
        if (s.start == null) s.start = value;
        s.min = s.min == null ? value : Math.min(s.min, value);
        const dropped = s.min != null && s.start != null && s.min < s.start && lightOk();
        setView((v) => ({ ...v, lux: value, lightPass: dropped }));
      }
      const proximityDone = !hasProximity || (s.near && s.farAgain);
      if (!scheduled && proximityDone && lightOk() && (s.near || (hasLight && s.min != null && s.start != null && s.min < s.start))) {
        scheduled = true;
        setTimeout(() => finish(false, false), 600);
      }
    });
    void d.startSensorStream({ kinds, rateHz: 20 });
    return () => {
      sub.remove();
      void d.stopSensorStream();
    };
    // finish and lightOk only read refs and props that do not change during the step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasProximity, hasLight, maxRange]);

  return (
    <StepLayout
      chrome={chrome}
      icon={Hand}
      title={t('prox_title')}
      body={t('prox_body')}
      footer={
        <>
          <Button label={t('prox_not_working')} kind="secondary" onPress={() => finish(true, false)} />
          <Button label={t('common_skip')} kind="ghost" onPress={() => finish(false, true)} />
        </>
      }>
      {hasProximity ? (
        <Card>
          <StatusBadge status={view.proximityPass ? 'PASS' : 'NOT_TESTED'} />
          <Text>{t('prox_near')}</Text>
          <Text variant="mono" muted>
            {view.proximity == null ? '-' : `${view.proximity.toFixed(1)} cm`}
          </Text>
        </Card>
      ) : null}
      {hasLight ? (
        <Card>
          <StatusBadge status={view.lightPass ? 'PASS' : 'NOT_TESTED'} />
          <Text>{t('prox_light')}</Text>
          <Text variant="mono" muted>
            {view.lux == null ? '-' : `${Math.round(view.lux)} lux`}
          </Text>
        </Card>
      ) : null}
    </StepLayout>
  );
}

/** Rotate the phone: the gyroscope's rotation must explain how gravity and the field moved. */
export function MotionStep({ session, chrome, onDone }: StepProps) {
  const t = useT();
  const colors = useColors();
  const [state, setState] = useState<'ready' | 'recording' | 'more'>('ready');
  const [spin] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(spin, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(spin, { toValue: -1, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(spin, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [spin]);

  const record = async () => {
    setState('recording');
    const d = diagnostics();
    const kinds = (['gyroscope', 'accelerometer', 'magnetometer'] as const).filter((k) => session.hasSensor(k));
    const recordings = await d.recordSensors({ kinds: [...kinds], durationMs: 5000, rateHz: 100 }).catch(() => []);
    const byKind = Object.fromEntries(recordings.map((r) => [r.kind, { samples: toFloat32(r.samples), valuesPerSample: r.valuesPerSample }]));
    if (!byKind.gyroscope || !byKind.accelerometer) {
      onDone();
      return;
    }
    const motion = analyzeMotion(byKind.gyroscope, byKind.accelerometer, byKind.magnetometer ?? null);
    if (motion.rotationDeg < THRESHOLDS.gyroscope.minRotationDeg && motion.gravityTurnDeg < THRESHOLDS.gyroscope.minRotationDeg) {
      setState('more');
      return;
    }
    session.patch({ motion });
    onDone();
  };

  const canRun = session.hasSensor('gyroscope') && session.hasSensor('accelerometer');
  return (
    <StepLayout
      chrome={chrome}
      icon={RotateCw}
      title={t('motion_title')}
      body={t('motion_body')}
      footer={
        <>
          {canRun ? <Button label={state === 'more' ? t('common_retry') : t('common_start')} busy={state === 'recording'} onPress={record} /> : null}
          <Button label={canRun ? t('common_skip') : t('common_continue')} kind="ghost" disabled={state === 'recording'} onPress={onDone} />
        </>
      }>
      <View style={styles.phone}>
        <Animated.View
          style={{
            transform: [{ rotate: spin.interpolate({ inputRange: [-1, 1], outputRange: ['-50deg', '50deg'] }) }],
          }}>
          <Smartphone size={96} color={colors.brand} strokeWidth={1.5} />
        </Animated.View>
      </View>
      {state === 'recording' ? (
        <Text variant="heading" color={colors.brand}>
          {t('motion_recording')}
        </Text>
      ) : null}
      {state === 'more' ? <Text color={colors.warning}>{t('motion_more')}</Text> : null}
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  phone: { alignItems: 'center', paddingVertical: 24 },
});
